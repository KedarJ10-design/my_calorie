import type { APIRoute } from "astro";
import { z } from "zod";
import { getUserFromRequestAsync } from "@/lib/auth";
import { callGeminiNutritionInsights, isGeminiConfigured } from "@/lib/ai/gemini";
import { generateGroundedNutritionInsights } from "@/lib/ai/insights";
import { calculateBmi } from "@/lib/nutrition/goals";
import { detectPromptInjection, sanitizeUserPrompt } from "@/lib/security/guardrails";
import { readBodyWithByteLimit, verifySameOrigin } from "@/lib/security/origin";
import {
  checkIpBurstLimit,
  consumeSessionQuota,
  extractClientIp,
  getCachedResult,
  isCircuitOpen,
  makeCacheKey,
  recordProviderFailure,
  recordProviderSuccess,
  setCachedResult,
} from "@/lib/security/rate-limit";
import {
  ExerciseLogResponseSchema,
  MealLogResponseSchema,
  SleepEntrySchema,
  UserProfileSchema,
  type NutritionInsightsResponse,
} from "@/types/nutrition";

export const prerender = false;

const MAX_INSIGHTS_BYTES = 512 * 1024; // 512 KB
const INSIGHTS_CACHE_TTL_MS = 10 * 60_000;

const InsightsRequestSchema = z.object({
  meals: z.array(MealLogResponseSchema).max(120).default([]),
  user_profile: UserProfileSchema.partial().optional(),
  water_avg_ml: z.number().min(0).max(20000).optional(),
  sleep_entries: z.array(SleepEntrySchema).max(30).optional(),
  exercises: z.array(ExerciseLogResponseSchema).max(120).optional(),
  session_quota_token: z.string().max(120).optional(),
  force_replay: z.boolean().optional(),
});

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  if (!verifySameOrigin(request)) {
    return Response.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const ip = extractClientIp(request, clientAddress);
  const burst = checkIpBurstLimit(ip, "insights", 30);
  if (!burst.allowed) {
    return Response.json(
      { error: "Too many insights requests. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(burst.retryAfterSec) } }
    );
  }

  try {
    const raw = await readBodyWithByteLimit(request, MAX_INSIGHTS_BYTES);
    if (!raw.ok) {
      return Response.json({ error: "Insights request payload too large." }, { status: 413 });
    }

    const body = JSON.parse(raw.text);
    const parsed = InsightsRequestSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json({ error: "Invalid insights request payload." }, { status: 400 });
    }

    const user = await getUserFromRequestAsync(request, cookies);
    const profile = UserProfileSchema.parse(parsed.data.user_profile ?? {});
    const sessionKey = user
      ? `member:${user.id}`
      : `guest:${parsed.data.session_quota_token || ip}`;

    // Skip live LLM if indirect prompt injection is embedded in any meal description
    const injectionSuspected = parsed.data.meals.some((m) =>
      detectPromptInjection(m.source_prompt)
    );

    const cacheKey = makeCacheKey([
      "insights",
      user ? user.id : "guest",
      injectionSuspected ? "injected" : "clean",
      String(profile.weight_kg),
      String(profile.target_weight_kg),
      String(profile.height_cm),
      String(profile.age),
      profile.sex,
      profile.activity_level,
      profile.goal_type,
      String(profile.goal_pace_kg_per_week),
      String(profile.daily_calorie_target),
      `${profile.macro_targets_g.protein}:${profile.macro_targets_g.carbs}:${profile.macro_targets_g.fat}`,
      profile.diet_preference,
      String(profile.water_goal_ml),
      profile.target_wake_time ?? "",
      String(parsed.data.water_avg_ml ?? ""),
      String(parsed.data.meals.length),
      parsed.data.meals
        .map(
          (m) =>
            `${m.entry_id}:${m.inferred_meal_slot}:${m.metadata.date || m.metadata.timestamp.slice(0, 10)}:${m.meal_totals.calories_kcal}:${m.meal_totals.protein_g}:${m.meal_totals.carbs_g}:${m.meal_totals.fat_g}:${m.meal_totals.fiber_g}:${m.meal_totals.sodium_mg ?? 0}:${sanitizeUserPrompt(m.source_prompt).slice(0, 120)}`
        )
        .join(","),
      (parsed.data.exercises ?? [])
        .map(
          (e) =>
            `${e.entry_id}:${e.duration_minutes}:${e.calories_burned_kcal}:${e.intensity}:${e.metadata.date || e.metadata.timestamp.slice(0, 10)}`
        )
        .join(","),
      (parsed.data.sleep_entries ?? [])
        .map((s) => `${s.entry_id}:${s.date}:${s.duration_hours}`)
        .join(","),
      parsed.data.force_replay ? "replay" : "live",
    ]);

    const cached = injectionSuspected ? null : getCachedResult<NutritionInsightsResponse>(cacheKey);
    if (cached) {
      return Response.json(cached);
    }

    let allowLiveAi =
      !parsed.data.force_replay &&
      !injectionSuspected &&
      isGeminiConfigured() &&
      !isCircuitOpen("gemini");

    if (allowLiveAi) {
      const consumed = consumeSessionQuota(sessionKey, Boolean(user), ip);
      if (!consumed.allowed) {
        if (consumed.reason === "rate_limited") {
          return Response.json(
            { error: "Too many insights requests. Please slow down and try again." },
            { status: 429, headers: { "Retry-After": "60" } }
          );
        }
        allowLiveAi = false;
      }
    }

    if (allowLiveAi) {
      try {
        const bmi = calculateBmi(profile.weight_kg, profile.height_cm);
        const liveInsights = await callGeminiNutritionInsights({
          profile,
          bmi,
          meals: parsed.data.meals,
          waterAvgMl: parsed.data.water_avg_ml,
          sleepEntries: parsed.data.sleep_entries,
          exercises: parsed.data.exercises,
        });
        recordProviderSuccess("gemini");
        setCachedResult(cacheKey, liveInsights, INSIGHTS_CACHE_TTL_MS);
        return Response.json(liveInsights);
      } catch {
        recordProviderFailure("gemini");
        // Fall through cleanly to grounded deterministic insights
      }
    }

    const insights = generateGroundedNutritionInsights({
      meals: parsed.data.meals,
      profile,
      waterAvgMl: parsed.data.water_avg_ml,
      sleepEntries: parsed.data.sleep_entries,
      exercises: parsed.data.exercises,
    });
    if (!injectionSuspected && (parsed.data.force_replay || !isGeminiConfigured())) {
      setCachedResult(cacheKey, insights, INSIGHTS_CACHE_TTL_MS);
    }
    return Response.json(insights);
  } catch {
    return Response.json({ error: "Failed to generate insights." }, { status: 400 });
  }
};
