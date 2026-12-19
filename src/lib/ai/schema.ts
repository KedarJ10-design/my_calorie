import { z } from "zod";

const nullToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((val) => (val === null ? undefined : val), schema.optional());

const finiteNonNegativeNumber = z.preprocess(
  (val) => (typeof val === "string" && val.trim() !== "" ? Number(val) : val),
  z.number().finite().min(0).max(50000)
);

const LlmFallbackSchema = z.object({
  calories_kcal: finiteNonNegativeNumber,
  carbs_g: finiteNonNegativeNumber,
  protein_g: finiteNonNegativeNumber,
  fat_g: finiteNonNegativeNumber,
  fiber_g: nullToUndefined(finiteNonNegativeNumber),
  sugar_g: nullToUndefined(finiteNonNegativeNumber),
  sodium_mg: nullToUndefined(finiteNonNegativeNumber),
  vitamins_summary: nullToUndefined(
    z.array(z.string().trim().min(1).max(60)).max(12)
  ),
});

export const ExtractedMealItemSchema = z.object({
  item_name: z.string().trim().min(1).max(200),
  quantity: z.preprocess(
    (val) => {
      if (val === undefined || val === null || val === "") return 1;
      return typeof val === "string" ? Number(val) : val;
    },
    z.number().finite().positive().max(10000)
  ),
  unit: z.preprocess(
    (val) => (typeof val === "string" && val.trim().length > 0 ? val.trim() : "serving"),
    z.string().min(1).max(40)
  ),
  prep_method: z.preprocess(
    (val) => (typeof val === "string" && val.trim().length > 0 ? val.trim().toLowerCase() : undefined),
    z.string().max(120).optional()
  ),
  estimated_grams: nullToUndefined(
    z.preprocess(
      (val) => (typeof val === "string" && val.trim() !== "" ? Number(val) : val),
      z.number().finite().positive().max(20000)
    )
  ),
  llm_fallback: nullToUndefined(LlmFallbackSchema),
  confidence_hint: nullToUndefined(
    z.preprocess(
      (val) => {
        if (val === null || val === undefined || val === "") return undefined;
        const n = typeof val === "string" ? Number(val) : val;
        if (typeof n !== "number" || !Number.isFinite(n)) return n;
        return Math.min(1, Math.max(0, n));
      },
      z.number().min(0).max(1)
    )
  ),
  ambiguity_flag: nullToUndefined(z.boolean()),
  ambiguity_note: z.preprocess(
    (val) => (typeof val === "string" ? val.trim().slice(0, 300) : undefined),
    z.string().optional()
  ),
});

const ExtractedExerciseSchema = z.object({
  activity: z.string().trim().min(1).max(150),
  duration_minutes: z.preprocess(
    (val) => (typeof val === "string" && val.trim() !== "" ? Number(val) : val),
    z.number().finite().positive().max(1440)
  ),
  distance_km: z.preprocess(
    (val) => {
      if (val === undefined || val === null || val === "") return null;
      const n = typeof val === "string" ? Number(val) : val;
      if (typeof n === "number" && Number.isFinite(n) && n <= 0) return null;
      return n;
    },
    z.number().finite().positive().max(1000).nullable().optional()
  ),
  intensity: z.preprocess(
    (val) => (val === null || val === "" ? undefined : val),
    z.enum(["light", "moderate", "moderate_to_vigorous", "vigorous"]).optional()
  ),
});

const ExtractedWeightSchema = z.object({
  value: z.preprocess(
    (val) => (typeof val === "string" && val.trim() !== "" ? Number(val) : val),
    z.number().finite().positive().max(100000)
  ),
  unit: z.preprocess(
    (val) => (typeof val === "string" ? val.trim().toLowerCase() : val),
    z.enum(["kg", "lbs"])
  ),
});

const HHMM_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const ExtractedSleepSchema = z.object({
  duration_hours: nullToUndefined(
    z.preprocess(
      (val) => (typeof val === "string" && val.trim() !== "" ? Number(val) : val),
      z.number().finite()
    )
  ),
  bedtime_hhmm: nullToUndefined(
    z.preprocess(
      (val) => (typeof val === "string" && val.trim() === "" ? undefined : typeof val === "string" ? val.trim() : val),
      z.string().regex(HHMM_REGEX)
    )
  ),
  wake_time_hhmm: nullToUndefined(
    z.preprocess(
      (val) => (typeof val === "string" && val.trim() === "" ? undefined : typeof val === "string" ? val.trim() : val),
      z.string().regex(HHMM_REGEX)
    )
  ),
  quality: nullToUndefined(
    z.preprocess(
      (val) => {
        if (val === undefined || val === null || val === "") return undefined;
        const n = typeof val === "string" ? Number(val) : val;
        return typeof n === "number" && Number.isFinite(n) ? Math.round(n) : n;
      },
      z.number().int().min(1).max(5)
    )
  ),
  note: nullToUndefined(
    z.preprocess(
      (val) => (typeof val === "string" && val.trim().length > 0 ? val.trim().slice(0, 240) : undefined),
      z.string().max(240)
    )
  ),
});

