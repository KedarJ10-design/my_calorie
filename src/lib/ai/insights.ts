import { calculateBmi, GOAL_TYPE_PRESETS } from "@/lib/nutrition/goals";
import { formatHHMMTo12h } from "@/lib/nutrition/digestion";
import { computeRecommendedSleepDuration } from "@/lib/nutrition/sleep";
import { MEDICAL_DISCLAIMER } from "@/lib/security/guardrails";
import type {
  ExerciseLogResponse,
  MealLogResponse,
  NutritionInsightsResponse,
  SleepEntry,
  UserProfile,
} from "@/types/nutrition";

function buildBmiGoalInsight(profile: UserProfile): NutritionInsightsResponse["insights"][number] {
  const bmi = calculateBmi(profile.weight_kg, profile.height_cm);
  const goalKey = profile.goal_type ?? "weight_loss";
  const preset = GOAL_TYPE_PRESETS[goalKey];

  let suggestion = bmi.guidance;
  if (goalKey === "fat_loss") {
    suggestion =
      profile.diet_preference === "vegan"
        ? "Focus on high-protein Indian cuts (soya chunks, tofu bhurji, moong dal chilla) + 30–40 min brisk walking or strength work to lose fat while keeping lean muscle."
        : "Focus on high-protein meals (paneer bhurji, egg whites, dahi, dal) with measured tadka oil + resistance training to drop body fat while preserving muscle.";
  } else if (goalKey === "muscle_gain") {
    suggestion =
      profile.diet_preference === "vegan"
        ? "Keep a lean surplus (+250–300 kcal) with 1.6–2.0 g/kg protein (tofu, soya chunks, sprouts, sattu) paired with 3–4 progressive strength sessions/week."
        : "Keep a lean surplus (+250–300 kcal) with paneer, eggs, Greek yogurt/curd, and dal-roti paired with progressive strength training for lean muscle gain.";
  } else if (goalKey === "weight_gain") {
    suggestion =
      "Add calorie-dense, nutritious Indian staples—2 tbsp peanut butter/nuts, banana-sattu shake, extra phulka with 1 tsp ghee, and paneer/dal—to hit your daily surplus comfortably.";
  } else if (goalKey === "weight_loss") {
    suggestion =
      "Anchor each plate with 1 katori dal/protein + sabzi + salad before extra rotis or rice, and add 30–45 min brisk walking to sustain a steady weekly deficit.";
  } else {
    suggestion =
      "Hold calories near your TDEE while keeping protein steady across breakfast, lunch, and dinner to maintain body composition.";
  }

  return {
    category: "bmi_goal",
    title: `BMI ${bmi.bmi} (${bmi.label}) · ${preset.label}`,
    observation: `At ${profile.weight_kg} kg and ${profile.height_cm} cm, your BMI is ${bmi.bmi} (healthy range ${bmi.healthyRangeKg.min}–${bmi.healthyRangeKg.max} kg). Active goal: ${preset.label} (${profile.daily_calorie_target} kcal/day).`,
    suggestion,
  };
}

function getProteinGapSuggestion(diet: UserProfile["diet_preference"]): string {
  if (diet === "vegan") {
    return "Pair dal-roti or poha with 100g tofu bhurji, 1 bowl soya chunks, 1 katori moong sprouts, or roasted chana and lentils to close your daily protein gap.";
  }
  if (diet === "vegetarian") {
    return "Pair dal-roti or poha with 100g paneer bhurji, 1 katori curd/dahi, 2 besan chillas, or soya chunks to close your daily protein gap effortlessly.";
  }
  return "Pair dal-roti or poha with 100g paneer bhurji, 2 boiled eggs, 1 katori Greek yogurt/dahi, or a besan chilla to close your daily protein gap effortlessly.";
}

function getBreakfastBalanceSuggestion(diet: UserProfile["diet_preference"]): string {
  if (diet === "vegan") {
    return "Evening protein is strong; adding tofu scramble, moong sprouts, or besan chilla at breakfast can balance satiety earlier in the day.";
  }
  if (diet === "vegetarian") {
    return "Evening protein is strong; adding paneer, sprouts, or curd at breakfast can balance satiety earlier in the day.";
  }
  return "Evening protein is strong; adding eggs, sprouts, or curd at breakfast can balance satiety earlier in the day.";
}

