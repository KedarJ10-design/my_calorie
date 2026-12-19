import type { DailyTargetValidation, DietPreference, GoalType, UserProfile } from "@/types/nutrition";

export type BmiCategory = "underweight" | "normal" | "overweight" | "obese";

export interface BmiAssessment {
  bmi: number;
  category: BmiCategory;
  label: string;
  color: string;
  healthyRangeKg: { min: number; max: number };
  weightDeltaToHealthyKg: number;
  recommendedGoal: GoalType;
  recommendedPaceKgPerWeek: number;
  recommendedDiet: DietPreference;
  suggestedTargetKg: number;
  guidance: string;
}

export interface GoalTypePreset {
  id: GoalType;
  label: string;
  shortLabel: string;
  defaultPaceKgPerWeek: number;
  defaultDiet: DietPreference;
  description: string;
}

export const GOAL_TYPE_PRESETS: Record<GoalType, GoalTypePreset> = {
  weight_loss: {
    id: "weight_loss",
    label: "Weight Reduce",
    shortLabel: "Weight Reduce",
    defaultPaceKgPerWeek: -0.5,
    defaultDiet: "balanced",
    description: "Steady calorie deficit for overall weight reduction",
  },
  fat_loss: {
    id: "fat_loss",
    label: "Fat Reduce",
    shortLabel: "Fat Reduce",
    defaultPaceKgPerWeek: -0.4,
    defaultDiet: "high_protein",
    description: "High-protein moderate cut to drop fat & preserve muscle",
  },
  maintain: {
    id: "maintain",
    label: "Maintain",
    shortLabel: "Maintain",
    defaultPaceKgPerWeek: 0,
    defaultDiet: "balanced",
    description: "Match daily TDEE to hold current weight steady",
  },
  weight_gain: {
    id: "weight_gain",
    label: "Weight Gain",
    shortLabel: "Weight Gain",
    defaultPaceKgPerWeek: 0.4,
    defaultDiet: "balanced",
    description: "Consistent calorie surplus for healthy weight gain",
  },
  muscle_gain: {
    id: "muscle_gain",
    label: "Muscle Gain",
    shortLabel: "Muscle Gain",
    defaultPaceKgPerWeek: 0.25,
    defaultDiet: "high_protein",
    description: "Lean surplus + high protein for strength & muscle growth",
  },
};

export function calculateBmi(weightKg: number, heightCm: number): BmiAssessment {
  const safeWeight = Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 70;
  const safeHeightCm = Number.isFinite(heightCm) && heightCm > 50 ? heightCm : 170;
  const heightM = safeHeightCm / 100;
  const bmi = Number((safeWeight / (heightM * heightM)).toFixed(1));
  const minHealthy = Number((18.5 * heightM * heightM).toFixed(1));
  const maxHealthy = Number((24.9 * heightM * heightM).toFixed(1));

  if (bmi < 18.5) {
    const delta = Number((minHealthy - safeWeight).toFixed(1));
    return {
      bmi,
      category: "underweight",
      label: "Underweight",
      color: "#00D4FF",
      healthyRangeKg: { min: minHealthy, max: maxHealthy },
      weightDeltaToHealthyKg: delta,
      recommendedGoal: "weight_gain",
      recommendedPaceKgPerWeek: 0.35,
      recommendedDiet: "high_protein",
      suggestedTargetKg: minHealthy,
      guidance: `Below healthy BMI range—aim for Weight Gain (+${delta} kg to reach ${minHealthy} kg) with protein-rich meals.`,
    };
  }

  if (bmi < 25) {
    return {
      bmi,
      category: "normal",
      label: "Healthy",
      color: "#30D158",
      healthyRangeKg: { min: minHealthy, max: maxHealthy },
      weightDeltaToHealthyKg: 0,
      recommendedGoal: "muscle_gain",
      recommendedPaceKgPerWeek: 0.2,
      recommendedDiet: "high_protein",
      suggestedTargetKg: Number(safeWeight.toFixed(1)),
      guidance: `Healthy BMI (${minHealthy}–${maxHealthy} kg)—great zone to Maintain or focus on lean Muscle Gain.`,
    };
  }

  if (bmi < 30) {
    const delta = Number((safeWeight - maxHealthy).toFixed(1));
    return {
      bmi,
      category: "overweight",
      label: "Overweight",
      color: "#FF9F0A",
      healthyRangeKg: { min: minHealthy, max: maxHealthy },
      weightDeltaToHealthyKg: -delta,
      recommendedGoal: "fat_loss",
      recommendedPaceKgPerWeek: -0.45,
      recommendedDiet: "high_protein",
      suggestedTargetKg: maxHealthy,
      guidance: `Above healthy BMI range—aim for Fat Reduce (−${delta} kg toward ${maxHealthy} kg) with high protein.`,
    };
  }

  const delta = Number((safeWeight - maxHealthy).toFixed(1));
  return {
    bmi,
    category: "obese",
    label: "Obese",
    color: "#FA114F",
    healthyRangeKg: { min: minHealthy, max: maxHealthy },
    weightDeltaToHealthyKg: -delta,
    recommendedGoal: "weight_loss",
    recommendedPaceKgPerWeek: -0.55,
    recommendedDiet: "balanced",
    suggestedTargetKg: maxHealthy,
    guidance: `High BMI—start with steady Weight Reduce (−${delta} kg toward ${maxHealthy} kg) and daily brisk walking.`,
  };
}

