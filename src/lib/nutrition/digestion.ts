import type { DigestionBoost, ExerciseLogResponse, MealLogResponse } from "@/types/nutrition";

export type DigestionStatus = "scheduled" | "digesting" | "digested";

export interface MealDigestionPrediction {
  status: DigestionStatus;
  totalMinutes: number;
  elapsedMinutes: number;
  minutesLeft: number;
  digestedPct: number;
  digestedKcal: number;
  remainingKcal: number;
  estimatedCompleteIso: string;
  estimatedCompleteLabel: string;
  paceNote: string;
}

export interface SleepSuggestion {
  status: "ready" | "wait";
  sleepReadyIso: string;
  sleepReadyLabel: string;
  wakeAtLabel: string;
  minutesUntilReady: number;
  basedOnMealLabel: string;
  reason: string;
}

export interface DayDigestionSummary {
  totalEatenKcal: number;
  totalDigestedKcal: number;
  totalStillDigestingKcal: number;
  workoutBurnedKcal: number;
  netKcal: number;
  netAbsorbedKcal: number;
  overallDigestedPct: number;
  nextClearAtLabel: string | null;
  sleepSuggestion: SleepSuggestion | null;
}

export function formatDurationCompact(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}m`;
}

export function formatClock12h(date: Date): string {
  if (Number.isNaN(date.getTime())) return "";
  try {
    return date.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    const h24 = date.getHours();
    const meridiem = h24 >= 12 ? "PM" : "AM";
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    const mm = String(date.getMinutes()).padStart(2, "0");
    return `${h12}:${mm} ${meridiem}`;
  }
}

export function formatHHMMTo12h(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return hhmm;
  const h24 = Number(match[1]);
  const mm = Number(match[2]);
  if (!Number.isFinite(h24) || !Number.isFinite(mm) || h24 < 0 || h24 > 23 || mm < 0 || mm > 59) {
    return hhmm;
  }
  const meridiem = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mm).padStart(2, "0")} ${meridiem}`;
}

function formatClockLabel(date: Date): string {
  return formatClock12h(date);
}

/**
 * Predicts gastric emptying and calorie absorption progress for a logged meal
 * based on when it was eaten, total calorie load, and macronutrient/fiber slowdown.
 */
export function predictMealDigestion(
  meal: MealLogResponse,
  now: Date = new Date()
): MealDigestionPrediction {
  const kcal = Math.max(0, Math.round(meal.meal_totals.calories_kcal));
  const fatG = Math.max(0, meal.meal_totals.fat_g);
  const proteinG = Math.max(0, meal.meal_totals.protein_g);
  const fiberG = Math.max(0, meal.meal_totals.fiber_g);

  // Gastric emptying duration (hours): larger meals + fat, protein & fiber slow absorption
  const rawHours =
    1.5 +
    (kcal / 450) * 1.1 +
    (fatG / 20) * 0.65 +
    (proteinG / 30) * 0.45 +
    (fiberG / 12) * 0.35;
  const clampedHours = Math.min(6.0, Math.max(1.0, rawHours));
  const totalMinutes = Math.round(clampedHours * 60);

  const parsedEaten = new Date(meal.metadata.timestamp);
  const eatenAt = Number.isNaN(parsedEaten.getTime()) ? now : parsedEaten;
  const estimatedCompleteAt = new Date(eatenAt.getTime() + totalMinutes * 60_000);
  const estimatedCompleteIso = estimatedCompleteAt.toISOString();
  const estimatedCompleteLabel = formatClockLabel(estimatedCompleteAt);

  const elapsedMinutes = (now.getTime() - eatenAt.getTime()) / 60_000;

  let paceNote = "Lighter fast-absorbing meal";
  if (fatG >= 22) {
    paceNote = "Higher fat slows emptying";
  } else if (proteinG >= 25) {
    paceNote = "High-protein steady release";
  } else if (fiberG >= 8) {
    paceNote = "Fiber-rich gradual absorption";
  }

  if (elapsedMinutes <= 0) {
    return {
      status: "scheduled",
      totalMinutes,
      elapsedMinutes: Math.round(elapsedMinutes),
      minutesLeft: totalMinutes,
      digestedPct: 0,
      digestedKcal: 0,
      remainingKcal: kcal,
      estimatedCompleteIso,
      estimatedCompleteLabel,
      paceNote,
    };
  }

  if (elapsedMinutes >= totalMinutes) {
    return {
      status: "digested",
      totalMinutes,
      elapsedMinutes: Math.round(elapsedMinutes),
      minutesLeft: 0,
      digestedPct: 100,
      digestedKcal: kcal,
      remainingKcal: 0,
      estimatedCompleteIso,
      estimatedCompleteLabel,
      paceNote,
    };
  }

  const u = elapsedMinutes / totalMinutes;
  const progress = u * u * (3 - 2 * u); // Smoothstep S-curve for lag + mid-phase intestinal absorption
  const digestedKcal = Math.min(kcal, Math.max(0, Math.round(kcal * progress)));
  const remainingKcal = Math.max(0, kcal - digestedKcal);
  const digestedPct = Math.min(99, Math.max(1, Math.round(progress * 100)));
  const minutesLeft = Math.max(1, Math.ceil(totalMinutes - elapsedMinutes));

  return {
    status: "digesting",
    totalMinutes,
    elapsedMinutes: Math.round(elapsedMinutes),
    minutesLeft,
    digestedPct,
    digestedKcal,
    remainingKcal,
    estimatedCompleteIso,
    estimatedCompleteLabel,
    paceNote,
  };
}

