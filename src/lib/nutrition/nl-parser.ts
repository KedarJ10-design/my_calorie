import {
  computeDailyGoalPercentages,
  computeMealTotals,
  groundMealItem,
  normalizeUnit,
  recalculateMealCard,
  scaleMealItemSafely,
  type CandidateMealItem,
} from "./grounding";
import { buildExerciseRationale, computeMetCalories, lookupMetActivity, MET_ACTIVITY_DB } from "./met-db";
import { lbsToKg } from "./goals";
import { calculateDurationFromBedWake } from "./sleep";
import type {
  AnyLogResponse,
  CorrectionLogResponse,
  DigestionBoost,
  ExecutionMode,
  ExerciseLogResponse,
  MealLogResponse,
  MealSlot,
  SleepLogResponse,
  UserProfile,
  WeightLogResponse,
} from "@/types/nutrition";

const WORD_NUMBERS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  ek: 1,
  two: 2,
  do: 2,
  couple: 2,
  three: 3,
  teen: 3,
  four: 4,
  chaar: 4,
  char: 4,
  five: 5,
  paanch: 5,
  panch: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  twelve: 12,
  dozen: 12,
  half: 0.5,
  aadha: 0.5,
  adha: 0.5,
  quarter: 0.25,
  dedh: 1.5,
  dhai: 2.5,
};

const CONTAINER_UNIT_PATTERN =
  "(?:oz|ounces?|gms?|g|grams?|kg|lbs?|pounds?|ml|mls|l|liters?|litres?|cups?|tbsp|tablespoons?|tsp|teaspoons?|spoons?|ladles?|katoris?|cutting|slices?|pieces?|pcs|bowls?|plates?|glass(?:es)?|cans?|bottles?|scoops?|handfuls?|servings?|fillets?|breasts?|tall|grande)";

const TRAILING_UNIT_PATTERN =
  "(?:oz|ounces?|gms?|g|grams?|kg|lbs?|pounds?|ml|mls|l|liters?|litres?|cups?|tbsp|tablespoons?|tsp|teaspoons?|spoons?|ladles?|katoris?|slices?|pieces?|pcs|bowls?|plates?|glass(?:es)?|cans?|bottles?|scoops?|handfuls?|servings?)";

const CORRECTION_UNIT_PATTERN =
  "(?:oz|ounces?|gms?|g|grams?|kg|lbs?|pounds?|ml|mls|l|liters?|litres?|cups?|tbsp|tablespoons?|tsp|teaspoons?|spoons?|ladles?|katoris?|rotis?|phulkas?|chapatis?|parathas?|naans?|pooris?|idlis?|dosas?|vadas?|samosas?|slices?|pieces?|pcs|bowls?|plates?|glass(?:es)?|scoops?|servings?|minutes?|mins?|min|hours?|hrs?|km|kilometers?|kilometres?|mi|miles?)";

const NUMBER_TOKEN_PATTERN =
  "(?:\\d+(?:\\.\\d+)?|\\d+/\\d+|one|ek|two|do|three|teen|four|chaar|char|five|paanch|panch|six|seven|eight|nine|ten|half|aadha|adha|quarter|dedh|dhai|couple|dozen|an?)";

// Common Indian dish + accompaniment combos often typed without commas/and
const INDIAN_COMBO_ACCOMPANIMENTS =
  "(?:makkhan|makhan|white\\s+butter|butter|ghee|desi\\s+ghee|sambar|sambhar|chutney|coconut\\s+chutney|mint\\s+chutney|curd|dahi|raita|boondi\\s+raita|dal|daal|sabji|sabzi|subzi|bhaji|aloo\\s+sabzi|chole|rajma|pickle|achaar|achar)";

const INDIAN_MAIN_DISH_WORDS =
  "(?:rotis?|phulkas?|chapatis?|chapattis?|parathas?|paranthas?|aloo\\s+parathas?|paneer\\s+parathas?|gobi\\s+parathas?|naans?|butter\\s+naans?|garlic\\s+naans?|pooris?|puris?|bhaturas?|bhature|idlis?|steamed\\s+idlis?|dosas?|masala\\s+dosas?|plain\\s+dosas?|vadas?|medu\\s+vadas?|samosas?|chillas?|besan\\s+chillas?|poha|kanda\\s+poha|upma|khichdi|biryani|chicken\\s+biryani|pulao)";

function normalizeUnitSafe(rawUnit: string): string {
  const lower = rawUnit.toLowerCase().trim().replace(/\.$/, "");
  if (lower === "mls") return "ml";
  if (lower === "liter" || lower === "liters" || lower === "litre" || lower === "litres") return "l";
  return normalizeUnit(rawUnit);
}

export function inferMealSlot(prompt: string, now = new Date()): MealSlot {
  const lower = prompt.toLowerCase();

  // Explicit time-of-day / meal-name cues take priority over food-item heuristics
  const explicitMatches: Array<{ index: number; slot: MealSlot }> = [];
  const addCue = (regex: RegExp, slot: MealSlot) => {
    const m = regex.exec(lower);
    if (m) explicitMatches.push({ index: m.index, slot });
  };
  addCue(/\b(?:breakfast|morning|subah|nashta|nashte)\b/, "breakfast");
  addCue(/\b(?:lunch|midday|noon|dopahar)\b/, "lunch");
  addCue(/\b(?:snack|snacks|shaam|evening\s+snack|tea\s*time)\b/, "snack");
  addCue(/\b(?:dinner|supper|raat|tonight|night)\b/, "dinner");

  if (explicitMatches.length > 0) {
    explicitMatches.sort((a, b) => a.index - b.index);
    return explicitMatches[0].slot;
  }

  if (/\b(omelet|omelette|oatmeal|pancake|waffle|cereal|bagel|coffee|latte|toast|poha|upma|idli|dosa|paratha|chilla|chai)\b/.test(lower)) {
    return "breakfast";
  }
  if (/\b(sandwich|burrito|pho|salad|thali|rajma|chole|khichdi|dal|roti|sabzi|curd|dahi|raita)\b/.test(lower)) {
    return "lunch";
  }
  if (/\b(evening|steak|salmon|biryani|ramen|pasta|curry|paneer|naan|tandoori)\b/.test(lower)) {
    return "dinner";
  }
  if (/\b(bar|almonds|nuts|cookie|apple|banana|shake|chocolate|chips|samosa|makhana|dhokla|chaat|bhel|pani\s+puri|golgappa|lassi)\b/.test(lower)) {
    return "snack";
  }

  const hour = now.getHours();
  if (hour < 11) return "breakfast";
  if (hour < 15) return "lunch";
  if (hour < 18) return "snack";
  return "dinner";
}

