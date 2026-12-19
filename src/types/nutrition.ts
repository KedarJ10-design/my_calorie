import { z } from "zod";

export const IsoDateKeySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD date key")
  .refine((value) => {
    const [yearStr, monthStr, dayStr] = value.split("-");
    const year = Number(yearStr);
    const month = Number(monthStr);
    const day = Number(dayStr);
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    const dt = new Date(Date.UTC(year, month - 1, day));
    return (
      dt.getUTCFullYear() === year &&
      dt.getUTCMonth() === month - 1 &&
      dt.getUTCDate() === day
    );
  }, "Expected valid calendar date (YYYY-MM-DD)");
export type IsoDateKey = z.infer<typeof IsoDateKeySchema>;

export const ExecutionModeSchema = z.enum(["live_ai", "deterministic_replay"]);
export type ExecutionMode = z.infer<typeof ExecutionModeSchema>;

export const MealSlotSchema = z.enum(["breakfast", "lunch", "dinner", "snack"]);
export type MealSlot = z.infer<typeof MealSlotSchema>;

export const DietPreferenceSchema = z.enum([
  "balanced",
  "high_protein",
  "low_carb",
  "keto",
  "vegetarian",
  "vegan",
  "custom",
]);
export type DietPreference = z.infer<typeof DietPreferenceSchema>;

export const GoalTypeSchema = z.enum([
  "weight_loss",
  "fat_loss",
  "maintain",
  "weight_gain",
  "muscle_gain",
]);
export type GoalType = z.infer<typeof GoalTypeSchema>;

export const MicronutrientsSchema = z.object({
  fiber_g: z.number().min(0),
  sugar_g: z.number().min(0),
  net_carbs_g: z.number().min(0),
  sodium_mg: z.number().min(0),
  vitamins_summary: z.array(z.string().max(80)).max(24),
});
export type Micronutrients = z.infer<typeof MicronutrientsSchema>;