const ACTIVITY_MULTIPLIERS: Record<UserProfile["activity_level"], number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  very_active: 1.9,
};

/**
 * Diet preset macro ratios [carbsPct, proteinPct, fatPct], always summing to 100.
 */
export const DIET_PRESET_SPLITS: Record<DietPreference, { carbs: number; protein: number; fat: number }> = {
  balanced: { carbs: 40, protein: 30, fat: 30 },
  high_protein: { carbs: 35, protein: 40, fat: 25 },
  low_carb: { carbs: 20, protein: 35, fat: 45 },
  keto: { carbs: 5, protein: 25, fat: 70 },
  vegetarian: { carbs: 45, protein: 25, fat: 30 },
  vegan: { carbs: 50, protein: 25, fat: 25 },
  custom: { carbs: 40, protein: 30, fat: 30 },
};

/**
 * Mifflin-St Jeor BMR Equation:
 * Male:   10 * weight(kg) + 6.25 * height(cm) - 5 * age + 5
 * Female: 10 * weight(kg) + 6.25 * height(cm) - 5 * age - 161
 */
export function calculateBmr(params: {
  weight_kg: number;
  height_cm: number;
  age: number;
  sex: "male" | "female";
}): number {
  const base = 10 * params.weight_kg + 6.25 * params.height_cm - 5 * params.age;
  return Math.round(params.sex === "male" ? base + 5 : base - 161);
}

export function calculateTdee(params: {
  weight_kg: number;
  height_cm: number;
  age: number;
  sex: "male" | "female";
  activity_level: UserProfile["activity_level"];
}): number {
  const bmr = calculateBmr(params);
  return Math.round(bmr * ACTIVITY_MULTIPLIERS[params.activity_level]);
}

function formatLocalIsoDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function calculateMacroTargets(
  dailyCalories: number,
  dietPreference: DietPreference,
  customSplit?: { carbs: number; protein: number; fat: number }
): { carbs: number; protein: number; fat: number; splitPct: { carbs: number; protein: number; fat: number } } {
  const safeCalories = Number.isFinite(dailyCalories) && dailyCalories > 0 ? dailyCalories : 0;
  const raw = dietPreference === "custom" && customSplit ? customSplit : DIET_PRESET_SPLITS[dietPreference];

  const sanitizePct = (val: number) => (Number.isFinite(val) ? Math.max(0, val) : 0);
  const rawC = sanitizePct(raw.carbs);
  const rawP = sanitizePct(raw.protein);
  const rawF = sanitizePct(raw.fat);
  const sum = rawC + rawP + rawF;

  const exact =
    sum > 0
      ? [
          { key: "carbs" as const, val: (rawC / sum) * 100 },
          { key: "protein" as const, val: (rawP / sum) * 100 },
          { key: "fat" as const, val: (rawF / sum) * 100 },
        ]
      : [
          { key: "carbs" as const, val: 40 },
          { key: "protein" as const, val: 30 },
          { key: "fat" as const, val: 30 },
        ];

  // Largest-remainder rounding guarantees exact sum === 100 even on .5 ties
  const floored = exact.map((e) => ({
    key: e.key,
    floor: Math.floor(e.val),
    rem: e.val - Math.floor(e.val),
  }));
  let remainder = 100 - floored.reduce((acc, item) => acc + item.floor, 0);
  const byRemainder = [...floored].sort((a, b) => b.rem - a.rem);
  for (let i = 0; i < byRemainder.length && remainder > 0; i += 1) {
    byRemainder[i].floor += 1;
    remainder -= 1;
  }

  const pctMap = Object.fromEntries(floored.map((item) => [item.key, item.floor])) as {
    carbs: number;
    protein: number;
    fat: number;
  };
  const carbsPct = pctMap.carbs;
  const proteinPct = pctMap.protein;
  const fatPct = pctMap.fat;

  return {
    carbs: Math.round((safeCalories * (carbsPct / 100)) / 4),
    protein: Math.round((safeCalories * (proteinPct / 100)) / 4),
    fat: Math.round((safeCalories * (fatPct / 100)) / 9),
    splitPct: { carbs: carbsPct, protein: proteinPct, fat: fatPct },
  };
}

