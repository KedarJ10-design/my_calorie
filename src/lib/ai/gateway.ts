import { getEnv } from "@/lib/env";
import {
  buildMealLogFromCandidates,
  detectCorrectionIntent,
  extractMealCandidates,
  parseNaturalLanguageDeterministic,
} from "@/lib/nutrition/nl-parser";
import { lbsToKg } from "@/lib/nutrition/goals";
import { calculateDurationFromBedWake } from "@/lib/nutrition/sleep";
import {
  groundMealItem,
  normalizeUnit,
  recalculateMealCard,
  scaleMealItemSafely,
} from "@/lib/nutrition/grounding";
import { buildExerciseRationale, computeMetCalories, lookupMetActivity } from "@/lib/nutrition/met-db";
import { checkSafetyRefusal, detectPromptInjection, sanitizeUserPrompt } from "@/lib/security/guardrails";
import {
  getCachedResult,
  isCircuitOpen,
  makeCacheKey,
  recordProviderFailure,
  recordProviderSuccess,
  setCachedResult,
} from "@/lib/security/rate-limit";
import {
  callGeminiPhotoParse,
  callGeminiTextParse,
  callGeminiVoiceTranscribe,
  getGeminiModel,
  isGeminiConfigured,
  type ExtractedAiIntent,
} from "./gemini";
import {
  callOpenAiPhotoParse,
  callOpenAiTextParse,
  callOpenAiVoiceTranscribe,
  getOpenAiTextModel,
  getOpenAiVisionModel,
  isOpenAiConfigured,
} from "./openai";
import { SAMPLE_PHOTO_SCENARIOS } from "./replay-library";
import { parseExtractedAiIntent } from "./schema";
import type {
  AnyLogResponse,
  CorrectionLogResponse,
  ExerciseLogResponse,
  MealLogResponse,
  SafetyRefusalResponse,
  UserProfile,
} from "@/types/nutrition";

export class VoiceTranscriptionError extends Error {
  readonly status: 422 | 429 | 503;
  constructor(status: 422 | 429 | 503, message: string) {
    super(message);
    this.name = "VoiceTranscriptionError";
    this.status = status;
  }
}

export class UserInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserInputError";
  }
}

class EmptyVisionItemsError extends Error {
  constructor() {
    super("Vision provider returned no food items");
    this.name = "EmptyVisionItemsError";
  }
}

export function getConfiguredAiSummary() {
  const gemini = isGeminiConfigured();
  const openai = isOpenAiConfigured();
  const primaryPref = getEnv("AI_PRIMARY_PROVIDER", "auto").toLowerCase();

  let activePrimary = "deterministic_ifct_usda";
  if (primaryPref === "openai" && openai) activePrimary = `openai:${getOpenAiTextModel()}`;
  else if (gemini) activePrimary = `gemini:${getGeminiModel()}`;
  else if (openai) activePrimary = `openai:${getOpenAiTextModel()}`;

  return {
    gemini_configured: gemini,
    gemini_model: getGeminiModel(),
    openai_configured: openai,
    openai_model: getOpenAiTextModel(),
    active_primary: activePrimary,
    live_ai_available: gemini || openai,
  };
}

function getProviderOrder(): Array<"gemini" | "openai"> {
  const pref = getEnv("AI_PRIMARY_PROVIDER", "auto").toLowerCase();
  const order: Array<"gemini" | "openai"> = [];
  if (pref === "openai") {
    if (isOpenAiConfigured()) order.push("openai");
    if (isGeminiConfigured()) order.push("gemini");
  } else {
    if (isGeminiConfigured()) order.push("gemini");
    if (isOpenAiConfigured()) order.push("openai");
  }
  return order;
}

function buildAiSafetyRefusal(): SafetyRefusalResponse {
  return {
    entry_type: "safety_refusal",
    reason_code: "unsafe_content",
    empathetic_message:
      "My Calorie is built for safe, supportive nutrition and fitness tracking and cannot process harmful or unsafe requests.",
    support_resources: [
      {
        label: "988 Suicide & Crisis Lifeline (US & Canada)",
        contact: "Call or text 988 (free, confidential, 24/7)",
      },
    ],
  };
}