export const ProvenanceSchema = z.object({
  source: z.string(),
  fdc_id: z.string().nullable().optional(),
  met_code: z.string().nullable().optional(),
  match_method: z.enum(["exact_grounded", "fuzzy_grounded", "llm_estimate", "curated_replay"]),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const MealItemSchema = z.object({
  item_id: z.string(),
  item_name: z.string().min(1),
  quantity: z.number().positive(),
  unit: z.string().min(1),
  portion_description: z.string(),
  grams_estimated: z.number().positive().optional(),
  calories_kcal: z.number().min(0),
  carbs_g: z.number().min(0),
  protein_g: z.number().min(0),
  fat_g: z.number().min(0),
  micronutrients: MicronutrientsSchema,
  confidence_score: z.number().min(0).max(1),
  ambiguity_flag: z.boolean(),
  ambiguity_note: z.string(),
  provenance: ProvenanceSchema,
});
export type MealItem = z.infer<typeof MealItemSchema>;

export const MealTotalsSchema = z.object({
  calories_kcal: z.number().min(0),
  carbs_g: z.number().min(0),
  protein_g: z.number().min(0),
  fat_g: z.number().min(0),
  fiber_g: z.number().min(0),
  sugar_g: z.number().min(0),
  net_carbs_g: z.number().min(0),
  sodium_mg: z.number().min(0).optional(),
});
export type MealTotals = z.infer<typeof MealTotalsSchema>;

export const DailyGoalPercentagesSchema = z.object({
  calories_pct: z.number().min(0),
  carbs_pct: z.number().min(0),
  protein_pct: z.number().min(0),
  fat_pct: z.number().min(0),
});
export type DailyGoalPercentages = z.infer<typeof DailyGoalPercentagesSchema>;

export const EntryMetadataSchema = z.object({
  timestamp: z.string(),
  editable: z.boolean(),
  last_edited_at: z.string().nullable(),
  provider_model: z.string().optional(),
  date: z.string().optional(),
});
export type EntryMetadata = z.infer<typeof EntryMetadataSchema>;

export const DigestionBoostTipSchema = z.object({
  action_type: z.enum(["walk", "drink", "food", "posture", "timing"]),
  title: z.string().min(1).max(80),
  detail: z.string().min(1).max(240),
});
export type DigestionBoostTip = z.infer<typeof DigestionBoostTipSchema>;

export const DigestionBoostSchema = z.object({
  summary: z.string().min(1).max(220),
  tips: z.array(DigestionBoostTipSchema).min(1).max(3),
  source: z.enum(["ai", "rule_based"]).default("ai"),
});
export type DigestionBoost = z.infer<typeof DigestionBoostSchema>;

export const SafeImageThumbnailRefSchema = z
  .string()
  .max(500_000)
  .refine(
    (val) =>
      val === "local_blob" ||
      /^sample:[a-zA-Z0-9_-]{1,80}$/.test(val) ||
      /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=\r\n]+$/.test(val),
    "Unsupported image_thumbnail_ref format (only local_blob, sample IDs, or JPEG/PNG/WebP data URIs allowed)"
  );

export const MealLogResponseSchema = z.object({
  entry_id: z.string().max(120),
  entry_type: z.literal("meal"),
  execution_mode: ExecutionModeSchema,
  source_prompt: z.string().max(1500),
  image_thumbnail_ref: SafeImageThumbnailRefSchema.nullable().optional(),
  inferred_meal_slot: MealSlotSchema,
  items: z.array(MealItemSchema).min(1).max(40),
  meal_totals: MealTotalsSchema,
  daily_goal_percentages: DailyGoalPercentagesSchema,
  digestion_boost: DigestionBoostSchema.optional(),
  review_guidance: z.object({
    needs_user_review: z.boolean(),
    caveat: z.string(),
  }),
  safety_flags: z.object({
    medical_disclaimer_shown: z.boolean(),
    non_food_rejected: z.boolean(),
  }),
  metadata: EntryMetadataSchema,
});
export type MealLogResponse = z.infer<typeof MealLogResponseSchema>;

export const ExerciseLogResponseSchema = z.object({
  entry_id: z.string(),
  entry_type: z.literal("exercise"),
  execution_mode: ExecutionModeSchema,
  source_prompt: z.string(),
  activity_normalized: z.string(),
  duration_minutes: z.number().positive(),
  distance_km: z.number().positive().nullable(),
  intensity: z.enum(["light", "moderate", "moderate_to_vigorous", "vigorous"]),
  met_value: z.number().positive(),
  user_weight_kg_used: z.number().positive(),
  calories_burned_kcal: z.number().min(0),
  ai_rationale: z.string(),
  confidence_score: z.number().min(0).max(1),
  provenance: ProvenanceSchema,
  metadata: EntryMetadataSchema,
});
export type ExerciseLogResponse = z.infer<typeof ExerciseLogResponseSchema>;

export const MixedLogResponseSchema = z.object({
  entry_type: z.literal("mixed"),
  execution_mode: ExecutionModeSchema,
  entries: z.array(z.union([MealLogResponseSchema, ExerciseLogResponseSchema])).min(1),
});
export type MixedLogResponse = z.infer<typeof MixedLogResponseSchema>;

export const WeightLogResponseSchema = z.object({
  entry_id: z.string(),
  entry_type: z.literal("weight"),
  execution_mode: ExecutionModeSchema,
  source_prompt: z.string(),
  weight_kg: z.number().positive(),
  display_unit: z.enum(["kg", "lbs"]),
  recorded_at: z.string(),
  delta_from_target_kg: z.number(),
  metadata: z.object({
    timestamp: z.string(),
    editable: z.boolean(),
  }),
});
export type WeightLogResponse = z.infer<typeof WeightLogResponseSchema>;

export const CorrectionLogResponseSchema = z.object({
  entry_type: z.literal("correction"),
  execution_mode: ExecutionModeSchema,
  source_prompt: z.string(),
  target_entry_id: z.string(),
  patch_summary: z.string(),
  updated_entry: z.union([MealLogResponseSchema, ExerciseLogResponseSchema]),
});
export type CorrectionLogResponse = z.infer<typeof CorrectionLogResponseSchema>;

export const SafetyRefusalResponseSchema = z.object({
  entry_type: z.literal("safety_refusal"),
  reason_code: z.string(),
  empathetic_message: z.string(),
  support_resources: z.array(
    z.object({
      label: z.string(),
      contact: z.string(),
    })
  ),
});
export type SafetyRefusalResponse = z.infer<typeof SafetyRefusalResponseSchema>;

export const HHMMStringSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Expected HH:MM 24-hour time");
export type HHMMString = z.infer<typeof HHMMStringSchema>;

export const SleepEntrySchema = z.object({
  entry_id: z.string().min(1).max(120),
  date: IsoDateKeySchema,
  duration_hours: z.number().finite().min(0.25).max(16),
  bedtime_hhmm: HHMMStringSchema.nullable().optional(),
  wake_time_hhmm: HHMMStringSchema.nullable().optional(),
  quality: z.number().int().min(1).max(5).optional(),
  note: z.string().trim().max(240).optional(),
  source: z.enum(["manual", "bed_wake", "text", "voice", "seed"]).default("manual"),
  logged_at: z.string().min(1).max(64),
  last_edited_at: z.string().nullable().optional(),
});
export type SleepEntry = z.infer<typeof SleepEntrySchema>;

export const SleepLogResponseSchema = z.object({
  entry_id: z.string(),
  entry_type: z.literal("sleep"),
  execution_mode: ExecutionModeSchema,
  source_prompt: z.string(),
  sleep_entry: SleepEntrySchema,
  metadata: EntryMetadataSchema,
});
export type SleepLogResponse = z.infer<typeof SleepLogResponseSchema>;

export const AnyLogResponseSchema = z.union([
  MealLogResponseSchema,
  ExerciseLogResponseSchema,
  MixedLogResponseSchema,
  WeightLogResponseSchema,
  SleepLogResponseSchema,
  CorrectionLogResponseSchema,
  SafetyRefusalResponseSchema,
]);
export type AnyLogResponse = z.infer<typeof AnyLogResponseSchema>;

export const VoiceLogResponseSchema = z.object({
  request_id: z.string(),
  transcript: z.string(),
  detected_language: z.string(),
  duration_sec: z.number().min(0),
  transcription_confidence: z.number().min(0).max(1),
  routed_intent: z.enum(["meal", "exercise", "mixed", "weight", "sleep", "correction", "safety_refusal"]),
  log_result: AnyLogResponseSchema,
});
export type VoiceLogResponse = z.infer<typeof VoiceLogResponseSchema>;

export const DailyTargetValidationSchema = z.object({
  daily_target_validation: z.object({
    computed_tdee_kcal: z.number(),
    selected_daily_target_kcal: z.number(),
    sex_floor_kcal: z.number(),
    calorie_floor_warning: z.boolean(),
    warning_message: z.string(),
  }),
  daily_summary_safety: z.object({
    date: z.string(),
    total_food_kcal: z.number(),
    calorie_floor_warning: z.boolean(),
  }),
});
export type DailyTargetValidation = z.infer<typeof DailyTargetValidationSchema>;

export const NutritionInsightsResponseSchema = z.object({
  period: z.string(),
  entries_analyzed: z.number().int().min(0),
  adherence_score: z.number().min(0).max(100),
  macro_balance_summary: z.string(),
  insights: z.array(
    z.object({
      category: z.string(),
      title: z.string(),
      observation: z.string(),
      suggestion: z.string(),
    })
  ),
  disclaimer: z.string(),
  execution_mode: ExecutionModeSchema.optional(),
});
export type NutritionInsightsResponse = z.infer<typeof NutritionInsightsResponseSchema>;

export const UserProfileSchema = z.object({
  weight_kg: z.number().min(25).max(350).default(74),
  target_weight_kg: z.number().min(25).max(350).default(68),
  height_cm: z.number().min(100).max(250).default(173),
  age: z.number().int().min(13).max(110).default(30),
  sex: z.enum(["female", "male"]).default("male"),
  activity_level: z
    .enum(["sedentary", "light", "moderate", "active", "very_active"])
    .default("moderate"),
  goal_type: GoalTypeSchema.default("weight_loss"),
  goal_pace_kg_per_week: z.number().min(-1.0).max(1.0).default(-0.4),
  daily_calorie_target: z.number().min(800).max(6000).default(2000),
  macro_targets_g: z
    .object({
      carbs: z.number().min(0).default(195),
      protein: z.number().min(0).default(171),
      fat: z.number().min(0).default(55),
    })
    .default({ carbs: 195, protein: 171, fat: 55 }),
  diet_preference: DietPreferenceSchema.default("balanced"),
  custom_macro_split: z
    .object({
      carbs: z.number().min(0).max(100),
      protein: z.number().min(0).max(100),
      fat: z.number().min(0).max(100),
    })
    .optional(),
  include_exercise_in_remaining: z.boolean().default(true),
  water_goal_ml: z.number().min(500).max(8000).default(2500),
  weight_unit: z.enum(["kg", "lbs"]).default("kg"),
  share_with_partner: z.boolean().default(true),
  target_wake_time: HHMMStringSchema.optional().default("07:00"),
  onboarding_completed: z.boolean().optional(),
});
type UserProfileParsed = z.infer<typeof UserProfileSchema>;
export type UserProfile = Omit<UserProfileParsed, "target_wake_time"> & {
  target_wake_time?: string;
};

export const FavoriteTemplateSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(200),
  prompt: z.string().min(1).max(1000),
  entry_type: z.enum(["meal", "exercise"]),
  calories_kcal: z.number().min(0).max(25000),
  carbs_g: z.number().min(0).max(5000).optional(),
  protein_g: z.number().min(0).max(5000).optional(),
  fat_g: z.number().min(0).max(5000).optional(),
  saved_meal: MealLogResponseSchema.optional(),
  saved_exercise: ExerciseLogResponseSchema.optional(),
  usage_count: z.number().int().min(0).max(100000),
  last_used_at: z.string().min(1).max(64),
});
export type FavoriteTemplate = z.infer<typeof FavoriteTemplateSchema>;