function parseLeadingNumber(token: string): number | null {
  const clean = token.toLowerCase().trim();
  if (WORD_NUMBERS[clean] !== undefined) return WORD_NUMBERS[clean];
  if (/^\d+\/\d+$/.test(clean)) {
    const [num, den] = clean.split("/").map(Number);
    return den > 0 ? num / den : null;
  }
  if (/^\d+(\.\d+)?$/.test(clean)) {
    return parseFloat(clean);
  }
  return null;
}

export function detectWeightIntent(
  prompt: string,
  profile: UserProfile,
  executionMode: ExecutionMode
): WeightLogResponse | null {
  const trimmed = prompt.trim();
  const prefixedMatch = trimmed.match(
    /\b(?:i\s+weigh|weighed\s*(?:in\s*at)?|my\s+weight\s*(?:is)?|weight\s*[:=]?)\s*(\d+(?:\.\d+)?)(?:\s*(kg|kgs|kilograms?|lb|lbs|pounds?)\b|(?!\.\d)(?![a-z0-9])(?!\s*(?:g|gm|gms|grams?|oz|ounces?|ml|mls|l|liters?|min|mins|minutes?|m|h|hr|hrs|hours?|km|mi|cal|kcal|reps?|sets?|steps?)\b))/i
  );
  const standaloneMatch = !prefixedMatch
    ? trimmed.match(
        /^(?:(?:today|morning|now|current)\s+)?(\d+(?:\.\d+)?)\s*(kg|kgs|kilograms?|lb|lbs|pounds?)$/i
      )
    : null;

  const match = prefixedMatch ?? standaloneMatch;
  if (!match) return null;

  // Reject food-prep phrasing like "weighed 150g paneer" / "weighed 200 of paneer"
  if (prefixedMatch && !match[2] && /\bweighed\b/i.test(match[0])) {
    return null;
  }

  const rawValue = parseFloat(match[1]);
  const rawUnit = (match[2] ?? profile.weight_unit).toLowerCase();
  const isLbs = rawUnit.startsWith("lb") || rawUnit.startsWith("pound");

  if (!Number.isFinite(rawValue)) return null;
  if (standaloneMatch && (isLbs ? rawValue < 55 || rawValue > 772 : rawValue < 25 || rawValue > 350)) {
    return null;
  }

  const weightKg = isLbs ? lbsToKg(rawValue) : Number(rawValue.toFixed(1));
  if (!Number.isFinite(weightKg) || weightKg < 25 || weightKg > 350) {
    throw new Error("Weight must be between 25 kg and 350 kg.");
  }
  const nowIso = new Date().toISOString();

  return {
    entry_id: `ent_wt_${Date.now().toString(36)}`,
    entry_type: "weight",
    execution_mode: executionMode,
    source_prompt: prompt,
    weight_kg: weightKg,
    display_unit: isLbs ? "lbs" : "kg",
    recorded_at: nowIso,
    delta_from_target_kg: Number((weightKg - profile.target_weight_kg).toFixed(1)),
    metadata: {
      timestamp: nowIso,
      editable: true,
    },
  };
}

function formatLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseClockTokenToHHMM(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase().replace(/\./g, "");
  const match = cleaned.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!match) return null;

  const hour = Number(match[1]);
  const minute = match[2] !== undefined ? Number(match[2]) : 0;
  const meridiem = match[3];

  if (!Number.isInteger(hour) || !Number.isInteger(minute) || minute < 0 || minute > 59) {
    return null;
  }

  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    const h24 = hour === 12 ? (meridiem === "pm" ? 12 : 0) : meridiem === "pm" ? hour + 12 : hour;
    return `${String(h24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  }

  // Without AM/PM, require explicit :MM 24h time
  if (match[2] === undefined || hour < 0 || hour > 23) {
    return null;
  }
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

const EXPLICIT_SLEEP_KEYWORD_REGEX = /\b(?:slept|sleep|nap|napped|bedtime)\b/i;
const TEMPORAL_SLEEP_MODIFIER_REGEX = /\b(?:before|prior\s+to)\s+(?:sleep|bedtime)\b/gi;

function stripTemporalSleepModifiers(text: string): string {
  return text.replace(TEMPORAL_SLEEP_MODIFIER_REGEX, " ").replace(/\s+/g, " ").trim();
}

export function detectSleepIntent(
  prompt: string,
  executionMode: ExecutionMode,
  selectedDate?: string,
  providerModel?: string
): SleepLogResponse | null {
  const trimmed = prompt.trim();
  const withoutTemporalModifiers = stripTemporalSleepModifiers(trimmed);
  if (!EXPLICIT_SLEEP_KEYWORD_REGEX.test(withoutTemporalModifiers)) return null;

  let working = withoutTemporalModifiers;
  let quality: number | undefined;

  const qualityMatch =
    working.match(/\bquality\s*(?:[:=]|of|was|is)?\s*(\d+)\s*(?:\/\s*5)?\b/i) ??
    working.match(/\b(\d+)\s*\/\s*5\s*quality\b/i);
  if (qualityMatch) {
    const q = Number(qualityMatch[1]);
    if (Number.isInteger(q) && q >= 1 && q <= 5) {
      quality = q;
    }
    working = working.replace(qualityMatch[0], " ").replace(/\s+/g, " ").trim();
  }

  const dateKey = selectedDate ?? formatLocalIsoDate(new Date());
  const nowIso = new Date().toISOString();
  const buildResponse = (
    durationHours: number,
    bedtimeHHMM: string | null,
    wakeTimeHHMM: string | null
  ): SleepLogResponse => {
    const entryId = `ent_slp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    return {
      entry_id: entryId,
      entry_type: "sleep",
      execution_mode: executionMode,
      source_prompt: prompt,
      sleep_entry: {
        entry_id: entryId,
        date: dateKey,
        duration_hours: Number(durationHours.toFixed(2)),
        bedtime_hhmm: bedtimeHHMM,
        wake_time_hhmm: wakeTimeHHMM,
        ...(quality !== undefined ? { quality } : {}),
        source: "text",
        logged_at: nowIso,
        last_edited_at: null,
      },
      metadata: {
        timestamp: nowIso,
        editable: true,
        last_edited_at: null,
        ...(providerModel ? { provider_model: providerModel } : {}),
        date: dateKey,
      },
    };
  };

  // 1. Time-span patterns (12h AM/PM or 24h HH:MM)
  // Require clock-like tokens (:mm or am/pm) so "7 to 8 hours" is not misread as 7am-8am.
  const clockTokenPattern = "\\d{1,2}(?::\\d{2}\\s*(?:a\\.?m\\.?|p\\.?m\\.?)?|\\s*(?:a\\.?m\\.?|p\\.?m\\.?))";
  const spanMatch =
    working.match(
      new RegExp(`\\b(?:from|at|since)?\\s*(${clockTokenPattern})\\s*(?:to|until|til|-|–)\\s*(${clockTokenPattern})\\b`, "i")
    ) ??
    working.match(
      new RegExp(`\\bbedtime\\s*(?:at|was|is)?\\s*(${clockTokenPattern})[,;\\s]+(?:and\\s+)?(?:wake(?:\\s+up|\\s+time)?|woke(?:\\s+up)?)\\s*(?:at|was|is)?\\s*(${clockTokenPattern})\\b`, "i")
    );

  if (spanMatch) {
    const bedHHMM = parseClockTokenToHHMM(spanMatch[1]);
    const wakeHHMM = parseClockTokenToHHMM(spanMatch[2]);
    if (!bedHHMM || !wakeHHMM) {
      throw new Error("Sleep bedtime and wake time must be valid 12-hour or 24-hour clock times.");
    }
    const dur = calculateDurationFromBedWake(bedHHMM, wakeHHMM);
    if (!dur.ok) {
      throw new Error(dur.error);
    }
    return buildResponse(dur.hours, bedHHMM, wakeHHMM);
  }

  // If no explicit sleep/nap verb (slept/nap/napped) and an exercise activity is present without
  // an explicit sleep-attached duration (e.g. "30 min yoga at bedtime", "20 min walk for sleep"),
  // do not hijack the exercise prompt.
  const hasStrongSleepVerb = /\b(?:slept|nap|napped)\b/i.test(working);
  const hasDirectSleepDurationPhrase =
    /\bsleep\s+(?:for\s+)?-?\d/i.test(working) ||
    /-?\d+(?:\.\d+)?\s*(?:-|\s)?\s*(?:hours?|hrs?|hr|h|minutes?|mins?|min)\s+(?:of\s+)?sleep\b/i.test(working);
  if (!hasStrongSleepVerb && !hasDirectSleepDurationPhrase && hasExerciseKeyword(working)) {
    return null;
  }

  // 2. Explicit non-finite sleep tokens
  if (/\b(?:nan|infinity)\b/i.test(working)) {
    throw new Error("Sleep duration must be between 0.25 and 16 hours.");
  }

  // 3. Duration phrases (combined hours+min, hours, minutes, or bare number after sleep/slept/nap)
  let durationHours: number | null = null;

  const combinedMatch = working.match(
    /(?<![a-z0-9.])(-?\d+(?:\.\d+)?)\s*(?:hours?|hrs?|hr|h)\s*(?:and\s+)?(-?\d+(?:\.\d+)?)\s*(?:minutes?|mins?|min|m)\b/i
  );
  if (combinedMatch) {
    const hrs = Number(combinedMatch[1]);
    const mins = Number(combinedMatch[2]);
    if (!Number.isFinite(hrs) || !Number.isFinite(mins) || hrs < 0 || mins < 0) {
      throw new Error("Sleep duration must be between 0.25 and 16 hours.");
    }
    durationHours = Number((hrs + mins / 60).toFixed(2));
  } else {
    const hourMatch = working.match(
      /(?<![a-z0-9.])(-?\d+(?:\.\d+)?)\s*(?:-|\s)?\s*(?:hours?|hrs?|hr|h)\b/i
    );
    const minMatch = !hourMatch
      ? working.match(/(?<![a-z0-9.])(-?\d+(?:\.\d+)?)\s*(?:-|\s)?\s*(?:minutes?|mins?|min)\b/i) ??
        working.match(/\b(?:slept|sleep|napped|nap)\s+(?:for\s+)?(-?\d+(?:\.\d+)?)\s*m\b/i) ??
        working.match(/(?<![a-z0-9.])(-?\d+(?:\.\d+)?)\s*m\s+(?:nap|sleep)\b/i)
      : null;

    if (hourMatch) {
      durationHours = Number(hourMatch[1]);
    } else if (minMatch) {
      durationHours = Number((Number(minMatch[1]) / 60).toFixed(2));
    } else {
      const bareSleepMatch = working.match(/\b(?:slept|sleep|napped|nap)\s+(?:for\s+)?(-?\d+(?:\.\d+)?)\b/i);
      if (bareSleepMatch) {
        durationHours = Number(bareSleepMatch[1]);
      } else {
        const wordHourMatch = working.match(
          /\b(one|two|three|four|five|six|seven|eight|nine|ten|twelve|half)\s*(?:an?\s+)?(?:hours?|hrs?|hr)\b/i
        );
        if (wordHourMatch) {
          durationHours = parseLeadingNumber(wordHourMatch[1]);
        }
      }
    }
  }

  if (durationHours === null) {
    return null;
  }

  if (!Number.isFinite(durationHours) || durationHours < 0.25 || durationHours > 16) {
    throw new Error("Sleep duration must be between 0.25 and 16 hours.");
  }

  return buildResponse(durationHours, null, null);
}