/**
 * Suggests an ideal bedtime aligned with gastric emptying (~85% digestion clearance)
 * so lying down avoids acid reflux and supports deeper sleep.
 */
export function computeSleepSuggestion(
  meals: MealLogResponse[],
  now: Date = new Date()
): SleepSuggestion | null {
  if (meals.length === 0) return null;

  let latestSleepReadyMs = 0;
  let anchorMeal: MealLogResponse = meals[0];

  for (const meal of meals) {
    const pred = predictMealDigestion(meal, now);
    const parsedEaten = new Date(meal.metadata.timestamp);
    const eatenAt = Number.isNaN(parsedEaten.getTime()) ? now : parsedEaten;

    const minDelay = meal.meal_totals.calories_kcal >= 350 ? 120 : 90;
    const sleepDelayMinutes = Math.max(minDelay, Math.round(pred.totalMinutes * 0.85));
    const mealSleepReadyMs = eatenAt.getTime() + sleepDelayMinutes * 60_000;

    if (mealSleepReadyMs >= latestSleepReadyMs) {
      latestSleepReadyMs = mealSleepReadyMs;
      anchorMeal = meal;
    }
  }

  const sleepReadyAt = new Date(latestSleepReadyMs);
  const wakeAt = new Date(latestSleepReadyMs + 8 * 60 * 60_000);
  const sleepReadyLabel = formatClockLabel(sleepReadyAt);
  const wakeAtLabel = formatClockLabel(wakeAt);

  const slotRaw = anchorMeal.inferred_meal_slot || "meal";
  const basedOnMealLabel = slotRaw.charAt(0).toUpperCase() + slotRaw.slice(1);

  const diffMin = (latestSleepReadyMs - now.getTime()) / 60_000;
  if (diffMin <= 0) {
    return {
      status: "ready",
      sleepReadyIso: sleepReadyAt.toISOString(),
      sleepReadyLabel,
      wakeAtLabel,
      minutesUntilReady: 0,
      basedOnMealLabel,
      reason: "Digestion is clear enough for restful sleep.",
    };
  }

  const minutesUntilReady = Math.max(1, Math.ceil(diffMin));
  const reason =
    anchorMeal.meal_totals.fat_g >= 22
      ? "Higher-fat meal—waiting helps prevent reflux & improves deep sleep."
      : "Letting your last meal empty ~85% supports deeper sleep.";

  return {
    status: "wait",
    sleepReadyIso: sleepReadyAt.toISOString(),
    sleepReadyLabel,
    wakeAtLabel,
    minutesUntilReady,
    basedOnMealLabel,
    reason,
  };
}

export function computeDayDigestionSummary(
  meals: MealLogResponse[],
  exercises: ExerciseLogResponse[],
  now: Date = new Date()
): DayDigestionSummary {
  let totalEatenKcal = 0;
  let totalDigestedKcal = 0;
  let latestActiveEndMs = 0;
  let nextClearAtLabel: string | null = null;

  for (const meal of meals) {
    const kcal = Math.max(0, Math.round(meal.meal_totals.calories_kcal));
    const pred = predictMealDigestion(meal, now);
    totalEatenKcal += kcal;
    totalDigestedKcal += pred.digestedKcal;

    if (pred.status !== "digested") {
      const endMs = new Date(pred.estimatedCompleteIso).getTime();
      if (endMs > latestActiveEndMs) {
        latestActiveEndMs = endMs;
        nextClearAtLabel = pred.estimatedCompleteLabel;
      }
    }
  }

  const totalStillDigestingKcal = Math.max(0, totalEatenKcal - totalDigestedKcal);
  const workoutBurnedKcal = Math.max(
    0,
    Math.round(exercises.reduce((s, e) => s + e.calories_burned_kcal, 0))
  );
  const netKcal = Math.max(0, totalEatenKcal - workoutBurnedKcal);
  const netAbsorbedKcal = Math.max(0, totalDigestedKcal - workoutBurnedKcal);
  const overallDigestedPct =
    totalEatenKcal > 0 ? Math.min(100, Math.round((totalDigestedKcal / totalEatenKcal) * 100)) : 0;
  const sleepSuggestion = computeSleepSuggestion(meals, now);

  return {
    totalEatenKcal,
    totalDigestedKcal,
    totalStillDigestingKcal,
    workoutBurnedKcal,
    netKcal,
    netAbsorbedKcal,
    overallDigestedPct,
    nextClearAtLabel,
    sleepSuggestion,
  };
}