const ExtractedCorrectionSchema = z.object({
  target_item_hint: z.string().trim().min(1).max(150),
  new_quantity: z.preprocess(
    (val) => (typeof val === "string" && val.trim() !== "" ? Number(val) : val),
    z.number().finite().positive().max(10000)
  ),
  unit: z.preprocess(
    (val) => (typeof val === "string" && val.trim().length > 0 ? val.trim() : undefined),
    z.string().max(40).optional()
  ),
});

const ExtractedDigestionTipSchema = z.object({
  action_type: z.preprocess(
    (val) => {
      if (typeof val !== "string") return "timing";
      const lower = val.trim().toLowerCase();
      if (["walk", "drink", "food", "posture", "timing"].includes(lower)) return lower;
      if (lower.includes("walk") || lower.includes("move") || lower.includes("exercise")) return "walk";
      if (lower.includes("drink") || lower.includes("water") || lower.includes("tea") || lower.includes("hydrat")) return "drink";
      if (lower.includes("food") || lower.includes("eat") || lower.includes("spice") || lower.includes("fruit")) return "food";
      if (lower.includes("posture") || lower.includes("sit") || lower.includes("sleep") || lower.includes("upright")) return "posture";
      return "timing";
    },
    z.enum(["walk", "drink", "food", "posture", "timing"])
  ),
  title: z.preprocess(
    (val) => (typeof val === "string" ? val.trim().slice(0, 80) : val),
    z.string().min(1).max(80)
  ),
  detail: z.preprocess(
    (val) => (typeof val === "string" ? val.trim().slice(0, 240) : val),
    z.string().min(1).max(240)
  ),
});

const ExtractedDigestionBoostSchema = z.preprocess(
  (val) => {
    if (!val || typeof val !== "object") return undefined;
    const obj = val as Record<string, unknown>;
    if (!Array.isArray(obj.tips) || obj.tips.length === 0) return undefined;
    return obj;
  },
  z
    .object({
      summary: z.preprocess(
        (val) => (typeof val === "string" && val.trim().length > 0 ? val.trim().slice(0, 220) : "Tailored tips to support smoother digestion."),
        z.string().min(1).max(220)
      ),
      tips: z.array(ExtractedDigestionTipSchema).min(1).max(3),
    })
    .optional()
);

export const ExtractedAiIntentSchema = z.object({
  intent: z.enum(["meal", "exercise", "mixed", "weight", "sleep", "correction"]),
  inferred_meal_slot: z.preprocess(
    (val) => {
      if (typeof val !== "string") return undefined;
      const lower = val.trim().toLowerCase();
      return ["breakfast", "lunch", "dinner", "snack"].includes(lower) ? lower : undefined;
    },
    z.enum(["breakfast", "lunch", "dinner", "snack"]).optional()
  ),
  meal_items: nullToUndefined(z.array(ExtractedMealItemSchema).max(40)),
  digestion_boost: ExtractedDigestionBoostSchema,
  exercise: nullToUndefined(ExtractedExerciseSchema),
  weight: nullToUndefined(ExtractedWeightSchema),
  sleep: nullToUndefined(ExtractedSleepSchema),
  correction: nullToUndefined(ExtractedCorrectionSchema),
  is_edible_food_or_drink: nullToUndefined(z.boolean()),
  is_safe_content: nullToUndefined(z.boolean()),
  vision_caption_summary: z.preprocess(
    (val) => (typeof val === "string" && val.trim().length > 0 ? val.trim().slice(0, 400) : undefined),
    z.string().optional()
  ),
});

export type ExtractedAiIntent = z.infer<typeof ExtractedAiIntentSchema>;

export function parseExtractedAiIntent(raw: unknown): ExtractedAiIntent {
  return ExtractedAiIntentSchema.parse(raw);
}

export const VoiceTranscriptionSchema = z.object({
  transcript: z.string().trim().min(1).max(2000),
  detected_language: z.preprocess(
    (val) => (typeof val === "string" && val.trim().length > 0 ? val.trim().slice(0, 16) : "en"),
    z.string().min(1).max(16)
  ),
});

export function parseVoiceTranscription(raw: unknown): z.infer<typeof VoiceTranscriptionSchema> {
  return VoiceTranscriptionSchema.parse(raw);
}