export function detectCorrectionIntent(
  prompt: string,
  correctionContext:
    | { target_entry_id: string; current_entry: MealLogResponse | ExerciseLogResponse }
    | undefined,
  profile: UserProfile,
  executionMode: ExecutionMode
): CorrectionLogResponse | null {
  if (!correctionContext) return null;
  const trimmed = prompt.trim();
  const lowerPrompt = trimmed.toLowerCase();

  // Never hijack explicit sleep-logging prompts when active context is a meal or exercise
  if (
    EXPLICIT_SLEEP_KEYWORD_REGEX.test(stripTemporalSleepModifiers(trimmed)) &&
    (correctionContext.current_entry.entry_type as string) !== "sleep"
  ) {
    return null;
  }

  // Require an unambiguous correction cue (avoid hijacking new meals like "make 2 boiled eggs and 1 toast")
  const strongCue = /\b(actually|correction|instead|it\s+was|change\b|update\b|set\s+(?:the|my|it)|make\s+(?:the|my|it))\b/i.test(
    trimmed
  );
  if (!strongCue) return null;

  const entry = correctionContext.current_entry;

  // Match either numeric or word quantities with optional unit (e.g. "100 g", "half katori", "4", "60 minutes", "5 km")
  const qtyRegex = new RegExp(
    `\\b(${NUMBER_TOKEN_PATTERN})\\s*(${CORRECTION_UNIT_PATTERN})?\\b`,
    "gi"
  );
  const extractQtyMatches = (text: string) =>
    Array.from(text.matchAll(qtyRegex)).filter((m) => {
      const tok = m[1].toLowerCase();
      // Skip articles "a"/"an" and Hinglish "do" unless paired with an explicit unit
      if ((tok === "a" || tok === "an" || tok === "do") && !m[2]) return false;
      return true;
    });

  // In phrases like "actually 3 rotis instead of 2" or "make it 4 not 2", ignore the rejected old value after
  // "instead of" / "rather than" / "not" when a replacement quantity appears before it.
  const rejectionSplit = trimmed.split(/\b(?:instead\s+of|rather\s+than|not)\b/i);
  const preRejectionMatches = rejectionSplit.length > 1 ? extractQtyMatches(rejectionSplit[0]) : [];
  const allMatches = preRejectionMatches.length > 0 ? preRejectionMatches : extractQtyMatches(trimmed);
  const qtyMatch = allMatches[allMatches.length - 1];
  if (!qtyMatch) return null;

  const newValue = parseLeadingNumber(qtyMatch[1]);
  if (!newValue || !Number.isFinite(newValue) || newValue <= 0) return null;
  const rawUnitText = qtyMatch[2] ? qtyMatch[2].toLowerCase().trim() : "";
  const requestedRawUnit = qtyMatch[2] ? normalizeUnitSafe(qtyMatch[2]) : null;

  if (entry.entry_type === "meal") {
    let targetIdx = entry.items.findIndex((item) =>
      item.item_name
        .toLowerCase()
        .split(/[\s/(),-]+/)
        .some((w) => w.length >= 3 && new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "i").test(lowerPrompt))
    );

    // If no item name matched, only fall back to item 0 when there is an explicit referent ("it", "that") or single-item meal
    if (targetIdx === -1) {
      const hasReferent = /\b(it|that|portion|serving|this)\b/i.test(lowerPrompt);
      if (entry.items.length === 1 || hasReferent) {
        targetIdx = 0;
      } else {
        return null;
      }
    }

    const targetItem = entry.items[targetIdx];
    const currentUnitNorm = normalizeUnitSafe(targetItem.unit);

    let updatedItem = targetItem;
    if (requestedRawUnit && requestedRawUnit !== currentUnitNorm) {
      // Unit changed (e.g. "1 bowl" -> "100 g"): re-ground cleanly so we never multiply bowls by 100!
      const regrounded = groundMealItem(
        {
          item_name: targetItem.item_name,
          quantity: newValue,
          unit: requestedRawUnit,
        },
        targetIdx
      );
      updatedItem = { ...regrounded, item_id: targetItem.item_id };
    } else {
      updatedItem = scaleMealItemSafely(targetItem, newValue);
    }

    const updatedItems = entry.items.map((it, idx) => (idx === targetIdx ? updatedItem : it));
    const updatedMeal = recalculateMealCard(entry, updatedItems, profile);

    return {
      entry_type: "correction",
      execution_mode: executionMode,
      source_prompt: prompt,
      target_entry_id: entry.entry_id,
      patch_summary: `Updated ${targetItem.item_name} from ${targetItem.quantity} ${targetItem.unit} to ${updatedItem.quantity} ${updatedItem.unit}`,
      updated_entry: updatedMeal,
    };
  }

  // Exercise correction (distance OR duration)
  const isDistanceUnit = /^(?:km|kilometers?|kilometres?|mi|miles?)$/.test(rawUnitText);
  let newDistanceKm = entry.distance_km;
  let newDuration = entry.duration_minutes;
  let patchSummary: string;

  if (isDistanceUnit) {
    newDistanceKm = rawUnitText.startsWith("mi")
      ? Number((newValue * 1.60934).toFixed(2))
      : Number(newValue.toFixed(2));
    if (entry.distance_km && entry.distance_km > 0) {
      newDuration = Math.max(1, Math.round(entry.duration_minutes * (newDistanceKm / entry.distance_km)));
    } else {
      const speedKmh = lookupMetActivity(entry.activity_normalized).record.default_speed_kmh ?? 8.0;
      newDuration = Math.max(5, Math.round((newDistanceKm / speedKmh) * 60));
    }
    patchSummary = `Updated ${entry.activity_normalized} distance to ${newDistanceKm} km (${newDuration} min)`;
  } else {
    const unitStr = rawUnitText || "minutes";
    newDuration = unitStr.startsWith("h") ? Math.max(1, Math.round(newValue * 60)) : Math.max(1, Math.round(newValue));
    patchSummary = `Updated ${entry.activity_normalized} duration from ${entry.duration_minutes} min to ${newDuration} min`;
  }

  const newBurn = computeMetCalories({
    metValue: entry.met_value,
    weightKg: profile.weight_kg,
    durationMinutes: newDuration,
  });
  const updatedExercise: ExerciseLogResponse = {
    ...entry,
    duration_minutes: newDuration,
    distance_km: newDistanceKm,
    calories_burned_kcal: newBurn,
    ai_rationale: buildExerciseRationale({
      activity: entry.activity_normalized,
      metValue: entry.met_value,
      weightKg: profile.weight_kg,
      durationMinutes: newDuration,
      distanceKm: newDistanceKm,
      caloriesBurned: newBurn,
    }),
    metadata: {
      ...entry.metadata,
      last_edited_at: new Date().toISOString(),
    },
  };

  return {
    entry_type: "correction",
    execution_mode: executionMode,
    source_prompt: prompt,
    target_entry_id: entry.entry_id,
    patch_summary: patchSummary,
    updated_entry: updatedExercise,
  };
}

