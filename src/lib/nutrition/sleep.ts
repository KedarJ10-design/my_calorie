import { formatClock12h, formatHHMMTo12h, predictMealDigestion } from "./digestion";
import type {
  ExerciseLogResponse,
  MealLogResponse,
  SleepEntry,
  UserProfile,
} from "@/types/nutrition";

const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;
const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const HOUR_MS = 3_600_000;

export interface BedWakeDurationValid {
  ok: true;
  hours: number;
  minutes: number;
}

export interface BedWakeDurationInvalid {
  ok: false;
  error: string;
}

export type BedWakeDurationResult = BedWakeDurationValid | BedWakeDurationInvalid;

export interface ComputeRecommendedSleepInput {
  profile: UserProfile;
  exercises?: ExerciseLogResponse[];
  previousNightHours?: number;
}

export interface RecommendedSleepResult {
  recommendedHours: number;
  baselineHours: number;
  exerciseBonusHours: number;
  goalBonusHours: number;
  debtBonusHours: number;
  healthyRange: { min: number; max: number };
  rationale: string[];
}

export interface ComputeDigestionAlignedSleepInput {
  selectedDate: string;
  meals: MealLogResponse[];
  profile: UserProfile;
  recommended: RecommendedSleepResult;
  loggedSleep?: SleepEntry | null;
  now?: Date;
}

export interface DigestionAlignedSleepResult {
  targetWakeHHMM: string;
  targetWakeLabel: string;
  idealBedtimeAt: Date;
  idealBedtimeLabel: string;
  digestionClearanceAt: Date | null;
  digestionClearanceLabel: string | null;
  anchorMealLabel: string | null;
  requiredBufferHours: number;
  recommendedBedtimeAt: Date;
  recommendedBedtimeLabel: string;
  recommendedWakeAt: Date;
  recommendedWakeLabel: string;
  dinnerCutoffAt: Date;
  dinnerCutoffLabel: string;
  digestionDelayedBedtime: boolean;
  lateMealConflict: boolean;
  mealToBedGapHours: number | null;
  mechanisms: string[];
}

export type SleepDurationStatus = "severe_deficit" | "mild_deficit" | "aligned" | "surplus";
export type SleepComparisonStatus = SleepDurationStatus | "late_meal_conflict";

export interface EvaluateSleepComparisonInput {
  loggedSleep: SleepEntry;
  recommended: RecommendedSleepResult;
  alignment: DigestionAlignedSleepResult;
  profile: UserProfile;
  exercises?: ExerciseLogResponse[];
}

export interface SleepComparisonResult {
  loggedHours: number;
  recommendedHours: number;
  deltaHours: number;
  durationStatus: SleepDurationStatus;
  hasLateMealConflict: boolean;
  status: SleepComparisonStatus;
  statusLabel: string;
  summary: string;
  effects: string[];
  solutions: string[];
}

function roundQuarter(value: number): number {
  return Math.round(value * 4) / 4;
}

function clamp(min: number, max: number, value: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseIsoDateParts(
  dateKey: string,
  fallbackDate: Date
): { year: number; month: number; day: number } {
  const match = ISO_DATE_REGEX.exec(dateKey.trim());
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() === year &&
      check.getUTCMonth() === month - 1 &&
      check.getUTCDate() === day
    ) {
      return { year, month, day };
    }
  }
  return {
    year: fallbackDate.getFullYear(),
    month: fallbackDate.getMonth() + 1,
    day: fallbackDate.getDate(),
  };
}

function parseHHMM(value: string | null | undefined): { hours: number; minutes: number; normalized: string } | null {
  if (!value) return null;
  const trimmed = value.trim();
  const match = HHMM_REGEX.exec(trimmed);
  if (!match) return null;
  return {
    hours: Number(match[1]),
    minutes: Number(match[2]),
    normalized: trimmed,
  };
}

function formatHoursCompact(hours: number): string {
  const rounded = Number(hours.toFixed(2));
  return `${rounded}h`;
}