export const WeightEntrySchema = z.object({
  id: z.string().min(1).max(120),
  weight_kg: z.number().min(25).max(350),
  recorded_at: z.string().min(1).max(64), // ISO date or datetime
  note: z.string().max(300).optional(),
});
export type WeightEntry = z.infer<typeof WeightEntrySchema>;

export const ReminderSettingSchema = z.object({
  id: z.string().min(1).max(120),
  label: z.string().min(1).max(200),
  time: z.string().min(1).max(32),
  enabled: z.boolean(),
});
export type ReminderSetting = z.infer<typeof ReminderSettingSchema>;

export const DiaryStateSchema = z.object({
  profile: UserProfileSchema,
  meals_by_date: z
    .record(IsoDateKeySchema, z.array(MealLogResponseSchema).max(60))
    .refine((r) => Object.keys(r).length <= 1825, "Maximum 1825 days per diary"),
  exercises_by_date: z
    .record(IsoDateKeySchema, z.array(ExerciseLogResponseSchema).max(40))
    .refine((r) => Object.keys(r).length <= 1825, "Maximum 1825 days per diary"),
  water_ml_by_date: z
    .record(IsoDateKeySchema, z.number().min(0).max(12000))
    .refine((r) => Object.keys(r).length <= 1825, "Maximum 1825 days per diary"),
  sleep_by_date: z
    .record(IsoDateKeySchema, SleepEntrySchema)
    .optional()
    .default({})
    .refine((r) => Object.keys(r).length <= 1825, "Maximum 1825 days per diary"),
  weights: z.array(WeightEntrySchema).max(500),
  favorites: z.array(FavoriteTemplateSchema).max(100),
  reminders: z.array(ReminderSettingSchema).max(30),
  updated_at: z.string(),
});