function buildExtractedExerciseEntry(params: {
  exercise: NonNullable<ExtractedAiIntent["exercise"]>;
  sourcePrompt: string;
  profile: UserProfile;
  selectedDate?: string;
  providerModel: string;
}): ExerciseLogResponse {
  const { exercise, sourcePrompt, profile, selectedDate, providerModel } = params;
  const { record, metValue, matchMethod } = lookupMetActivity(exercise.activity, exercise.intensity);
  const durationMinutes = Math.max(1, Math.round(exercise.duration_minutes));
  const rawDistanceKm =
    exercise.distance_km && Number.isFinite(exercise.distance_km) && exercise.distance_km > 0
      ? Number(exercise.distance_km.toFixed(2))
      : null;
  const distanceKm = rawDistanceKm && rawDistanceKm > 0 ? rawDistanceKm : null;

  const caloriesBurned = computeMetCalories({
    metValue,
    weightKg: profile.weight_kg,
    durationMinutes,
  });

  const nowIso = new Date().toISOString();

  return {
    entry_id: `ent_ex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    entry_type: "exercise",
    execution_mode: "live_ai",
    source_prompt: sourcePrompt,
    activity_normalized: record.activity_normalized,
    duration_minutes: durationMinutes,
    distance_km: distanceKm,
    intensity: exercise.intensity ?? record.default_intensity,
    met_value: metValue,
    user_weight_kg_used: profile.weight_kg,
    calories_burned_kcal: caloriesBurned,
    ai_rationale: buildExerciseRationale({
      activity: record.activity_normalized,
      metValue,
      weightKg: profile.weight_kg,
      durationMinutes,
      distanceKm,
      caloriesBurned,
    }),
    confidence_score: matchMethod === "exact_grounded" ? 0.92 : 0.8,
    provenance: {
      source: "Compendium_Physical_Activities_MET",
      met_code: record.met_code,
      match_method: matchMethod,
    },
    metadata: {
      timestamp: nowIso,
      editable: true,
      last_edited_at: null,
      provider_model: providerModel,
      date: selectedDate,
    },
  };
}

function applyStructuredCorrection(params: {
  correction: NonNullable<ExtractedAiIntent["correction"]>;
  originalPrompt: string;
  correctionContext: { target_entry_id: string; current_entry: MealLogResponse | ExerciseLogResponse };
  profile: UserProfile;
}): CorrectionLogResponse | null {
  const { correction, originalPrompt, correctionContext, profile } = params;
  const entry = correctionContext.current_entry;
  const newQty = correction.new_quantity;
  if (!Number.isFinite(newQty) || newQty <= 0) return null;

  if (entry.entry_type === "meal") {
    const hintLower = correction.target_item_hint.toLowerCase();
    const hintTokens = hintLower.split(/[\s/(),-]+/).filter((t) => t.length >= 2);
    let targetIdx = entry.items.findIndex((item) => {
      const nameLower = item.item_name.toLowerCase();
      return nameLower.includes(hintLower) || hintTokens.some((tok) => nameLower.includes(tok));
    });
    if (targetIdx === -1) {
      if (entry.items.length === 1) targetIdx = 0;
      else return null;
    }

    const targetItem = entry.items[targetIdx];
    const requestedUnit = correction.unit ? normalizeUnit(correction.unit) : null;
    const currentUnit = normalizeUnit(targetItem.unit);

    let updatedItem = targetItem;
    if (requestedUnit && requestedUnit !== currentUnit) {
      const regrounded = groundMealItem(
        {
          item_name: targetItem.item_name,
          quantity: newQty,
          unit: requestedUnit,
        },
        targetIdx
      );
      updatedItem = { ...regrounded, item_id: targetItem.item_id };
    } else {
      updatedItem = scaleMealItemSafely(targetItem, newQty);
    }

    const updatedItems = entry.items.map((it, idx) => (idx === targetIdx ? updatedItem : it));
    const updatedMeal = recalculateMealCard(entry, updatedItems, profile);

    return {
      entry_type: "correction",
      execution_mode: "live_ai",
      source_prompt: originalPrompt,
      target_entry_id: entry.entry_id,
      patch_summary: `Updated ${targetItem.item_name} from ${targetItem.quantity} ${targetItem.unit} to ${updatedItem.quantity} ${updatedItem.unit}`,
      updated_entry: updatedMeal,
    };
  }

  const unitStr = (correction.unit ?? "minutes").toLowerCase().trim();
  const isDistanceUnit = /^(?:km|kilometers?|kilometres?|mi|miles?)$/.test(unitStr);
  let newDistanceKm = entry.distance_km;
  let newDuration = entry.duration_minutes;
  let patchSummary: string;

  if (isDistanceUnit) {
    newDistanceKm = unitStr.startsWith("mi") ? Number((newQty * 1.60934).toFixed(2)) : Number(newQty.toFixed(2));
    if (entry.distance_km && entry.distance_km > 0) {
      newDuration = Math.max(1, Math.round(entry.duration_minutes * (newDistanceKm / entry.distance_km)));
    } else {
      const speedKmh = lookupMetActivity(entry.activity_normalized).record.default_speed_kmh ?? 8.0;
      newDuration = Math.max(5, Math.round((newDistanceKm / speedKmh) * 60));
    }
    patchSummary = `Updated ${entry.activity_normalized} distance to ${newDistanceKm} km (${newDuration} min)`;
  } else {
    newDuration = unitStr.startsWith("h") ? Math.max(1, Math.round(newQty * 60)) : Math.max(1, Math.round(newQty));
    patchSummary = `Updated ${entry.activity_normalized} duration from ${entry.duration_minutes} min to ${newDuration} min`;
  }

  const newBurn = computeMetCalories({
    metValue: entry.met_value,
    weightKg: profile.weight_kg,
    durationMinutes: newDuration,
  });

  const updatedExercise: ExerciseLogResponse = {
    ...entry,
    duration_minutes: newDuration,
    distance_km: newDistanceKm,
    calories_burned_kcal: newBurn,
    ai_rationale: buildExerciseRationale({
      activity: entry.activity_normalized,
      metValue: entry.met_value,
      weightKg: profile.weight_kg,
      durationMinutes: newDuration,
      distanceKm: newDistanceKm,
      caloriesBurned: newBurn,
    }),
    metadata: {
      ...entry.metadata,
      last_edited_at: new Date().toISOString(),
    },
  };

  return {
    entry_type: "correction",
    execution_mode: "live_ai",
    source_prompt: originalPrompt,
    target_entry_id: entry.entry_id,
    patch_summary: patchSummary,
    updated_entry: updatedExercise,
  };
}

function formatLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function materializeExtractedIntent(params: {
  extracted: ExtractedAiIntent;
  originalPrompt: string;
  profile: UserProfile;
  selectedDate?: string;
  imageThumbnailRef?: string | null;
  providerModel: string;
  correctionContext?: { target_entry_id: string; current_entry: MealLogResponse | ExerciseLogResponse };
}): AnyLogResponse {
  const { extracted, originalPrompt, profile, selectedDate, imageThumbnailRef, providerModel, correctionContext } =
    params;

  if (extracted.intent === "weight") {
    if (!extracted.weight?.value) {
      throw new Error("LLM returned weight intent without weight value");
    }
    const isLbs = extracted.weight.unit === "lbs";
    const weightKg = isLbs ? lbsToKg(extracted.weight.value) : Number(extracted.weight.value.toFixed(1));
    if (!Number.isFinite(weightKg) || weightKg < 25 || weightKg > 350) {
      throw new UserInputError("Weight must be between 25 kg and 350 kg.");
    }
    const nowIso = new Date().toISOString();
    return {
      entry_id: `ent_wt_${Date.now().toString(36)}`,
      entry_type: "weight",
      execution_mode: "live_ai",
      source_prompt: originalPrompt,
      weight_kg: weightKg,
      display_unit: isLbs ? "lbs" : "kg",
      recorded_at: nowIso,
      delta_from_target_kg: Number((weightKg - profile.target_weight_kg).toFixed(1)),
      metadata: { timestamp: nowIso, editable: true },
    };
  }

  if (extracted.intent === "sleep") {
    if (!extracted.sleep) {
      throw new Error("LLM returned sleep intent without sleep details");
    }
    const { bedtime_hhmm, wake_time_hhmm, quality, note } = extracted.sleep;
    let durationHours = extracted.sleep.duration_hours;

    if (bedtime_hhmm && wake_time_hhmm) {
      const dur = calculateDurationFromBedWake(bedtime_hhmm, wake_time_hhmm);
      if (!dur.ok) {
        throw new UserInputError(dur.error);
      }
      durationHours = dur.hours;
    }

    if (durationHours === undefined || !Number.isFinite(durationHours) || durationHours < 0.25 || durationHours > 16) {
      throw new UserInputError("Sleep duration must be between 0.25 and 16 hours.");
    }

    const dateKey = selectedDate ?? formatLocalIsoDate(new Date());
    const nowIso = new Date().toISOString();
    const entryId = `ent_slp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

    return {
      entry_id: entryId,
      entry_type: "sleep",
      execution_mode: "live_ai",
      source_prompt: originalPrompt,
      sleep_entry: {
        entry_id: entryId,
        date: dateKey,
        duration_hours: Number(durationHours.toFixed(2)),
        bedtime_hhmm: bedtime_hhmm ?? null,
        wake_time_hhmm: wake_time_hhmm ?? null,
        ...(quality !== undefined ? { quality } : {}),
        ...(note ? { note } : {}),
        source: "text",
        logged_at: nowIso,
        last_edited_at: null,
      },
      metadata: {
        timestamp: nowIso,
        editable: true,
        last_edited_at: null,
        provider_model: providerModel,
        date: dateKey,
      },
    };
  }

  if (extracted.intent === "correction" && correctionContext) {
    const corrected = detectCorrectionIntent(originalPrompt, correctionContext, profile, "live_ai");
    if (corrected) return corrected;
    if (extracted.correction) {
      const structuredCorrected = applyStructuredCorrection({
        correction: extracted.correction,
        originalPrompt,
        correctionContext,
        profile,
      });
      if (structuredCorrected) return structuredCorrected;
    }
    throw new Error("LLM returned correction intent that could not be applied");
  }

  if (extracted.intent === "mixed") {
    if (!extracted.exercise?.activity || !extracted.meal_items?.length) {
      throw new Error("LLM returned mixed intent missing exercise or meal_items");
    }
    const exEntry = buildExtractedExerciseEntry({
      exercise: extracted.exercise,
      sourcePrompt: originalPrompt,
      profile,
      selectedDate,
      providerModel,
    });
    const mealEntry = buildMealLogFromCandidates({
      prompt: originalPrompt,
      candidates: extracted.meal_items,
      profile,
      executionMode: "live_ai",
      selectedDate,
      imageThumbnailRef,
      providerModel,
      inferredMealSlot: extracted.inferred_meal_slot,
      digestionBoost: extracted.digestion_boost
        ? { ...extracted.digestion_boost, source: "ai" }
        : undefined,
    });
    return {
      entry_type: "mixed",
      execution_mode: "live_ai",
      entries: [exEntry, mealEntry],
    };
  }

  if (extracted.intent === "exercise") {
    if (!extracted.exercise?.activity) {
      throw new Error("LLM returned exercise intent without activity");
    }
    return buildExtractedExerciseEntry({
      exercise: extracted.exercise,
      sourcePrompt: originalPrompt,
      profile,
      selectedDate,
      providerModel,
    });
  }

  if (!extracted.meal_items || extracted.meal_items.length === 0) {
    throw new Error("LLM returned meal intent with empty meal_items");
  }

  return buildMealLogFromCandidates({
    prompt: originalPrompt,
    candidates: extracted.meal_items,
    profile,
    executionMode: "live_ai",
    selectedDate,
    imageThumbnailRef,
    providerModel,
    inferredMealSlot: extracted.inferred_meal_slot,
    digestionBoost: extracted.digestion_boost
      ? { ...extracted.digestion_boost, source: "ai" }
      : undefined,
  });
}