function hasExerciseKeyword(segment: string): boolean {
  const lower = segment.toLowerCase();
  return MET_ACTIVITY_DB.some((act) =>
    act.aliases.some((alias) => new RegExp(`\\b${alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(lower))
  );
}

function hasDurationDistOrSteps(segment: string): boolean {
  return /\b\d+(?:\.\d+)?\s*(?:min|mins|minutes?|hr|hrs|hours?|h|m|km|kilometers?|kilometres?|meters?|metres?|mi|miles?|k|steps?)\b/i.test(
    segment
  );
}

function hasStrongFoodKeyword(segment: string): boolean {
  return /\b(ate|had|drank|egg|eggs|rice|chicken|salad|toast|coffee|latte|pizza|burger|bowl|roti|phulka|chapati|dal|daal|paneer|poha|dosa|idli|chai|paratha|samosa|biryani|shake|curd|dahi|raita|milk|lassi|chaas|water|tea|oats|oatmeal|banana|apple|bread|butter|ghee|makhana|sabzi|subzi|chole|rajma|khichdi|upma|vada|chilla|dhokla)\b/i.test(
    segment
  );
}

function isLikelyExerciseClause(segment: string): boolean {
  const trimmed = segment.trim();
  if (!trimmed) return false;
  if (/\b(?:hot|corn|chili)\s+dogs?\b/i.test(trimmed)) return false;
  if (!hasExerciseKeyword(trimmed)) return false;
  return hasDurationDistOrSteps(trimmed) || !hasStrongFoodKeyword(trimmed);
}

export function parseExerciseSegment(
  segment: string,
  profile: UserProfile,
  executionMode: ExecutionMode,
  selectedDate?: string,
  providerModel?: string
): ExerciseLogResponse {
  const lower = segment.toLowerCase().replace(/(\d),(\d{3})\b/g, "$1$2");

  let intensity: "light" | "moderate" | "moderate_to_vigorous" | "vigorous" | undefined;
  if (/\b(light|easy|slow|gentle|casual)\b/.test(lower)) intensity = "light";
  else if (/\b(hard|intense|vigorous|fast|heavy|sprint|hiit)\b/.test(lower)) intensity = "vigorous";
  else if (/\b(brisk|moderate)\b/.test(lower)) intensity = "moderate";

  const { record, metValue, matchMethod } = lookupMetActivity(segment, intensity);

  // Extract step count if present (e.g., "8000 steps" or "10k steps")
  let parsedSteps = 0;
  const kStepsMatch = lower.match(/(\d+(?:\.\d+)?)\s*k\s+steps?\b/);
  const numStepsMatch = !kStepsMatch ? lower.match(/(\d+)\s*steps?\b/) : null;
  if (kStepsMatch) {
    parsedSteps = Math.round(parseFloat(kStepsMatch[1]) * 1000);
  } else if (numStepsMatch) {
    parsedSteps = parseInt(numStepsMatch[1], 10);
  }

  // Extract explicit distance units separately from bare "m" so prompts like
  // "30m run 5km" and "5km 45m walk" preserve both distance and duration.
  let distanceKm: number | null = null;
  let bareMinutesFromM: number | null = null;
  const explicitDistMatch = lower.match(
    /(\d+(?:\.\d+)?)\s*(km|kilometers?|kilometres?|mi|miles?|meters?|metres?|k(?!\s*steps?\b))\b/
  );
  if (explicitDistMatch) {
    const dVal = parseFloat(explicitDistMatch[1]);
    const dUnit = explicitDistMatch[2];
    if (dUnit === "mi" || dUnit.startsWith("mile")) {
      const km = Number((dVal * 1.60934).toFixed(2));
      distanceKm = km > 0 ? km : null;
    } else if (dUnit.startsWith("meter") || dUnit.startsWith("metre")) {
      const km = Number((dVal / 1000).toFixed(2));
      distanceKm = km > 0 ? km : null;
    } else {
      const km = Number(dVal.toFixed(2));
      distanceKm = km > 0 ? km : null;
    }
  }

  const isTrackOrSwim = /\b(swim|swimming|sprint|dash|lap|laps|pool)\b/.test(lower);
  const bareMMatches = lower.matchAll(/(\d+(?:\.\d+)?)\s*m\b/g);
  for (const mMatch of bareMMatches) {
    const mVal = parseFloat(mMatch[1]);
    if (!Number.isFinite(mVal) || mVal <= 0) continue;
    if (distanceKm === null && (isTrackOrSwim || mVal >= 100)) {
      const km = Number((mVal / 1000).toFixed(2));
      distanceKm = km > 0 ? km : null;
    } else if (bareMinutesFromM === null) {
      bareMinutesFromM = mVal;
    }
  }

  // Extract duration (combined hours + minutes, minutes, bare "m", hours/bare "h", steps, or inferred from distance/speed)
  let durationMinutes = 30;
  const hrMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:hr|hrs|hours?|h)\b/);
  const minMatch = lower.match(/(\d+(?:\.\d+)?)\s*(?:min|mins|minutes?)\b/);
  if (hrMatch && minMatch) {
    durationMinutes = Math.max(1, Math.round(parseFloat(hrMatch[1]) * 60 + parseFloat(minMatch[1])));
  } else if (hrMatch && bareMinutesFromM !== null) {
    durationMinutes = Math.max(1, Math.round(parseFloat(hrMatch[1]) * 60 + bareMinutesFromM));
  } else if (minMatch) {
    durationMinutes = Math.max(1, Math.round(parseFloat(minMatch[1])));
  } else if (bareMinutesFromM !== null) {
    durationMinutes = Math.max(1, Math.round(bareMinutesFromM));
  } else if (hrMatch) {
    durationMinutes = Math.max(5, Math.round(parseFloat(hrMatch[1]) * 60));
  } else if (parsedSteps > 0) {
    durationMinutes = Math.max(1, Math.round(parsedSteps / 100));
    if (distanceKm === null) {
      const km = Number((parsedSteps * 0.00075).toFixed(2));
      distanceKm = km > 0 ? km : null;
    }
  } else if (distanceKm && record.default_speed_kmh) {
    durationMinutes = Math.max(5, Math.round((distanceKm / record.default_speed_kmh) * 60));
  }

  const caloriesBurned = computeMetCalories({
    metValue,
    weightKg: profile.weight_kg,
    durationMinutes,
  });

  const nowIso = new Date().toISOString();

  return {
    entry_id: `ent_ex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    entry_type: "exercise",
    execution_mode: executionMode,
    source_prompt: segment.trim(),
    activity_normalized: record.activity_normalized,
    duration_minutes: durationMinutes,
    distance_km: distanceKm,
    intensity: intensity ?? record.default_intensity,
    met_value: metValue,
    user_weight_kg_used: profile.weight_kg,
    calories_burned_kcal: caloriesBurned,
    ai_rationale: buildExerciseRationale({
      activity: record.activity_normalized,
      metValue,
      weightKg: profile.weight_kg,
      durationMinutes,
      distanceKm,
      caloriesBurned,
    }),
    confidence_score: matchMethod === "exact_grounded" ? 0.9 : 0.78,
    provenance: {
      source: "Compendium_Physical_Activities_MET",
      met_code: record.met_code,
      match_method: matchMethod,
    },
    metadata: {
      timestamp: nowIso,
      editable: true,
      last_edited_at: null,
      provider_model: providerModel,
      date: selectedDate,
    },
  };
}

function stripClauseFiller(clause: string): string {
  let out = clause.trim();
  // Repeatedly strip English & Hinglish time/meal lead-ins ("subah", "shaam ko", "for breakfast", "i had", etc.)
  const leadInRegex =
    /^(?:(?:i\s+(?:had|ate|just\s+ate|just\s+had|drank|consumed))|(?:(?:maine|mene|aaj|today)\s+(?:subah|dopahar|shaam|raat)?)|(?:for\s+(?:breakfast|lunch|dinner|snack)\s*(?:i\s+had)?)|(?:my\s+(?:breakfast|lunch|dinner)\s+(?:was)?)|(?:(?:subah|dopahar|shaam|raat|morning|evening|night)\s+(?:ko|mein|me)?)|(?:(?:subah|dopahar|shaam|raat)\b)|(?:(?:nashte|lunch|dinner)\s+(?:mein|me))|(?:make\s+me|make\s+some|make))\s+/i;
  let guard = 0;
  while (guard < 4 && leadInRegex.test(out)) {
    out = out.replace(leadInRegex, "").trim();
    guard += 1;
  }
  out = out
    .replace(/\s+(?:for\s+(?:breakfast|lunch|dinner|snack)|today|this\s+morning|tonight|ke\s+sath|ke\s+saath|khaya|khayi|piya)$/i, "")
    .trim();
  return out;
}

function expandIndianDishAccompaniments(part: string): string[] {
  // Split patterns like "2 paratha makkhan", "2 idli sambar", "2 samosa chutney", "2 poori bhaji", "2 roti dal"
  const comboRegex = new RegExp(
    `^((?:${NUMBER_TOKEN_PATTERN}\\s+)?(?:(?:small|medium|large|half)\\s+)?(?:${CONTAINER_UNIT_PATTERN}\\s+(?:of\\s+)?)?${INDIAN_MAIN_DISH_WORDS})\\s+(${INDIAN_COMBO_ACCOMPANIMENTS})$`,
    "i"
  );
  const m = part.match(comboRegex);
  if (m) {
    return [m[1].trim(), m[2].trim()];
  }
  return [part];
}

const COUNTABLE_PIECE_ITEMS =
  /^(?:(?:roasted|raw|soaked|salted|plain|medjool|california)\s+)?(?:almonds?|badam|walnuts?|akhrot|cashews?|kaju|pistachios?|pista|dates?|khajoor)$/i;

function extractPrepTokensAndClean(text: string): { cleaned: string; prepMethod?: string } {
  let working = text;
  const tokens: string[] = [];
  const pushToken = (tok: string) => {
    if (!tokens.includes(tok)) tokens.push(tok);
  };

  if (/\b(?:without\s+sugar|no\s+sugar|bina\s+(?:cheeni|chini|sugar)|sugar[\s-]?free|sugarless|unsweetened)\b/i.test(working)) {
    pushToken("unsweetened");
    working = working
      .replace(/\b(?:without\s+sugar|no\s+sugar|bina\s+(?:cheeni|chini|sugar)|sugar[\s-]?free|sugarless|unsweetened)\b/gi, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  if (/\bdeep[\s-]+fried\b/i.test(working)) pushToken("deep-fried");
  else if (/\bpan[\s-]+fried\b/i.test(working)) pushToken("pan-fried");
  else if (/\bpan[\s-]+seared\b/i.test(working)) pushToken("pan-seared");
  else if (/\bair[\s-]+fried\b/i.test(working)) pushToken("air-fried");
  else if (/\b(?:cooked\s+in\s+oil|fried\s+in\s+oil)\b/i.test(working)) {
    pushToken("fried");
    working = working
      .replace(/\b(?:cooked\s+in\s+oil|fried\s+in\s+oil)\b/gi, "")
      .replace(/\s+/g, " ")
      .trim();
  } else if (/\bfried\b/i.test(working)) {
    pushToken("fried");
  }

  if (/\bsaut(?:e|é)ed?\b/i.test(working)) pushToken("sauteed");

  const methodMatches = working.matchAll(/\b(steamed|boiled|grilled|baked|roasted)\b/gi);
  for (const m of methodMatches) {
    pushToken(m[1].toLowerCase());
  }

  return {
    cleaned: working,
    prepMethod: tokens.length > 0 ? tokens.join(", ") : undefined,
  };
}

export function extractMealCandidates(text: string): CandidateMealItem[] {
  const normalizedCommas = text.replace(/(\d),(\d{3})\b/g, "$1$2");
  // Split into items on commas, "+", ";", "and", "with", Hinglish "aur", "ke sath" / "ke saath"
  const rawParts = normalizedCommas
    .split(/\s*(?:,|\+|;|\band\b|\bwith\b|\baur\b|\bke\s+saa?th\b)\s*/i)
    .map((p) => stripClauseFiller(p))
    .filter((p) => p.length > 0)
    .flatMap((p) => expandIndianDishAccompaniments(p));

  const candidates: CandidateMealItem[] = [];

  for (const part of rawParts) {
    const strippedLead = part
      .replace(
        /^(?:some|a\s+bit\s+of|fresh|hot|cold(?!\s+(?:coffee|milk|brew)\b)|iced|warm|homemade|ghar\s+ka|ghar\s+ki)\s+/i,
        (m) => (/iced/i.test(m) ? "iced " : "")
      )
      .trim();

    const { cleaned: working, prepMethod: initialPrep } = extractPrepTokensAndClean(strippedLead);
    const prepTokens = initialPrep ? initialPrep.split(", ").filter(Boolean) : [];

    let quantity = 1;
    let unit = "serving";

    // Special case: "2 phulka roti" / "2 phulkas" -> preserve phulka unit cleanly
    const phulkaRotiMatch = working.match(
      new RegExp(`^(${NUMBER_TOKEN_PATTERN})\\s+phulkas?\\s+rotis?$`, "i")
    );
    if (phulkaRotiMatch) {
      candidates.push({
        item_name: "roti",
        quantity: parseLeadingNumber(phulkaRotiMatch[1]) ?? 1,
        unit: "phulka",
        prep_method: prepTokens.length > 0 ? prepTokens.join(", ") : undefined,
      });
      continue;
    }

    // Special case: "2 egg omelette" / "3-egg omelette" / "2 egg masala omelette" -> quantity N, unit "egg"
    const eggOmeletteMatch = working.match(
      new RegExp(
        `^(${NUMBER_TOKEN_PATTERN})(?:\\s*-\\s*|\\s+)eggs?\\s+((?:(?:masala|cheese|plain|veggie|vegetable|mushroom|spinach)\\s+)?omelett?es?)$`,
        "i"
      )
    );
    if (eggOmeletteMatch) {
      candidates.push({
        item_name: eggOmeletteMatch[2].trim(),
        quantity: parseLeadingNumber(eggOmeletteMatch[1]) ?? 1,
        unit: "egg",
        prep_method: prepTokens.length > 0 ? prepTokens.join(", ") : undefined,
      });
      continue;
    }

    // Pattern 0: Leading quantity + size modifier + container unit ("1 small bowl poha", "1 half plate biryani", "half plate biryani")
    const leadingSizedUnit = new RegExp(
      `^(?:(${NUMBER_TOKEN_PATTERN})\\s+)?(small|medium|large|half)\\s+(${CONTAINER_UNIT_PATTERN})\\s+(?:of\\s+)?(.+)$`,
      "i"
    );
    // Pattern 1: Leading quantity + true container/measure unit ("1.5 cups brown rice", "1 katori dal", "1 cutting chai", "6oz salmon", "250ml milk")
    const leadingQtyUnit = new RegExp(
      `^(${NUMBER_TOKEN_PATTERN})\\s*(${CONTAINER_UNIT_PATTERN})\\s+(?:of\\s+)?(.+)$`,
      "i"
    );
    // Pattern 2: Trailing quantity + unit ("Grilled salmon 6oz", "steak 5.5 oz", "milk 250ml")
    const trailingQtyUnit = new RegExp(
      `^(.+?)\\s+(\\d+(?:\\.\\d+)?)\\s*(${TRAILING_UNIT_PATTERN})$`,
      "i"
    );
    // Pattern 3: Leading quantity only ("two eggs", "2 aloo paratha", "3 steamed idli", "do roti", "a latte")
    const leadingQtyOnly = new RegExp(`^(${NUMBER_TOKEN_PATTERN})\\s+(.+)$`, "i");
    // Pattern 4: Trailing bare count ("roti 2", "eggs 3", "idli 4")
    const trailingBareCount = /^(.+?)\s+(\d+(?:\.\d+)?)$/;

    let itemName = working;

    const m0 = working.match(leadingSizedUnit);
    const m1 = !m0 ? working.match(leadingQtyUnit) : null;
    const m2 = !m0 && !m1 ? working.match(trailingQtyUnit) : null;
    const m3 = !m0 && !m1 && !m2 ? working.match(leadingQtyOnly) : null;
    const m4 = !m0 && !m1 && !m2 && !m3 ? working.match(trailingBareCount) : null;

    if (m0) {
      const baseQty = m0[1] ? parseLeadingNumber(m0[1]) ?? 1 : 1;
      const sizeWord = m0[2].toLowerCase();
      const sizeMult = sizeWord === "half" ? 0.5 : sizeWord === "small" ? 0.75 : sizeWord === "large" ? 1.3 : 1;
      quantity = Number((baseQty * sizeMult).toFixed(2));
      unit = normalizeUnitSafe(m0[3]);
      itemName = m0[4].trim();
    } else if (m1) {
      const leadTok = m1[1].toLowerCase();
      if (leadTok === "do" && /^(?:not|i|you|we|they|it|this|that|to)\b/i.test(m1[3])) {
        itemName = working;
      } else {
        quantity = parseLeadingNumber(m1[1]) ?? 1;
        unit = normalizeUnitSafe(m1[2]);
        itemName = m1[3].trim();
      }
    } else if (m2) {
      itemName = m2[1].trim();
      quantity = parseFloat(m2[2]) || 1;
      unit = normalizeUnitSafe(m2[3]);
    } else if (m3) {
      const leadTok = m3[1].toLowerCase();
      if (
        leadTok === "do" &&
        /^(?:not|i|you|we|they|it|this|that|to|something|anything|nothing|want|need|have)\b/i.test(m3[2])
      ) {
        itemName = working;
      } else {
        quantity = parseLeadingNumber(m3[1]) ?? 1;
        itemName = m3[2].trim();
        unit = "serving";
      }
    } else if (m4) {
      const baseName = m4[1].trim();
      const countVal = parseFloat(m4[2]);
      if (
        Number.isFinite(countVal) &&
        countVal > 0 &&
        countVal <= 100 &&
        !/\b(?:b|vitamin\s*b|omega|type)$/i.test(baseName)
      ) {
        itemName = baseName;
        quantity = countVal;
        unit = "serving";
      }
    }

    itemName = itemName.replace(/^(?:of|the)\s+/i, "").trim();

    if (
      unit === "serving" &&
      quantity >= 1 &&
      quantity <= 100 &&
      COUNTABLE_PIECE_ITEMS.test(itemName)
    ) {
      unit = "piece";
    }

    // Compound prep separation: "ghee roti" -> item "roti", prep "ghee"; "butter toast" -> item "toast", prep "butter"
    const gheeCompound = itemName.match(
      /^(?:desi\s+)?ghee\s+((?:roti|rotis|phulka|phulkas|chapati|chapatis|paratha|parathas|dosa|dosas|khichdi|rice|idli|idlis|toast).*)$/i
    );
    if (gheeCompound) {
      if (!prepTokens.includes("ghee")) prepTokens.push("ghee");
      itemName = gheeCompound[1].trim();
    } else {
      const butterCompound = itemName.match(
        /^butter\s+((?:toast|roti|rotis|phulka|phulkas|chapati|chapatis|paratha|parathas|pav|bun|bread|croissant).*)$/i
      );
      if (butterCompound) {
        if (!prepTokens.includes("butter")) prepTokens.push("butter");
        itemName = butterCompound[1].trim();
      }
    }

    if (itemName.length > 0) {
      candidates.push({
        item_name: itemName,
        quantity,
        unit,
        prep_method: prepTokens.length > 0 ? prepTokens.join(", ") : undefined,
      });
    }
  }

  return candidates;
}

export function buildMealLogFromCandidates(params: {
  prompt: string;
  candidates: CandidateMealItem[];
  profile: UserProfile;
  executionMode: ExecutionMode;
  selectedDate?: string;
  imageThumbnailRef?: string | null;
  providerModel?: string;
  inferredMealSlot?: MealSlot;
  digestionBoost?: DigestionBoost;
}): MealLogResponse {
  const safeCandidates = (
    params.candidates.length > 0
      ? params.candidates
      : [{ item_name: params.prompt.trim(), quantity: 1, unit: "serving" }]
  ).slice(0, 40);

  const items = safeCandidates.map((cand, i) => groundMealItem(cand, i));
  const mealTotals = computeMealTotals(items);
  const percentages = computeDailyGoalPercentages(mealTotals, params.profile);
  const needsReview = items.some((it) => it.ambiguity_flag || it.confidence_score < 0.78);
  const nowIso = new Date().toISOString();

  return {
    entry_id: `ent_meal_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
    entry_type: "meal",
    execution_mode: params.executionMode,
    source_prompt: params.prompt,
    image_thumbnail_ref: params.imageThumbnailRef ?? null,
    inferred_meal_slot: params.inferredMealSlot ?? inferMealSlot(params.prompt),
    items,
    meal_totals: mealTotals,
    daily_goal_percentages: percentages,
    ...(params.digestionBoost ? { digestion_boost: params.digestionBoost } : {}),
    review_guidance: {
      needs_user_review: needsReview,
      caveat: needsReview
        ? "Some portions or cooking oils/sauces are estimated — tap Edit to fine-tune weights."
        : "Grounded against USDA FoodData Central / curated nutrition values. Add oil or dressing if pan-seared.",
    },
    safety_flags: {
      medical_disclaimer_shown: true,
      non_food_rejected: false,
    },
    metadata: {
      timestamp: nowIso,
      editable: true,
      last_edited_at: null,
      provider_model: params.providerModel,
      date: params.selectedDate,
    },
  };
}

/**
 * Full deterministic natural-language router supporting:
 * - weight ("I weigh 71.4 kg")
 * - correction ("actually make the salmon 8 oz")
 * - bidirectional & multi-clause mixed ("ran 5km and had a protein shake", "2 boiled eggs and then ran 5km", "2 roti dal aur 30 min walk")
 * - exercise ("45 minutes tennis", "1 hr 30 min walk", "5k run", "8000 steps")
 * - meal ("two eggs, toast, and a latte", "2 ghee roti", "1 cup masala chai without sugar")
 */
export function parseNaturalLanguageDeterministic(params: {
  prompt: string;
  profile: UserProfile;
  executionMode: ExecutionMode;
  selectedDate?: string;
  correctionContext?: { target_entry_id: string; current_entry: MealLogResponse | ExerciseLogResponse };
  providerModel?: string;
}): AnyLogResponse {
  const { prompt, profile, executionMode, selectedDate, correctionContext, providerModel } = params;

  // 1. Weight check
  const weightLog = detectWeightIntent(prompt, profile, executionMode);
  if (weightLog) return weightLog;

  // 2. Sleep check (after weight, before correction so "actually slept 8 hours" never mutates a meal)
  const sleepLog = detectSleepIntent(prompt, executionMode, selectedDate, providerModel);
  if (sleepLog) return sleepLog;

  // 3. Correction check
  const correctionLog = detectCorrectionIntent(prompt, correctionContext, profile, executionMode);
  if (correctionLog) return correctionLog;

  // 4. Bidirectional & multi-clause mixed meal + exercise splitting
  const normalizedPrompt = prompt.replace(/(\d),(\d{3})\b/g, "$1$2");
  const rawClauses = normalizedPrompt
    .split(/\s*(?:,|\+|;|\band\s+then\b|\bthen\b|\bafter\s+(?:that|which)\b|\bafter\s+which\s+i\s+(?:had|ate)\b|\band\b|\baur\b)\s*/i)
    .map((c) => c.trim())
    .filter((c) => c.length > 0);

  if (rawClauses.length >= 2) {
    const classified = rawClauses.map((clause) => ({
      clause,
      kind: isLikelyExerciseClause(clause) ? ("exercise" as const) : ("meal" as const),
    }));
    const exerciseClauses = classified.filter((c) => c.kind === "exercise");
    const mealClauses = classified.filter((c) => c.kind === "meal");

    if (exerciseClauses.length > 0 && mealClauses.length > 0) {
      const mealPromptText = mealClauses.map((c) => c.clause).join(", ");
      const mealCandidates = extractMealCandidates(mealPromptText);
      const mealEntry = buildMealLogFromCandidates({
        prompt: mealPromptText,
        candidates: mealCandidates,
        profile,
        executionMode,
        selectedDate,
        providerModel,
        inferredMealSlot: inferMealSlot(prompt),
      });
      const exEntries = exerciseClauses.map((c) =>
        parseExerciseSegment(c.clause, profile, executionMode, selectedDate, providerModel)
      );
      const entries =
        classified[0].kind === "meal" ? [mealEntry, ...exEntries] : [...exEntries, mealEntry];

      return {
        entry_type: "mixed",
        execution_mode: executionMode,
        entries,
      };
    }
  }

  // 4. Exercise check (including multi-exercise prompts like "40 minutes yoga and 25 minutes brisk walk")
  if (isLikelyExerciseClause(normalizedPrompt)) {
    const exParts = normalizedPrompt
      .split(/\s*(?:,|\+|;|\band\b|\bthen\b|\baur\b)\s*/i)
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && hasExerciseKeyword(s));

    if (exParts.length >= 2) {
      return {
        entry_type: "mixed",
        execution_mode: executionMode,
        entries: exParts.map((seg) =>
          parseExerciseSegment(seg, profile, executionMode, selectedDate, providerModel)
        ),
      };
    }

    return parseExerciseSegment(normalizedPrompt, profile, executionMode, selectedDate, providerModel);
  }

  // 5. Meal check (default)
  const candidates = extractMealCandidates(prompt);
  return buildMealLogFromCandidates({
    prompt,
    candidates,
    profile,
    executionMode,
    selectedDate,
    providerModel,
  });
}