/**
 * Computes sleep duration across midnight from HH:MM bedtime and wake-up strings,
 * enforcing the [0.25h, 16h] physiological validity window.
 */
export function calculateDurationFromBedWake(
  bedtimeHHMM: string,
  wakeTimeHHMM: string
): BedWakeDurationResult {
  const bed = parseHHMM(bedtimeHHMM);
  const wake = parseHHMM(wakeTimeHHMM);
  if (!bed || !wake) {
    return {
      ok: false,
      error: "Bedtime and wake time must be valid HH:MM times.",
    };
  }

  const bedMin = bed.hours * 60 + bed.minutes;
  const wakeMin = wake.hours * 60 + wake.minutes;
  let diffMin = wakeMin - bedMin;
  if (diffMin <= 0) {
    diffMin += 1440;
  }

  const hours = Number((diffMin / 60).toFixed(2));
  if (hours < 0.25 || hours > 16.0) {
    return {
      ok: false,
      error: "Sleep duration between bedtime and wake time must be between 15 min and 16 hours.",
    };
  }

  return {
    ok: true,
    hours,
    minutes: diffMin,
  };
}

/**
 * Calculates research-backed recommended nocturnal sleep duration grounded in
 * AASM/SRS (2015), NSF (2015), Walsh et al. BJSM (2021) recovery consensus,
 * and Nedeltcheva et al. (2010) caloric-deficit sleep preservation findings.
 */