export function computeGoalRecommendation(params: {
  weight_kg: number;
  height_cm: number;
  age: number;
  sex: "male" | "female";
  activity_level: UserProfile["activity_level"];
  goal_type?: GoalType;
  goal_pace_kg_per_week: number;
  diet_preference: DietPreference;
  custom_macro_split?: { carbs: number; protein: number; fat: number };
  manual_calorie_override?: number;
  selected_date?: string;
  current_day_food_kcal?: number;
}): {
  bmi: BmiAssessment;
  bmr: number;
  tdee: number;
  recommended_calories: number;
  macros: { carbs: number; protein: number; fat: number };
  validation: DailyTargetValidation;
} {
  const bmi = calculateBmi(params.weight_kg, params.height_cm);
  const bmr = calculateBmr(params);
  const tdee = calculateTdee(params);
  // 1 kg body weight ~ 7700 kcal => daily delta = pace * 1100
  const dailyDelta = Math.round(params.goal_pace_kg_per_week * 1100);
  const computedTarget = Math.min(6000, Math.max(800, tdee + dailyDelta));
  const hasValidOverride =
    params.manual_calorie_override !== undefined &&
    Number.isFinite(params.manual_calorie_override) &&
    params.manual_calorie_override > 0;
  const selectedTarget = hasValidOverride
    ? Math.min(6000, Math.max(800, Math.round(params.manual_calorie_override!)))
    : computedTarget;
  const sexFloor = params.sex === "female" ? 1200 : 1500;
  const deficitExceeds1000 = tdee - selectedTarget > 1000;
  const belowFloor = selectedTarget < sexFloor;
  const calorieFloorWarning = belowFloor || deficitExceeds1000;

  const warningMessage = calorieFloorWarning
    ? "Targets below 1,200 kcal/day (female) or 1,500 kcal/day (male) or deficits >1,000 kcal/day may be unsafe without medical supervision."
    : "";

  const { carbs, protein, fat } = calculateMacroTargets(
    selectedTarget,
    params.diet_preference,
    params.custom_macro_split
  );
  const foodToday = params.current_day_food_kcal ?? 0;

  return {
    bmi,
    bmr,
    tdee,
    recommended_calories: selectedTarget,
    macros: { carbs, protein, fat },
    validation: {
      daily_target_validation: {
        computed_tdee_kcal: tdee,
        selected_daily_target_kcal: selectedTarget,
        sex_floor_kcal: sexFloor,
        calorie_floor_warning: calorieFloorWarning,
        warning_message: warningMessage,
      },
      daily_summary_safety: {
        date: params.selected_date ?? formatLocalIsoDate(),
        total_food_kcal: foodToday,
        calorie_floor_warning: foodToday > 0 && foodToday < sexFloor,
      },
    },
  };
}

export function kgToLbs(kg: number): number {
  return Number((kg * 2.20462).toFixed(1));
}

export function lbsToKg(lbs: number): number {
  return Number((lbs / 2.20462).toFixed(1));
}