/**
 * Returns AI-generated digestion boost tips when present on the meal,
 * or synthesizes concise, food- and macro-aware digestion suggestions as fallback.
 */
export function getMealDigestionBoost(meal: MealLogResponse): DigestionBoost {
  if (meal.digestion_boost && meal.digestion_boost.tips.length > 0) {
    return meal.digestion_boost;
  }

  const combinedText = [
    meal.source_prompt,
    ...meal.items.map((i) => i.item_name),
  ]
    .join(" ")
    .toLowerCase();

  const { calories_kcal, fat_g, sugar_g, fiber_g } = meal.meal_totals;
  const isSweetOrDessert =
    sugar_g >= 20 ||
    /\b(halwa|halva|cake|pastry|mithai|gulab\s*jamun|jalebi|ice\s*cream|kheer|barfi|laddu|laddoo|brownie|cookie|dessert)\b/.test(
      combinedText
    );
  const isHighFat = fat_g >= 20 || calories_kcal >= 650;
  const hasLegumes =
    fiber_g >= 6 ||
    /\b(matki|dal|daal|rajma|chole|chana|sprouts|beans|lentil|usal|sambar)\b/.test(combinedText);
  const isDinnerOrLate = meal.inferred_meal_slot === "dinner";

  if (isSweetOrDessert && isHighFat) {
    return {
      summary: "Rich sugar + fat combo slows gastric emptying and spikes glucose.",
      source: "rule_based",
      tips: [
        {
          action_type: "walk",
          title: "15 min gentle post-meal walk",
          detail: "Easy walking helps move a calorie-dense sweet meal through the stomach and blunts the sugar spike.",
        },
        isDinnerOrLate
          ? {
              action_type: "posture",
              title: "Warm saunf water & stay upright 2.5h+",
              detail: "Sip warm fennel or ginger water 20 min later and avoid lying flat immediately to prevent reflux.",
            }
          : {
              action_type: "drink",
              title: "Warm water with saunf or ginger",
              detail: "Sipping warm fennel or ginger water 20 min after eating eases richness and supports digestion.",
            },
      ],
    };
  }

  if (isSweetOrDessert) {
    return {
      summary: "Higher simple sugars absorb quickly; light movement keeps energy steady.",
      source: "rule_based",
      tips: [
        {
          action_type: "walk",
          title: "10–15 min brisk stroll",
          detail: "Light post-meal movement helps muscles clear glucose smoothly instead of causing a crash.",
        },
        {
          action_type: "drink",
          title: "Warm water with saunf or cinnamon",
          detail: "Hydrating gently with warm water eases sweetness and aids smooth emptying.",
        },
      ],
    };
  }

  if (isHighFat) {
    return {
      summary: "Higher fat load slows stomach emptying and takes longer to clear.",
      source: "rule_based",
      tips: [
        {
          action_type: "walk",
          title: "15 min easy walk",
          detail: "Gentle walking stimulates gut motility without stressing a full stomach.",
        },
        {
          action_type: "drink",
          title: "Warm jeera or ajwain water",
          detail: "A small glass of warm cumin or carom-seed water 20 min later helps ease heaviness.",
        },
      ],
    };
  }

  if (hasLegumes) {
    return {
      summary: "Fiber-rich legumes digest steadily and benefit from gentle gut-soothing aids.",
      source: "rule_based",
      tips: [
        {
          action_type: "drink",
          title: "Warm ajwain or saunf water",
          detail: "Traditional carom or fennel seeds with warm water help minimize legume bloating and gas.",
        },
        {
          action_type: "walk",
          title: "10 min light stroll",
          detail: "A short easy walk supports smooth intestinal transit after high-fiber meals.",
        },
      ],
    };
  }

  return {
    summary: "Balanced meal with steady digestion pace.",
    source: "rule_based",
    tips: [
      {
        action_type: "walk",
        title: "10 min gentle walk",
        detail: "A brief relaxed walk after eating boosts gut motility and blood sugar stability.",
      },
      isDinnerOrLate
        ? {
            action_type: "drink",
            title: "Sip warm water slowly",
            detail: "Wait 15–20 min before sipping warm water (avoid ice-cold drinks) for comfortable overnight digestion.",
          }
        : {
            action_type: "food",
            title: "Roasted saunf or spiced chaas",
            detail: "A pinch of roasted fennel seeds or a small glass of jeera chaas refreshes digestion.",
          },
    ],
  };
}
