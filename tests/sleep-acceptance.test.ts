import type { APIContext } from "astro";
import fs from "fs";
import path from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  calculateDurationFromBedWake,
  computeDigestionAlignedSleep,
  computeMealSleepBufferHours,
  computeRecommendedSleepDuration,
  evaluateSleepComparison,
} from "@/lib/nutrition/sleep";
import { resetQuotaStoreForTests } from "@/lib/security/rate-limit";
import { createSeedDiaryState, readUserDiary } from "@/lib/storage";
import { POST as loginPost } from "@/pages/api/v1/auth/login";
import { GET as diaryGet, PUT as diaryPut } from "@/pages/api/v1/diary";
import { POST as insightsPost } from "@/pages/api/v1/insights";
import { POST as textLogPost } from "@/pages/api/v1/log/text";
import { POST as voiceLogPost } from "@/pages/api/v1/log/voice";
import {
  DiaryStateSchema,
  NutritionInsightsResponseSchema,
  SleepEntrySchema,
  SleepLogResponseSchema,
  UserProfileSchema,
  VoiceLogResponseSchema,
  type DiaryState,
  type ExerciseLogResponse,
  type MealLogResponse,
  type SleepEntry,
  type UserProfile,
} from "@/types/nutrition";

const mockDiaryState = vi.hoisted(() => ({
  value: null as unknown as Record<string, unknown>,
}));

vi.mock("@/context/DiaryContext", () => ({
  useDiary: () => mockDiaryState.value,
}));

import { CalendarCard } from "@/components/studio/CalendarCard";
import { HeroRingsCard } from "@/components/studio/HeroRingsCard";
import { HydrationCard } from "@/components/studio/HydrationCard";
import { MealTimeline } from "@/components/studio/MealTimeline";
import { SleepCard } from "@/components/studio/SleepCard";
import { SmartLogComposer } from "@/components/studio/SmartLogComposer";
import { TogetherCard } from "@/components/studio/TogetherCard";
import { WeightTrendCard } from "@/components/studio/WeightTrendCard";
import { GoalModal } from "@/components/studio/modals/GoalModal";
import { InsightsDrawer } from "@/components/studio/modals/InsightsDrawer";

const DATA_DIR = path.join(process.cwd(), ".journable-data");
const ACC_USER1 = "acc_sleep_user_1";
const ACC_USER2 = "acc_sleep_user_2";
const TEST_DATE = "2026-12-17";

function ctx(request: Request, clientAddress?: string): APIContext {
  return { request, clientAddress } as unknown as APIContext;
}

function jsonReq(
  url: string,
  body: unknown,
  options: { method?: string; cookie?: string; headers?: Record<string, string> } = {}
): Request {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers ?? {}),
  };
  if (options.cookie) headers.Cookie = options.cookie;
  return new Request(url, {
    method: options.method ?? "POST",
    headers,
    body: JSON.stringify(body),
  });
}

async function loginAs(username: "v" | "k", pin: string): Promise<string> {
  const res = await loginPost(
    ctx(jsonReq("http://localhost:3000/api/v1/auth/login", { username, pin }), "127.0.0.42")
  );
  expect(res.status).toBe(200);
  return (res.headers.get("set-cookie") ?? "").split(";")[0];
}

function localTs(hour: number, minute: number, dateStr = TEST_DATE): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0).toISOString();
}

function makeMeal(opts: {
  id?: string;
  hour: number;
  minute: number;
  kcal: number;
  fat_g: number;
  protein_g: number;
  carbs_g: number;
  fiber_g: number;
}): MealLogResponse {
  return {
    entry_id: opts.id ?? `m_${opts.hour}_${opts.minute}`,
    entry_type: "meal",
    execution_mode: "deterministic_replay",
    source_prompt: "Acceptance test meal",
    image_thumbnail_ref: null,
    inferred_meal_slot: opts.hour >= 19 ? "dinner" : opts.hour >= 12 ? "lunch" : "breakfast",
    items: [
      {
        item_id: `${opts.id ?? "m"}_item`,
        item_name: "Test Thali",
        quantity: 1,
        unit: "serving",
        portion_description: "1 serving (300 g)",
        grams_estimated: 300,
        calories_kcal: opts.kcal,
        carbs_g: opts.carbs_g,
        protein_g: opts.protein_g,
        fat_g: opts.fat_g,
        micronutrients: {
          fiber_g: opts.fiber_g,
          sugar_g: 5,
          net_carbs_g: Math.max(0, opts.carbs_g - opts.fiber_g),
          sodium_mg: 420,
          vitamins_summary: ["Iron"],
        },
        confidence_score: 0.93,
        ambiguity_flag: false,
        ambiguity_note: "",
        provenance: {
          source: "Curated_International_Index",
          fdc_id: "IFCT-001",
          match_method: "exact_grounded",
        },
      },
    ],
    meal_totals: {
      calories_kcal: opts.kcal,
      carbs_g: opts.carbs_g,
      protein_g: opts.protein_g,
      fat_g: opts.fat_g,
      fiber_g: opts.fiber_g,
      sugar_g: 5,
      net_carbs_g: Math.max(0, opts.carbs_g - opts.fiber_g),
      sodium_mg: 420,
    },
    daily_goal_percentages: { calories_pct: 30, carbs_pct: 30, protein_pct: 30, fat_pct: 30 },
    review_guidance: { needs_user_review: false, caveat: "" },
    safety_flags: { medical_disclaimer_shown: true, non_food_rejected: false },
    metadata: {
      timestamp: localTs(opts.hour, opts.minute),
      editable: true,
      last_edited_at: null,
      date: TEST_DATE,
    },
  };
}