function buildHydrationInsight(
  waterAvgMl: number,
  waterGoalMl: number,
  diet: UserProfile["diet_preference"]
): NutritionInsightsResponse["insights"][number] {
  const avgMl = Math.round(waterAvgMl);
  const goalMl = Math.max(500, Math.round(waterGoalMl));
  const deficitMl = Math.max(0, goalMl - avgMl);

  if (avgMl < goalMl * 0.85) {
    const glassesNeeded = Math.max(1, Math.round(deficitMl / 250));
    const drinkHint =
      diet === "vegan"
        ? "plain water, nimbu pani, or unsweetened coconut water"
        : "plain water, nimbu pani, or salted chaas";
    return {
      category: "hydration",
      title: "Hydration Below Daily Target",
      observation: `Water intake averaged ${avgMl} ml/day against your ${goalMl} ml goal (${deficitMl} ml short).`,
      suggestion: `Add ~${glassesNeeded} extra glass${glassesNeeded > 1 ? "es" : ""} of ${drinkHint} between meals to support digestion and recovery.`,
    };
  }

  return {
    category: "hydration",
    title: "Consistent Daily Hydration",
    observation: `Water intake averaged ${avgMl} ml/day, staying well aligned with your ${goalMl} ml hydration target.`,
    suggestion: "Maintain steady fluid intake around workouts and fiber-rich meals.",
  };
}

export function resolveRepresentativeDailyExercises(
  exercises: ExerciseLogResponse[] = []
): ExerciseLogResponse[] {
  if (exercises.length <= 1) return exercises;

  const byDate = new Map<string, ExerciseLogResponse[]>();
  for (const ex of exercises) {
    const day = ex.metadata.date || ex.metadata.timestamp.slice(0, 10);
    const list = byDate.get(day) ?? [];
    list.push(ex);
    byDate.set(day, list);
  }

  if (byDate.size <= 1) return exercises;

  const dayCount = byDate.size;
  return exercises.map((ex) => ({
    ...ex,
    duration_minutes: Math.max(1, Math.round(ex.duration_minutes / dayCount)),
    calories_burned_kcal: Math.round(ex.calories_burned_kcal / dayCount),
  }));
}

export function buildSleepRecoveryInsight(
  sleepEntries: SleepEntry[],
  profile: UserProfile,
  exercises?: ExerciseLogResponse[]
): NutritionInsightsResponse["insights"][number] {
  const avgSleepHours = Number(
    (sleepEntries.reduce((sum, entry) => sum + entry.duration_hours, 0) / sleepEntries.length).toFixed(2)
  );
  const dailyExercises = resolveRepresentativeDailyExercises(exercises);
  const recommended = computeRecommendedSleepDuration({
    profile,
    exercises: dailyExercises,
  });
  const delta = Number((avgSleepHours - recommended.recommendedHours).toFixed(2));
  const wakeLabel = formatHHMMTo12h(profile.target_wake_time ?? "07:00");
  const nightsCount = sleepEntries.length;

  if (delta <= -0.5) {
    const deficitMin = Math.max(1, Math.round(Math.abs(delta) * 60));
    return {
      category: "sleep_recovery",
      title: "Sleep Below Recovery Target",
      observation: `Sleep averaged ${avgSleepHours}h/night across ${nightsCount} logged night(s), ${Math.abs(delta)}h below your ${recommended.recommendedHours}h recovery target (${recommended.healthyRange.min}–${recommended.healthyRange.max}h range).`,
      suggestion: `Shift lights-out ~${deficitMin} min earlier toward ${recommended.recommendedHours}h, keep your ${wakeLabel} wake anchor, and finish dinner 3h before bed to protect deep recovery.`,
    };
  }

  if (delta >= 1.0 || avgSleepHours > recommended.healthyRange.max + 0.5) {
    return {
      category: "sleep_recovery",
      title: "Sleep Above Target Range",
      observation: `Sleep averaged ${avgSleepHours}h/night across ${nightsCount} logged night(s) vs. your ${recommended.recommendedHours}h recovery target (${recommended.healthyRange.min}–${recommended.healthyRange.max}h range).`,
      suggestion: `Anchor waking near ${wakeLabel} with 15 min morning outdoor light to curb sleep inertia, and review sleep quality or late meals if you still feel unrefreshed.`,
    };
  }

  return {
    category: "sleep_recovery",
    title: "Consistent Recovery Sleep",
    observation: `Sleep averaged ${avgSleepHours}h/night across ${nightsCount} logged night(s), well aligned with your ${recommended.recommendedHours}h recovery target.`,
    suggestion: `Keep waking near ${wakeLabel} and maintain a 2–3h evening meal-to-bed buffer to preserve slow-wave and REM recovery.`,
  };
}

