import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  calculateDurationFromBedWake,
  computeDigestionAlignedSleep,
  computeMealSleepBufferHours,
  computeRecommendedSleepDuration,
  evaluateSleepComparison,
  resolveMealTimestampForDate,
} from "@/lib/nutrition/sleep";
import { createSeedDiaryState, readUserDiary } from "@/lib/storage";
import {
  AnyLogResponseSchema,
  DiaryStateSchema,
  HHMMStringSchema,
  SleepEntrySchema,
  SleepLogResponseSchema,
  UserProfileSchema,
  VoiceLogResponseSchema,
  type ExerciseLogResponse,
  type MealLogResponse,
  type SleepEntry,
  type UserProfile,
} from "@/types/nutrition";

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
    entry_id: overrides.id ?? "m_test",
    entry_type: "meal",
    execution_mode: "deterministic_replay",
    source_prompt: "Test meal",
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
    entry_id: "ex_test",
    entry_type: "exercise",
    execution_mode: "deterministic_replay",
    source_prompt: "Test workout",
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

function makeSleepEntry(overrides: Partial<SleepEntry> = {}): SleepEntry {
  return SleepEntrySchema.parse({
    entry_id: "slp_test",
    date: "2026-12-17",
    duration_hours: 7.75,
    source: "manual",
    logged_at: "2026-12-18T07:05:00.000Z",
    ...overrides,
  });
}

function expectStrict12hClocksOnly(text: string) {
  const timeMatches = [...text.matchAll(/(\d{1,2}):(\d{2})(?:\s*(AM|PM))?/gi)];
  for (const m of timeMatches) {
    const hour = Number(m[1]);
    const meridiem = m[3];
    expect(meridiem, `Found raw 24h clock "${m[0]}" in "${text}"`).toBeTruthy();
    expect(hour).toBeGreaterThanOrEqual(1);
    expect(hour).toBeLessThanOrEqual(12);
  }
}