function makeExercise(opts: {
  id?: string;
  kcal: number;
  duration_minutes: number;
  intensity: ExerciseLogResponse["intensity"];
}): ExerciseLogResponse {
  return {
    entry_id: opts.id ?? "ex_acc",
    entry_type: "exercise",
    execution_mode: "deterministic_replay",
    source_prompt: "Acceptance test workout",
    activity_normalized: "Running",
    duration_minutes: opts.duration_minutes,
    distance_km: null,
    intensity: opts.intensity,
    met_value: 8.0,
    user_weight_kg_used: 74,
    calories_burned_kcal: opts.kcal,
    ai_rationale: "MET estimate",
    confidence_score: 0.91,
    provenance: {
      source: "Compendium_Physical_Activities_MET",
      met_code: "12020",
      match_method: "exact_grounded",
    },
    metadata: {
      timestamp: localTs(17, 30),
      editable: true,
      last_edited_at: null,
      date: TEST_DATE,
    },
  };
}

function makeSleepEntry(overrides: Partial<SleepEntry> = {}): SleepEntry {
  return SleepEntrySchema.parse({
    entry_id: "slp_acc",
    date: TEST_DATE,
    duration_hours: 7.75,
    source: "manual",
    logged_at: "2026-12-18T07:05:00.000Z",
    last_edited_at: null,
    ...overrides,
  });
}

function buildContextMock({
  profileOverrides = {},
  meals = [],
  exercises = [],
  sleepEntry = null,
  goalModalOpen = false,
  companionOpen = false,
  companionTab = "report" as const,
}: {
  profileOverrides?: Partial<UserProfile>;
  meals?: MealLogResponse[];
  exercises?: ExerciseLogResponse[];
  sleepEntry?: SleepEntry | null;
  goalModalOpen?: boolean;
  companionOpen?: boolean;
  companionTab?: "insights" | "micronutrients" | "report" | "reminders";
} = {}) {
  const profile = UserProfileSchema.parse({
    age: 30,
    target_wake_time: "07:00",
    goal_type: "maintain",
    goal_pace_kg_per_week: 0,
    ...profileOverrides,
  });

  const diary: DiaryState = {
    profile,
    meals_by_date: { [TEST_DATE]: meals },
    exercises_by_date: { [TEST_DATE]: exercises },
    water_ml_by_date: { [TEST_DATE]: 1800 },
    sleep_by_date: sleepEntry ? { [TEST_DATE]: sleepEntry } : {},
    weights: [{ id: "wt_acc", weight_kg: 74, recorded_at: TEST_DATE }],
    favorites: [],
    reminders: [{ id: "rem_acc", label: "Dinner Cutoff", time: "20:00", enabled: true }],
    updated_at: "2026-12-18T07:10:00.000Z",
  };

  const foodKcal = meals.reduce((s, m) => s + m.meal_totals.calories_kcal, 0);
  const exerciseKcal = exercises.reduce((s, e) => s + e.calories_burned_kcal, 0);

  return {
    diary,
    loading: false,
    submitting: false,
    selectedDate: TEST_DATE,
    setSelectedDate: vi.fn(),
    currentUser: null,
    members: [],
    loginModalOpen: false,
    setLoginModalOpen: vi.fn(),
    login: vi.fn(async () => ({ ok: true })),
    logout: vi.fn(async () => {}),
    aiStatus: null,
    quota: { used: 0, limit: 10, remaining: 10, exhausted: false },
    replayOnlyMode: false,
    setReplayOnlyMode: vi.fn(),
    quotaModalOpen: false,
    setQuotaModalOpen: vi.fn(),
    lastExecutionMode: "deterministic_replay" as const,
    lastProviderUsed: "ifct-usda-grounded",
    lastLogEvent: null,
    lastSafetyRefusal: null,
    clearSafetyRefusal: vi.fn(),
    statusBanner: null,
    clearStatusBanner: vi.fn(),
    referralCode: null,
    photoModalOpen: false,
    setPhotoModalOpen: vi.fn(),
    voiceModalOpen: false,
    setVoiceModalOpen: vi.fn(),
    goalModalOpen,
    setGoalModalOpen: vi.fn(),
    companionOpen,
    companionTab,
    openCompanion: vi.fn(),
    closeCompanion: vi.fn(),
    logText: vi.fn(async () => null),
    logPhoto: vi.fn(async () => ({ ok: true })),
    logVoice: vi.fn(async () => ({ ok: true })),
    editMealItemQuantity: vi.fn(() => ({ ok: true })),
    swapMealItem: vi.fn(async () => ({ ok: true })),
    removeMealItem: vi.fn(),
    deleteMeal: vi.fn(),
    duplicateMeal: vi.fn(),
    saveMealToFavorites: vi.fn(),
    logFavoriteInstant: vi.fn(),
    deleteExercise: vi.fn(),
    editExerciseDuration: vi.fn(),
    logSleep: vi.fn(),
    deleteSleep: vi.fn(),
    addWater: vi.fn(),
    addWeight: vi.fn(),
    updateProfile: vi.fn(),
    toggleReminder: vi.fn(),
    resetDemoData: vi.fn(async () => {}),
    clearAllSessionData: vi.fn(),
    todayTotals: {
      foodKcal,
      exerciseKcal,
      netKcal: Math.max(0, foodKcal - exerciseKcal),
      remainingKcal: 2000 - foodKcal + exerciseKcal,
      carbsG: 120,
      proteinG: 50,
      fatG: 30,
      fiberG: 16,
      sugarG: 8,
      netCarbsG: 104,
      sodiumMg: 800,
      waterMl: 1800,
    },
    allMealsLast7Days: meals,
  };
}

