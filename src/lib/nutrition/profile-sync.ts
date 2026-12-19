import {
  calculateBmi,
  computeGoalRecommendation,
  GOAL_TYPE_PRESETS,
  type BmiAssessment,
} from "@/lib/nutrition/goals";
import { computeDailyGoalPercentages } from "@/lib/nutrition/grounding";
import type { DiaryState, GoalType, UserProfile, WeightEntry } from "@/types/nutrition";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Number(value.toFixed(1));
}

/**
 * Suggests a realistic daily hydration target (~35 mL per kg body weight),
 * rounded to the nearest 50 mL and clamped within [1500, 5000] mL.
 */
export function computeSuggestedWaterGoalMl(weightKg: number): number {
  const safeWeight = Number.isFinite(weightKg) && weightKg > 0 ? weightKg : 70;
  const raw = Math.round((safeWeight * 35) / 50) * 50;
  return clamp(raw, 1500, 5000);
}

/**
 * Sanitizes and bounds a partial UserProfile update so persisted payloads
 * always satisfy UserProfileSchema constraints (preventing silent 400 rejections).
 */
export function sanitizeProfilePatch(patch: Partial<UserProfile>): Partial<UserProfile> {
  const clean: Partial<UserProfile> = { ...patch };

  if (patch.weight_kg !== undefined) {
    if (Number.isFinite(patch.weight_kg)) {
      clean.weight_kg = round1(clamp(patch.weight_kg, 25, 350));
    } else {
      delete clean.weight_kg;
    }
  }

  if (patch.target_weight_kg !== undefined) {
    if (Number.isFinite(patch.target_weight_kg)) {
      clean.target_weight_kg = round1(clamp(patch.target_weight_kg, 25, 350));
    } else {
      delete clean.target_weight_kg;
    }
  }

  if (patch.height_cm !== undefined) {
    if (Number.isFinite(patch.height_cm)) {
      clean.height_cm = round1(clamp(patch.height_cm, 100, 250));
    } else {
      delete clean.height_cm;
    }
  }

  if (patch.age !== undefined) {
    if (Number.isFinite(patch.age)) {
      clean.age = Math.round(clamp(patch.age, 13, 110));
    } else {
      delete clean.age;
    }
  }

  if (patch.goal_pace_kg_per_week !== undefined) {
    if (Number.isFinite(patch.goal_pace_kg_per_week)) {
      clean.goal_pace_kg_per_week = Number(clamp(patch.goal_pace_kg_per_week, -1.0, 1.0).toFixed(2));
    } else {
      delete clean.goal_pace_kg_per_week;
    }
  }

  if (patch.daily_calorie_target !== undefined) {
    if (Number.isFinite(patch.daily_calorie_target)) {
      clean.daily_calorie_target = Math.round(clamp(patch.daily_calorie_target, 800, 6000));
    } else {
      delete clean.daily_calorie_target;
    }
  }

  if (patch.water_goal_ml !== undefined) {
    if (Number.isFinite(patch.water_goal_ml)) {
      clean.water_goal_ml = Math.round(clamp(patch.water_goal_ml, 500, 8000));
    } else {
      delete clean.water_goal_ml;
    }
  }

  if (patch.macro_targets_g !== undefined) {
    clean.macro_targets_g = {
      carbs: Number.isFinite(patch.macro_targets_g.carbs)
        ? Math.max(0, Math.round(patch.macro_targets_g.carbs))
        : 0,
      protein: Number.isFinite(patch.macro_targets_g.protein)
        ? Math.max(0, Math.round(patch.macro_targets_g.protein))
        : 0,
      fat: Number.isFinite(patch.macro_targets_g.fat)
        ? Math.max(0, Math.round(patch.macro_targets_g.fat))
        : 0,
    };
  }

  return clean;
}

export function sortWeightsChronologically(weights: WeightEntry[]): WeightEntry[] {
  return weights
    .slice()
    .sort((a, b) => {
      const ta = new Date(a.recorded_at).getTime();
      const tb = new Date(b.recorded_at).getTime();
      if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
        return ta - tb;
      }
      return a.recorded_at.localeCompare(b.recorded_at);
    });
}