export function computeRecommendedSleepDuration({
  profile,
  exercises = [],
  previousNightHours,
}: ComputeRecommendedSleepInput): RecommendedSleepResult {
  const age = Number.isFinite(profile.age) ? profile.age : 30;

  let baselineHours: number;
  let healthyRange: { min: number; max: number };
  let minCeiling: number;
  let maxCeiling: number;

  if (age < 18) {
    baselineHours = 9.0;
    healthyRange = { min: 8.0, max: 10.0 };
    minCeiling = 8.0;
    maxCeiling = 10.0;
  } else if (age <= 64) {
    baselineHours = 7.75;
    healthyRange = { min: 7.0, max: 9.0 };
    minCeiling = 7.0;
    maxCeiling = 9.5;
  } else {
    baselineHours = 7.5;
    healthyRange = { min: 7.0, max: 8.0 };
    minCeiling = 7.0;
    maxCeiling = 8.5;
  }

  const dailyExerciseKcal = exercises.reduce(
    (sum, ex) => sum + Math.max(0, ex.calories_burned_kcal),
    0
  );
  const vigorousMinutes = exercises.reduce(
    (sum, ex) =>
      ex.intensity === "vigorous" || ex.intensity === "moderate_to_vigorous"
        ? sum + Math.max(0, ex.duration_minutes)
        : sum,
    0
  );
  const totalMinutes = exercises.reduce(
    (sum, ex) => sum + Math.max(0, ex.duration_minutes),
    0
  );

  let exerciseBonusHours = 0;
  if (dailyExerciseKcal >= 600 || vigorousMinutes >= 60) {
    exerciseBonusHours = 0.75;
  } else if (dailyExerciseKcal >= 350 || vigorousMinutes >= 30) {
    exerciseBonusHours = 0.5;
  } else if (dailyExerciseKcal >= 150 || totalMinutes >= 20) {
    exerciseBonusHours = 0.25;
  } else if (profile.activity_level === "active" || profile.activity_level === "very_active") {
    exerciseBonusHours = 0.25;
  }

  let goalBonusHours = 0;
  if (
    (profile.goal_type === "weight_loss" || profile.goal_type === "fat_loss") &&
    profile.goal_pace_kg_per_week <= -0.5
  ) {
    goalBonusHours = 0.25;
  } else if (profile.goal_type === "muscle_gain" && dailyExerciseKcal >= 300) {
    goalBonusHours = 0.25;
  }

  let debtBonusHours = 0;
  if (
    previousNightHours !== undefined &&
    Number.isFinite(previousNightHours) &&
    previousNightHours < baselineHours - 0.5
  ) {
    const debt = baselineHours - previousNightHours;
    debtBonusHours = debt >= 2.0 ? 0.5 : 0.25;
  }

  const rawHours = baselineHours + exerciseBonusHours + goalBonusHours + debtBonusHours;
  const recommendedHours = clamp(minCeiling, maxCeiling, roundQuarter(rawHours));

  const rationale: string[] = [];
  if (age < 18) {
    rationale.push(
      `AASM/NSF adolescent baseline (${age}y): ${baselineHours}h (healthy range ${healthyRange.min}–${healthyRange.max}h).`
    );
  } else if (age <= 64) {
    rationale.push(
      `AASM/NSF adult baseline (${age}y): ${baselineHours}h (healthy range ${healthyRange.min}–${healthyRange.max}h).`
    );
  } else {
    rationale.push(
      `AASM/NSF older-adult baseline (${age}y): ${baselineHours}h (healthy range ${healthyRange.min}–${healthyRange.max}h).`
    );
  }

  if (exerciseBonusHours > 0) {
    if (dailyExerciseKcal > 0 || totalMinutes > 0) {
      rationale.push(
        `+${exerciseBonusHours}h athletic recovery buffer for ${Math.round(dailyExerciseKcal)} kcal burned (${Math.round(totalMinutes)} min logged, ${Math.round(vigorousMinutes)} min vigorous/mod-vig; BJSM 2021).`
      );
    } else {
      rationale.push(
        `+${exerciseBonusHours}h recovery buffer reflecting an ${profile.activity_level.replace("_", " ")} daily activity baseline.`
      );
    }
  } else {
    rationale.push("No extra training load logged today (0h exercise recovery add-on).");
  }

  if (goalBonusHours > 0) {
    if (profile.goal_type === "muscle_gain") {
      rationale.push(
        `+${goalBonusHours}h lean-gain SWS recovery add-on supporting post-training muscle protein synthesis.`
      );
    } else {
      rationale.push(
        `+${goalBonusHours}h caloric-deficit preservation buffer (${profile.goal_pace_kg_per_week} kg/wk) to protect fat loss over lean mass and curb ghrelin.`
      );
    }
  }

  if (debtBonusHours > 0 && previousNightHours !== undefined) {
    rationale.push(
      `+${debtBonusHours}h partial sleep-debt catch-up after ${formatHoursCompact(previousNightHours)} logged the prior night.`
    );
  }

  return {
    recommendedHours,
    baselineHours,
    exerciseBonusHours,
    goalBonusHours,
    debtBonusHours,
    healthyRange,
    rationale,
  };
}

/**
 * Normalizes a meal's timestamp onto `selectedDate` while preserving its local
 * hours/minutes/seconds so backdated or seeded meals never produce bogus 24h–48h gaps.
 */
export function resolveMealTimestampForDate(
  meal: MealLogResponse,
  selectedDate: string,
  now: Date = new Date()
): Date {
  const parsed = new Date(meal.metadata.timestamp);
  const base = Number.isNaN(parsed.getTime()) ? now : parsed;
  if (formatLocalIsoDate(base) === selectedDate) {
    return base;
  }
  const { year, month, day } = parseIsoDateParts(selectedDate, now);
  return new Date(
    year,
    month - 1,
    day,
    base.getHours(),
    base.getMinutes(),
    base.getSeconds(),
    base.getMilliseconds()
  );
}

/**
 * Computes the clinical meal-to-bed buffer (hours, rounded to 0.25h) based on
 * macronutrient gastric-emptying delay (kcal, fat, protein, fiber) and ACG GERD guidance.
 */
