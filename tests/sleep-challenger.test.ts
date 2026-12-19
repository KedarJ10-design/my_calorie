import type { APIContext } from "astro";
import { ESLint } from "eslint";
import fs from "fs";
import path from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mockDiaryState = vi.hoisted(() => ({
  value: null as unknown as Record<string, unknown>,
}));

vi.mock("@/context/DiaryContext", () => ({
  useDiary: () => mockDiaryState.value,
}));

import { GoalModal } from "@/components/studio/modals/GoalModal";
import { InsightsDrawer } from "@/components/studio/modals/InsightsDrawer";
import { SleepCard } from "@/components/studio/SleepCard";
import { HeroRingsCard } from "@/components/studio/HeroRingsCard";
import { formatClock12h, formatHHMMTo12h } from "@/lib/nutrition/digestion";
import { detectSleepIntent, parseNaturalLanguageDeterministic } from "@/lib/nutrition/nl-parser";
import {
  calculateDurationFromBedWake,
  computeDigestionAlignedSleep,
  computeRecommendedSleepDuration,
  evaluateSleepComparison,
  resolveMealTimestampForDate,
} from "@/lib/nutrition/sleep";
import { resetQuotaStoreForTests } from "@/lib/security/rate-limit";
import { createSeedDiaryState } from "@/lib/storage";
import { POST as loginPost } from "@/pages/api/v1/auth/login";
import { GET as diaryGet, PUT as diaryPut } from "@/pages/api/v1/diary";
import { POST as textLogPost } from "@/pages/api/v1/log/text";
import { POST as voiceLogPost } from "@/pages/api/v1/log/voice";
import {
  DiaryStateSchema,
  MealLogResponseSchema,
  SleepEntrySchema,
  UserProfileSchema,
  VoiceLogResponseSchema,
  type DiaryState,
  type ExerciseLogResponse,
  type MealLogResponse,
  type SleepEntry,
  type UserProfile,
} from "@/types/nutrition";

const DATA_DIR = path.join(process.cwd(), ".journable-data");

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return UserProfileSchema.parse(overrides);
}

