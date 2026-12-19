import { describe, expect, it } from "vitest";
import {
  calculateBmr,
  calculateMacroTargets,
  calculateTdee,
  computeGoalRecommendation,
  kgToLbs,
  lbsToKg,
} from "@/lib/nutrition/goals";
import {
  computeMealTotals,
  groundMealItem,
  matchFoodRecord,
} from "@/lib/nutrition/grounding";
import { computeMetCalories, lookupMetActivity } from "@/lib/nutrition/met-db";
import { parseNaturalLanguageDeterministic } from "@/lib/nutrition/nl-parser";
import { USDA_FOOD_DB } from "@/lib/nutrition/usda-db";
import {
  ExerciseLogResponseSchema,
  MealLogResponseSchema,
  UserProfileSchema,
} from "@/types/nutrition";

const profile = UserProfileSchema.parse({
  weight_kg: 74,
  height_cm: 175,
  age: 30,
  sex: "male",
  activity_level: "moderate",
});

describe("Nutrition, MET & Goal Calculation Benchmark Suite", () => {
  describe("1. Mifflin-St Jeor, TDEE, Macro Splits & Weight Conversions", () => {
    it("computes BMR and TDEE within ±1 kcal across male and female reference profiles", () => {
      const cases = [
        { weight_kg: 75, height_cm: 175, age: 30, sex: "male" as const, activity_level: "moderate" as const, bmr: 1699, tdee: 2633 },
        { weight_kg: 60, height_cm: 163, age: 28, sex: "female" as const, activity_level: "light" as const, bmr: 1318, tdee: 1812 },
        { weight_kg: 82, height_cm: 180, age: 35, sex: "male" as const, activity_level: "active" as const, bmr: 1775, tdee: 3062 },
        { weight_kg: 54, height_cm: 158, age: 24, sex: "female" as const, activity_level: "sedentary" as const, bmr: 1247, tdee: 1496 },
      ];

      for (const tc of cases) {
        expect(Math.abs(calculateBmr(tc) - tc.bmr)).toBeLessThanOrEqual(1);
        expect(Math.abs(calculateTdee(tc) - tc.tdee)).toBeLessThanOrEqual(1);
      }
    });

    it("guarantees macro splits sum to 100% across all 6 presets and custom .5 tie splits", () => {
      for (const diet of ["balanced", "high_protein", "low_carb", "keto", "vegetarian", "vegan"] as const) {
        const res = calculateMacroTargets(2000, diet);
        expect(res.splitPct.carbs + res.splitPct.protein + res.splitPct.fat).toBe(100);
        expect(res.carbs).toBeGreaterThan(0);
        expect(res.protein).toBeGreaterThan(0);
        expect(res.fat).toBeGreaterThan(0);
      }

      const tieSplit = calculateMacroTargets(2000, "custom", { carbs: 33.5, protein: 33.5, fat: 33 });
      expect(tieSplit.splitPct.carbs + tieSplit.splitPct.protein + tieSplit.splitPct.fat).toBe(100);

      const negSanitized = calculateMacroTargets(2000, "custom", { carbs: -10, protein: 50, fat: 50 });
      expect(negSanitized.splitPct.carbs + negSanitized.splitPct.protein + negSanitized.splitPct.fat).toBe(100);
      expect(negSanitized.splitPct.carbs).toBe(0);
    });

    it("enforces calorie floor warnings, clamps manual_calorie_override, and converts kg <-> lbs (±0.1)", () => {
      const femaleLow = computeGoalRecommendation({
        weight_kg: 58,
        height_cm: 162,
        age: 27,
        sex: "female",
        activity_level: "light",
        goal_pace_kg_per_week: -0.5,
        diet_preference: "balanced",
        manual_calorie_override: 1100,
      });
      expect(femaleLow.validation.daily_target_validation.calorie_floor_warning).toBe(true);
      expect(femaleLow.validation.daily_target_validation.sex_floor_kcal).toBe(1200);

      const maleLow = computeGoalRecommendation({
        weight_kg: 75,
        height_cm: 175,
        age: 30,
        sex: "male",
        activity_level: "moderate",
        goal_pace_kg_per_week: -0.5,
        diet_preference: "high_protein",
        manual_calorie_override: 1400,
      });
      expect(maleLow.validation.daily_target_validation.calorie_floor_warning).toBe(true);
      expect(maleLow.validation.daily_target_validation.sex_floor_kcal).toBe(1500);

      const steepDeficit = computeGoalRecommendation({
        weight_kg: 80,
        height_cm: 178,
        age: 29,
        sex: "male",
        activity_level: "active",
        goal_pace_kg_per_week: -0.5,
        diet_preference: "custom",
        custom_macro_split: { carbs: 40, protein: 35, fat: 25 },
        manual_calorie_override: 1600,
      });
      expect(steepDeficit.validation.daily_target_validation.calorie_floor_warning).toBe(true);

      const clampedLow = computeGoalRecommendation({
        weight_kg: 70,
        height_cm: 172,
        age: 30,
        sex: "male",
        activity_level: "moderate",
        goal_pace_kg_per_week: 0,
        diet_preference: "balanced",
        manual_calorie_override: 200,
      });
      expect(clampedLow.recommended_calories).toBe(800);

      expect(Math.abs(kgToLbs(72.5) - 159.8)).toBeLessThanOrEqual(0.1);
      expect(Math.abs(lbsToKg(160) - 72.6)).toBeLessThanOrEqual(0.1);
    });
  });

  describe("2. MET Exercise Calculations, Durations, Steps & Anti-False-Matching", () => {
    it("parses combined hours+min, 5k shorthand, light jog without double-discount, steps, and Indian sports accurately", () => {
      const walk90 = ExerciseLogResponseSchema.parse(
        parseNaturalLanguageDeterministic({
          prompt: "1 hr 30 min walk",
          profile,
          executionMode: "deterministic_replay",
        })
      );
      expect(walk90.duration_minutes).toBe(90);
      expect(Math.abs(walk90.calories_burned_kcal - computeMetCalories({ metValue: walk90.met_value, weightKg: 74, durationMinutes: 90 }))).toBeLessThanOrEqual(1);

      const run5k = ExerciseLogResponseSchema.parse(
        parseNaturalLanguageDeterministic({
          prompt: "5k run",
          profile,
          executionMode: "deterministic_replay",
        })
      );
      expect(run5k.distance_km).toBe(5);
      expect(run5k.met_value).toBe(9.8);

      const lightJog = ExerciseLogResponseSchema.parse(
        parseNaturalLanguageDeterministic({
          prompt: "3km light jog",
          profile,
          executionMode: "deterministic_replay",
        })
      );
      // Already light record (MET 7.0) must NOT be double-discounted by 0.82
      expect(lightJog.met_value).toBe(7.0);
      expect(lightJog.distance_km).toBe(3);

      const steps8k = ExerciseLogResponseSchema.parse(
        parseNaturalLanguageDeterministic({
          prompt: "8000 steps",
          profile,
          executionMode: "deterministic_replay",
        })
      );
      expect(steps8k.duration_minutes).toBe(80);
      expect(steps8k.distance_km).toBe(6);

      const cricket = lookupMetActivity("45 minutes cricket");
      expect(cricket.record.met_code).toBe("15150");
      expect(cricket.metValue).toBe(5.0);

      const badminton = lookupMetActivity("30 minutes badminton");
      expect(badminton.record.met_code).toBe("15030");
      expect(badminton.metValue).toBe(5.5);

      const surya = lookupMetActivity("20 minutes surya namaskar");
      expect(surya.record.met_code).toBe("02155");
      expect(surya.metValue).toBe(4.0);
    });

    it("prevents substring MET false-matches (spinach != Spin Class, allergy != Rowing)", () => {
      const spinach = parseNaturalLanguageDeterministic({
        prompt: "100g spinach",
        profile,
        executionMode: "deterministic_replay",
      });
      expect(spinach.entry_type).toBe("meal");

      const allergy = lookupMetActivity("allergy check");
      expect(allergy.record.met_code).not.toBe("02065");
    });
  });

  describe("3. Indian, Hinglish & Global Meal Benchmark with Explicit Tolerances", () => {
    const BENCHMARK_MEALS: Array<{
      prompt: string;
      minKcal: number;
      maxKcal: number;
      minProtein?: number;
      maxProtein?: number;
      expectedSlot?: "breakfast" | "lunch" | "dinner" | "snack";
      minItems?: number;
    }> = [
      {
        prompt: "2 phulka roti, 1 katori dal tadka, 100g paneer bhurji",
        minKcal: 550,
        maxKcal: 680,
        minProtein: 28,
        maxProtein: 42,
        minItems: 3,
      },
      {
        prompt: "1 bowl kanda poha, 2 boiled eggs, 1 cup masala chai",
        minKcal: 420,
        maxKcal: 580,
        minItems: 3,
      },
      {
        prompt: "100g dragonfruit",
        minKcal: 95,
        maxKcal: 220,
        minItems: 1,
      },
      {
        prompt: "250ml milk",
        minKcal: 110,
        maxKcal: 165,
        minItems: 1,
      },
      {
        prompt: "500 ml chaas",
        minKcal: 110,
        maxKcal: 180,
        minItems: 1,
      },
      {
        prompt: "2 ghee roti",
        minKcal: 220,
        maxKcal: 330,
        minItems: 1,
      },
      {
        prompt: "2 roti aur 1 katori rajma",
        minKcal: 320,
        maxKcal: 540,
        minItems: 2,
      },
      {
        prompt: "ek bowl poha aur teen idli",
        minKcal: 380,
        maxKcal: 620,
        minItems: 2,
      },
      {
        prompt: "chaar phulka aur do katori dal tadka",
        minKcal: 520,
        maxKcal: 850,
        minItems: 2,
      },
      {
        prompt: "aadha plate chicken biryani aur paanch pieces almonds",
        minKcal: 280,
        maxKcal: 420,
        minItems: 2,
      },
      {
        prompt: "dedh katori chole aur dhai roti",
        minKcal: 420,
        maxKcal: 720,
        minItems: 2,
      },
      {
        prompt: "subah 2 paratha makkhan ke sath",
        minKcal: 540,
        maxKcal: 860,
        expectedSlot: "breakfast",
        minItems: 2,
      },
      {
        prompt: "shaam ko 1 cutting chai",
        minKcal: 30,
        maxKcal: 80,
        expectedSlot: "snack",
        minItems: 1,
      },
    ];

    it.each(BENCHMARK_MEALS)("grounds '$prompt' within reference kcal/protein/slot bounds", (tc) => {
      const res = parseNaturalLanguageDeterministic({
        prompt: tc.prompt,
        profile,
        executionMode: "deterministic_replay",
      });
      const meal = MealLogResponseSchema.parse(res);
      expect(meal.meal_totals).toEqual(computeMealTotals(meal.items));
      if (tc.minItems) {
        expect(meal.items.length).toBeGreaterThanOrEqual(tc.minItems);
      }
      expect(
        meal.meal_totals.calories_kcal,
        `Got ${meal.meal_totals.calories_kcal} kcal for "${tc.prompt}"`
      ).toBeGreaterThanOrEqual(tc.minKcal);
      expect(
        meal.meal_totals.calories_kcal,
        `Got ${meal.meal_totals.calories_kcal} kcal for "${tc.prompt}"`
      ).toBeLessThanOrEqual(tc.maxKcal);

      if (tc.minProtein !== undefined) {
        expect(meal.meal_totals.protein_g).toBeGreaterThanOrEqual(tc.minProtein);
      }
      if (tc.maxProtein !== undefined) {
        expect(meal.meal_totals.protein_g).toBeLessThanOrEqual(tc.maxProtein);
      }
      if (tc.expectedSlot) {
        expect(meal.inferred_meal_slot).toBe(tc.expectedSlot);
      }
    });

    it("handles unsweetened chai vs regular masala chai and exact 250ml/500ml weights", () => {
      const regularChai = MealLogResponseSchema.parse(
        parseNaturalLanguageDeterministic({
          prompt: "1 cup masala chai",
          profile,
          executionMode: "deterministic_replay",
        })
      );
      const sugarFreeChai = MealLogResponseSchema.parse(
        parseNaturalLanguageDeterministic({
          prompt: "1 cup masala chai without sugar",
          profile,
          executionMode: "deterministic_replay",
        })
      );
      expect(sugarFreeChai.meal_totals.sugar_g).toBeLessThan(regularChai.meal_totals.sugar_g);
      expect(sugarFreeChai.meal_totals.calories_kcal).toBeLessThan(regularChai.meal_totals.calories_kcal);
      expect(sugarFreeChai.meal_totals.calories_kcal).toBeLessThanOrEqual(60);

      const milk250 = MealLogResponseSchema.parse(
        parseNaturalLanguageDeterministic({ prompt: "250ml milk", profile, executionMode: "deterministic_replay" })
      );
      expect(milk250.items[0].grams_estimated).toBe(250);

      const chaas500 = MealLogResponseSchema.parse(
        parseNaturalLanguageDeterministic({ prompt: "500 ml chaas", profile, executionMode: "deterministic_replay" })
      );
      expect(chaas500.items[0].grams_estimated).toBe(500);
    });

    it("ensures DB default_unit aligns with default_serving_g and prevents unit/name display glitches", () => {
      for (const rec of USDA_FOOD_DB) {
        if (rec.unit_grams && rec.unit_grams[rec.default_unit] !== undefined) {
          expect(rec.unit_grams[rec.default_unit], rec.fdc_id).toBe(rec.default_serving_g);
        }
      }

      for (const q of ["grilled salmon", "paneer", "turkey breast"]) {
        const grounded = groundMealItem({ item_name: q, quantity: 1, unit: "serving" }, 0);
        expect(grounded.portion_description).not.toMatch(/\b1\s+oz\s+\(1[1-9]\d\s*g\)/i);
        expect(grounded.portion_description).not.toMatch(/\b1\s+g\s+\(100\s*g\)/i);
      }
    });

    it("prevents false-matching for apple pie, egg noodle, coconut, and chicken fried rice", () => {
      const applePie = matchFoodRecord("apple pie");
      expect(applePie.record?.name.toLowerCase() ?? "").not.toBe("apple, raw");

      const eggNoodle = matchFoodRecord("egg noodle");
      expect(eggNoodle.record?.name.toLowerCase() ?? "").not.toContain("whole egg");

      const coconut = matchFoodRecord("coconut");
      expect(coconut.record?.name.toLowerCase() ?? "").not.toContain("chutney");

      const friedRice = matchFoodRecord("chicken fried rice");
      expect(friedRice.record?.name.toLowerCase() ?? "").not.toContain("pad thai");
      expect(friedRice.record?.name.toLowerCase() ?? "").not.toContain("chicken breast");
    });

    it("supports bidirectional mixed logs like '2 boiled eggs and then ran 5km'", () => {
      const res = parseNaturalLanguageDeterministic({
        prompt: "2 boiled eggs and then ran 5km",
        profile,
        executionMode: "deterministic_replay",
      });
      expect(res.entry_type).toBe("mixed");
      if (res.entry_type === "mixed") {
        expect(res.entries).toHaveLength(2);
        expect(res.entries[0].entry_type).toBe("meal");
        expect(res.entries[1].entry_type).toBe("exercise");
      }
    });

    it("grounds counted nuts, toned milk, tandoori roti, egg omelettes, dates, nimbu pani, and cold coffee accurately", () => {
      const cases: Array<{
        prompt: string;
        minKcal: number;
        maxKcal: number;
        expectedGrams?: number;
        expectedFdcId?: string;
        notMatch?: RegExp;
      }> = [
        { prompt: "5 almonds", minKcal: 30, maxKcal: 45, expectedGrams: 6 },
        { prompt: "paanch almonds", minKcal: 30, maxKcal: 45, expectedGrams: 6 },
        { prompt: "2 walnuts", minKcal: 45, maxKcal: 65 },
        { prompt: "10 cashews", minKcal: 75, maxKcal: 100 },
        { prompt: "250ml toned milk", minKcal: 115, maxKcal: 140, expectedGrams: 250, expectedFdcId: "171265", notMatch: /curd|dahi/i },
        { prompt: "2 tandoori roti", minKcal: 200, maxKcal: 250, expectedFdcId: "IFCT-055" },
        { prompt: "2 egg omelette", minKcal: 170, maxKcal: 210, expectedGrams: 120 },
        { prompt: "3 egg omelette", minKcal: 250, maxKcal: 310, expectedGrams: 180 },
        { prompt: "2 dates", minKcal: 50, maxKcal: 70, expectedGrams: 20 },
        { prompt: "1 glass nimbu pani", minKcal: 40, maxKcal: 70, expectedGrams: 250 },
        { prompt: "1 cup cold coffee", minKcal: 150, maxKcal: 210 },
      ];

      for (const tc of cases) {
        const meal = MealLogResponseSchema.parse(
          parseNaturalLanguageDeterministic({
            prompt: tc.prompt,
            profile,
            executionMode: "deterministic_replay",
          })
        );
        expect(
          meal.meal_totals.calories_kcal,
          `Got ${meal.meal_totals.calories_kcal} kcal for "${tc.prompt}"`
        ).toBeGreaterThanOrEqual(tc.minKcal);
        expect(
          meal.meal_totals.calories_kcal,
          `Got ${meal.meal_totals.calories_kcal} kcal for "${tc.prompt}"`
        ).toBeLessThanOrEqual(tc.maxKcal);
        if (tc.expectedGrams !== undefined) {
          expect(meal.items[0].grams_estimated, tc.prompt).toBe(tc.expectedGrams);
        }
        if (tc.expectedFdcId !== undefined) {
          expect(meal.items[0].provenance.fdc_id, tc.prompt).toBe(tc.expectedFdcId);
        }
        if (tc.notMatch) {
          expect(meal.items[0].item_name, tc.prompt).not.toMatch(tc.notMatch);
        }
      }

      const coldCoffeeRegular = MealLogResponseSchema.parse(
        parseNaturalLanguageDeterministic({
          prompt: "1 cup cold coffee",
          profile,
          executionMode: "deterministic_replay",
        })
      );
      const coldCoffeeUnsweetened = MealLogResponseSchema.parse(
        parseNaturalLanguageDeterministic({
          prompt: "1 cup cold coffee without sugar",
          profile,
          executionMode: "deterministic_replay",
        })
      );
      expect(coldCoffeeUnsweetened.meal_totals.sugar_g).toBeLessThan(coldCoffeeRegular.meal_totals.sugar_g);
      expect(coldCoffeeUnsweetened.meal_totals.calories_kcal).toBeLessThan(coldCoffeeRegular.meal_totals.calories_kcal);
    });
  });
});