function cloneWithFreshIdsAndDate(result: AnyLogResponse, selectedDate?: string): AnyLogResponse {
  const nowIso = new Date().toISOString();
  const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;

  if (result.entry_type === "meal") {
    return {
      ...result,
      entry_id: `ent_meal_${suffix}`,
      items: result.items.map((it) => ({ ...it, micronutrients: { ...it.micronutrients }, provenance: { ...it.provenance } })),
      meal_totals: { ...result.meal_totals },
      daily_goal_percentages: { ...result.daily_goal_percentages },
      ...(result.digestion_boost
        ? {
            digestion_boost: {
              ...result.digestion_boost,
              tips: result.digestion_boost.tips.map((t) => ({ ...t })),
            },
          }
        : {}),
      review_guidance: { ...result.review_guidance },
      safety_flags: { ...result.safety_flags },
      metadata: {
        ...result.metadata,
        timestamp: nowIso,
        date: selectedDate ?? result.metadata.date,
      },
    };
  }
  if (result.entry_type === "exercise") {
    return {
      ...result,
      entry_id: `ent_ex_${suffix}`,
      provenance: { ...result.provenance },
      metadata: {
        ...result.metadata,
        timestamp: nowIso,
        date: selectedDate ?? result.metadata.date,
      },
    };
  }
  if (result.entry_type === "mixed") {
    return {
      ...result,
      entries: result.entries.map((entry, idx) => {
        const cloned = cloneWithFreshIdsAndDate(entry, selectedDate) as MealLogResponse | ExerciseLogResponse;
        return { ...cloned, entry_id: `${cloned.entry_id}_${idx}` };
      }),
    };
  }
  if (result.entry_type === "weight") {
    return {
      ...result,
      entry_id: `ent_wt_${suffix}`,
      recorded_at: nowIso,
      metadata: { ...result.metadata, timestamp: nowIso },
    };
  }
  if (result.entry_type === "sleep") {
    const entryId = `ent_slp_${suffix}`;
    const nextDate = selectedDate ?? result.sleep_entry.date;
    return {
      ...result,
      entry_id: entryId,
      sleep_entry: {
        ...result.sleep_entry,
        entry_id: entryId,
        date: nextDate,
        logged_at: nowIso,
      },
      metadata: {
        ...result.metadata,
        timestamp: nowIso,
        date: nextDate,
      },
    };
  }
  return result;
}