function makeMeal(overrides: {
  id?: string;
  slot?: "breakfast" | "lunch" | "dinner" | "snack";
  kcal: number;
  fat_g: number;
  protein_g: number;
  carbs_g: number;
  fiber_g: number;
  timestamp: string;
}): MealLogResponse {
  return {
    entry_id: overrides.id ?? "m_chal",
    entry_type: "meal",
    execution_mode: "deterministic_replay",
    source_prompt: "Challenger test meal",
    image_thumbnail_ref: null,
    inferred_meal_slot: overrides.slot ?? "dinner",
    items: [
      {
        item_id: "i_1",
        item_name: "Test Dish",
        quantity: 1,
        unit: "serving",
        portion_description: "1 serving",
        grams_estimated: 250,
        calories_kcal: overrides.kcal,
        carbs_g: overrides.carbs_g,
        protein_g: overrides.protein_g,
        fat_g: overrides.fat_g,
        micronutrients: {
          fiber_g: overrides.fiber_g,
          sugar_g: 4,
          net_carbs_g: Math.max(0, overrides.carbs_g - overrides.fiber_g),
          sodium_mg: 300,
          vitamins_summary: ["Iron"],
        },
        confidence_score: 0.92,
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
      calories_kcal: overrides.kcal,
      carbs_g: overrides.carbs_g,
      protein_g: overrides.protein_g,
      fat_g: overrides.fat_g,
      fiber_g: overrides.fiber_g,
      sugar_g: 4,
      net_carbs_g: Math.max(0, overrides.carbs_g - overrides.fiber_g),
      sodium_mg: 300,
    },
    daily_goal_percentages: { calories_pct: 30, carbs_pct: 30, protein_pct: 30, fat_pct: 30 },
    review_guidance: { needs_user_review: false, caveat: "" },
    safety_flags: { medical_disclaimer_shown: true, non_food_rejected: false },
    metadata: {
      timestamp: overrides.timestamp,
      editable: true,
      last_edited_at: null,
    },
  };
}

function makeExercise(overrides: {
  kcal?: number;
  duration_minutes?: number;
  intensity?: ExerciseLogResponse["intensity"];
}): ExerciseLogResponse {
  return {
    entry_id: "ex_chal",
    entry_type: "exercise",
    execution_mode: "deterministic_replay",
    source_prompt: "Extreme workout",
    activity_normalized: "Running",
    duration_minutes: overrides.duration_minutes ?? 30,
    distance_km: null,
    intensity: overrides.intensity ?? "moderate",
    met_value: 7.0,
    user_weight_kg_used: 74,
    calories_burned_kcal: overrides.kcal ?? 300,
    ai_rationale: "MET estimate",
    confidence_score: 0.9,
    provenance: {
      source: "Compendium_Physical_Activities_MET",
      met_code: "12020",
      match_method: "exact_grounded",
    },
    metadata: {
      timestamp: "2026-12-17T17:00:00.000Z",
      editable: true,
      last_edited_at: null,
    },
  };
}

function ctx(request: Request, clientAddress?: string): APIContext {
  return { request, clientAddress } as unknown as APIContext;
}

function jsonReq(
  url: string,
  body: unknown,
  options: { method?: string; cookie?: string } = {}
): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (options.cookie) headers.Cookie = options.cookie;
  return new Request(url, {
    method: options.method ?? "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function assertStrict12hClocks(text: string, label: string) {
  const matches = [...text.matchAll(/\b(\d{1,2}):(\d{2})(?:\s*(AM|PM))?\b/gi)];
  for (const m of matches) {
    const hour = Number(m[1]);
    const meridiem = m[3];
    expect(meridiem, `Found raw 24h clock "${m[0]}" in ${label}: "${text}"`).toBeTruthy();
    expect(hour).toBeGreaterThanOrEqual(1);
    expect(hour).toBeLessThanOrEqual(12);
  }
}

describe("Challenger 1: Boundary & Edge-Case Probes (sleep.ts)", () => {
  it("handles exact midnight-crossing and min/max duration boundaries", () => {
    expect(calculateDurationFromBedWake("23:59", "00:14")).toEqual({
      ok: true,
      hours: 0.25,
      minutes: 15,
    });
    expect(calculateDurationFromBedWake("23:59", "00:13").ok).toBe(false);
    expect(calculateDurationFromBedWake("00:00", "00:00").ok).toBe(false);
    expect(calculateDurationFromBedWake("22:00", "14:00")).toEqual({
      ok: true,
      hours: 16,
      minutes: 960,
    });
    expect(calculateDurationFromBedWake("22:00", "14:15").ok).toBe(false);
  });

  it("formats 12:00 AM, 12:30 PM, 11:45 PM strictly in 12h AM/PM without leading 0 or raw 24h", () => {
    expect(formatHHMMTo12h("00:00")).toBe("12:00 AM");
    expect(formatHHMMTo12h("00:30")).toBe("12:30 AM");
    expect(formatHHMMTo12h("12:00")).toBe("12:00 PM");
    expect(formatHHMMTo12h("12:30")).toBe("12:30 PM");
    expect(formatHHMMTo12h("23:45")).toBe("11:45 PM");

    for (const [h, m, expected] of [
      [0, 0, "12:00 AM"],
      [0, 30, "12:30 AM"],
      [12, 0, "12:00 PM"],
      [12, 30, "12:30 PM"],
      [23, 45, "11:45 PM"],
    ] as const) {
      const dt = new Date(2026, 11, 17, h, m, 0, 0);
      const formatted = formatClock12h(dt).replace(/\u202f/g, " ");
      expect(formatted).toBe(expected);
    }
  });

  it("projects timestamps and checks late-meal buffers accurately across DST dates and post-midnight bedtimes", () => {
    const profile = makeProfile({ age: 30, target_wake_time: "07:00" });
    const rec = computeRecommendedSleepDuration({ profile });

    for (const dateKey of ["2026-03-08", "2026-11-01", "2026-12-17"]) {
      const [y, m, d] = dateKey.split("-").map(Number);
      const lateDinner = makeMeal({
        slot: "dinner",
        kcal: 800,
        fat_g: 30,
        protein_g: 35,
        carbs_g: 80,
        fiber_g: 10,
        timestamp: new Date(y, m - 1, d, 23, 30, 0, 0).toISOString(),
      });
      const morningSnack = makeMeal({
        id: "m_am",
        slot: "snack",
        kcal: 120,
        fat_g: 2,
        protein_g: 3,
        carbs_g: 22,
        fiber_g: 2,
        timestamp: new Date(y, m - 1, d, 0, 30, 0, 0).toISOString(),
      });

      const resolvedAm = resolveMealTimestampForDate(morningSnack, dateKey);
      expect(resolvedAm.getHours()).toBe(0);
      expect(resolvedAm.getMinutes()).toBe(30);

      const postMidnightSleep = SleepEntrySchema.parse({
        entry_id: `slp_${dateKey}`,
        date: dateKey,
        duration_hours: 6.5,
        bedtime_hhmm: "00:30",
        wake_time_hhmm: "07:00",
        source: "bed_wake",
        logged_at: "2026-12-18T07:05:00.000Z",
      });

      const alignment = computeDigestionAlignedSleep({
        selectedDate: dateKey,
        meals: [morningSnack, lateDinner],
        profile,
        recommended: rec,
        loggedSleep: postMidnightSleep,
      });

      expect(alignment.lateMealConflict).toBe(true);
      expect(alignment.mealToBedGapHours).toBe(1.0);
      assertStrict12hClocks(alignment.recommendedBedtimeLabel, `${dateKey} bedtime`);
      assertStrict12hClocks(alignment.recommendedWakeLabel, `${dateKey} wake`);
      assertStrict12hClocks(alignment.dinnerCutoffLabel, `${dateKey} cutoff`);
      assertStrict12hClocks(alignment.digestionClearanceLabel ?? "", `${dateKey} clearance`);
    }
  });

  it("handles age boundaries (13, 17, 18, 64, 65, 110), extreme exercise, and previousNightHours boundaries", () => {
    expect(computeRecommendedSleepDuration({ profile: makeProfile({ age: 13 }) }).baselineHours).toBe(9.0);
    expect(computeRecommendedSleepDuration({ profile: makeProfile({ age: 17 }) }).baselineHours).toBe(9.0);
    expect(computeRecommendedSleepDuration({ profile: makeProfile({ age: 18 }) }).baselineHours).toBe(7.75);
    expect(computeRecommendedSleepDuration({ profile: makeProfile({ age: 64 }) }).baselineHours).toBe(7.75);
    expect(computeRecommendedSleepDuration({ profile: makeProfile({ age: 65 }) }).baselineHours).toBe(7.5);
    expect(computeRecommendedSleepDuration({ profile: makeProfile({ age: 110 }) }).baselineHours).toBe(7.5);

    const extreme = computeRecommendedSleepDuration({
      profile: makeProfile({ age: 17, goal_type: "fat_loss", goal_pace_kg_per_week: -1.0 }),
      exercises: [makeExercise({ kcal: 5000, duration_minutes: 300, intensity: "vigorous" })],
      previousNightHours: 0.25,
    });
    expect(extreme.recommendedHours).toBe(10.0);

    const p = makeProfile({ age: 30, goal_type: "maintain", goal_pace_kg_per_week: 0 });
    expect(computeRecommendedSleepDuration({ profile: p, previousNightHours: 7.25 }).debtBonusHours).toBe(0);
    expect(computeRecommendedSleepDuration({ profile: p, previousNightHours: 7.24 }).debtBonusHours).toBe(0.25);
    expect(computeRecommendedSleepDuration({ profile: p, previousNightHours: 5.75 }).debtBonusHours).toBe(0.5);
  });

  it("classifies every 0.25h step in [0.25, 16] for ages 16, 30, 70 with zero unclassified gaps", () => {
    for (const age of [16, 30, 70]) {
      const profile = makeProfile({ age, target_wake_time: "07:00" });
      const rec = computeRecommendedSleepDuration({ profile });
      const alignment = computeDigestionAlignedSleep({
        selectedDate: "2026-12-17",
        meals: [],
        profile,
        recommended: rec,
      });

      for (let step = 1; step <= 64; step += 1) {
        const hours = Number((step * 0.25).toFixed(2));
        const logged = SleepEntrySchema.parse({
          entry_id: `slp_${age}_${step}`,
          date: "2026-12-17",
          duration_hours: hours,
          source: "manual",
          logged_at: "2026-12-18T07:00:00.000Z",
        });
        const cmp = evaluateSleepComparison({
          loggedSleep: logged,
          recommended: rec,
          alignment,
          profile,
        });
        expect(["severe_deficit", "mild_deficit", "aligned", "surplus"]).toContain(cmp.durationStatus);
        expect(cmp.effects.length).toBeGreaterThan(0);
        expect(cmp.solutions.length).toBeGreaterThan(0);
        assertStrict12hClocks(cmp.summary, `age=${age} h=${hours} summary`);
        for (const eff of cmp.effects) assertStrict12hClocks(eff, `age=${age} h=${hours} eff`);
        for (const sol of cmp.solutions) assertStrict12hClocks(sol, `age=${age} h=${hours} sol`);
      }
    }
  });
});

describe("Challenger 2: NL / Voice Adversarial Probes", () => {
  const profile = makeProfile();

  it("handles non-sleep phrases with 'night'/'bed'/'rest' and valid/invalid sleep prompts", () => {
    expect(
      parseNaturalLanguageDeterministic({
        prompt: "midnight snack 1 banana",
        profile,
        executionMode: "deterministic_replay",
      }).entry_type
    ).toBe("meal");

    expect(
      parseNaturalLanguageDeterministic({
        prompt: "bedtime tea 1 cup",
        profile,
        executionMode: "deterministic_replay",
      }).entry_type
    ).toBe("meal");

    expect(
      parseNaturalLanguageDeterministic({
        prompt: "45 min rest walk",
        profile,
        executionMode: "deterministic_replay",
      }).entry_type
    ).toBe("exercise");

    expect(() => detectSleepIntent("slept 0.1 hours", "deterministic_replay")).toThrow();
    expect(() => detectSleepIntent("slept 17 hours", "deterministic_replay")).toThrow();

    const withNote = detectSleepIntent("slept 8.5h note felt great", "deterministic_replay", "2026-12-17");
    expect(withNote?.entry_type).toBe("sleep");
    expect(withNote?.sleep_entry.duration_hours).toBe(8.5);

    const span = detectSleepIntent("slept from 11 pm to 7:30 am", "deterministic_replay", "2026-12-17");
    expect(span?.sleep_entry.duration_hours).toBe(8.5);
    expect(span?.sleep_entry.bedtime_hhmm).toBe("23:00");
    expect(span?.sleep_entry.wake_time_hhmm).toBe("07:30");
  });

  it("prevents detectSleepIntent from hijacking exercise/food prompts with 'before sleep', 'at bedtime', or '200 m', while still parsing 'nap 30m'", () => {
    const walkBeforeSleep = parseNaturalLanguageDeterministic({
      prompt: "45 min walk before sleep",
      profile,
      executionMode: "deterministic_replay",
      selectedDate: "2026-12-17",
    });
    expect(walkBeforeSleep.entry_type).toBe("exercise");

    const yogaBeforeBedtime = parseNaturalLanguageDeterministic({
      prompt: "30 min yoga before bedtime",
      profile,
      executionMode: "deterministic_replay",
      selectedDate: "2026-12-17",
    });
    expect(yogaBeforeBedtime.entry_type).toBe("exercise");

    const yogaAtBedtime = parseNaturalLanguageDeterministic({
      prompt: "30 min yoga at bedtime",
      profile,
      executionMode: "deterministic_replay",
      selectedDate: "2026-12-17",
    });
    expect(yogaAtBedtime.entry_type).toBe("exercise");

    const milkBeforeSleep = parseNaturalLanguageDeterministic({
      prompt: "200 m warm milk before sleep",
      profile,
      executionMode: "deterministic_replay",
      selectedDate: "2026-12-17",
    });
    expect(milkBeforeSleep.entry_type).toBe("meal");

    const milkAtBedtime = parseNaturalLanguageDeterministic({
      prompt: "200 m warm milk at bedtime",
      profile,
      executionMode: "deterministic_replay",
      selectedDate: "2026-12-17",
    });
    expect(milkAtBedtime.entry_type).toBe("meal");

    const nap30m = parseNaturalLanguageDeterministic({
      prompt: "nap 30m",
      profile,
      executionMode: "deterministic_replay",
      selectedDate: "2026-12-17",
    });
    expect(nap30m.entry_type).toBe("sleep");
    if (nap30m.entry_type === "sleep") {
      expect(nap30m.sleep_entry.duration_hours).toBe(0.5);
    }

    const thirtyMinNap = parseNaturalLanguageDeterministic({
      prompt: "30m nap",
      profile,
      executionMode: "deterministic_replay",
      selectedDate: "2026-12-17",
    });
    expect(thirtyMinNap.entry_type).toBe("sleep");
    if (thirtyMinNap.entry_type === "sleep") {
      expect(thirtyMinNap.sleep_entry.duration_hours).toBe(0.5);
    }
  });

  it("protects active meal correction context while allowing real meal corrections and voice sleep logging", async () => {
    resetQuotaStoreForTests();
    const meal = MealLogResponseSchema.parse(
      parseNaturalLanguageDeterministic({
        prompt: "1 bowl kanda poha",
        profile,
        executionMode: "deterministic_replay",
        selectedDate: "2026-12-17",
      })
    );

    const sleepRes = parseNaturalLanguageDeterministic({
      prompt: "actually slept 7 hours",
      profile,
      executionMode: "deterministic_replay",
      selectedDate: "2026-12-17",
      correctionContext: { target_entry_id: meal.entry_id, current_entry: meal },
    });
    expect(sleepRes.entry_type).toBe("sleep");

    const corrRes = parseNaturalLanguageDeterministic({
      prompt: "actually make that 2 bowls",
      profile,
      executionMode: "deterministic_replay",
      selectedDate: "2026-12-17",
      correctionContext: { target_entry_id: meal.entry_id, current_entry: meal },
    });
    expect(corrRes.entry_type).toBe("correction");
    if (corrRes.entry_type === "correction" && corrRes.updated_entry.entry_type === "meal") {
      expect(corrRes.updated_entry.items[0].quantity).toBe(2);
    }

    const voiceRes = await voiceLogPost(
      ctx(
        jsonReq("http://localhost:3000/api/v1/log/voice", {
          transcript_hint: "slept from 11 pm to 7:30 am",
          selected_date: "2026-12-17",
          duration_sec: 4.0,
        }),
        "198.51.103.50"
      )
    );
    expect(voiceRes.status).toBe(200);
    const parsedVoice = VoiceLogResponseSchema.parse(await voiceRes.json());
    expect(parsedVoice.routed_intent).toBe("sleep");
    expect(parsedVoice.log_result.entry_type).toBe("sleep");

    const badTextRes = await textLogPost(
      ctx(
        jsonReq("http://localhost:3000/api/v1/log/text", {
          text_prompt: "slept 0.1 hours",
          session_quota_token: "chal_bad_1",
        }),
        "198.51.103.51"
      )
    );
    expect(badTextRes.status).toBe(400);
  });
});

describe("Challenger 3: Persistence & Legacy Diary Probes (read-only on real files)", () => {
  const TEST_USER1 = "chal_sleep_user_1";
  const TEST_USER2 = "chal_sleep_user_2";

  const cleanup = () => {
    if (!fs.existsSync(DATA_DIR)) return;
    for (const f of fs.readdirSync(DATA_DIR)) {
      if (f.startsWith(`diary_${TEST_USER1}`) || f.startsWith(`diary_${TEST_USER2}`)) {
        fs.rmSync(path.join(DATA_DIR, f), { force: true });
      }
    }
  };

  beforeAll(cleanup);
  beforeEach(() => {
    resetQuotaStoreForTests();
    vi.stubEnv("USER1_ID", TEST_USER1);
    vi.stubEnv("USER2_ID", TEST_USER2);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  afterAll(cleanup);

  it("validates existing .journable-data/diary_user_1.json and diary_user_2.json read-only without mutation", () => {
    for (const userId of ["user_1", "user_2"]) {
      const p = path.join(DATA_DIR, `diary_${userId}.json`);
      if (fs.existsSync(p)) {
        const raw = JSON.parse(fs.readFileSync(p, "utf8"));
        const parsed = DiaryStateSchema.safeParse(raw);
        expect(parsed.success, `Legacy/persisted ${p} failed schema validation`).toBe(true);
      }
    }
  });

  it("round-trips sleep_by_date cleanly for an isolated test user ID", async () => {
    const loginRes = await loginPost(
      ctx(jsonReq("http://localhost:3000/api/v1/auth/login", { username: "v", pin: "1234" }), "127.0.0.50")
    );
    expect(loginRes.status).toBe(200);
    const cookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0];

    const diary = createSeedDiaryState(TEST_USER1);
    diary.sleep_by_date = {
      ...(diary.sleep_by_date ?? {}),
      "2026-12-17": SleepEntrySchema.parse({
        entry_id: "slp_chal_rt",
        date: "2026-12-17",
        duration_hours: 8.25,
        bedtime_hhmm: "22:45",
        wake_time_hhmm: "07:00",
        quality: 5,
        source: "bed_wake",
        logged_at: "2026-12-18T07:00:00.000Z",
      }),
    };

    const putRes = await diaryPut(
      ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary }, { method: "PUT", cookie }))
    );
    expect(putRes.status).toBe(200);

    const getRes = await diaryGet(
      ctx(new Request("http://localhost:3000/api/v1/diary", { headers: { Cookie: cookie } }))
    );
    expect(getRes.status).toBe(200);
    const loaded = await getRes.json();
    expect(loaded.diary.sleep_by_date["2026-12-17"].duration_hours).toBe(8.25);
  });
});