function assertStrict12hClockStringsOnly(textOrHtml: string, contextLabel: string) {
  expect(textOrHtml, `${contextLabel} must never render <input type="time">`).not.toMatch(
    /<input[^>]*type\s*=\s*["']time["']/i
  );
  const plainText = textOrHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  const matches = [...plainText.matchAll(/\b(\d{1,2}):(\d{2})(?:\s*(AM|PM))?\b/gi)];
  for (const m of matches) {
    const hour = Number(m[1]);
    const meridiem = m[3];
    expect(meridiem, `Expected 12h AM/PM meridiem for "${m[0]}" in ${contextLabel}`).toBeTruthy();
    expect(hour, `Hour out of 1..12 range for "${m[0]}" in ${contextLabel}`).toBeGreaterThanOrEqual(1);
    expect(hour, `Hour out of 1..12 range for "${m[0]}" in ${contextLabel}`).toBeLessThanOrEqual(12);
  }
}

function cleanupIsolatedDataFiles() {
  if (!fs.existsSync(DATA_DIR)) return;
  for (const name of fs.readdirSync(DATA_DIR)) {
    if (name.startsWith(`diary_${ACC_USER1}`) || name.startsWith(`diary_${ACC_USER2}`)) {
      fs.rmSync(path.join(DATA_DIR, name), { force: true });
    }
  }
}

describe("Sleep Tracker End-to-End Black-Box Acceptance Suite", () => {
  beforeAll(() => {
    cleanupIsolatedDataFiles();
  });

  beforeEach(() => {
    resetQuotaStoreForTests();
    vi.stubEnv("USER1_ID", ACC_USER1);
    vi.stubEnv("USER2_ID", ACC_USER2);
    mockDiaryState.value = buildContextMock();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  afterAll(() => {
    cleanupIsolatedDataFiles();
  });

  describe("AC1: Sleep logging, persistence across reloads/API reads, and invalid input rejection", () => {
    it("persists manual, NL text, and voice sleep logs via PUT/GET /api/v1/diary and reloads cleanly", async () => {
      const cookie = await loginAs("v", "1234");
      const targetDate = "2026-12-14";

      // 1. Log via natural-language text endpoint
      const textRes = await textLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/text", {
            text_prompt: "slept 7.5 hours quality 4",
            selected_date: targetDate,
            session_quota_token: "acc_text_1",
          }),
          "198.51.100.201"
        )
      );
      expect(textRes.status).toBe(200);
      const textParsed = SleepLogResponseSchema.parse((await textRes.json()).result);
      expect(textParsed.sleep_entry.duration_hours).toBe(7.5);
      expect(textParsed.sleep_entry.quality).toBe(4);
      expect(textParsed.sleep_entry.date).toBe(targetDate);

      // 2. Log via voice transcript endpoint (cross-midnight 12h span)
      const voiceDate = "2026-12-15";
      const voiceRes = await voiceLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/voice", {
            transcript_hint: "slept from 11:15 pm to 7 am",
            selected_date: voiceDate,
            duration_sec: 3.2,
          }),
          "198.51.100.202"
        )
      );
      expect(voiceRes.status).toBe(200);
      const voiceParsed = VoiceLogResponseSchema.parse(await voiceRes.json());
      expect(voiceParsed.routed_intent).toBe("sleep");
      expect(voiceParsed.log_result.entry_type).toBe("sleep");
      if (voiceParsed.log_result.entry_type !== "sleep") {
        throw new Error("Expected sleep log_result from voice endpoint");
      }
      expect(voiceParsed.log_result.sleep_entry.duration_hours).toBe(7.75);
      expect(voiceParsed.log_result.sleep_entry.bedtime_hhmm).toBe("23:15");
      expect(voiceParsed.log_result.sleep_entry.wake_time_hhmm).toBe("07:00");

      // 3. Persist both entries into diary via PUT /api/v1/diary
      const diary = createSeedDiaryState(ACC_USER1);
      diary.profile.target_wake_time = "06:45";
      diary.sleep_by_date = {
        ...(diary.sleep_by_date ?? {}),
        [targetDate]: textParsed.sleep_entry,
        [voiceDate]: voiceParsed.log_result.sleep_entry,
      };

      const putRes = await diaryPut(
        ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary }, { method: "PUT", cookie }))
      );
      expect(putRes.status).toBe(200);

      // 4. Reload via GET /api/v1/diary and verify persistence across reads
      const getRes = await diaryGet(
        ctx(new Request("http://localhost:3000/api/v1/diary", { headers: { Cookie: cookie } }))
      );
      expect(getRes.status).toBe(200);
      const reloaded = DiaryStateSchema.parse((await getRes.json()).diary);
      expect(reloaded.profile.target_wake_time).toBe("06:45");
      expect(reloaded.sleep_by_date[targetDate]?.duration_hours).toBe(7.5);
      expect(reloaded.sleep_by_date[voiceDate]?.bedtime_hhmm).toBe("23:15");
      expect(reloaded.sleep_by_date[voiceDate]?.wake_time_hhmm).toBe("07:00");

      // 5. Cold disk reload via readUserDiary
      const diskReloaded = readUserDiary(ACC_USER1);
      expect(diskReloaded.sleep_by_date?.[targetDate]?.entry_id).toBe(textParsed.sleep_entry.entry_id);
      expect(diskReloaded.sleep_by_date?.[voiceDate]?.duration_hours).toBe(7.75);

      // 6. Delete sleep entry and verify deletion persists
      delete reloaded.sleep_by_date[targetDate];
      const deletePut = await diaryPut(
        ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary: reloaded }, { method: "PUT", cookie }))
      );
      expect(deletePut.status).toBe(200);
      const afterDeleteGet = await diaryGet(
        ctx(new Request("http://localhost:3000/api/v1/diary", { headers: { Cookie: cookie } }))
      );
      const afterDeleteDiary = DiaryStateSchema.parse((await afterDeleteGet.json()).diary);
      expect(afterDeleteDiary.sleep_by_date[targetDate]).toBeUndefined();
      expect(afterDeleteDiary.sleep_by_date[voiceDate]?.duration_hours).toBe(7.75);
    });

    it.each([
      { label: "zero duration", duration: 0 },
      { label: "negative duration", duration: -2 },
      { label: "below 15-min minimum", duration: 0.1 },
      { label: "above 16-hour maximum", duration: 16.5 },
      { label: "NaN duration", duration: Number.NaN },
      { label: "Infinity duration", duration: Number.POSITIVE_INFINITY },
    ])("rejects invalid sleep duration ($label) in schema and PUT /api/v1/diary", async ({ duration }) => {
      const schemaResult = SleepEntrySchema.safeParse({
        entry_id: "slp_bad",
        date: TEST_DATE,
        duration_hours: duration,
        source: "manual",
        logged_at: "2026-12-18T07:00:00.000Z",
      });
      expect(schemaResult.success).toBe(false);

      const cookie = await loginAs("k", "5678");
      const diary = createSeedDiaryState(ACC_USER2) as unknown as Record<string, unknown>;
      diary.sleep_by_date = {
        [TEST_DATE]: {
          entry_id: "slp_bad",
          date: TEST_DATE,
          duration_hours: duration,
          source: "manual",
          logged_at: "2026-12-18T07:00:00.000Z",
        },
      };
      const putRes = await diaryPut(
        ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary }, { method: "PUT", cookie }))
      );
      expect(putRes.status).toBe(400);
    });

    it.each([
      { bedtime: "24:00", wake: "07:00", reason: "invalid 24:00 HH:MM" },
      { bedtime: "11:30 PM", wake: "07:00", reason: "non-HH:MM string" },
      { bedtime: "07:00", wake: "07:00", reason: "identical times (24h)" },
      { bedtime: "06:00", wake: "00:00", reason: "18h span (>16h)" },
    ])("rejects invalid bed/wake time ($reason)", ({ bedtime, wake }) => {
      expect(calculateDurationFromBedWake(bedtime, wake).ok).toBe(false);
    });

    it("rejects out-of-range sleep prompts on /api/v1/log/text and /api/v1/log/voice with HTTP 400 and bad diary dates", async () => {
      const cookie = await loginAs("k", "5678");
      const badDateDiary = createSeedDiaryState(ACC_USER2) as unknown as Record<string, unknown>;
      badDateDiary.sleep_by_date = {
        "2026-02-30": {
          entry_id: "slp_bad_date",
          date: "2026-02-30",
          duration_hours: 7.5,
          source: "manual",
          logged_at: "2026-12-18T07:00:00.000Z",
        },
      };
      const badDateRes = await diaryPut(
        ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary: badDateDiary }, { method: "PUT", cookie }))
      );
      expect(badDateRes.status).toBe(400);

      const outOfRangePrompts = ["slept 0 hours", "slept -1.5 hours", "slept 19 hours", "slept from 7 am to 7 am"];
      for (let i = 0; i < outOfRangePrompts.length; i += 1) {
        const prompt = outOfRangePrompts[i];
        const tRes = await textLogPost(
          ctx(
            jsonReq("http://localhost:3000/api/v1/log/text", {
              text_prompt: prompt,
              session_quota_token: `acc_bad_t_${i}`,
            }),
            `198.51.105.${10 + i}`
          )
        );
        expect(tRes.status, `Expected 400 on /log/text for "${prompt}"`).toBe(400);

        const vRes = await voiceLogPost(
          ctx(
            jsonReq("http://localhost:3000/api/v1/log/voice", {
              transcript_hint: prompt,
              duration_sec: 2.5,
            }),
            `198.51.106.${10 + i}`
          )
        );
        expect(vRes.status, `Expected 400 on /log/voice for "${prompt}"`).toBe(400);
      }
    });
  });

  describe("AC2: Research-backed sleep duration & digestion-aligned timing", () => {
    it("responds measurably to profile age, exercise load, caloric goal pace, and prior sleep debt", () => {
      const sedentaryAdult = computeRecommendedSleepDuration({
        profile: UserProfileSchema.parse({ age: 30, activity_level: "sedentary", goal_type: "maintain", goal_pace_kg_per_week: 0 }),
      });
      const teen = computeRecommendedSleepDuration({
        profile: UserProfileSchema.parse({ age: 16, activity_level: "moderate", goal_type: "maintain", goal_pace_kg_per_week: 0 }),
      });
      const olderAdult = computeRecommendedSleepDuration({
        profile: UserProfileSchema.parse({ age: 70, activity_level: "moderate", goal_type: "maintain", goal_pace_kg_per_week: 0 }),
      });

      expect(teen.recommendedHours).toBeGreaterThan(sedentaryAdult.recommendedHours);
      expect(sedentaryAdult.recommendedHours).toBeGreaterThan(olderAdult.recommendedHours);
      expect(sedentaryAdult.rationale.length).toBeGreaterThanOrEqual(2);

      const vigorousWorkoutAdult = computeRecommendedSleepDuration({
        profile: UserProfileSchema.parse({ age: 30, activity_level: "moderate", goal_type: "maintain", goal_pace_kg_per_week: 0 }),
        exercises: [makeExercise({ kcal: 620, duration_minutes: 60, intensity: "vigorous" })],
      });
      expect(vigorousWorkoutAdult.exerciseBonusHours).toBeGreaterThan(0);
      expect(vigorousWorkoutAdult.recommendedHours).toBeGreaterThan(sedentaryAdult.recommendedHours);

      const fatLossAdult = computeRecommendedSleepDuration({
        profile: UserProfileSchema.parse({ age: 30, activity_level: "sedentary", goal_type: "fat_loss", goal_pace_kg_per_week: -0.6 }),
      });
      expect(fatLossAdult.goalBonusHours).toBe(0.25);
      expect(fatLossAdult.recommendedHours).toBeGreaterThan(sedentaryAdult.recommendedHours);

      const debtAdult = computeRecommendedSleepDuration({
        profile: UserProfileSchema.parse({ age: 30, activity_level: "sedentary", goal_type: "maintain", goal_pace_kg_per_week: 0 }),
        previousNightHours: 5.0,
      });
      expect(debtAdult.debtBonusHours).toBe(0.5);
      expect(debtAdult.recommendedHours).toBeGreaterThan(sedentaryAdult.recommendedHours);
    });

    it("responds measurably to meal composition, meal timing, and target wake time", () => {
      const profile7am = UserProfileSchema.parse({ age: 30, target_wake_time: "07:00" });
      const profile6am = UserProfileSchema.parse({ age: 30, target_wake_time: "06:00" });
      const rec = computeRecommendedSleepDuration({ profile: profile7am });

      const emptyAlign = computeDigestionAlignedSleep({
        selectedDate: TEST_DATE,
        meals: [],
        profile: profile7am,
        recommended: rec,
      });
      const earlierWakeAlign = computeDigestionAlignedSleep({
        selectedDate: TEST_DATE,
        meals: [],
        profile: profile6am,
        recommended: rec,
      });
      expect(earlierWakeAlign.recommendedBedtimeAt.getTime()).toBeLessThan(
        emptyAlign.recommendedBedtimeAt.getTime()
      );
      expect(earlierWakeAlign.dinnerCutoffAt.getTime()).toBeLessThan(
        emptyAlign.dinnerCutoffAt.getTime()
      );

      // Light snack vs heavy fatty dinner at identical 9:30 PM time
      const lightSnack = makeMeal({ hour: 21, minute: 30, kcal: 160, fat_g: 3, protein_g: 5, carbs_g: 26, fiber_g: 2 });
      const heavyDinner = makeMeal({ hour: 21, minute: 30, kcal: 920, fat_g: 40, protein_g: 42, carbs_g: 95, fiber_g: 12 });

      expect(computeMealSleepBufferHours(heavyDinner)).toBeGreaterThan(
        computeMealSleepBufferHours(lightSnack)
      );

      const snackAlign = computeDigestionAlignedSleep({
        selectedDate: TEST_DATE,
        meals: [lightSnack],
        profile: profile7am,
        recommended: rec,
      });
      const heavyAlign = computeDigestionAlignedSleep({
        selectedDate: TEST_DATE,
        meals: [heavyDinner],
        profile: profile7am,
        recommended: rec,
      });
      expect(heavyAlign.requiredBufferHours).toBeGreaterThan(snackAlign.requiredBufferHours);
      expect(heavyAlign.digestionDelayedBedtime).toBe(true);
      expect(heavyAlign.recommendedBedtimeAt.getTime()).toBeGreaterThan(
        snackAlign.recommendedBedtimeAt.getTime()
      );

      // Early dinner (6:30 PM) vs late dinner (10:15 PM) with 11:15 PM logged bedtime
      const earlyDinner = makeMeal({ hour: 18, minute: 30, kcal: 600, fat_g: 18, protein_g: 30, carbs_g: 70, fiber_g: 9 });
      const loggedBed = makeSleepEntry({ duration_hours: 7.75, bedtime_hhmm: "23:15", wake_time_hhmm: "07:00" });

      const earlyAlign = computeDigestionAlignedSleep({
        selectedDate: TEST_DATE,
        meals: [earlyDinner],
        profile: profile7am,
        recommended: rec,
        loggedSleep: loggedBed,
      });
      const lateAlign = computeDigestionAlignedSleep({
        selectedDate: TEST_DATE,
        meals: [heavyDinner],
        profile: profile7am,
        recommended: rec,
        loggedSleep: loggedBed,
      });

      expect(earlyAlign.lateMealConflict).toBe(false);
      expect(lateAlign.lateMealConflict).toBe(true);
      expect(lateAlign.mealToBedGapHours!).toBeLessThan(earlyAlign.mealToBedGapHours!);
    });
  });

  describe("AC3: Actual vs. expected sleep comparison, physiological effects, and solutions", () => {
    const profile = UserProfileSchema.parse({ age: 30, target_wake_time: "07:00", goal_type: "maintain", goal_pace_kg_per_week: 0 });
    const recommended = computeRecommendedSleepDuration({ profile }); // 7.75h
    const earlyDinner = makeMeal({ hour: 17, minute: 30, kcal: 540, fat_g: 15, protein_g: 28, carbs_g: 65, fiber_g: 8 });
    const lateHeavyDinner = makeMeal({ hour: 22, minute: 0, kcal: 880, fat_g: 36, protein_g: 38, carbs_g: 88, fiber_g: 10 });

    it.each([
      {
        name: "severe_deficit",
        sleep: makeSleepEntry({ duration_hours: 5.25, bedtime_hhmm: "01:45", wake_time_hhmm: "07:00" }),
        meals: [earlyDinner],
        expectedStatus: "severe_deficit" as const,
        expectedConflict: false,
        effectPattern: /cortisol|ghrelin|insulin/i,
        solutionPattern: /power nap|caffeine|bedtime/i,
      },
      {
        name: "mild_deficit",
        sleep: makeSleepEntry({ duration_hours: 6.75, bedtime_hhmm: "00:15", wake_time_hhmm: "07:00" }),
        meals: [earlyDinner],
        expectedStatus: "mild_deficit" as const,
        expectedConflict: false,
        effectPattern: /fatigue|exertion|glycemic/i,
        solutionPattern: /earlier by|sunlight|dinner/i,
      },
      {
        name: "aligned",
        sleep: makeSleepEntry({ duration_hours: 7.75, bedtime_hhmm: "23:15", wake_time_hhmm: "07:00" }),
        meals: [earlyDinner],
        expectedStatus: "aligned" as const,
        expectedConflict: false,
        effectPattern: /balanced|slow-wave|insulin/i,
        solutionPattern: /anchored|buffer|hydrated/i,
      },
      {
        name: "surplus",
        sleep: makeSleepEntry({ duration_hours: 10.0, bedtime_hhmm: "21:00", wake_time_hhmm: "07:00" }),
        meals: [earlyDinner],
        expectedStatus: "surplus" as const,
        expectedConflict: false,
        effectPattern: /inertia|circadian|NEAT/i,
        solutionPattern: /alarm|outdoor light|movement/i,
      },
      {
        name: "late_meal_conflict",
        sleep: makeSleepEntry({ duration_hours: 7.75, bedtime_hhmm: "23:15", wake_time_hhmm: "07:00" }),
        meals: [lateHeavyDinner],
        expectedStatus: "late_meal_conflict" as const,
        expectedConflict: true,
        effectPattern: /GERD|reflux|thermogenesis|melatonin/i,
        solutionPattern: /post-meal walk|left side|cutoff|earlier/i,
      },
    ])(
      "returns distinct effects and actionable solutions for $name scenario",
      ({ sleep, meals, expectedStatus, expectedConflict, effectPattern, solutionPattern }) => {
        const alignment = computeDigestionAlignedSleep({
          selectedDate: TEST_DATE,
          meals,
          profile,
          recommended,
          loggedSleep: sleep,
        });
        const comparison = evaluateSleepComparison({
          loggedSleep: sleep,
          recommended,
          alignment,
          profile,
        });

        expect(comparison.status).toBe(expectedStatus);
        expect(comparison.hasLateMealConflict).toBe(expectedConflict);
        expect(comparison.effects.length).toBeGreaterThanOrEqual(2);
        expect(comparison.solutions.length).toBeGreaterThanOrEqual(2);
        expect(comparison.effects.some((e) => effectPattern.test(e))).toBe(true);
        expect(comparison.solutions.some((s) => solutionPattern.test(s))).toBe(true);
        assertStrict12hClockStringsOnly(comparison.summary, `${expectedStatus}.summary`);
        for (const eff of comparison.effects) {
          assertStrict12hClockStringsOnly(eff, `${expectedStatus}.effect`);
        }
        for (const sol of comparison.solutions) {
          assertStrict12hClockStringsOnly(sol, `${expectedStatus}.solution`);
        }
      }
    );

    it("surfaces sleep_recovery insight in POST /api/v1/insights when sleep_entries are provided", async () => {
      const res = await insightsPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/insights", {
            meals: [earlyDinner],
            user_profile: profile,
            sleep_entries: [
              makeSleepEntry({ entry_id: "s1", date: "2026-12-16", duration_hours: 5.75 }),
              makeSleepEntry({ entry_id: "s2", date: "2026-12-17", duration_hours: 6.25 }),
            ],
            exercises: [makeExercise({ kcal: 420, duration_minutes: 45, intensity: "vigorous" })],
          }),
          "198.51.107.10"
        )
      );
      expect(res.status).toBe(200);
      const parsed = NutritionInsightsResponseSchema.parse(await res.json());
      const sleepInsight = parsed.insights.find((i) => i.category === "sleep_recovery");
      expect(sleepInsight).toBeDefined();
      expect(sleepInsight?.observation).toContain("6h");
      expect(sleepInsight?.suggestion.length).toBeGreaterThan(10);
    });
  });

  describe("AC4: UI rendering, 12h AM/PM clock formatting, <= 15 [glass] budget, and zero gradients", () => {
    it("renders SleepCard comparison, effects, and solutions with strict 12h AM/PM clocks across all scenarios", () => {
      const scenarios = [
        {
          label: "deficit + late meal",
          meals: [makeMeal({ hour: 22, minute: 0, kcal: 880, fat_g: 36, protein_g: 38, carbs_g: 88, fiber_g: 10 })],
          sleepEntry: makeSleepEntry({ duration_hours: 5.5, bedtime_hhmm: "23:30", wake_time_hhmm: "05:00" }),
          expectedText: "Late Meal",
        },
        {
          label: "aligned",
          meals: [makeMeal({ hour: 18, minute: 30, kcal: 540, fat_g: 15, protein_g: 28, carbs_g: 65, fiber_g: 8 })],
          sleepEntry: makeSleepEntry({ duration_hours: 7.75, bedtime_hhmm: "23:15", wake_time_hhmm: "07:00" }),
          expectedText: "Aligned",
        },
        {
          label: "surplus",
          meals: [makeMeal({ hour: 18, minute: 30, kcal: 540, fat_g: 15, protein_g: 28, carbs_g: 65, fiber_g: 8 })],
          sleepEntry: makeSleepEntry({ duration_hours: 10.0, bedtime_hhmm: "21:00", wake_time_hhmm: "07:00" }),
          expectedText: "Surplus",
        },
      ];

      for (const sc of scenarios) {
        mockDiaryState.value = buildContextMock({
          meals: sc.meals,
          sleepEntry: sc.sleepEntry,
          goalModalOpen: true,
          companionOpen: true,
          companionTab: "report",
        });
        const sleepHtml = renderToStaticMarkup(React.createElement(SleepCard));
        const heroHtml = renderToStaticMarkup(React.createElement(HeroRingsCard));
        const goalHtml = renderToStaticMarkup(React.createElement(GoalModal));
        const drawerHtml = renderToStaticMarkup(React.createElement(InsightsDrawer));

        expect(sleepHtml).toContain("Actual vs. Expected");
        expect(sleepHtml).toContain("Potential Effects");
        expect(sleepHtml).toContain("Actionable Solutions");
        expect(sleepHtml).toContain(sc.expectedText);

        assertStrict12hClockStringsOnly(sleepHtml, `SleepCard (${sc.label})`);
        assertStrict12hClockStringsOnly(heroHtml, `HeroRingsCard (${sc.label})`);
        assertStrict12hClockStringsOnly(goalHtml, `GoalModal (${sc.label})`);
        assertStrict12hClockStringsOnly(drawerHtml, `InsightsDrawer (${sc.label})`);
      }
    });

    it("keeps total [glass] elements on /app <= 15 and introduces zero background color gradients", () => {
      mockDiaryState.value = buildContextMock({
        meals: [
          makeMeal({ id: "m1", hour: 8, minute: 30, kcal: 420, fat_g: 12, protein_g: 18, carbs_g: 58, fiber_g: 6 }),
          makeMeal({ id: "m2", hour: 13, minute: 0, kcal: 620, fat_g: 18, protein_g: 30, carbs_g: 75, fiber_g: 9 }),
          makeMeal({ id: "m3", hour: 19, minute: 30, kcal: 560, fat_g: 16, protein_g: 26, carbs_g: 68, fiber_g: 8 }),
        ],
        exercises: [
          makeExercise({ id: "e1", kcal: 300, duration_minutes: 35, intensity: "moderate" }),
          makeExercise({ id: "e2", kcal: 220, duration_minutes: 25, intensity: "vigorous" }),
        ],
        sleepEntry: makeSleepEntry({ duration_hours: 7.5, bedtime_hhmm: "23:30", wake_time_hhmm: "07:00" }),
        goalModalOpen: true,
        companionOpen: true,
        companionTab: "report",
      });

      const cardsHtml = [
        renderToStaticMarkup(React.createElement(HeroRingsCard)),
        renderToStaticMarkup(React.createElement(SmartLogComposer)),
        renderToStaticMarkup(React.createElement(MealTimeline)),
        renderToStaticMarkup(React.createElement(HydrationCard)),
        renderToStaticMarkup(React.createElement(SleepCard)),
        renderToStaticMarkup(React.createElement(WeightTrendCard)),
        renderToStaticMarkup(React.createElement(CalendarCard, { onSelectDone: () => {} })),
        renderToStaticMarkup(React.createElement(TogetherCard, { expanded: true })),
        renderToStaticMarkup(React.createElement(GoalModal)),
        renderToStaticMarkup(React.createElement(InsightsDrawer)),
      ].join("\n");

      const trackerShellSrc = fs.readFileSync(
        path.join(process.cwd(), "src/components/studio/TrackerAppIsland.tsx"),
        "utf8"
      );
      const shellGlassCount = (trackerShellSrc.match(/\{\.\.\.GLASS_ATTR\}/g) ?? []).length;
      const cardsGlassCount = (cardsHtml.match(/\sglass=""/g) ?? []).length;
      const totalAppGlassCount = shellGlassCount + cardsGlassCount;

      expect(totalAppGlassCount).toBeLessThanOrEqual(15);

      const gradientRegex = /linear-gradient|radial-gradient|conic-gradient|bg-gradient-/i;
      expect(cardsHtml).not.toMatch(gradientRegex);

      for (const rel of [
        "src/styles/global.css",
        "src/styles/tokens.css",
        "src/layouts/AppLayout.astro",
        "src/pages/app.astro",
        "src/components/studio/SleepCard.tsx",
        "src/components/studio/TrackerAppIsland.tsx",
      ]) {
        const fileText = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
        expect(fileText, `Forbidden gradient found in ${rel}`).not.toMatch(gradientRegex);
      }
    });
  });
});