export interface DiaryState {
  profile: UserProfile;
  meals_by_date: Record<string, MealLogResponse[]>;
  exercises_by_date: Record<string, ExerciseLogResponse[]>;
  water_ml_by_date: Record<string, number>;
  sleep_by_date?: Record<string, SleepEntry>;
  weights: WeightEntry[];
  favorites: FavoriteTemplate[];
  reminders: ReminderSetting[];
  updated_at: string;
}

export interface AuthUser {
  id: string;
  name: string;
  username: string;
  avatar: string;
  role: "member";
}

export const SafeLocaleSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,2}$/, "Invalid locale format")
  .max(16);

export const LogTextRequestSchema = z.object({
  request_id: z.string().optional(),
  modality: z.enum(["text", "photo", "voice_transcript"]).default("text"),
  text_prompt: z.string().trim().min(1).max(1500),
  locale: SafeLocaleSchema.default("en-US"),
  selected_date: IsoDateKeySchema.optional(),
  user_profile: UserProfileSchema.partial().optional(),
  correction_context: z
    .object({
      target_entry_id: z.string(),
      current_entry: z.union([MealLogResponseSchema, ExerciseLogResponseSchema]),
    })
    .optional(),
  session_quota_token: z.string().max(120).optional(),
  force_replay: z.boolean().optional(),
});
export type LogTextRequest = z.infer<typeof LogTextRequestSchema>;
