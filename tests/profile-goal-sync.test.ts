import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import {
  applyProfileUpdateToDiary,
  computeSuggestedWaterGoalMl,
  getLatestWeightEntry,
  sanitizeProfilePatch,
  upsertWeightEntry,
} from "@/lib/nutrition/profile-sync";
import { createSeedDiaryState } from "@/lib/storage";
import { DiaryStateSchema } from "@/types/nutrition";

describe("Goal & Profile Update State Synchronization (BUG-001..BUG-006)", () => {
  it("syncs weight_kg updates from GoalModal into diary.weights and keeps chronological order (BUG-001)", () => {
    const seed = createSeedDiaryState("user_1");
    const today = getLatestWeightEntry(seed.weights)?.recorded_at ?? Object.keys(seed.meals_by_date)[0];

    const updated = applyProfileUpdateToDiary(
      seed,
      {
        weight_kg: 93,
        target_weight_kg: 80,
        height_cm: 176,
        age: 23,
        goal_type: "weight_loss",
        goal_pace_kg_per_week: -0.7,
        daily_calorie_target: 2206,
        macro_targets_g: { carbs: 248, protein: 138, fat: 74 },
        diet_preference: "vegetarian",
      },
      today
    );

    expect(updated.profile.weight_kg).toBe(93);
    expect(updated.profile.target_weight_kg).toBe(80);
    const latest = getLatestWeightEntry(updated.weights);
    expect(latest?.weight_kg).toBe(93);
    expect(latest?.recorded_at).toBe(today);

    // Updating weight again on the same day updates in-place instead of appending duplicate points
    const countBefore = updated.weights.length;
    const updatedAgain = applyProfileUpdateToDiary(updated, { weight_kg: 92.4 }, today);
    expect(updatedAgain.weights.length).toBe(countBefore);
    expect(getLatestWeightEntry(updatedAgain.weights)?.weight_kg).toBe(92.4);

    // Updating current weight while viewing a past date still anchors latest weight to today
    const pastUpdated = applyProfileUpdateToDiary(updatedAgain, { weight_kg: 91.5 }, "2020-01-01");
    expect(getLatestWeightEntry(pastUpdated.weights)?.weight_kg).toBe(91.5);
    expect(getLatestWeightEntry(pastUpdated.weights)?.recorded_at).toBe(today);

    // Output always satisfies DiaryStateSchema for PUT /api/v1/diary
    expect(DiaryStateSchema.safeParse(pastUpdated).success).toBe(true);
  });

  it("handles out-of-order weight dates chronologically when selecting latest weight", () => {
    const unordered = [
      { id: "w_new", weight_kg: 93.0, recorded_at: "2026-12-18" },
      { id: "w_old", weight_kg: 74.2, recorded_at: "2026-12-10" },
    ];
    expect(getLatestWeightEntry(unordered)?.weight_kg).toBe(93.0);

    const upserted = upsertWeightEntry(unordered, {
      id: "w_mid",
      weightKg: 85.5,
      recordedAt: "2026-12-14",
    });
    expect(upserted.map((w) => w.recorded_at)).toEqual([
      "2026-12-10",
      "2026-12-14",
      "2026-12-18",
    ]);
    expect(getLatestWeightEntry(upserted)?.weight_kg).toBe(93.0);
  });

  it("recalculates daily_goal_percentages on selectedDate meals when daily targets change (BUG-004)", () => {
    const seed = createSeedDiaryState("user_1");
    const today = Object.keys(seed.meals_by_date)[0];
    expect(today).toBeTruthy();

    const firstMeal = seed.meals_by_date[today][0];
    const updated = applyProfileUpdateToDiary(
      seed,
      {
        daily_calorie_target: 3000,
        macro_targets_g: { carbs: 300, protein: 225, fat: 100 },
      },
      today
    );

    const updatedMeal = updated.meals_by_date[today][0];
    const expectedPct = Number(((firstMeal.meal_totals.calories_kcal / 3000) * 100).toFixed(1));
    expect(updatedMeal.daily_goal_percentages.calories_pct).toBe(expectedPct);
  });

  it("clamps and sanitizes out-of-range or decimal age profile patches so PUT /api/v1/diary never silently fails (BUG-002)", () => {
    const sanitized = sanitizeProfilePatch({
      weight_kg: 999,
      target_weight_kg: 5,
      height_cm: 50,
      age: 23.7,
      daily_calorie_target: 400,
      water_goal_ml: 12000,
      goal_pace_kg_per_week: -2.5,
    });

    expect(sanitized.weight_kg).toBe(350);
    expect(sanitized.target_weight_kg).toBe(25);
    expect(sanitized.height_cm).toBe(100);
    expect(sanitized.age).toBe(24);
    expect(Number.isInteger(sanitized.age)).toBe(true);
    expect(sanitized.daily_calorie_target).toBe(800);
    expect(sanitized.water_goal_ml).toBe(8000);
    expect(sanitized.goal_pace_kg_per_week).toBe(-1);

    const seed = createSeedDiaryState("user_1");
    const updated = applyProfileUpdateToDiary(seed, sanitized, "2026-12-18");
    expect(DiaryStateSchema.safeParse(updated).success).toBe(true);
  });

  it("computes realistic suggested water goals scaled to body weight", () => {
    expect(computeSuggestedWaterGoalMl(93)).toBe(3250);
    expect(computeSuggestedWaterGoalMl(60)).toBe(2100);
    expect(computeSuggestedWaterGoalMl(35)).toBe(1500);
    expect(computeSuggestedWaterGoalMl(200)).toBe(5000);
  });

  it("keeps WeightTrendCard, TogetherCard, GoalModal, and MealTimeline free of the audited state-sync bugs", () => {
    const root = process.cwd();
    const weightCard = fs.readFileSync(
      path.join(root, "src/components/studio/WeightTrendCard.tsx"),
      "utf8"
    );
    const togetherCard = fs.readFileSync(
      path.join(root, "src/components/studio/TogetherCard.tsx"),
      "utf8"
    );
    const goalModal = fs.readFileSync(
      path.join(root, "src/components/studio/modals/GoalModal.tsx"),
      "utf8"
    );
    const mealTimeline = fs.readFileSync(
      path.join(root, "src/components/studio/MealTimeline.tsx"),
      "utf8"
    );

    // BUG-001: WeightTrendCard prioritizes diary?.profile.weight_kg over stale raw array tail
    expect(weightCard).toContain("diary?.profile.weight_kg ?? latestWeight?.weight_kg");
    // BUG-002: GoalModal no longer snaps empty numeric inputs to hardcoded fallback mid-keystroke
    expect(goalModal).not.toContain("Number(e.target.value) || f.fallback");
    // BUG-003 & BUG-004: TogetherCard waits for post-save lastSyncedAt and uses real partner targets
    expect(togetherCard).toContain("lastSyncedAt");
    expect(togetherCard).toContain("p.protein_target_g");
    expect(togetherCard).toContain("p.water_goal_ml");
    // BUG-004: MealTimeline calculates Move goal % live against current profile target
    expect(mealTimeline).toContain("diary?.profile.daily_calorie_target");
  });
});