export function getLatestWeightEntry(weights: WeightEntry[]): WeightEntry | null {
  if (weights.length === 0) return null;
  const sorted = sortWeightsChronologically(weights);
  return sorted[sorted.length - 1] ?? null;
}

/**
 * Inserts or updates a weight entry for a given date key (`recorded_at`),
 * keeping the weight series chronologically sorted and free of stale duplicate same-day points.
 */
export function upsertWeightEntry(
  weights: WeightEntry[],
  params: {
    weightKg: number;
    recordedAt: string;
    id: string;
    note?: string;
  }
): WeightEntry[] {
  const rounded = round1(clamp(params.weightKg, 25, 350));
  const datePrefix = params.recordedAt.slice(0, 10);

  let existingIdx = -1;
  for (let i = weights.length - 1; i >= 0; i -= 1) {
    if (weights[i].recorded_at.slice(0, 10) === datePrefix) {
      existingIdx = i;
      break;
    }
  }

  const next = weights.slice();
  if (existingIdx >= 0) {
    next[existingIdx] = {
      ...next[existingIdx],
      weight_kg: rounded,
      recorded_at: params.recordedAt,
      ...(params.note !== undefined ? { note: params.note } : {}),
    };
  } else {
    next.push({
      id: params.id,
      weight_kg: rounded,
      recorded_at: params.recordedAt,
      ...(params.note !== undefined ? { note: params.note } : {}),
    });
  }

  return sortWeightsChronologically(next);
}

function formatLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Applies a profile/goal update coherently across the entire diary state:
 * 1. Clamps & sanitizes numeric profile values to schema bounds.
 * 2. Syncs `weights` whenever `weight_kg` changes (or diverges from latest recorded weight),
 *    anchoring to the later of `selectedDate` and `today` so editing current weight while
 *    reviewing a past day still updates today's latest weight cleanly.
 * 3. Recalculates `daily_goal_percentages` on meals for `selectedDate` so Move/macro % stay fresh.
 */
export function applyProfileUpdateToDiary(
  prev: DiaryState,
  rawPatch: Partial<UserProfile>,
  selectedDate: string
): DiaryState {
  const cleanPatch = sanitizeProfilePatch(rawPatch);
  const nextProfile: UserProfile = { ...prev.profile, ...cleanPatch };

  let nextWeights = prev.weights;
  if (cleanPatch.weight_kg !== undefined) {
    const latest = getLatestWeightEntry(prev.weights);
    const weightChanged =
      cleanPatch.weight_kg !== prev.profile.weight_kg ||
      latest === null ||
      latest.weight_kg !== cleanPatch.weight_kg;

    if (weightChanged) {
      const todayIso = formatLocalTodayIso();
      const effectiveWeightDate = selectedDate < todayIso ? todayIso : selectedDate;
      nextWeights = upsertWeightEntry(prev.weights, {
        weightKg: cleanPatch.weight_kg,
        recordedAt: effectiveWeightDate,
        id: `wt_goal_${Date.now().toString(36)}`,
      });
    }
  }

  const targetsChanged =
    nextProfile.daily_calorie_target !== prev.profile.daily_calorie_target ||
    nextProfile.macro_targets_g.carbs !== prev.profile.macro_targets_g.carbs ||
    nextProfile.macro_targets_g.protein !== prev.profile.macro_targets_g.protein ||
    nextProfile.macro_targets_g.fat !== prev.profile.macro_targets_g.fat;

  let nextMealsByDate = prev.meals_by_date;
  if (targetsChanged) {
    const dayMeals = prev.meals_by_date[selectedDate];
    if (dayMeals && dayMeals.length > 0) {
      nextMealsByDate = {
        ...prev.meals_by_date,
        [selectedDate]: dayMeals.map((meal) => ({
          ...meal,
          daily_goal_percentages: computeDailyGoalPercentages(meal.meal_totals, nextProfile),
        })),
      };
    }
  }

  return {
    ...prev,
    profile: nextProfile,
    weights: nextWeights,
    meals_by_date: nextMealsByDate,
  };
}

export interface OnboardingInput {
  weight_kg: number;
  height_cm: number;
  age?: number;
  sex?: "male" | "female";
  activity_level?: UserProfile["activity_level"];
  goal_type?: GoalType;
  weight_unit?: "kg" | "lbs";
  clearSampleLogs?: boolean;
}