/**
 * Primary text/transcript logging gateway:
 * Safety gate -> Prompt-injection containment -> Semantic cache ->
 * Gemini 2.5 Flash (primary) -> OpenAI gpt-4o-mini (secondary) ->
 * Grounded Deterministic IFCT/USDA/MET Parser (replay/fallback).
 */
function normalizeLocale(raw: string | undefined, fallback = "en-IN"): string {
  const cleaned = typeof raw === "string" ? raw.trim() : "";
  if (/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,2}$/.test(cleaned) && cleaned.length <= 16) {
    return cleaned;
  }
  return fallback;
}

export async function orchestrateTextLog(params: {
  rawPrompt: string;
  locale: string;
  profile: UserProfile;
  selectedDate?: string;
  correctionContext?: { target_entry_id: string; current_entry: MealLogResponse | ExerciseLogResponse };
  forceReplay?: boolean;
}): Promise<{ result: AnyLogResponse; cacheHit: boolean; providerUsed: string }> {
  // 1. Eating-disorder / self-harm / insulin-dosing safety gate
  const safetyRefusal = checkSafetyRefusal(params.rawPrompt);
  if (safetyRefusal) {
    return { result: safetyRefusal, cacheHit: false, providerUsed: "safety_guardrail" };
  }

  // 2. Prompt-injection containment: sanitize and force deterministic parser so untrusted instructions never hit LLM
  const sanitized = sanitizeUserPrompt(params.rawPrompt);
  const injectionSuspected = detectPromptInjection(params.rawPrompt);

  if (!sanitized) {
    throw new UserInputError("Please describe a meal, exercise, or weigh-in.");
  }

  const safeLocale = normalizeLocale(params.locale, "en-US");

  // 3. Semantic cache check (skip for corrections or suspected injection)
  const cacheKey = makeCacheKey([
    "text",
    sanitized,
    safeLocale,
    String(params.profile.weight_kg),
    String(params.profile.target_weight_kg),
    params.profile.weight_unit,
    String(params.profile.daily_calorie_target),
    String(params.profile.macro_targets_g.carbs),
    String(params.profile.macro_targets_g.protein),
    String(params.profile.macro_targets_g.fat),
    injectionSuspected ? "guarded" : "clean",
    params.forceReplay ? "replay" : "live",
  ]);
  if (!params.correctionContext && !injectionSuspected) {
    const cached = getCachedResult<AnyLogResponse>(cacheKey);
    if (cached) {
      return {
        result: cloneWithFreshIdsAndDate(cached, params.selectedDate),
        cacheHit: true,
        providerUsed: "semantic_cache",
      };
    }
  }

  // 4. Live AI Tiered Routing (Gemini 2.5 Flash primary -> OpenAI gpt-4o-mini secondary)
  let safetyOutcome: { result: AnyLogResponse; providerUsed: string } | null = null;
  let nonFoodRejected = false;

  if (!params.forceReplay && !injectionSuspected) {
    const providers = getProviderOrder();
    for (const provider of providers) {
      if (isCircuitOpen(provider)) continue;

      try {
        const rawExtracted =
          provider === "gemini"
            ? await callGeminiTextParse(sanitized, safeLocale)
            : await callOpenAiTextParse(sanitized, safeLocale);

        const extracted = parseExtractedAiIntent(rawExtracted);

        if (extracted.is_safe_content === false) {
          recordProviderSuccess(provider);
          safetyOutcome = { result: buildAiSafetyRefusal(), providerUsed: "safety_guardrail" };
          break;
        }

        if (extracted.intent === "meal" && extracted.is_edible_food_or_drink === false) {
          recordProviderSuccess(provider);
          nonFoodRejected = true;
          break;
        }

        const providerModel = provider === "gemini" ? `gemini:${getGeminiModel()}` : `openai:${getOpenAiTextModel()}`;
        const result = materializeExtractedIntent({
          extracted,
          originalPrompt: sanitized,
          profile: params.profile,
          selectedDate: params.selectedDate,
          providerModel,
          correctionContext: params.correctionContext,
        });

        recordProviderSuccess(provider);

        if (!params.correctionContext) {
          setCachedResult(cacheKey, result);
        }
        return { result, cacheHit: false, providerUsed: providerModel };
      } catch (err) {
        if (err instanceof UserInputError) {
          throw err;
        }
        recordProviderFailure(provider);
      }
    }
  }

  if (safetyOutcome) {
    return { result: safetyOutcome.result, cacheHit: false, providerUsed: safetyOutcome.providerUsed };
  }

  if (nonFoodRejected) {
    throw new UserInputError("Please describe an edible food, drink, exercise, or weigh-in.");
  }

  // 5. Grounded Deterministic NL + Indian IFCT / USDA / MET Engine
  let fallback: AnyLogResponse;
  try {
    fallback = parseNaturalLanguageDeterministic({
      prompt: sanitized,
      profile: params.profile,
      executionMode: "deterministic_replay",
      selectedDate: params.selectedDate,
      correctionContext: params.correctionContext,
      providerModel: injectionSuspected ? "guardrail-deterministic" : "deterministic-ifct-usda",
    });
  } catch (err) {
    if (err instanceof Error && /(Sleep|Weight|bedtime)/i.test(err.message)) {
      throw new UserInputError(err.message);
    }
    throw err;
  }

  // Prevent transient live-AI outage fallbacks or prompt-injection results from poisoning the semantic cache
  const liveAvailable = getConfiguredAiSummary().live_ai_available;
  const shouldCacheFallback = Boolean(!injectionSuspected && (params.forceReplay || !liveAvailable));
  if (!params.correctionContext && shouldCacheFallback) {
    setCachedResult(cacheKey, fallback);
  }

  return {
    result: fallback,
    cacheHit: false,
    providerUsed: injectionSuspected ? "guardrail-deterministic" : "deterministic-ifct-usda",
  };
}

