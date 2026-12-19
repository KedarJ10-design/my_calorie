export interface MetActivityRecord {
  met_code: string;
  activity_normalized: string;
  aliases: string[];
  met_value: number;
  default_intensity: "light" | "moderate" | "moderate_to_vigorous" | "vigorous";
  /** Average speed in km/h used to infer duration if only distance is provided */
  default_speed_kmh?: number;
}

export const MET_ACTIVITY_DB: MetActivityRecord[] = [
  {
    met_code: "15675",
    activity_normalized: "Tennis, singles/general",
    aliases: ["tennis", "singles tennis", "doubles tennis", "playing tennis", "pickleball", "squash"],
    met_value: 7.3,
    default_intensity: "moderate_to_vigorous",
  },
  {
    met_code: "15030",
    activity_normalized: "Badminton, social / general",
    aliases: ["badminton", "playing badminton", "shuttle", "shuttlecock"],
    met_value: 5.5,
    default_intensity: "moderate_to_vigorous",
  },
  {
    met_code: "15150",
    activity_normalized: "Cricket (batting, bowling, fielding)",
    aliases: ["cricket", "playing cricket", "gully cricket", "cricket nets"],
    met_value: 5.0,
    default_intensity: "moderate",
  },
  {
    met_code: "15660",
    activity_normalized: "Table Tennis / Ping Pong",
    aliases: ["table tennis", "ping pong", "pingpong"],
    met_value: 4.0,
    default_intensity: "moderate",
  },
  {
    met_code: "12020",
    activity_normalized: "Jogging, light / general",
    aliases: ["jog", "light jog", "jogging", "easy run", "slow run", "treadmill jog"],
    met_value: 7.0,
    default_intensity: "moderate_to_vigorous",
    default_speed_kmh: 8.0,
  },
  {
    met_code: "12050",
    activity_normalized: "Running, 6 mph (10 min/mile)",
    aliases: ["run", "running", "ran", "sprint", "sprinting", "5k run", "10k run", "treadmill run"],
    met_value: 9.8,
    default_intensity: "vigorous",
    default_speed_kmh: 9.7,
  },
  {
    met_code: "17190",
    activity_normalized: "Walking, brisk pace",
    aliases: ["walk", "walking", "walked", "brisk walk", "stroll", "steps", "dog walk"],
    met_value: 3.8,
    default_intensity: "light",
    default_speed_kmh: 5.2,
  },
  {
    met_code: "17080",
    activity_normalized: "Hiking, cross country",
    aliases: ["hike", "hiking", "hiked", "trail walk", "mountain hike"],
    met_value: 6.0,
    default_intensity: "moderate_to_vigorous",
    default_speed_kmh: 4.5,
  },
  {
    met_code: "01015",
    activity_normalized: "Cycling, moderate effort",
    aliases: ["cycling", "bike", "biking", "biked", "bicycle", "spin", "spin class", "peloton", "stationary bike"],
    met_value: 6.8,
    default_intensity: "moderate_to_vigorous",
    default_speed_kmh: 18.0,
  },
  {
    met_code: "18240",
    activity_normalized: "Swimming laps, freestyle moderate",
    aliases: ["swim", "swimming", "swam", "laps", "pool swim"],
    met_value: 7.0,
    default_intensity: "moderate_to_vigorous",
    default_speed_kmh: 2.5,
  },
  {
    met_code: "02054",
    activity_normalized: "Strength / Weight Training",
    aliases: [
      "weights",
      "weight lifting",
      "weightlifting",
      "strength training",
      "lifting",
      "gym",
      "resistance training",
      "pushups",
      "pullups",
      "calisthenics",
      "bodyweight",
      "crossfit",
    ],
    met_value: 5.0,
    default_intensity: "moderate",
  },
  {
    met_code: "02150",
    activity_normalized: "Yoga / Mobility Flow",
    aliases: ["yoga", "vinyasa", "hatha", "pilates", "stretching", "mobility"],
    met_value: 3.0,
    default_intensity: "light",
  },
  {
    met_code: "02155",
    activity_normalized: "Surya Namaskar / Sun Salutation",
    aliases: ["surya namaskar", "suryanamaskar", "sun salutation", "power yoga", "ashtanga yoga"],
    met_value: 4.0,
    default_intensity: "moderate",
  },
  {
    met_code: "02022",
    activity_normalized: "HIIT / Circuit Training",
    aliases: ["hiit", "circuit training", "bootcamp", "tabata", "burpees"],
    met_value: 8.5,
    default_intensity: "vigorous",
  },
  {
    met_code: "15550",
    activity_normalized: "Jump Rope / Skipping",
    aliases: ["jump rope", "skipping", "rope skipping", "skipping rope", "jumprope"],
    met_value: 10.0,
    default_intensity: "vigorous",
  },
  {
    met_code: "15055",
    activity_normalized: "Basketball, general",
    aliases: ["basketball", "hoops", "shooting hoops"],
    met_value: 6.5,
    default_intensity: "moderate_to_vigorous",
  },
  {
    met_code: "15610",
    activity_normalized: "Soccer / Football, casual",
    aliases: ["soccer", "football", "futsal"],
    met_value: 7.0,
    default_intensity: "moderate_to_vigorous",
  },
  {
    met_code: "02065",
    activity_normalized: "Rowing Machine, moderate",
    aliases: ["rowing", "rower", "erg", "stairmaster", "stair climber"],
    met_value: 7.0,
    default_intensity: "moderate_to_vigorous",
  },
  {
    met_code: "02048",
    activity_normalized: "Elliptical Trainer, moderate",
    aliases: ["elliptical", "elliptical trainer", "cross trainer", "crosstrainer"],
    met_value: 5.0,
    default_intensity: "moderate",
  },
  {
    met_code: "15100",
    activity_normalized: "Boxing / Kickboxing",
    aliases: ["boxing", "kickboxing", "muay thai", "martial arts", "sparring"],
    met_value: 7.8,
    default_intensity: "vigorous",
  },
  {
    met_code: "03015",
    activity_normalized: "Dancing / Aerobic Dance",
    aliases: ["dance", "dancing", "zumba", "aerobics"],
    met_value: 5.5,
    default_intensity: "moderate",
  },
  {
    met_code: "15255",
    activity_normalized: "Golf, walking & carrying clubs",
    aliases: ["golf", "golfing"],
    met_value: 4.3,
    default_intensity: "moderate",
  },
];