describe("Challenger 4: UI Constraints, 12h Edge Clocks & Rules-of-Hooks Probe", () => {
  function setupMock(opts: {
    meals?: MealLogResponse[];
    sleepEntry?: SleepEntry | null;
    goalModalOpen?: boolean;
    companionOpen?: boolean;
  }) {
    const profile = makeProfile({ age: 30, target_wake_time: "07:00" });
    const meals = opts.meals ?? [];
    const sleepByDate: Record<string, SleepEntry> = {};
    if (opts.sleepEntry) sleepByDate["2026-12-17"] = opts.sleepEntry;
    const diary: DiaryState = {
      profile,
      meals_by_date: { "2026-12-17": meals },
      exercises_by_date: { "2026-12-17": [] },
      water_ml_by_date: { "2026-12-17": 1500 },
      sleep_by_date: sleepByDate,
      weights: [],
      favorites: [],
      reminders: [],
      updated_at: new Date().toISOString(),
    };
    mockDiaryState.value = {
      diary,
      loading: false,
      submitting: false,
      selectedDate: "2026-12-17",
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
      lastExecutionMode: "deterministic_replay",
      lastProviderUsed: "ifct",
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
      goalModalOpen: opts.goalModalOpen ?? false,
      setGoalModalOpen: vi.fn(),
      companionOpen: opts.companionOpen ?? false,
      companionTab: "report",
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
        foodKcal: 0,
        exerciseKcal: 0,
        netKcal: 0,
        remainingKcal: 2000,
        carbsG: 0,
        proteinG: 0,
        fatG: 0,
        fiberG: 0,
        sugarG: 0,
        netCarbsG: 0,
        sodiumMg: 0,
        waterMl: 1500,
      },
      allMealsLast7Days: meals,
    };
  }

  it("renders SleepCard, HeroRingsCard, and InsightsDrawer cleanly with bedtime 00:30 (12:30 AM) and zero 24h clocks", () => {
    setupMock({
      meals: [
        makeMeal({
          slot: "dinner",
          kcal: 800,
          fat_g: 30,
          protein_g: 30,
          carbs_g: 90,
          fiber_g: 8,
          timestamp: new Date(2026, 11, 17, 23, 0, 0, 0).toISOString(),
        }),
      ],
      sleepEntry: SleepEntrySchema.parse({
        entry_id: "slp_0030",
        date: "2026-12-17",
        duration_hours: 6.5,
        bedtime_hhmm: "00:30",
        wake_time_hhmm: "07:00",
        source: "bed_wake",
        logged_at: "2026-12-18T07:05:00.000Z",
      }),
      companionOpen: true,
    });

    const sleepHtml = renderToStaticMarkup(React.createElement(SleepCard)).replace(/<[^>]+>/g, " ");
    const heroHtml = renderToStaticMarkup(React.createElement(HeroRingsCard)).replace(/<[^>]+>/g, " ");
    const drawerHtml = renderToStaticMarkup(React.createElement(InsightsDrawer)).replace(/<[^>]+>/g, " ");

    assertStrict12hClocks(sleepHtml, "SleepCard 00:30");
    assertStrict12hClocks(heroHtml, "HeroRingsCard 00:30");
    assertStrict12hClocks(drawerHtml, "InsightsDrawer 00:30");
    expect(drawerHtml).toContain("12:30 AM");
    expect(drawerHtml).toContain("7:00 AM");
  });

  it("keeps InsightsDrawer Report target sleep consistent with SleepCard using previousNightHours", () => {
    setupMock({
      sleepEntry: SleepEntrySchema.parse({
        entry_id: "slp_today",
        date: "2026-12-17",
        duration_hours: 7.5,
        bedtime_hhmm: "23:30",
        wake_time_hhmm: "07:00",
        source: "bed_wake",
        logged_at: "2026-12-18T07:05:00.000Z",
      }),
      goalModalOpen: true,
      companionOpen: true,
    });
    const diary = mockDiaryState.value.diary as DiaryState;
    diary.sleep_by_date = {
      ...(diary.sleep_by_date ?? {}),
      "2026-12-16": SleepEntrySchema.parse({
        entry_id: "slp_prev",
        date: "2026-12-16",
        duration_hours: 5.5,
        source: "manual",
        logged_at: "2026-12-17T07:00:00.000Z",
      }),
    };

    const sleepHtml = renderToStaticMarkup(React.createElement(SleepCard)).replace(/<[^>]+>/g, " ");
    const drawerHtml = renderToStaticMarkup(React.createElement(InsightsDrawer)).replace(/<[^>]+>/g, " ");
    const goalHtml = renderToStaticMarkup(React.createElement(GoalModal)).replace(/<[^>]+>/g, " ");

    // Prior-night 5.5h vs 7.75h baseline adds +0.5h debt catch-up -> 8.25h target in BOTH views
    expect(sleepHtml).toContain("Target 8.25h");
    expect(drawerHtml).toContain("Target 8.25h");
    expect(goalHtml).toContain("Target Wake Time");
  });

  it("GoalModal satisfies React Rules of Hooks (no conditional hooks after early return)", async () => {
    const eslint = new ESLint();
    const results = await eslint.lintFiles(["src/components/studio/modals/GoalModal.tsx"]);
    const hookErrors = results.flatMap((r) =>
      r.messages.filter((m) => m.ruleId === "react-hooks/rules-of-hooks")
    );
    expect(
      hookErrors,
      `GoalModal.tsx has conditional hook error: ${hookErrors.map((e) => e.message).join("; ")}`
    ).toHaveLength(0);
  });
});