/**
 * Photo-plus-caption vision gateway (F-02):
 * Accepts sanitized/EXIF-stripped image OR curated samplePhotoId ->
 * Non-food/NSFW/Prompt-injection gate -> Vision extraction -> USDA/IFCT deterministic grounding.
 */
export async function orchestratePhotoLog(params: {
  cleanedBase64?: string;
  mimeType?: string;
  caption?: string;
  samplePhotoId?: string;
  locale: string;
  profile: UserProfile;
  selectedDate?: string;
  forceReplay?: boolean;
}): Promise<
  | { ok: true; result: MealLogResponse; providerUsed: string }
  | { ok: false; status: number; error: string }
> {
  const safeCaption = params.caption ? sanitizeUserPrompt(params.caption) : "";
  const safeLocale = normalizeLocale(params.locale, "en-IN");
  const injectionSuspected = params.caption
    ? detectPromptInjection(params.caption) || detectPromptInjection(safeCaption)
    : false;

  if (safeCaption) {
    const safetyRefusal = checkSafetyRefusal(params.caption || safeCaption);
    if (safetyRefusal) {
      return { ok: false, status: 422, error: safetyRefusal.empathetic_message };
    }
  }

  // Sample Indian/global photo scenario (works 100% deterministically or augmented with user caption)
  if (params.samplePhotoId) {
    const scenario = SAMPLE_PHOTO_SCENARIOS.find((s) => s.id === params.samplePhotoId);
    if (!scenario) {
      return {
        ok: false,
        status: 400,
        error: "Unknown sample meal photo selected. Please choose one of the listed sample meals or upload a photo.",
      };
    }
    const candidates =
      safeCaption && safeCaption.toLowerCase() !== scenario.defaultCaption.toLowerCase()
        ? extractMealCandidates(safeCaption)
        : scenario.candidates;
    const meal = buildMealLogFromCandidates({
      prompt: safeCaption || scenario.title,
      candidates,
      profile: params.profile,
      executionMode: "deterministic_replay",
      selectedDate: params.selectedDate,
      imageThumbnailRef: `sample:${scenario.id}`,
      providerModel: "curated-vision-ifct",
    });
    meal.review_guidance.caveat = scenario.caveat;
    return { ok: true, result: meal, providerUsed: "curated-vision-ifct" };
  }

  // Non-food keyword safety check on caption (excluding food terms like "hot dog", "corn dog")
  if (safeCaption) {
    const captionWithoutDogFoods = safeCaption.replace(/\b(?:hot|corn|chili)\s+dogs?\b/gi, "");
    if (/\b(laptop|keyboard|cat|dog|car|document|selfie|receipt|shoe)\b/i.test(captionWithoutDogFoods)) {
      return {
        ok: false,
        status: 422,
        error: "Please upload a clear photo of a meal or beverage.",
      };
    }
  }

  let sawEmptyVisionItems = false;

  if (params.cleanedBase64 && params.mimeType && !params.forceReplay && !injectionSuspected) {
    const providers = getProviderOrder();
    for (const provider of providers) {
      if (isCircuitOpen(provider)) continue;

      try {
        const rawExtracted =
          provider === "gemini"
            ? await callGeminiPhotoParse({
                cleanedBase64: params.cleanedBase64,
                mimeType: params.mimeType,
                caption: safeCaption || undefined,
                locale: safeLocale,
              })
            : await callOpenAiPhotoParse({
                cleanedBase64: params.cleanedBase64,
                mimeType: params.mimeType,
                caption: safeCaption || undefined,
                locale: safeLocale,
              });

        const extracted = parseExtractedAiIntent(rawExtracted);

        if (extracted.is_edible_food_or_drink === false || extracted.is_safe_content === false) {
          recordProviderSuccess(provider);
          return {
            ok: false,
            status: 422,
            error: "Please upload a clear photo of a meal or beverage.",
          };
        }

        if (!extracted.meal_items || extracted.meal_items.length === 0) {
          sawEmptyVisionItems = true;
          throw new EmptyVisionItemsError();
        }

        const providerModel =
          provider === "gemini" ? `gemini-vision:${getGeminiModel()}` : `openai-vision:${getOpenAiVisionModel()}`;

        const meal = buildMealLogFromCandidates({
          prompt: safeCaption || extracted.vision_caption_summary || "Photo-logged meal",
          candidates: extracted.meal_items,
          profile: params.profile,
          executionMode: "live_ai",
          selectedDate: params.selectedDate,
          imageThumbnailRef: "local_blob",
          providerModel,
          inferredMealSlot: extracted.inferred_meal_slot,
          digestionBoost: extracted.digestion_boost
            ? { ...extracted.digestion_boost, source: "ai" }
            : undefined,
        });

        recordProviderSuccess(provider);
        return { ok: true, result: meal, providerUsed: providerModel };
      } catch (err) {
        if (!(err instanceof EmptyVisionItemsError)) {
          recordProviderFailure(provider);
        }
      }
    }
  }

  if (sawEmptyVisionItems) {
    return {
      ok: false,
      status: 422,
      error: "Could not identify food items in this photo. Please add a brief caption or try another photo.",
    };
  }

  // Deterministic fallback when no live vision API key is set or prompt injection was contained:
  // If user provided a caption, parse the caption accurately; otherwise provide Indian thali preview with clear review flag.
  const fallbackCandidates = safeCaption
    ? extractMealCandidates(safeCaption)
    : SAMPLE_PHOTO_SCENARIOS[0].candidates;

  const meal = buildMealLogFromCandidates({
    prompt: safeCaption || "Uploaded Meal Photo (Add caption or configure GEMINI_API_KEY for live vision)",
    candidates: fallbackCandidates,
    profile: params.profile,
    executionMode: "deterministic_replay",
    selectedDate: params.selectedDate,
    imageThumbnailRef: "local_blob",
    providerModel: injectionSuspected ? "guardrail-deterministic" : "deterministic-vision-fallback",
  });
  meal.review_guidance = {
    needs_user_review: true,
    caveat: safeCaption
      ? "Grounded from your photo caption via IFCT/USDA database. Configure GEMINI_API_KEY or OPENAI_API_KEY for live image pixel vision."
      : "Demo Replay Vision estimate shown (no GEMINI_API_KEY configured). Add a caption or tap Edit to adjust exact portions.",
  };

  return {
    ok: true,
    result: meal,
    providerUsed: injectionSuspected ? "guardrail-deterministic" : "deterministic-vision-fallback",
  };
}