describe("M1: Sleep schemas & backward-compatible persistence", () => {
  it("validates sleep entry bounds strictly and rejects invalid durations, times, and dates", () => {
    const baseValid = {
      entry_id: "slp_1",
      date: "2026-12-17",
      duration_hours: 7.5,
      bedtime_hhmm: "23:30",
      wake_time_hhmm: "07:00",
      quality: 4,
      source: "bed_wake" as const,
      logged_at: "2026-12-18T07:05:00.000Z",
    };

    expect(SleepEntrySchema.safeParse(baseValid).success).toBe(true);
    expect(SleepEntrySchema.safeParse({ ...baseValid, duration_hours: 0.25 }).success).toBe(true);
    expect(SleepEntrySchema.safeParse({ ...baseValid, duration_hours: 16 }).success).toBe(true);

    // Out-of-range / non-finite durations
    for (const badDuration of [0, -1, 0.24, 16.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        SleepEntrySchema.safeParse({ ...baseValid, duration_hours: badDuration }).success,
        `Expected duration ${badDuration} to fail`
      ).toBe(false);
    }

    // Bad HH:MM times
    for (const badTime of ["24:00", "23:60", "7:00", "11:30 PM", "abc"]) {
      expect(HHMMStringSchema.safeParse(badTime).success).toBe(false);
      expect(SleepEntrySchema.safeParse({ ...baseValid, bedtime_hhmm: badTime }).success).toBe(false);
    }

    // Bad date keys
    for (const badDate of ["2026-02-30", "2026/12/17", "12-17-2026", "not-a-date"]) {
      expect(SleepEntrySchema.safeParse({ ...baseValid, date: badDate }).success).toBe(false);
    }

    // SleepLogResponse & VoiceLogResponse routing
    const sleepResp = {
      entry_id: "ent_slp_1",
      entry_type: "sleep" as const,
      execution_mode: "deterministic_replay" as const,
      source_prompt: "slept 7.5 hours",
      sleep_entry: baseValid,
      metadata: {
        timestamp: "2026-12-18T07:05:00.000Z",
        editable: true,
        last_edited_at: null,
      },
    };
    expect(SleepLogResponseSchema.safeParse(sleepResp).success).toBe(true);
    expect(AnyLogResponseSchema.safeParse(sleepResp).success).toBe(true);
    expect(
      VoiceLogResponseSchema.safeParse({
        request_id: "req_1",
        transcript: "slept 7.5 hours",
        detected_language: "en-US",
        duration_sec: 2.1,
        transcription_confidence: 0.96,
        routed_intent: "sleep",
        log_result: sleepResp,
      }).success
    ).toBe(true);
  });

  it("parses legacy UserProfile and DiaryState JSON without target_wake_time or sleep_by_date", () => {
    const legacyProfile = UserProfileSchema.parse({});
    expect(legacyProfile.target_wake_time).toBe("07:00");

    const legacyDiaryRaw = {
      profile: {
        weight_kg: 74,
        target_weight_kg: 68,
        height_cm: 175,
        age: 30,
        sex: "male",
        activity_level: "moderate",
        goal_type: "weight_loss",
        goal_pace_kg_per_week: -0.4,
        daily_calorie_target: 2000,
        macro_targets_g: { carbs: 195, protein: 171, fat: 55 },
        diet_preference: "balanced",
        include_exercise_in_remaining: true,
        water_goal_ml: 2500,
        weight_unit: "kg",
        share_with_partner: true,
      },
      meals_by_date: {},
      exercises_by_date: {},
      water_ml_by_date: {},
      weights: [],
      favorites: [],
      reminders: [],
      updated_at: "2026-12-10T10:00:00.000Z",
    };

    const parsedDiary = DiaryStateSchema.parse(legacyDiaryRaw);
    expect(parsedDiary.profile.target_wake_time).toBe("07:00");
    expect(parsedDiary.sleep_by_date).toEqual({});

    // Verify existing persisted user diaries on disk parse cleanly via readUserDiary without quarantining
    const dataDir = path.join(process.cwd(), ".journable-data");
    for (const userId of ["user_1", "user_2"]) {
      const targetFile = path.join(dataDir, `diary_${userId}.json`);
      if (fs.existsSync(targetFile)) {
        const beforeCorruptFiles = fs
          .readdirSync(dataDir)
          .filter((f) => f.startsWith(`diary_${userId}.corrupt.`));
        const loaded = readUserDiary(userId);
        const afterCorruptFiles = fs
          .readdirSync(dataDir)
          .filter((f) => f.startsWith(`diary_${userId}.corrupt.`));
        expect(afterCorruptFiles.length).toBe(beforeCorruptFiles.length);
        expect(loaded.profile.target_wake_time).toBe("07:00");
        expect(loaded.sleep_by_date).toBeDefined();
      }
    }
  });

  it("seeds realistic sleep_by_date for yesterday and twoDaysAgo while keeping today open", () => {
    const seed = createSeedDiaryState("user_1");
    expect(seed.profile.target_wake_time).toBe("07:00");

    const now = new Date();
    const fmt = (offset: number) => {
      const d = new Date(now);
      d.setDate(d.getDate() + offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
        d.getDate()
      ).padStart(2, "0")}`;
    };

    const today = fmt(0);
    const yesterday = fmt(-1);
    const twoDaysAgo = fmt(-2);

    expect(seed.sleep_by_date?.[today]).toBeUndefined();
    expect(seed.sleep_by_date?.[yesterday]?.duration_hours).toBe(7.5);
    expect(seed.sleep_by_date?.[yesterday]?.bedtime_hhmm).toBe("23:30");
    expect(seed.sleep_by_date?.[yesterday]?.wake_time_hhmm).toBe("07:00");
    expect(seed.sleep_by_date?.[yesterday]?.quality).toBe(4);
    expect(seed.sleep_by_date?.[twoDaysAgo]?.duration_hours).toBe(6.0);
    expect(seed.sleep_by_date?.[twoDaysAgo]?.bedtime_hhmm).toBe("01:00");
    expect(seed.sleep_by_date?.[twoDaysAgo]?.wake_time_hhmm).toBe("07:00");
    expect(seed.sleep_by_date?.[twoDaysAgo]?.quality).toBe(3);
  });
});

describe("M1: Midnight-crossing bed/wake duration math", () => {
  it("calculates cross-midnight and same-morning spans accurately and rejects out-of-bounds spans", () => {
    expect(calculateDurationFromBedWake("23:30", "07:00")).toEqual({
      ok: true,
      hours: 7.5,
      minutes: 450,
    });
    expect(calculateDurationFromBedWake("00:30", "07:00")).toEqual({
      ok: true,
      hours: 6.5,
      minutes: 390,
    });
    expect(calculateDurationFromBedWake("14:00", "14:15")).toEqual({
      ok: true,
      hours: 0.25,
      minutes: 15,
    });
    expect(calculateDurationFromBedWake("21:00", "13:00")).toEqual({
      ok: true,
      hours: 16,
      minutes: 960,
    });

    // Identical bedtime/wake = 24h -> rejected
    const same = calculateDurationFromBedWake("07:00", "07:00");
    expect(same.ok).toBe(false);

    // 18h span (6:00 AM -> 12:00 AM) -> rejected
    const eighteenHours = calculateDurationFromBedWake("06:00", "00:00");
    expect(eighteenHours.ok).toBe(false);

    // Malformed HH:MM -> rejected
    expect(calculateDurationFromBedWake("25:00", "07:00").ok).toBe(false);
  });
});

describe("M1: Research-backed sleep duration recommendation", () => {
  it("responds measurably to age bracket, workout load, caloric deficit, and prior sleep debt", () => {
    const teen = computeRecommendedSleepDuration({
      profile: makeProfile({ age: 16, activity_level: "moderate", goal_type: "maintain", goal_pace_kg_per_week: 0 }),
    });
    const adult = computeRecommendedSleepDuration({
      profile: makeProfile({ age: 30, activity_level: "moderate", goal_type: "maintain", goal_pace_kg_per_week: 0 }),
    });
    const olderAdult = computeRecommendedSleepDuration({
      profile: makeProfile({ age: 70, activity_level: "moderate", goal_type: "maintain", goal_pace_kg_per_week: 0 }),
    });

    expect(teen.baselineHours).toBe(9.0);
    expect(teen.recommendedHours).toBe(9.0);
    expect(adult.baselineHours).toBe(7.75);
    expect(adult.recommendedHours).toBe(7.75);
    expect(olderAdult.baselineHours).toBe(7.5);
    expect(olderAdult.recommendedHours).toBe(7.5);

    // Heavy exercise load (+0.75h)
    const heavyTrainingAdult = computeRecommendedSleepDuration({
      profile: makeProfile({ age: 30, goal_type: "maintain", goal_pace_kg_per_week: 0 }),
      exercises: [makeExercise({ kcal: 650, duration_minutes: 65, intensity: "vigorous" })],
    });
    expect(heavyTrainingAdult.exerciseBonusHours).toBe(0.75);
    expect(heavyTrainingAdult.recommendedHours).toBe(8.5);

    // Aggressive fat-loss cut (+0.25h) vs maintenance
    const aggressiveCut = computeRecommendedSleepDuration({
      profile: makeProfile({ age: 30, goal_type: "fat_loss", goal_pace_kg_per_week: -0.6 }),
    });
    expect(aggressiveCut.goalBonusHours).toBe(0.25);
    expect(aggressiveCut.recommendedHours).toBe(adult.recommendedHours + 0.25);

    // Prior-night sleep debt (+0.5h when >=2h deficit vs baseline)
    const debtRecovery = computeRecommendedSleepDuration({
      profile: makeProfile({ age: 30, goal_type: "maintain", goal_pace_kg_per_week: 0 }),
      previousNightHours: 5.5,
    });
    expect(debtRecovery.debtBonusHours).toBe(0.5);
    expect(debtRecovery.recommendedHours).toBe(8.25);

    // Age >= 65 ceiling clamp at 8.5h even with stacked bonuses
    const olderMaxed = computeRecommendedSleepDuration({
      profile: makeProfile({ age: 70, goal_type: "weight_loss", goal_pace_kg_per_week: -0.7 }),
      exercises: [makeExercise({ kcal: 700, duration_minutes: 70, intensity: "vigorous" })],
      previousNightHours: 5.0,
    });
    expect(olderMaxed.recommendedHours).toBe(8.5);
  });
});

describe("M1: Digestion-aligned sleep timing", () => {
  const selectedDate = "2026-12-17";
  const localTs = (h: number, m: number, dateStr = selectedDate) => {
    const [y, mo, d] = dateStr.split("-").map(Number);
    return new Date(y, mo - 1, d, h, m, 0, 0).toISOString();
  };

  it("handles empty meals cleanly with 3h default dinner cutoff and zero conflicts", () => {
    const profile = makeProfile({ age: 30, target_wake_time: "07:00" });
    const recommended = computeRecommendedSleepDuration({ profile });
    const alignment = computeDigestionAlignedSleep({
      selectedDate,
      meals: [],
      profile,
      recommended,
    });

    expect(alignment.digestionClearanceAt).toBeNull();
    expect(alignment.digestionClearanceLabel).toBeNull();
    expect(alignment.anchorMealLabel).toBeNull();
    expect(alignment.requiredBufferHours).toBe(0);
    expect(alignment.digestionDelayedBedtime).toBe(false);
    expect(alignment.lateMealConflict).toBe(false);
    expect(alignment.mealToBedGapHours).toBeNull();
    expect(alignment.recommendedWakeLabel).toBe("7:00 AM");
    expect(alignment.recommendedBedtimeLabel).toBe("11:15 PM");
    expect(alignment.dinnerCutoffLabel).toBe("8:15 PM");
    expectStrict12hClocksOnly(alignment.recommendedBedtimeLabel);
    expectStrict12hClocksOnly(alignment.dinnerCutoffLabel);
  });

  it("computes larger buffers and later recommended bedtimes for late high-fat meals than light snacks", () => {
    const profile = makeProfile({ age: 30, target_wake_time: "07:00" });
    const recommended = computeRecommendedSleepDuration({ profile });

    const lateLightSnack = makeMeal({
      slot: "snack",
      kcal: 150,
      fat_g: 3,
      protein_g: 5,
      carbs_g: 24,
      fiber_g: 2,
      timestamp: localTs(21, 0),
    });
    const lateHeavyDinner = makeMeal({
      slot: "dinner",
      kcal: 900,
      fat_g: 38,
      protein_g: 40,
      carbs_g: 92,
      fiber_g: 12,
      timestamp: localTs(21, 0),
    });

    expect(computeMealSleepBufferHours(lateLightSnack)).toBe(2.0);
    expect(computeMealSleepBufferHours(lateHeavyDinner)).toBeGreaterThanOrEqual(3.5);

    const snackAlignment = computeDigestionAlignedSleep({
      selectedDate,
      meals: [lateLightSnack],
      profile,
      recommended,
    });
    const heavyAlignment = computeDigestionAlignedSleep({
      selectedDate,
      meals: [lateHeavyDinner],
      profile,
      recommended,
    });

    expect(snackAlignment.digestionDelayedBedtime).toBe(false);
    expect(heavyAlignment.digestionDelayedBedtime).toBe(true);
    expect(heavyAlignment.recommendedBedtimeAt.getTime()).toBeGreaterThan(
      snackAlignment.recommendedBedtimeAt.getTime()
    );
    expectStrict12hClocksOnly(heavyAlignment.digestionClearanceLabel ?? "");
    expectStrict12hClocksOnly(heavyAlignment.recommendedBedtimeLabel);
    expectStrict12hClocksOnly(heavyAlignment.recommendedWakeLabel);
    expectStrict12hClocksOnly(heavyAlignment.dinnerCutoffLabel);
  });

  it("projects backdated meal timestamps onto selectedDate and uses anchor meal consistently to prevent false positives", () => {
    const profile = makeProfile({ age: 30, target_wake_time: "07:00" });
    const recommended = computeRecommendedSleepDuration({ profile });

    // Backdated meal whose timestamp carries a different calendar date (e.g., 2026-12-18 19:00)
    const backdatedDinner = makeMeal({
      id: "m_backdated",
      slot: "dinner",
      kcal: 800,
      fat_g: 30,
      protein_g: 35,
      carbs_g: 80,
      fiber_g: 10,
      timestamp: localTs(19, 0, "2026-12-18"),
    });
    const resolved = resolveMealTimestampForDate(backdatedDinner, selectedDate);
    expect(resolved.getFullYear()).toBe(2026);
    expect(resolved.getMonth()).toBe(11);
    expect(resolved.getDate()).toBe(17);
    expect(resolved.getHours()).toBe(19);
    expect(resolved.getMinutes()).toBe(0);

    // Multi-meal false-positive check:
    // Heavy dinner at 6:00 PM (requires 3.75h -> clears at 9:45 PM),
    // followed by a light snack at 9:00 PM (requires 2.0h -> clears at 11:00 PM).
    // User sleeps at 11:30 PM -> cleared BOTH meals -> NO false positive lateMealConflict!
    const earlyHeavyDinner = makeMeal({
      id: "m_heavy",
      slot: "dinner",
      kcal: 820,
      fat_g: 32,
      protein_g: 38,
      carbs_g: 85,
      fiber_g: 11,
      timestamp: localTs(18, 0),
    });
    const eveningLightSnack = makeMeal({
      id: "m_snack",
      slot: "snack",
      kcal: 140,
      fat_g: 3,
      protein_g: 4,
      carbs_g: 22,
      fiber_g: 2,
      timestamp: localTs(21, 0),
    });

    const logged = makeSleepEntry({
      date: selectedDate,
      duration_hours: 7.5,
      bedtime_hhmm: "23:30",
      wake_time_hhmm: "07:00",
    });

    const multiAlignment = computeDigestionAlignedSleep({
      selectedDate,
      meals: [earlyHeavyDinner, eveningLightSnack],
      profile,
      recommended,
      loggedSleep: logged,
    });

    expect(multiAlignment.lateMealConflict).toBe(false);
    expect(multiAlignment.mealToBedGapHours).toBe(2.5);
    expect(multiAlignment.requiredBufferHours).toBe(2.0);
  });
});

describe("M1: Actual vs. expected sleep comparison, effects & solutions", () => {
  const selectedDate = "2026-12-17";
  const localTs = (h: number, m: number) => {
    const [y, mo, d] = selectedDate.split("-").map(Number);
    return new Date(y, mo - 1, d, h, m, 0, 0).toISOString();
  };

  it("classifies severe_deficit, mild_deficit, aligned, surplus (including age >= 65 boundary), and late_meal_conflict", () => {
    const adultProfile = makeProfile({ age: 30, target_wake_time: "07:00", goal_type: "maintain", goal_pace_kg_per_week: 0 });
    const adultRec = computeRecommendedSleepDuration({ profile: adultProfile }); // 7.75h
    const earlyDinner = makeMeal({
      slot: "dinner",
      kcal: 550,
      fat_g: 16,
      protein_g: 28,
      carbs_g: 65,
      fiber_g: 8,
      timestamp: localTs(19, 0),
    });

    const cleanAlignment = (sleep: SleepEntry) =>
      computeDigestionAlignedSleep({
        selectedDate,
        meals: [earlyDinner],
        profile: adultProfile,
        recommended: adultRec,
        loggedSleep: sleep,
      });

    // 1. Severe deficit (5.5h vs 7.75h = -2.25h)
    const severeSleep = makeSleepEntry({ duration_hours: 5.5, bedtime_hhmm: "01:30", wake_time_hhmm: "07:00" });
    const severe = evaluateSleepComparison({
      loggedSleep: severeSleep,
      recommended: adultRec,
      alignment: cleanAlignment(severeSleep),
      profile: adultProfile,
      exercises: [makeExercise({ kcal: 300, duration_minutes: 40 })],
    });
    expect(severe.durationStatus).toBe("severe_deficit");
    expect(severe.status).toBe("severe_deficit");
    expect(severe.effects.some((e) => /cortisol|ghrelin|insulin/i.test(e))).toBe(true);
    expect(severe.solutions.some((s) => /power nap|3:00 PM/i.test(s))).toBe(true);

    // 2. Mild deficit (7.0h vs 7.75h = -0.75h)
    const mildSleep = makeSleepEntry({ duration_hours: 7.0, bedtime_hhmm: "00:00", wake_time_hhmm: "07:00" });
    const mild = evaluateSleepComparison({
      loggedSleep: mildSleep,
      recommended: adultRec,
      alignment: cleanAlignment(mildSleep),
      profile: adultProfile,
    });
    expect(mild.durationStatus).toBe("mild_deficit");
    expect(mild.status).toBe("mild_deficit");
    expect(mild.effects.some((e) => /fatigue|exertion|glycemic/i.test(e))).toBe(true);
    expect(mild.solutions.some((s) => /earlier by 45 min/i.test(s))).toBe(true);

    // 3. Aligned (7.75h vs 7.75h = 0h, no late meal conflict)
    const alignedSleep = makeSleepEntry({ duration_hours: 7.75, bedtime_hhmm: "23:15", wake_time_hhmm: "07:00" });
    const aligned = evaluateSleepComparison({
      loggedSleep: alignedSleep,
      recommended: adultRec,
      alignment: cleanAlignment(alignedSleep),
      profile: adultProfile,
    });
    expect(aligned.durationStatus).toBe("aligned");
    expect(aligned.status).toBe("aligned");
    expect(aligned.hasLateMealConflict).toBe(false);
    expect(aligned.effects.some((e) => /balanced|slow-wave|insulin/i.test(e))).toBe(true);

    // 4. Surplus for age >= 65 at 8.75h boundary (healthyRange.max = 8.0, surplusCeiling = 8.5, even when recommendedHours = 8.0 -> delta = +0.75 < 1.0)
    const seniorProfile = makeProfile({ age: 70, target_wake_time: "07:00", goal_type: "maintain", goal_pace_kg_per_week: 0 });
    const seniorRec = computeRecommendedSleepDuration({
      profile: seniorProfile,
      exercises: [makeExercise({ kcal: 400, duration_minutes: 40, intensity: "vigorous" })],
    }); // 7.5 + 0.5 = 8.0h
    expect(seniorRec.recommendedHours).toBe(8.0);
    const seniorSurplusSleep = makeSleepEntry({ duration_hours: 8.75, bedtime_hhmm: "22:15", wake_time_hhmm: "07:00" });
    const seniorSurplus = evaluateSleepComparison({
      loggedSleep: seniorSurplusSleep,
      recommended: seniorRec,
      alignment: computeDigestionAlignedSleep({
        selectedDate,
        meals: [earlyDinner],
        profile: seniorProfile,
        recommended: seniorRec,
        loggedSleep: seniorSurplusSleep,
      }),
      profile: seniorProfile,
    });
    expect(seniorSurplus.durationStatus).toBe("surplus");
    expect(seniorSurplus.status).toBe("surplus");
    expect(seniorSurplus.effects.some((e) => /inertia|circadian/i.test(e))).toBe(true);

    // 5. Late-meal conflict standalone (duration aligned, late heavy dinner at 10:00 PM, bed at 11:15 PM)
    const lateHeavyDinner = makeMeal({
      slot: "dinner",
      kcal: 850,
      fat_g: 34,
      protein_g: 36,
      carbs_g: 90,
      fiber_g: 10,
      timestamp: localTs(22, 0),
    });
    const lateMealAlignedSleep = makeSleepEntry({ duration_hours: 7.75, bedtime_hhmm: "23:15", wake_time_hhmm: "07:00" });
    const lateConflictOnly = evaluateSleepComparison({
      loggedSleep: lateMealAlignedSleep,
      recommended: adultRec,
      alignment: computeDigestionAlignedSleep({
        selectedDate,
        meals: [lateHeavyDinner],
        profile: adultProfile,
        recommended: adultRec,
        loggedSleep: lateMealAlignedSleep,
      }),
      profile: adultProfile,
    });
    expect(lateConflictOnly.durationStatus).toBe("aligned");
    expect(lateConflictOnly.hasLateMealConflict).toBe(true);
    expect(lateConflictOnly.status).toBe("late_meal_conflict");
    expect(lateConflictOnly.effects.some((e) => /reflux|GERD|thermogenesis|melatonin/i.test(e))).toBe(true);

    // 6. Co-occurring severe_deficit + late_meal_conflict appends late-meal guidance
    const combinedSleep = makeSleepEntry({ duration_hours: 5.5, bedtime_hhmm: "23:30", wake_time_hhmm: "05:00" });
    const combined = evaluateSleepComparison({
      loggedSleep: combinedSleep,
      recommended: adultRec,
      alignment: computeDigestionAlignedSleep({
        selectedDate,
        meals: [lateHeavyDinner],
        profile: adultProfile,
        recommended: adultRec,
        loggedSleep: combinedSleep,
      }),
      profile: adultProfile,
    });
    expect(combined.status).toBe("severe_deficit");
    expect(combined.hasLateMealConflict).toBe(true);
    expect(combined.effects.some((e) => /cortisol/i.test(e))).toBe(true);
    expect(combined.effects.some((e) => /GERD|reflux/i.test(e))).toBe(true);
    expect(combined.solutions.some((s) => /left side|post-meal walk/i.test(s))).toBe(true);

    // Verify zero raw 24h clock strings across all generated outputs
    for (const res of [severe, mild, aligned, seniorSurplus, lateConflictOnly, combined]) {
      expectStrict12hClocksOnly(res.summary);
      for (const eff of res.effects) expectStrict12hClocksOnly(eff);
      for (const sol of res.solutions) expectStrict12hClocksOnly(sol);
    }
  });
});