export function computeMetCalories(params: {
  metValue: number;
  weightKg: number;
  durationMinutes: number;
}): number {
  const safeMet = Math.max(1.0, Math.min(20.0, params.metValue));
  const safeWeight = Math.max(30, Math.min(300, params.weightKg));
  const safeDuration = Math.max(1, Math.min(600, params.durationMinutes));
  return Math.round(safeMet * safeWeight * (safeDuration / 60));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function containsWholeAlias(text: string, alias: string): boolean {
  return new RegExp(`(?:^|\\b)${escapeRegExp(alias)}(?:\\b|$)`, "i").test(text);
}

export function lookupMetActivity(
  query: string,
  intensityHint?: "light" | "moderate" | "moderate_to_vigorous" | "vigorous"
): { record: MetActivityRecord; metValue: number; matchMethod: "exact_grounded" | "fuzzy_grounded" } {
  const normalized = query.toLowerCase().trim();

  let bestMatch: MetActivityRecord | null = null;
  let bestScore = 0;

  for (const record of MET_ACTIVITY_DB) {
    for (const alias of record.aliases) {
      if (normalized === alias) {
        bestMatch = record;
        bestScore = 1.0;
        break;
      }
      if (alias.length >= 3 && containsWholeAlias(normalized, alias)) {
        const score = 0.85 + Math.min(0.14, alias.length / 100);
        if (score > bestScore) {
          bestScore = score;
          bestMatch = record;
        }
      }
    }
    if (bestScore === 1.0) break;
  }

  const record = bestMatch ?? {
    met_code: "02050",
    activity_normalized: query.trim().length > 0 ? capitalizeWords(query.trim()) : "General Moderate Exercise",
    aliases: [],
    met_value: 5.0,
    default_intensity: "moderate" as const,
  };

  let metValue = record.met_value;
  const isAlreadyLightRecord =
    record.met_code === "12020" || /\blight\b/i.test(record.activity_normalized);
  if (intensityHint === "light" && !isAlreadyLightRecord) {
    metValue = Math.max(2.0, Number((metValue * 0.82).toFixed(1)));
  }
  if (intensityHint === "vigorous") {
    metValue = Math.min(14.0, Number((metValue * 1.18).toFixed(1)));
  }

  return {
    record,
    metValue,
    matchMethod: bestScore >= 0.85 ? "exact_grounded" : "fuzzy_grounded",
  };
}

export function buildExerciseRationale(params: {
  activity: string;
  metValue: number;
  weightKg: number;
  durationMinutes: number;
  distanceKm: number | null;
  caloriesBurned: number;
}): string {
  const clampedMinutes = Math.max(1, Math.min(600, params.durationMinutes));
  const hours = Number((clampedMinutes / 60).toFixed(2));
  const distText = params.distanceKm ? ` covering ${params.distanceKm} km` : "";
  return `Calculated using a standard MET of ${params.metValue} for ${clampedMinutes} minutes of ${params.activity.toLowerCase()}${distText} at a ${params.weightKg} kg body weight (${params.metValue} × ${params.weightKg} × ${hours} hr = ${params.caloriesBurned} kcal). Actual burn varies with pace, terrain, and rest intervals.`;
}

function capitalizeWords(input: string): string {
  return input
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(" ");
}