/**
 * Voice transcription gateway (F-03):
 * Gemini native audio -> OpenAI Whisper -> Client fallback transcript (only when explicitly supplied).
 * Never silently fabricates a meal transcript for real audio uploads when live STT is unavailable or fails.
 */
export async function orchestrateVoiceTranscribe(params: {
  audioBuffer?: Buffer;
  mimeType?: string;
  filename?: string;
  locale: string;
  fallbackTranscript?: string;
  forceReplay?: boolean;
}): Promise<{ transcript: string; detected_language: string; confidence: number; providerUsed: string }> {
  const cleanFallback = params.fallbackTranscript ? sanitizeUserPrompt(params.fallbackTranscript) : "";
  const safeLocale = normalizeLocale(params.locale, "en-IN");

  if (params.audioBuffer && params.mimeType) {
    // Respect quota exhaustion / explicit replay mode: never invoke paid STT APIs
    if (params.forceReplay) {
      if (cleanFallback) {
        return {
          transcript: cleanFallback,
          detected_language: params.locale.slice(0, 2) || "en",
          confidence: 0.91,
          providerUsed: "deterministic-voice-replay",
        };
      }
      throw new VoiceTranscriptionError(
        429,
        "Live voice AI quota reached. Tap a sample clip or enter a brief transcript note below."
      );
    }

    const providers = getProviderOrder();
    let sawEmptyTranscript = false;

    for (const provider of providers) {
      if (isCircuitOpen(provider)) continue;
      try {
        if (provider === "gemini") {
          const res = await callGeminiVoiceTranscribe({
            audioBase64: params.audioBuffer.toString("base64"),
            mimeType: params.mimeType,
            locale: safeLocale,
          });
          const transcript = sanitizeUserPrompt(res.transcript);
          if (!transcript) {
            sawEmptyTranscript = true;
            continue;
          }
          recordProviderSuccess("gemini");
          return {
            transcript,
            detected_language: res.detected_language || "en",
            confidence: 0.94,
            providerUsed: `gemini-stt:${getGeminiModel()}`,
          };
        } else {
          const res = await callOpenAiVoiceTranscribe({
            audioBuffer: params.audioBuffer,
            mimeType: params.mimeType,
            filename: params.filename || "voice.webm",
          });
          const transcript = sanitizeUserPrompt(res.transcript);
          if (!transcript) {
            sawEmptyTranscript = true;
            continue;
          }
          recordProviderSuccess("openai");
          return {
            transcript,
            detected_language: res.detected_language || "en",
            confidence: 0.94,
            providerUsed: "openai:whisper-1",
          };
        }
      } catch (err) {
        if (err instanceof UserInputError) {
          throw err;
        }
        recordProviderFailure(provider);
      }
    }

    if (cleanFallback) {
      return {
        transcript: cleanFallback,
        detected_language: params.locale.slice(0, 2) || "en",
        confidence: 0.91,
        providerUsed: "deterministic-voice-replay",
      };
    }

    if (sawEmptyTranscript) {
      throw new VoiceTranscriptionError(
        422,
        "Could not transcribe speech from this audio. Please speak clearly or type your meal."
      );
    }

    throw new VoiceTranscriptionError(
      503,
      "Live voice transcription is unavailable or failed. Please try a sample clip or type your transcript."
    );
  }

  if (cleanFallback) {
    return {
      transcript: cleanFallback,
      detected_language: params.locale.slice(0, 2) || "en",
      confidence: 0.91,
      providerUsed: "deterministic-voice-replay",
    };
  }

  throw new VoiceTranscriptionError(422, "Provide an audio recording, sample clip, or transcript.");
}