export interface OnboardingSummary {
  bmi: BmiAssessment;
  dailyCalories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  targetWeightKg: number;
  waterGoalMl: number;
  goalType: GoalType;
}

/**
 * Computes a complete, BMI-guided starting profile & clean diary for first-login onboarding.
 * Always sets `onboarding_completed: true` so the setup sheet only runs once per account.
 */
export function buildOnboardedDiaryState(
  prev: DiaryState,
  input: OnboardingInput
): { diary: DiaryState; summary: OnboardingSummary } {
  const weightKg = round1(clamp(input.weight_kg, 25, 350));
  const heightCm = round1(clamp(input.height_cm, 100, 250));
  const age = Math.round(clamp(input.age ?? 25, 13, 110));
  const sex: "male" | "female" = input.sex === "female" ? "female" : "male";
  const activityLevel: UserProfile["activity_level"] = input.activity_level ?? "moderate";
  const weightUnit: "kg" | "lbs" = input.weight_unit === "lbs" ? "lbs" : "kg";

  const bmi = calculateBmi(weightKg, heightCm);
  const goalType: GoalType = input.goal_type ?? bmi.recommendedGoal;
  const preset = GOAL_TYPE_PRESETS[goalType];
  const pace =
    goalType === bmi.recommendedGoal ? bmi.recommendedPaceKgPerWeek : preset.defaultPaceKgPerWeek;
  const diet = goalType === bmi.recommendedGoal ? bmi.recommendedDiet : preset.defaultDiet;

  let targetWeightKg = weightKg;
  if (goalType === "maintain") {
    targetWeightKg = weightKg;
  } else if (goalType === "weight_loss" || goalType === "fat_loss") {
    targetWeightKg =
      weightKg > bmi.healthyRangeKg.max
        ? bmi.healthyRangeKg.max
        : round1(Math.max(25, weightKg - 4));
  } else {
    targetWeightKg =
      weightKg < bmi.healthyRangeKg.min
        ? bmi.healthyRangeKg.min
        : round1(Math.min(350, weightKg + 4));
  }

  const rec = computeGoalRecommendation({
    weight_kg: weightKg,
    height_cm: heightCm,
    age,
    sex,
    activity_level: activityLevel,
    goal_type: goalType,
    goal_pace_kg_per_week: pace,
    diet_preference: diet,
  });
  const waterGoalMl = computeSuggestedWaterGoalMl(weightKg);
  const todayIso = formatLocalTodayIso();

  const nextProfile: UserProfile = {
    ...prev.profile,
    weight_kg: weightKg,
    target_weight_kg: targetWeightKg,
    height_cm: heightCm,
    age,
    sex,
    activity_level: activityLevel,
    goal_type: goalType,
    goal_pace_kg_per_week: pace,
    daily_calorie_target: rec.recommended_calories,
    macro_targets_g: {
      carbs: rec.macros.carbs,
      protein: rec.macros.protein,
      fat: rec.macros.fat,
    },
    diet_preference: diet,
    water_goal_ml: waterGoalMl,
    weight_unit: weightUnit,
    onboarding_completed: true,
  };

  const clearLogs = input.clearSampleLogs !== false;
  const diary: DiaryState = {
    ...prev,
    profile: nextProfile,
    meals_by_date: clearLogs ? {} : prev.meals_by_date,
    exercises_by_date: clearLogs ? {} : prev.exercises_by_date,
    water_ml_by_date: clearLogs ? {} : prev.water_ml_by_date,
    sleep_by_date: clearLogs ? {} : prev.sleep_by_date,
    weights: [
      {
        id: `wt_start_${Date.now().toString(36)}`,
        weight_kg: weightKg,
        recorded_at: todayIso,
        note: "Starting weight",
      },
    ],
  };

  return {
    diary,
    summary: {
      bmi,
      dailyCalories: rec.recommended_calories,
      proteinG: rec.macros.protein,
      carbsG: rec.macros.carbs,
      fatG: rec.macros.fat,
      targetWeightKg,
      waterGoalMl,
      goalType,
    },
  };
}
