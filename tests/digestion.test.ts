import { describe, expect, it } from "vitest";
import {
  computeDayDigestionSummary,
  computeSleepSuggestion,
  formatClock12h,
  formatDurationCompact,
  formatHHMMTo12h,
  getMealDigestionBoost,
  predictMealDigestion,
} from "@/lib/nutrition/digestion";
import type { ExerciseLogResponse, MealLogResponse } from "@/types/nutrition";

function makeMeal(overrides: {
  kcal: number;
  fat_g: number;
  protein_g: number;
  carbs_g: number;
  fiber_g: number;
  timestamp: string;
}): MealLogResponse {
  return {
    entry_id: "m_test",
    entry_type: "meal",
    execution_mode: "deterministic_replay",
    source_prompt: "Test meal",
    inferred_meal_slot: "lunch",
    items: [
      {
        item_id: "i_1",
        item_name: "Test Food",
        quantity: 1,
        unit: "serving",
        portion_description: "1 serving",
        grams_estimated: 150,
        calories_kcal: overrides.kcal,
        carbs_g: overrides.carbs_g,
        protein_g: overrides.protein_g,
        fat_g: overrides.fat_g,
        micronutrients: {
          fiber_g: overrides.fiber_g,
          sugar_g: 2,
          net_carbs_g: Math.max(0, overrides.carbs_g - overrides.fiber_g),
          sodium_mg: 200,
          vitamins_summary: ["Iron"],
        },
        confidence_score: 0.9,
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
      sugar_g: 2,
      net_carbs_g: Math.max(0, overrides.carbs_g - overrides.fiber_g),
      sodium_mg: 200,
    },
    daily_goal_percentages: { calories_pct: 25, carbs_pct: 25, protein_pct: 25, fat_pct: 25 },
    review_guidance: { needs_user_review: false, caveat: "" },
    safety_flags: { medical_disclaimer_shown: true, non_food_rejected: false },
    metadata: {
      timestamp: overrides.timestamp,
      editable: true,
      last_edited_at: null,
    },
  };
}

function makeExercise(burnedKcal: number): ExerciseLogResponse {
  return {
    entry_id: "ex_test",
    entry_type: "exercise",
    execution_mode: "deterministic_replay",
    source_prompt: "30 min brisk walk",
    activity_normalized: "Walking, brisk",
    duration_minutes: 30,
    distance_km: null,
    intensity: "moderate",
    met_value: 4.3,
    user_weight_kg_used: 74,
    calories_burned_kcal: burnedKcal,
    ai_rationale: "MET estimate",
    confidence_score: 0.9,
    provenance: {
      source: "Compendium_Physical_Activities_MET",
      met_code: "17200",
      match_method: "exact_grounded",
    },
    metadata: {
      timestamp: "2026-12-17T12:00:00.000Z",
      editable: true,
      last_edited_at: null,
    },
  };
}

describe("Meal digestion prediction & workout kcal reduction", () => {
  it("predicts longer digestion for heavy high-fat Indian thali than a light snack, clamped to [60, 360] min", () => {
    const baseTime = new Date("2026-12-17T13:00:00.000Z");
    const lightSnack = makeMeal({
      kcal: 120,
      carbs_g: 22,
      protein_g: 3,
      fat_g: 2,
      fiber_g: 1,
      timestamp: baseTime.toISOString(),
    });
    const heavyThali = makeMeal({
      kcal: 850,
      carbs_g: 85,
      protein_g: 38,
      fat_g: 36,
      fiber_g: 14,
      timestamp: baseTime.toISOString(),
    });

    const snackPred = predictMealDigestion(lightSnack, baseTime);
    const thaliPred = predictMealDigestion(heavyThali, baseTime);

    expect(snackPred.totalMinutes).toBeGreaterThanOrEqual(60);
    expect(thaliPred.totalMinutes).toBeLessThanOrEqual(360);
    expect(thaliPred.totalMinutes).toBeGreaterThan(snackPred.totalMinutes + 90);
    expect(thaliPred.paceNote).toMatch(/fat/i);
  });

  it("handles scheduled, mid-window digesting (smoothstep S-curve), and fully digested states accurately", () => {
    const eatenAt = new Date("2026-12-17T12:00:00.000Z");
    const meal = makeMeal({
      kcal: 500,
      carbs_g: 55,
      protein_g: 25,
      fat_g: 18,
      fiber_g: 8,
      timestamp: eatenAt.toISOString(),
    });

    const beforeEaten = new Date(eatenAt.getTime() - 15 * 60_000);
    const scheduled = predictMealDigestion(meal, beforeEaten);
    expect(scheduled.status).toBe("scheduled");
    expect(scheduled.digestedKcal).toBe(0);
    expect(scheduled.remainingKcal).toBe(500);
    expect(scheduled.digestedPct).toBe(0);

    const halfTime = new Date(eatenAt.getTime() + (scheduled.totalMinutes / 2) * 60_000);
    const mid = predictMealDigestion(meal, halfTime);
    expect(mid.status).toBe("digesting");
    expect(mid.digestedPct).toBe(50);
    expect(mid.digestedKcal).toBe(250);
    expect(mid.digestedKcal + mid.remainingKcal).toBe(500);
    expect(mid.minutesLeft).toBeGreaterThan(0);

    const afterDone = new Date(eatenAt.getTime() + (scheduled.totalMinutes + 30) * 60_000);
    const done = predictMealDigestion(meal, afterDone);
    expect(done.status).toBe("digested");
    expect(done.digestedPct).toBe(100);
    expect(done.digestedKcal).toBe(500);
    expect(done.remainingKcal).toBe(0);
    expect(done.minutesLeft).toBe(0);
  });

  it("reduces daily netKcal and netAbsorbedKcal by workout burn and clamps at 0", () => {
    const now = new Date("2026-12-17T14:00:00.000Z");
    const breakfast = makeMeal({
      kcal: 450,
      carbs_g: 50,
      protein_g: 20,
      fat_g: 15,
      fiber_g: 4,
      timestamp: "2026-12-17T08:00:00.000Z", // fully digested by 14:00
    });
    const lunch = makeMeal({
      kcal: 650,
      carbs_g: 65,
      protein_g: 32,
      fat_g: 24,
      fiber_g: 10,
      timestamp: "2026-12-17T13:00:00.000Z", // actively digesting at 14:00
    });

    const summary = computeDayDigestionSummary([breakfast, lunch], [makeExercise(400)], now);
    expect(summary.totalEatenKcal).toBe(1100);
    expect(summary.workoutBurnedKcal).toBe(400);
    expect(summary.netKcal).toBe(700);
    expect(summary.totalDigestedKcal).toBeGreaterThan(450);
    expect(summary.totalDigestedKcal).toBeLessThan(1100);
    expect(summary.totalStillDigestingKcal).toBe(summary.totalEatenKcal - summary.totalDigestedKcal);
    expect(summary.netAbsorbedKcal).toBe(Math.max(0, summary.totalDigestedKcal - 400));
    expect(summary.nextClearAtLabel).toBeTruthy();

    // Huge workout clamps netKcal to 0 (never negative)
    const hugeWorkoutSummary = computeDayDigestionSummary([breakfast], [makeExercise(900)], now);
    expect(hugeWorkoutSummary.netKcal).toBe(0);
    expect(hugeWorkoutSummary.netAbsorbedKcal).toBe(0);
    expect(hugeWorkoutSummary.nextClearAtLabel).toBeNull();
  });

  it("formats compact durations cleanly", () => {
    expect(formatDurationCompact(45)).toBe("45m");
    expect(formatDurationCompact(120)).toBe("2h");
    expect(formatDurationCompact(135)).toBe("2h 15m");
  });

  it("formats clock times strictly in 12-hour AM/PM format", () => {
    expect(formatHHMMTo12h("00:00")).toBe("12:00 AM");
    expect(formatHHMMTo12h("09:05")).toBe("9:05 AM");
    expect(formatHHMMTo12h("12:30")).toBe("12:30 PM");
    expect(formatHHMMTo12h("13:30")).toBe("1:30 PM");
    expect(formatHHMMTo12h("22:45")).toBe("10:45 PM");

    const sample = formatClock12h(new Date(2026, 11, 17, 22, 15));
    expect(sample).toMatch(/^10:15\s*PM$/i);
    const morning = formatClock12h(new Date(2026, 11, 17, 8, 5));
    expect(morning).toMatch(/^8:05\s*AM$/i);
  });

  it("aligns sleep suggestion with digestion clearance (null when empty, later for heavy dinner, wait vs ready)", () => {
    const dinnerTime = new Date("2026-12-17T20:00:00.000Z");
    expect(computeSleepSuggestion([], dinnerTime)).toBeNull();

    const lightSnack = makeMeal({
      kcal: 160,
      carbs_g: 25,
      protein_g: 5,
      fat_g: 3,
      fiber_g: 2,
      timestamp: dinnerTime.toISOString(),
    });
    const heavyDinner = makeMeal({
      kcal: 820,
      carbs_g: 80,
      protein_g: 36,
      fat_g: 34,
      fiber_g: 12,
      timestamp: dinnerTime.toISOString(),
    });

    const atNineThirty = new Date("2026-12-17T21:30:00.000Z");
    const snackSleep = computeSleepSuggestion([lightSnack], atNineThirty);
    const dinnerSleep = computeSleepSuggestion([heavyDinner], atNineThirty);

    expect(snackSleep).not.toBeNull();
    expect(dinnerSleep).not.toBeNull();
    expect(new Date(dinnerSleep!.sleepReadyIso).getTime()).toBeGreaterThan(
      new Date(snackSleep!.sleepReadyIso).getTime()
    );
    expect(dinnerSleep!.status).toBe("wait");
    expect(dinnerSleep!.minutesUntilReady).toBeGreaterThan(0);
    expect(dinnerSleep!.reason).toMatch(/reflux/i);

    const lateNight = new Date("2026-12-18T01:30:00.000Z");
    const readySleep = computeSleepSuggestion([heavyDinner], lateNight);
    expect(readySleep!.status).toBe("ready");
    expect(readySleep!.minutesUntilReady).toBe(0);
  });

  it("returns AI digestion_boost directly when present, and falls back to food/macro-aware tips", () => {
    const baseTime = new Date("2026-12-17T22:35:00.000Z").toISOString();
    const aiMeal: MealLogResponse = {
      ...makeMeal({
        kcal: 900,
        carbs_g: 120,
        protein_g: 22,
        fat_g: 34,
        fiber_g: 8,
        timestamp: baseTime,
      }),
      digestion_boost: {
        summary: "AI custom digestion summary.",
        source: "ai",
        tips: [
          {
            action_type: "walk",
            title: "15 min light stroll",
            detail: "Helps clear gajar halwa and cake steadily.",
          },
        ],
      },
    };
    const fromAi = getMealDigestionBoost(aiMeal);
    expect(fromAi.source).toBe("ai");
    expect(fromAi.tips[0]?.title).toBe("15 min light stroll");

    const sweetHeavyDinner: MealLogResponse = {
      ...makeMeal({
        kcal: 1175,
        carbs_g: 165,
        protein_g: 24,
        fat_g: 46,
        fiber_g: 11,
        timestamp: baseTime,
      }),
      inferred_meal_slot: "dinner",
      source_prompt: "1 roti with 100 gm matki sabji + 100 gram of cake + 200 grams of gajar halva",
      meal_totals: {
        calories_kcal: 1175,
        carbs_g: 165,
        protein_g: 24,
        fat_g: 46,
        fiber_g: 11,
        sugar_g: 85,
        net_carbs_g: 154,
        sodium_mg: 700,
      },
    };
    const fallbackBoost = getMealDigestionBoost(sweetHeavyDinner);
    expect(fallbackBoost.source).toBe("rule_based");
    expect(fallbackBoost.tips.length).toBeGreaterThanOrEqual(2);
    expect(fallbackBoost.tips.some((t) => t.action_type === "walk")).toBe(true);
    expect(fallbackBoost.tips.some((t) => t.action_type === "posture" || t.action_type === "drink")).toBe(true);

    const legumeMeal: MealLogResponse = {
      ...makeMeal({
        kcal: 380,
        carbs_g: 52,
        protein_g: 16,
        fat_g: 8,
        fiber_g: 9,
        timestamp: baseTime,
      }),
      source_prompt: "2 roti with 100 gm matki sabji",
    };
    const legumeBoost = getMealDigestionBoost(legumeMeal);
    expect(legumeBoost.source).toBe("rule_based");
    expect(legumeBoost.tips.some((t) => /ajwain|saunf/i.test(t.title + " " + t.detail))).toBe(true);
  });
});