export function computeMealSleepBufferHours(meal: MealLogResponse): number {
  const kcal = Math.max(0, meal.meal_totals.calories_kcal);
  const fat = Math.max(0, meal.meal_totals.fat_g);
  const protein = Math.max(0, meal.meal_totals.protein_g);
  const fiber = Math.max(0, meal.meal_totals.fiber_g);
  const pred = predictMealDigestion(meal);

  if (kcal >= 700 || fat >= 25 || (protein >= 35 && fat >= 15)) {
    return clamp(3.5, 4.0, roundQuarter(Math.max(3.5, (pred.totalMinutes * 0.72) / 60)));
  }

  if (kcal >= 350 || fat >= 12 || protein >= 20 || fiber >= 8) {
    return clamp(2.75, 3.5, roundQuarter(Math.max(3.0, (pred.totalMinutes * 0.8) / 60)));
  }

  return 2.0;
}

/**
 * Aligns recommended sleep timing with gastric emptying clearance, diet-induced
 * thermogenesis cooling, ACG GERD buffer, and circadian DLMO insulin sensitivity.
 */
export function computeDigestionAlignedSleep({
  selectedDate,
  meals,
  profile,
  recommended,
  loggedSleep,
  now = new Date(),
}: ComputeDigestionAlignedSleepInput): DigestionAlignedSleepResult {
  const { year, month, day } = parseIsoDateParts(selectedDate, now);
  const wakeParsed = parseHHMM(profile.target_wake_time) ?? {
    hours: 7,
    minutes: 0,
    normalized: "07:00",
  };
  const targetWakeHHMM = wakeParsed.normalized;
  const targetWakeLabel = formatHHMMTo12h(targetWakeHHMM);

  // Nocturnal sleep window follows selectedDate's daytime meals, waking on selectedDate + 1
  const targetWakeAt = new Date(year, month - 1, day + 1, wakeParsed.hours, wakeParsed.minutes, 0, 0);
  const idealBedtimeAt = new Date(targetWakeAt.getTime() - recommended.recommendedHours * HOUR_MS);
  const idealBedtimeLabel = formatClock12h(idealBedtimeAt);

  const mechanisms = [
    "Gastric emptying delay: dietary fat (CCK), dense protein, and fiber extend stomach clearance.",
    "Nocturnal GERD buffer: staying upright 2–4h post-meal prevents supine acid reflux micro-arousals.",
    "Diet-induced thermogenesis & DLMO: late heavy calories raise core temp and spike post-melatonin glucose.",
  ];

  if (meals.length === 0) {
    const recommendedBedtimeAt = idealBedtimeAt;
    const recommendedWakeAt = targetWakeAt;
    const dinnerCutoffAt = new Date(idealBedtimeAt.getTime() - 3.0 * HOUR_MS);

    return {
      targetWakeHHMM,
      targetWakeLabel,
      idealBedtimeAt,
      idealBedtimeLabel,
      digestionClearanceAt: null,
      digestionClearanceLabel: null,
      anchorMealLabel: null,
      requiredBufferHours: 0,
      recommendedBedtimeAt,
      recommendedBedtimeLabel: formatClock12h(recommendedBedtimeAt),
      recommendedWakeAt,
      recommendedWakeLabel: formatClock12h(recommendedWakeAt),
      dinnerCutoffAt,
      dinnerCutoffLabel: formatClock12h(dinnerCutoffAt),
      digestionDelayedBedtime: false,
      lateMealConflict: false,
      mealToBedGapHours: null,
      mechanisms,
    };
  }

  let anchorMeal = meals[0];
  let anchorMealEatenAt = resolveMealTimestampForDate(anchorMeal, selectedDate, now);
  let requiredBufferHours = computeMealSleepBufferHours(anchorMeal);
  let maxClearanceMs = anchorMealEatenAt.getTime() + requiredBufferHours * HOUR_MS;

  for (let i = 1; i < meals.length; i++) {
    const meal = meals[i];
    const eatenAt = resolveMealTimestampForDate(meal, selectedDate, now);
    const bufferHours = computeMealSleepBufferHours(meal);
    const clearanceMs = eatenAt.getTime() + bufferHours * HOUR_MS;
    if (clearanceMs >= maxClearanceMs) {
      maxClearanceMs = clearanceMs;
      anchorMeal = meal;
      anchorMealEatenAt = eatenAt;
      requiredBufferHours = bufferHours;
    }
  }

  const digestionClearanceAt = new Date(maxClearanceMs);
  const digestionClearanceLabel = formatClock12h(digestionClearanceAt);
  const slotRaw = anchorMeal.inferred_meal_slot || "meal";
  const slotTitle = slotRaw.charAt(0).toUpperCase() + slotRaw.slice(1);
  const anchorMealLabel = `${slotTitle} (${formatClock12h(anchorMealEatenAt)})`;

  const digestionDelayedBedtime = digestionClearanceAt.getTime() > idealBedtimeAt.getTime();
  const recommendedBedtimeAt = digestionDelayedBedtime ? digestionClearanceAt : idealBedtimeAt;
  const recommendedWakeAt = digestionDelayedBedtime
    ? new Date(recommendedBedtimeAt.getTime() + recommended.recommendedHours * HOUR_MS)
    : targetWakeAt;
  const dinnerCutoffAt = new Date(
    idealBedtimeAt.getTime() - Math.max(2.0, requiredBufferHours) * HOUR_MS
  );

  let mealToBedGapHours: number | null = null;
  let lateMealConflict = false;

  const loggedBedParsed = parseHHMM(loggedSleep?.bedtime_hhmm);
  if (loggedBedParsed) {
    const bedDayOffset = loggedBedParsed.hours < 12 ? 1 : 0;
    const loggedBedtimeAt = new Date(
      year,
      month - 1,
      day + bedDayOffset,
      loggedBedParsed.hours,
      loggedBedParsed.minutes,
      0,
      0
    );
    if (loggedBedtimeAt.getTime() >= anchorMealEatenAt.getTime()) {
      mealToBedGapHours = Number(
        ((loggedBedtimeAt.getTime() - anchorMealEatenAt.getTime()) / HOUR_MS).toFixed(2)
      );
      lateMealConflict = loggedBedtimeAt.getTime() < digestionClearanceAt.getTime();
    } else {
      // Earlier/daytime nap: only evaluate conflict against meals eaten prior to that bedtime
      const priorMeals = meals
        .map((m) => ({
          eatenAt: resolveMealTimestampForDate(m, selectedDate, now),
          bufferHours: computeMealSleepBufferHours(m),
        }))
        .filter((x) => x.eatenAt.getTime() <= loggedBedtimeAt.getTime());
      if (priorMeals.length > 0) {
        const latestClearance = Math.max(
          ...priorMeals.map((x) => x.eatenAt.getTime() + x.bufferHours * HOUR_MS)
        );
        const latestEaten = Math.max(...priorMeals.map((x) => x.eatenAt.getTime()));
        mealToBedGapHours = Number(
          ((loggedBedtimeAt.getTime() - latestEaten) / HOUR_MS).toFixed(2)
        );
        lateMealConflict = loggedBedtimeAt.getTime() < latestClearance;
      }
    }
  }

  return {
    targetWakeHHMM,
    targetWakeLabel,
    idealBedtimeAt,
    idealBedtimeLabel,
    digestionClearanceAt,
    digestionClearanceLabel,
    anchorMealLabel,
    requiredBufferHours,
    recommendedBedtimeAt,
    recommendedBedtimeLabel: formatClock12h(recommendedBedtimeAt),
    recommendedWakeAt,
    recommendedWakeLabel: formatClock12h(recommendedWakeAt),
    dinnerCutoffAt,
    dinnerCutoffLabel: formatClock12h(dinnerCutoffAt),
    digestionDelayedBedtime,
    lateMealConflict,
    mealToBedGapHours,
    mechanisms,
  };
}