/**
 * Generates grounded 7-day Nutrition Insights tailored to Indian & balanced diets
 * directly from the user's real logged meals, hydration, sleep, and targets.
 */
export function generateGroundedNutritionInsights(params: {
  meals: MealLogResponse[];
  profile: UserProfile;
  waterAvgMl?: number;
  sleepEntries?: SleepEntry[];
  exercises?: ExerciseLogResponse[];
}): NutritionInsightsResponse {
  const { meals, profile, waterAvgMl, sleepEntries, exercises } = params;
  const count = meals.length;
  const hasWater = typeof waterAvgMl === "number" && Number.isFinite(waterAvgMl) && waterAvgMl >= 0;
  const hasSleep = Array.isArray(sleepEntries) && sleepEntries.length > 0;

  if (count === 0) {
    const emptyInsights: NutritionInsightsResponse["insights"] = [
      buildBmiGoalInsight(profile),
      {
        category: "getting_started",
        title: "Start With One Natural-Language Meal",
        observation: "No meals logged in the past 7 days yet.",
        suggestion:
          profile.diet_preference === "vegan"
            ? "Try typing '2 phulka roti, 1 katori dal tadka, and 100g tofu bhurji' to see itemized macros and micronutrients."
            : "Try typing '2 phulka roti, 1 katori dal tadka, and 100g paneer bhurji' to see itemized macros and micronutrients.",
      },
    ];
    if (hasWater) {
      emptyInsights.push(buildHydrationInsight(waterAvgMl, profile.water_goal_ml, profile.diet_preference));
    }
    if (hasSleep) {
      emptyInsights.push(buildSleepRecoveryInsight(sleepEntries, profile, exercises));
    }

    return {
      period: "last_7_days",
      entries_analyzed: 0,
      adherence_score: 0,
      macro_balance_summary: "Log a few meals (e.g., poha, dal-roti, dosa, or paneer) to unlock personalized macro & Indian meal insights.",
      insights: emptyInsights,
      disclaimer: MEDICAL_DISCLAIMER,
      execution_mode: "deterministic_replay",
    };
  }

  // Group by date
  const byDate = new Map<string, MealLogResponse[]>();
  for (const meal of meals) {
    const day = meal.metadata.date || meal.metadata.timestamp.slice(0, 10);
    const list = byDate.get(day) ?? [];
    list.push(meal);
    byDate.set(day, list);
  }

  const daysCount = Math.max(1, byDate.size);
  let totalKcal = 0;
  let totalProtein = 0;
  let totalCarbs = 0;
  let totalFat = 0;
  let totalFiber = 0;
  let totalSodium = 0;
  let breakfastProteinSum = 0;
  let breakfastCount = 0;
  let dinnerProteinSum = 0;
  let dinnerCount = 0;

  let daysWithinTarget = 0;

  for (const dayMeals of byDate.values()) {
    const dayKcal = dayMeals.reduce((s, m) => s + m.meal_totals.calories_kcal, 0);
    const ratio = dayKcal / Math.max(1, profile.daily_calorie_target);
    if (ratio >= 0.75 && ratio <= 1.15) daysWithinTarget += 1;

    for (const m of dayMeals) {
      totalKcal += m.meal_totals.calories_kcal;
      totalProtein += m.meal_totals.protein_g;
      totalCarbs += m.meal_totals.carbs_g;
      totalFat += m.meal_totals.fat_g;
      totalFiber += m.meal_totals.fiber_g;
      totalSodium += m.meal_totals.sodium_mg ?? 0;

      if (m.inferred_meal_slot === "breakfast") {
        breakfastProteinSum += m.meal_totals.protein_g;
        breakfastCount += 1;
      }
      if (m.inferred_meal_slot === "dinner") {
        dinnerProteinSum += m.meal_totals.protein_g;
        dinnerCount += 1;
      }
    }
  }

  const avgKcal = Math.round(totalKcal / daysCount);
  const avgProtein = Math.round(totalProtein / daysCount);
  const avgCarbs = Math.round(totalCarbs / daysCount);
  const avgFat = Math.round(totalFat / daysCount);
  const avgFiber = Math.round(totalFiber / daysCount);
  const avgSodium = Math.round(totalSodium / daysCount);

  const proteinPct = Math.round((avgProtein / Math.max(1, profile.macro_targets_g.protein)) * 100);
  const calorieAdherence = Math.max(
    40,
    100 - Math.round((Math.abs(avgKcal - profile.daily_calorie_target) / Math.max(1, profile.daily_calorie_target)) * 100)
  );
  const adherenceScore = Math.min(
    98,
    Math.round(calorieAdherence * 0.65 + (daysWithinTarget / daysCount) * 35)
  );

  const insights: NutritionInsightsResponse["insights"] = [buildBmiGoalInsight(profile)];

  // 1. Protein distribution insight (diet-preference aware!)
  const proteinGap = profile.macro_targets_g.protein - avgProtein;
  if (proteinGap > 15) {
    insights.push({
      category: "protein_consistency",
      title: "Boost Protein Alongside Dal & Roti",
      observation: `Daily protein averaged ${avgProtein}g (${proteinPct}% of your ${profile.macro_targets_g.protein}g target), with carbs averaging ${avgCarbs}g/day.`,
      suggestion: getProteinGapSuggestion(profile.diet_preference),
    });
  } else {
    insights.push({
      category: "protein_consistency",
      title: "Strong Daily Protein Consistency",
      observation: `You averaged ${avgProtein}g protein/day (${proteinPct}% of target) across ${daysCount} logged day(s).`,
      suggestion:
        breakfastCount > 0 && dinnerCount > 0 && breakfastProteinSum / breakfastCount < dinnerProteinSum / dinnerCount - 10
          ? getBreakfastBalanceSuggestion(profile.diet_preference)
          : "Maintain your current protein pairing across meals to support lean muscle retention.",
    });
  }

  // 2. Fiber & whole-grain insight
  if (avgFiber < 25) {
    insights.push({
      category: "fiber_micronutrients",
      title: "Fiber Below 28g Daily Benchmark",
      observation: `Fiber averaged ${avgFiber}g/day across your logged entries.`,
      suggestion:
        "Add a katori of cucumber-tomato kachumber salad, whole-wheat phulka, bhindi/palak sabzi, or roasted chana to comfortably push fiber above 28g.",
    });
  } else {
    const hydrationDrink = profile.diet_preference === "vegan" ? "water" : "water or chaas";
    insights.push({
      category: "fiber_micronutrients",
      title: "Excellent Whole-Food Fiber Intake",
      observation: `You averaged ${avgFiber}g fiber/day from lentils, vegetables, and whole grains.`,
      suggestion: `Keep pairing high-fiber dals and sabzis with adequate hydration (2.5L+ ${hydrationDrink}).`,
    });
  }

  // 3. Cooking fats / sodium awareness for Indian curries
  if (avgFat > profile.macro_targets_g.fat * 1.15 || avgSodium > 2300) {
    insights.push({
      category: "cooking_fats_sodium",
      title: "Watch Hidden Tadka Oil, Ghee & Gravy Sodium",
      observation: `Average fat is ${avgFat}g/day (target ${profile.macro_targets_g.fat}g) and estimated sodium is ~${avgSodium}mg/day.`,
      suggestion:
        "Measuring tadka oil/ghee with a teaspoon (1 tsp = 45 kcal) and opting for tandoori/homestyle sabzi over creamy restaurant gravies saves 150–250 kcal effortlessly.",
    });
  } else {
    insights.push({
      category: "calorie_balance",
      title: "Steady Energy Balance",
      observation: `Daily intake averaged ${avgKcal} kcal against your ${profile.daily_calorie_target} kcal goal.`,
      suggestion: "Keep logging quick voice or photo entries for chai, snacks, and cooking ghee so weekly trends stay sharp.",
    });
  }

  // 4. Hydration insight when waterAvgMl is provided
  if (hasWater) {
    insights.push(buildHydrationInsight(waterAvgMl, profile.water_goal_ml, profile.diet_preference));
  }

  // 5. Sleep recovery insight when sleepEntries is non-empty
  if (hasSleep) {
    insights.push(buildSleepRecoveryInsight(sleepEntries, profile, exercises));
  }

  const waterSummary = hasWater ? ` · Water ${Math.round(waterAvgMl)} ml` : "";
  const avgSleepLabel = hasSleep
    ? ` · Sleep ${Number(
        (sleepEntries.reduce((s, e) => s + e.duration_hours, 0) / sleepEntries.length).toFixed(2)
      )}h`
    : "";

  return {
    period: "last_7_days",
    entries_analyzed: count,
    adherence_score: adherenceScore,
    macro_balance_summary: `Averaged ${avgKcal} kcal/day · Protein ${avgProtein}g (${proteinPct}% of target) · Carbs ${avgCarbs}g · Fat ${avgFat}g · Fiber ${avgFiber}g${waterSummary}${avgSleepLabel}.`,
    insights,
    disclaimer: MEDICAL_DISCLAIMER,
    execution_mode: "deterministic_replay",
  };
}
