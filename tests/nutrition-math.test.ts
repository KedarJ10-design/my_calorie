import { describe, expect, it } from "vitest";
import {
  calculateBmi,
  calculateBmr,
  calculateMacroTargets,
  calculateTdee,
  computeGoalRecommendation,
  GOAL_TYPE_PRESETS,
  kgToLbs,
  lbsToKg,
} from "@/lib/nutrition/goals";
import { buildGeminiUrl } from "@/lib/ai/gemini";
import { generateGroundedNutritionInsights } from "@/lib/ai/insights";
import { computeMetCalories, lookupMetActivity } from "@/lib/nutrition/met-db";
import {
  computeMealTotals,
  enforceAtwaterCoherence,
  groundMealItem,
  recalculateMealCard,
  scaleMealItemSafely,
} from "@/lib/nutrition/grounding";
import { buildMealLogFromCandidates, parseNaturalLanguageDeterministic } from "@/lib/nutrition/nl-parser";
import { UserProfileSchema } from "@/types/nutrition";

describe("Nutrition Math, Goals & Zero-Out Edit Guards", () => {
  it("computes Mifflin-St Jeor BMR and TDEE accurately", () => {
    const bmrMale = calculateBmr({ weight_kg: 75, height_cm: 175, age: 30, sex: "male" });
    // 750 + 1093.75 - 150 + 5 = 1698.75 -> 1699
    expect(bmrMale).toBe(1699);

    const bmrFemale = calculateBmr({ weight_kg: 60, height_cm: 163, age: 28, sex: "female" });
    // 600 + 1018.75 - 140 - 161 = 1317.75 -> 1318
    expect(bmrFemale).toBe(1318);

    const tdee = calculateTdee({
      weight_kg: 75,
      height_cm: 175,
      age: 30,
      sex: "male",
      activity_level: "moderate",
    });
    expect(tdee).toBe(Math.round(1699 * 1.55));
  });

  it("ensures macro split percentages always sum to 100%", () => {
    for (const diet of ["balanced", "high_protein", "low_carb", "keto", "vegetarian", "vegan"] as const) {
      const res = calculateMacroTargets(2000, diet);
      expect(res.splitPct.carbs + res.splitPct.protein + res.splitPct.fat).toBe(100);
      expect(res.carbs).toBeGreaterThan(0);
      expect(res.protein).toBeGreaterThan(0);
      expect(res.fat).toBeGreaterThan(0);
    }
  });

  it("triggers safe calorie floor warning below 1200 female / 1500 male or >1000 deficit", () => {
    const unsafeFemale = computeGoalRecommendation({
      weight_kg: 58,
      height_cm: 162,
      age: 27,
      sex: "female",
      activity_level: "light",
      goal_pace_kg_per_week: -0.5,
      diet_preference: "balanced",
      manual_calorie_override: 1100,
    });
    expect(unsafeFemale.validation.daily_target_validation.calorie_floor_warning).toBe(true);
    expect(unsafeFemale.validation.daily_target_validation.sex_floor_kcal).toBe(1200);

    const safeMale = computeGoalRecommendation({
      weight_kg: 75,
      height_cm: 175,
      age: 30,
      sex: "male",
      activity_level: "moderate",
      goal_pace_kg_per_week: -0.4,
      diet_preference: "high_protein",
    });
    expect(safeMale.validation.daily_target_validation.calorie_floor_warning).toBe(false);
  });

  it("computes MET exercise calories deterministically", () => {
    // 7.3 * 75 * (45/60) = 410.625 -> 411
    expect(computeMetCalories({ metValue: 7.3, weightKg: 75, durationMinutes: 45 })).toBe(411);
    const tennis = lookupMetActivity("45 minutes tennis");
    expect(tennis.record.met_code).toBe("15675");
    expect(tennis.metValue).toBe(7.3);
  });

  it("converts kg and lbs cleanly", () => {
    expect(kgToLbs(70)).toBeCloseTo(154.3, 1);
    expect(lbsToKg(154.3)).toBeCloseTo(70.0, 1);
  });

  it("enforces Atwater macro-to-calorie coherence on drifted LLM estimates", () => {
    const drifted = enforceAtwaterCoherence({
      calories_kcal: 950, // way off from 20*4 + 20*4 + 10*9 = 250
      carbs_g: 20,
      protein_g: 20,
      fat_g: 10,
    });
    expect(drifted.coherent).toBe(false);
    expect(drifted.calories_kcal).toBe(250);
  });

  it("prevents quantity zero-out bugs and scales 2 oz -> 5.5 oz steak proportionally", () => {
    const steakItem = groundMealItem({ item_name: "flank steak", quantity: 2, unit: "oz" }, 0);
    expect(() => scaleMealItemSafely(steakItem, 0)).toThrow();
    expect(() => scaleMealItemSafely(steakItem, -2)).toThrow();
    expect(() => scaleMealItemSafely(steakItem, Number.NaN)).toThrow();

    const scaled = scaleMealItemSafely(steakItem, 5.5);
    expect(scaled.quantity).toBe(5.5);
    expect(scaled.calories_kcal).toBe(Math.round(steakItem.calories_kcal * (5.5 / 2)));
    expect(scaled.protein_g).toBeCloseTo(steakItem.protein_g * (5.5 / 2), 0);

    const profile = UserProfileSchema.parse({});
    const meal = buildMealLogFromCandidates({
      prompt: "2 oz flank steak",
      candidates: [{ item_name: "flank steak", quantity: 2, unit: "oz" }],
      profile,
      executionMode: "deterministic_replay",
    });
    const updated = recalculateMealCard(meal, [scaled], profile);
    expect(updated.meal_totals).toEqual(computeMealTotals([scaled]));
  });

  it("computes BMI categories, healthy ranges, and weight gain/loss recommendations accurately", () => {
    const under = calculateBmi(50, 175); // 16.3
    expect(under.category).toBe("underweight");
    expect(under.recommendedGoal).toBe("weight_gain");
    expect(under.recommendedPaceKgPerWeek).toBeGreaterThan(0);

    const healthy = calculateBmi(68, 175); // 22.2
    expect(healthy.category).toBe("normal");
    expect(healthy.recommendedGoal).toBe("muscle_gain");
    expect(healthy.healthyRangeKg.min).toBeCloseTo(56.7, 0);
    expect(healthy.healthyRangeKg.max).toBeCloseTo(76.3, 0);

    const over = calculateBmi(84, 175); // 27.4
    expect(over.category).toBe("overweight");
    expect(over.recommendedGoal).toBe("fat_loss");
    expect(over.recommendedPaceKgPerWeek).toBeLessThan(0);

    const obese = calculateBmi(100, 175); // 32.7
    expect(obese.category).toBe("obese");
    expect(obese.recommendedGoal).toBe("weight_loss");
    expect(obese.recommendedPaceKgPerWeek).toBeLessThan(0);

    expect(Object.keys(GOAL_TYPE_PRESETS)).toEqual([
      "weight_loss",
      "fat_loss",
      "maintain",
      "weight_gain",
      "muscle_gain",
    ]);

    const insights = generateGroundedNutritionInsights({
      meals: [],
      profile: UserProfileSchema.parse({ weight_kg: 84, height_cm: 175, goal_type: "fat_loss" }),
    });
    expect(insights.insights[0]?.category).toBe("bmi_goal");
    expect(insights.insights[0]?.title).toContain("Fat Reduce");

    expect(buildGeminiUrl("gemini-3.5-flash-lite", "AQ.testkey")).toContain(
      "generativelanguage.googleapis.com"
    );
    expect(buildGeminiUrl("gemini-3.5-flash-lite", "AIzaTestKey")).toContain(
      "generativelanguage.googleapis.com"
    );
  });

  it("parses Indian gm units, matki sabji, cake, and gajar halva spelling accurately", () => {
    const profile = UserProfileSchema.parse({});
    const res = parseNaturalLanguageDeterministic({
      prompt: "1 roti with 100 gm matki sabji + 100 gram of cake+ 200 grams of gajar halva",
      profile,
      executionMode: "deterministic_replay",
    });

    expect(res.entry_type).toBe("meal");
    if (res.entry_type !== "meal") return;

    expect(res.items.length).toBe(4);
    expect(res.items.some((i) => /roti/i.test(i.item_name))).toBe(true);
    expect(res.items.some((i) => /matki/i.test(i.item_name) && i.grams_estimated === 100)).toBe(true);
    expect(res.items.some((i) => /cake/i.test(i.item_name) && !/ice cream/i.test(i.item_name) && i.grams_estimated === 100)).toBe(true);
    expect(res.items.some((i) => /gajar/i.test(i.item_name) && i.grams_estimated === 200)).toBe(true);
    expect(res.meal_totals.calories_kcal).toBeGreaterThanOrEqual(1100);
    expect(res.meal_totals.calories_kcal).toBeLessThanOrEqual(1260);
  });
});