/**
 * Compares logged actual sleep against recommended duration & digestion alignment,
 * classifying outcomes and returning specific physiological effects and actionable solutions.
 */
export function evaluateSleepComparison({
  loggedSleep,
  recommended,
  alignment,
  exercises = [],
}: EvaluateSleepComparisonInput): SleepComparisonResult {
  const loggedHours = loggedSleep.duration_hours;
  const recommendedHours = recommended.recommendedHours;
  const deltaHours = Number((loggedHours - recommendedHours).toFixed(2));
  const absDeltaMinutes = Math.max(1, Math.round(Math.abs(deltaHours) * 60));
  const surplusCeiling = recommended.healthyRange.max + 0.5;

  let durationStatus: SleepDurationStatus;
  if (deltaHours <= -1.5) {
    durationStatus = "severe_deficit";
  } else if (deltaHours <= -0.5) {
    durationStatus = "mild_deficit";
  } else if (deltaHours >= 1.0 || loggedHours > surplusCeiling) {
    durationStatus = "surplus";
  } else {
    durationStatus = "aligned";
  }

  const hasLateMealConflict = alignment.lateMealConflict;
  const status: SleepComparisonStatus =
    durationStatus === "aligned" && hasLateMealConflict ? "late_meal_conflict" : durationStatus;

  const hasWorkout = exercises.length > 0;
  const totalWorkoutMinutes = exercises.reduce(
    (sum, ex) => sum + Math.max(0, ex.duration_minutes),
    0
  );
  const workoutContext = hasWorkout
    ? ` after ${Math.round(totalWorkoutMinutes)} min of training`
    : "";

  const effectiveBuffer = alignment.requiredBufferHours > 0 ? alignment.requiredBufferHours : 3;
  const gapLabel =
    alignment.mealToBedGapHours !== null
      ? `${alignment.mealToBedGapHours}h`
      : "a shortened";
  const mealDesc = alignment.anchorMealLabel ?? "your evening meal";

  const lateMealEffects = [
    `Shortened meal-to-bed gap (${gapLabel} vs. ${effectiveBuffer}h needed for ${mealDesc}) increases supine acid reflux and GERD micro-arousals.`,
    "Diet-induced thermogenesis elevates core body temperature against slow-wave sleep cooling, while post-DLMO melatonin blunts insulin and elevates nocturnal glucose.",
  ];
  const lateMealSolutions = [
    `Finish dinner by ${alignment.dinnerCutoffLabel} (${effectiveBuffer}h before ${alignment.recommendedBedtimeLabel}) to clear gastric load before lying down.`,
    "Take a 10–15 min gentle post-meal walk, stay upright or sleep on your left side tonight, and choose only a light snack if hungry late.",
  ];

  let statusLabel: string;
  let summary: string;
  let effects: string[];
  let solutions: string[];

  if (durationStatus === "severe_deficit") {
    statusLabel = "Severe Sleep Deficit";
    summary = `Logged ${formatHoursCompact(loggedHours)} vs. ${formatHoursCompact(recommendedHours)} target (${deltaHours}h deficit${hasLateMealConflict ? " + late meal overlap" : ""}).`;
    effects = [
      "Elevated morning cortisol with ghrelin rise and leptin suppression (+15–25% next-day hunger and carbohydrate cravings).",
      `Acute insulin resistance and blunted slow-wave sleep growth hormone release, slowing muscle and tissue repair${workoutContext}.`,
      "Reduced cognitive reaction speed, lower emotional regulation, and higher perceived exertion during workouts.",
    ];
    solutions = [
      `Target ${alignment.recommendedBedtimeLabel} tonight (moving bedtime earlier by ${absDeltaMinutes} min toward ${formatHoursCompact(recommendedHours)}).`,
      `Finish your last meal by ${alignment.dinnerCutoffLabel} so digestion clears before sleep.`,
      `Take an optional 20–25 min power nap before 3:00 PM (preserves tonight's sleep drive), anchor meals with protein + fiber today, and cut caffeine 8–10h before ${alignment.recommendedBedtimeLabel}.`,
    ];
  } else if (durationStatus === "mild_deficit") {
    statusLabel = "Mild Sleep Deficit";
    summary = `Logged ${formatHoursCompact(loggedHours)} vs. ${formatHoursCompact(recommendedHours)} target (${deltaHours}h${hasLateMealConflict ? " + late meal overlap" : ""}).`;
    effects = [
      `Mild daytime fatigue and higher perceived exertion${workoutContext}.`,
      "Subtle appetite and postprandial glycemic drift alongside slightly slower overnight recovery.",
    ];
    solutions = [
      `Move bedtime earlier by ${absDeltaMinutes} min toward ${alignment.recommendedBedtimeLabel}.`,
      `Keep dinner moderate in fat and added sugar before ${alignment.dinnerCutoffLabel}.`,
      `Get 10–15 min of bright outdoor sunlight soon after waking near ${alignment.recommendedWakeLabel}.`,
    ];
  } else if (durationStatus === "surplus") {
    statusLabel = "Sleep Surplus";
    summary = `Logged ${formatHoursCompact(loggedHours)} vs. ${formatHoursCompact(recommendedHours)} target (+${deltaHours}h above target${hasLateMealConflict ? " + late meal overlap" : ""}).`;
    effects = [
      "Sleep inertia (morning grogginess from waking mid-N3/REM cycle) and circadian phase drift that can delay tonight's sleep onset.",
      `Above your ${recommended.healthyRange.max}h age-bracket upper guideline, chronic oversleeping without heavy training is linked with lower daytime NEAT and metabolic sluggishness.`,
    ];
    solutions = [
      `Anchor your wake alarm at ${alignment.recommendedWakeLabel} and get 15 min of bright outdoor light within 30 min of waking.`,
      `Add brisk morning movement to clear inertia and rebuild sleep pressure for ${alignment.recommendedBedtimeLabel}.`,
      `If you still feel unrefreshed after ${formatHoursCompact(loggedHours)}, inspect sleep quality, late meals, or fragmentation triggers.`,
    ];
  } else if (hasLateMealConflict) {
    statusLabel = "Late Meal Overlap";
    summary = `Duration (${formatHoursCompact(loggedHours)}) met your ${formatHoursCompact(recommendedHours)} target, but bedtime overlapped active digestion (${gapLabel} vs. ${effectiveBuffer}h buffer).`;
    effects = [...lateMealEffects];
    solutions = [...lateMealSolutions];
  } else {
    statusLabel = "Aligned";
    summary = `Logged ${formatHoursCompact(loggedHours)} aligns well with your ${formatHoursCompact(recommendedHours)} recovery target.`;
    effects = [
      "Balanced cortisol, ghrelin, and leptin signaling supporting steady daytime appetite and energy.",
      `Complete slow-wave and REM sleep architecture for neuromuscular recovery${workoutContext} and memory consolidation.`,
      "Optimal nocturnal insulin sensitivity and cardiovascular parasympathetic recovery.",
    ];
    solutions = [
      `Keep your wake time anchored near ${alignment.recommendedWakeLabel} (±30 min) to lock in circadian rhythm.`,
      `Maintain a ${effectiveBuffer}h meal-to-bed buffer (dinner around ${alignment.dinnerCutoffLabel} or earlier).`,
      "Front-load hydration earlier in the day so overnight sleep stays uninterrupted.",
    ];
  }

  if (durationStatus !== "aligned" && hasLateMealConflict) {
    effects.push(...lateMealEffects);
    solutions.push(...lateMealSolutions);
  }

  return {
    loggedHours,
    recommendedHours,
    deltaHours,
    durationStatus,
    hasLateMealConflict,
    status,
    statusLabel,
    summary,
    effects,
    solutions,
  };
}
