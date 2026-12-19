import { describe, expect, it } from "vitest";
import { parseNaturalLanguageDeterministic } from "@/lib/nutrition/nl-parser";
import { computeMealTotals } from "@/lib/nutrition/grounding";
import {
  AnyLogResponseSchema,
  ExerciseLogResponseSchema,
  MealLogResponseSchema,
  UserProfileSchema,
} from "@/types/nutrition";

const profile = UserProfileSchema.parse({});

describe("Golden-Set AI Eval: Indian Meals (30+) & Exercises (10+)", () => {
  const GOLDEN_MEALS: Array<{ prompt: string; minKcal: number; maxKcal: number }> = [
    // Indian Staples & Ghar Ka Khana
    { prompt: "2 phulka roti, 1 katori dal tadka, and 100g paneer bhurji", minKcal: 450, maxKcal: 780 },
    { prompt: "1 bowl kanda poha, 2 boiled eggs, and 1 cup masala chai", minKcal: 360, maxKcal: 620 },
    { prompt: "1 masala dosa, 1 katori sambar, and 2 tbsp coconut chutney", minKcal: 350, maxKcal: 650 },
    { prompt: "3 steamed idli and 1 katori sambar", minKcal: 260, maxKcal: 460 },
    { prompt: "1 plate chicken biryani and 1 katori boondi raita", minKcal: 550, maxKcal: 880 },
    { prompt: "2 aloo paratha, 1 tsp desi ghee, and 1 katori curd", minKcal: 520, maxKcal: 850 },
    { prompt: "2 roti aur 1 katori rajma masala", minKcal: 320, maxKcal: 560 },
    { prompt: "1 katori chole and 1 cup jeera rice", minKcal: 380, maxKcal: 680 },
    { prompt: "1 bowl moong dal khichdi and 1 tsp ghee", minKcal: 250, maxKcal: 450 },
    { prompt: "1 katori palak paneer and 2 chapati", minKcal: 380, maxKcal: 620 },
    { prompt: "1 katori paneer butter masala and 1 garlic naan", minKcal: 500, maxKcal: 820 },
    { prompt: "1 plate tandoori chicken and 1 katori raita", minKcal: 340, maxKcal: 620 },
    { prompt: "2 besan chilla and 1 glass chaas", minKcal: 280, maxKcal: 520 },
    { prompt: "1 katori dal makhani and 1 butter naan", minKcal: 420, maxKcal: 720 },
    { prompt: "2 roti, 1 katori bhindi masala, and 1 katori yellow dal", minKcal: 400, maxKcal: 650 },
    { prompt: "1 plate pav bhaji", minKcal: 450, maxKcal: 750 },
    { prompt: "2 punjabi samosa and 1 cup masala chai", minKcal: 480, maxKcal: 760 },
    { prompt: "1 bowl roasted makhana and 1 glass sweet lassi", minKcal: 260, maxKcal: 480 },
    { prompt: "4 pieces khaman dhokla", minKcal: 220, maxKcal: 400 },
    { prompt: "1 serving egg bhurji and 2 slices whole wheat toast", minKcal: 320, maxKcal: 560 },
    { prompt: "1 plate paneer tikka", minKcal: 320, maxKcal: 550 },
    { prompt: "1 katori homestyle chicken curry and 1 katori basmati rice", minKcal: 400, maxKcal: 680 },
    { prompt: "1 katori aloo gobi and 2 phulka roti", minKcal: 260, maxKcal: 480 },
    { prompt: "2 medu vada and 1 katori sambar", minKcal: 350, maxKcal: 580 },
    { prompt: "1 paneer paratha and 1 cup masala chai", minKcal: 300, maxKcal: 520 },
    // Global & Classic Meals
    { prompt: "two eggs, whole wheat toast with butter, and a latte", minKcal: 350, maxKcal: 650 },
    { prompt: "Grilled salmon 6oz, steamed broccoli, 1 cup brown rice", minKcal: 500, maxKcal: 780 },
    { prompt: "1 bowl chicken pho", minKcal: 320, maxKcal: 560 },
    { prompt: "1 bowl tonkotsu ramen", minKcal: 450, maxKcal: 760 },
    { prompt: "2 carne asada tacos", minKcal: 340, maxKcal: 580 },
    { prompt: "1 chicken shawarma wrap", minKcal: 420, maxKcal: 680 },
    { prompt: "1 cup oatmeal, 1 banana, and 1 tbsp peanut butter", minKcal: 280, maxKcal: 500 },
  ];

  it("validates 100% schema conformance and calorie reasonableness across 32 Indian & global meals", () => {
    for (const tc of GOLDEN_MEALS) {
      const res = parseNaturalLanguageDeterministic({
        prompt: tc.prompt,
        profile,
        executionMode: "deterministic_replay",
      });
      const parsed = MealLogResponseSchema.parse(res);
      expect(parsed.items.length).toBeGreaterThan(0);
      expect(parsed.meal_totals).toEqual(computeMealTotals(parsed.items));
      expect(parsed.meal_totals.calories_kcal, `${tc.prompt} => ${JSON.stringify(parsed.items.map((i) => ({ n: i.item_name, q: i.quantity, u: i.unit, g: i.grams_estimated, k: i.calories_kcal })))}`).toBeGreaterThanOrEqual(tc.minKcal);
      expect(parsed.meal_totals.calories_kcal, tc.prompt).toBeLessThanOrEqual(tc.maxKcal);
    }
  });

  const GOLDEN_EXERCISES = [
    "45 minutes tennis",
    "3km light jog",
    "30 minutes brisk walk",
    "1 hour gym strength training",
    "45 min yoga",
    "30 minutes cycling",
    "20 min hiit",
    "5km run",
    "40 minutes swimming",
    "60 minutes basketball",
  ];

  it("validates 100% schema conformance across 10 exercise prompts", () => {
    for (const prompt of GOLDEN_EXERCISES) {
      const res = parseNaturalLanguageDeterministic({
        prompt,
        profile,
        executionMode: "deterministic_replay",
      });
      const parsed = ExerciseLogResponseSchema.parse(res);
      expect(parsed.calories_burned_kcal).toBeGreaterThan(50);
      expect(parsed.ai_rationale).toContain("MET");
    }
  });

  it("handles mixed, weight, and conversational correction intents cleanly", () => {
    const mixed = parseNaturalLanguageDeterministic({
      prompt: "ran 5km and had 1 scoop whey protein shake",
      profile,
      executionMode: "deterministic_replay",
    });
    expect(AnyLogResponseSchema.parse(mixed).entry_type).toBe("mixed");

    const weight = parseNaturalLanguageDeterministic({
      prompt: "I weigh 71.4 kg today",
      profile,
      executionMode: "deterministic_replay",
    });
    expect(weight.entry_type).toBe("weight");
    if (weight.entry_type === "weight") {
      expect(weight.weight_kg).toBe(71.4);
    }

    const baseMeal = MealLogResponseSchema.parse(
      parseNaturalLanguageDeterministic({
        prompt: "2 phulka roti and 1 katori dal tadka",
        profile,
        executionMode: "deterministic_replay",
      })
    );
    const correction = parseNaturalLanguageDeterministic({
      prompt: "actually make the roti 4",
      profile,
      executionMode: "deterministic_replay",
      correctionContext: { target_entry_id: baseMeal.entry_id, current_entry: baseMeal },
    });
    expect(correction.entry_type).toBe("correction");
    if (correction.entry_type === "correction" && correction.updated_entry.entry_type === "meal") {
      expect(correction.updated_entry.items[0].quantity).toBe(4);
      expect(correction.updated_entry.meal_totals.calories_kcal).toBeGreaterThan(
        baseMeal.meal_totals.calories_kcal
      );
    }
  });
});
