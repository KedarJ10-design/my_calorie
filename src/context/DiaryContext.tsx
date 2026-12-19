"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { recalculateMealCard, scaleMealItemSafely } from "@/lib/nutrition/grounding";
import { buildExerciseRationale, computeMetCalories } from "@/lib/nutrition/met-db";
import {
  applyProfileUpdateToDiary,
  buildOnboardedDiaryState,
  getLatestWeightEntry,
  upsertWeightEntry,
  type OnboardingInput,
} from "@/lib/nutrition/profile-sync";
import {
  SleepEntrySchema,
  type AnyLogResponse,
  type AuthUser,
  type DiaryState,
  type ExerciseLogResponse,
  type FavoriteTemplate,
  type MealLogResponse,
  type MealSlot,
  type SafetyRefusalResponse,
  type SleepEntry,
  type UserProfile,
} from "@/types/nutrition";

const GUEST_STORAGE_KEY = "my_calorie_indian_diary_v1";
const LEGACY_GUEST_STORAGE_KEY = "journable_indian_diary_v1";
const QUOTA_TOKEN_KEY = "my_calorie_quota_token_v1";
const LEGACY_QUOTA_TOKEN_KEY = "journable_quota_token_v1";
const REFERRAL_KEY = "my_calorie_ref_code_v1";
const LEGACY_REFERRAL_KEY = "journable_ref_code_v1";
const THEME_STORAGE_KEY = "my_calorie_theme_v1";
const LEGACY_THEME_STORAGE_KEY = "journable_theme_v1";
const CALM_STORAGE_KEY = "my_calorie_calm_v1";
const LEGACY_CALM_STORAGE_KEY = "journable_calm_v1";
const MAX_UNDO_HISTORY = 15;

function readStorageWithLegacy(key: string, legacyKey: string): string | null {
  if (typeof window === "undefined") return null;
  const current = window.localStorage.getItem(key);
  if (current !== null) return current;
  return window.localStorage.getItem(legacyKey);
}

export type CompanionTab = "micronutrients" | "water" | "insights" | "report" | "reminders" | "groups";
export type ThemeMode = "dark" | "light";

interface UndoEntry {
  label: string;
  snapshot: DiaryState;
}

export interface LastLogEvent {
  id: number;
  modality: "text" | "photo" | "voice";
  result: AnyLogResponse;
  transcript?: string;
}

interface AiStatusInfo {
  gemini_configured: boolean;
  gemini_model: string;
  openai_configured: boolean;
  openai_model: string;
  active_primary: string;
  live_ai_available: boolean;
}

interface QuotaState {
  used: number;
  limit: number;
  remaining: number;
  exhausted: boolean;
}

interface DiaryContextValue {
  diary: DiaryState | null;
  loading: boolean;
  submitting: boolean;
  selectedDate: string;
  setSelectedDate: (date: string) => void;
  // Auth (Simple 2-person login)
  currentUser: AuthUser | null;
  members: AuthUser[];
  allowDemoQuickLogin: boolean;
  loginModalOpen: boolean;
  setLoginModalOpen: (open: boolean) => void;
  login: (username: string, pin: string) => Promise<{ ok: boolean; error?: string }>;
  demoLogin: (username: string) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  // AI & Quota
  aiStatus: AiStatusInfo | null;
  quota: QuotaState;
  replayOnlyMode: boolean;
  setReplayOnlyMode: (val: boolean) => void;
  quotaModalOpen: boolean;
  setQuotaModalOpen: (open: boolean) => void;
  lastExecutionMode: "live_ai" | "deterministic_replay";
  lastProviderUsed: string;
  lastLogEvent: LastLogEvent | null;
  lastSafetyRefusal: SafetyRefusalResponse | null;
  clearSafetyRefusal: () => void;
  statusBanner: string | null;
  clearStatusBanner: () => void;
  lastSyncedAt: string | null;
  syncConflict: boolean;
  resolveSyncConflict: (strategy: "reload" | "force_local") => void;
  // Power-user Undo, Theme, Calm Mode & Streak
  canUndo: boolean;
  lastUndoLabel: string | null;
  undoLastChange: () => void;
  theme: ThemeMode;
  toggleTheme: () => void;
  calmMode: boolean;
  toggleCalmMode: () => void;
  currentStreakDays: number;
  focusComposerSeq: number;
  requestFocusComposer: () => void;
  // Referral
  referralCode: string | null;
  // Modals
  photoModalOpen: boolean;
  setPhotoModalOpen: (open: boolean) => void;
  voiceModalOpen: boolean;
  setVoiceModalOpen: (open: boolean) => void;
  goalModalOpen: boolean;
  setGoalModalOpen: (open: boolean) => void;
  companionOpen: boolean;
  companionTab: CompanionTab;
  openCompanion: (tab: CompanionTab) => void;
  closeCompanion: () => void;
  // Core mutations
  logText: (
    prompt: string,
    options?: {
      forceReplay?: boolean;
      mealSlot?: MealSlot;
      loggedTime?: string;
      entryMode?: "food" | "workout";
    }
  ) => Promise<AnyLogResponse | null>;
  logPhoto: (params: {
    imageBase64?: string;
    thumbnailDataUrl?: string;
    caption?: string;
    samplePhotoId?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  logVoice: (params: {
    audioBlob?: Blob;
    durationSec?: number;
    sampleClipId?: string;
    transcriptHint?: string;
  }) => Promise<{ ok: boolean; transcript?: string; error?: string }>;
  editMealItemQuantity: (mealId: string, itemId: string, newQty: number) => { ok: boolean; error?: string };
  swapMealItem: (
    mealId: string,
    itemId: string,
    newName: string,
    newQty: number,
    newUnit: string
  ) => Promise<{ ok: boolean; error?: string }>;
  removeMealItem: (mealId: string, itemId: string) => void;
  deleteMeal: (mealId: string) => void;
  duplicateMeal: (mealId: string) => void;
  copyMealsFromDate: (sourceDate: string) => number;
  saveMealToFavorites: (meal: MealLogResponse) => void;
  deleteFavorite: (favId: string) => void;
  renameFavorite: (favId: string, nextLabel: string) => void;
  logFavoriteInstant: (favId: string) => void;
  deleteExercise: (exerciseId: string) => void;
  editExerciseDuration: (exerciseId: string, newMinutes: number) => { ok: boolean; error?: string };
  logSleep: (entry: SleepEntry) => void;
  deleteSleep: (date: string) => void;
  addWater: (deltaMl: number) => void;
  addWeight: (weightKg: number, note?: string) => void;
  updateProfile: (patch: Partial<UserProfile>) => void;
  needsOnboarding?: boolean;
  completeOnboarding?: (input: OnboardingInput) => void;
  toggleReminder: (id: string) => void;
  updateReminderTime: (id: string, nextTimeHHMM: string) => void;
  addReminder: (label: string, timeHHMM: string) => void;
  deleteReminder: (id: string) => void;
  resetDemoData: () => Promise<void>;
  clearAllSessionData: () => void;
  // Derived daily totals for selectedDate
  todayTotals: {
    foodKcal: number;
    exerciseKcal: number;
    netKcal: number;
    remainingKcal: number;
    carbsG: number;
    proteinG: number;
    fatG: number;
    fiberG: number;
    sugarG: number;
    netCarbsG: number;
    sodiumMg: number;
    waterMl: number;
  };
  allMealsLast7Days: MealLogResponse[];
}

const DiaryContext = createContext<DiaryContextValue | null>(null);

function formatLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getTodayIso(): string {
  return formatLocalIsoDate(new Date());
}

function buildTimestampForDateAndTime(selectedDate: string, hhmm?: string): string | null {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
  const [hh, mm] = hhmm.split(":").map(Number);
  const [y, m, d] = selectedDate.split("-").map(Number);
  if (
    !Number.isFinite(y) ||
    !Number.isFinite(m) ||
    !Number.isFinite(d) ||
    !Number.isFinite(hh) ||
    !Number.isFinite(mm) ||
    hh < 0 ||
    hh > 23 ||
    mm < 0 ||
    mm > 59
  ) {
    return null;
  }
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  if (Number.isNaN(dt.getTime())) return null;
  return dt.toISOString();
}

function getOrCreateQuotaToken(): string {
  if (typeof window === "undefined") return "ssr";
  const existing = readStorageWithLegacy(QUOTA_TOKEN_KEY, LEGACY_QUOTA_TOKEN_KEY);
  if (existing) {
    if (window.localStorage.getItem(QUOTA_TOKEN_KEY) === null) {
      window.localStorage.setItem(QUOTA_TOKEN_KEY, existing);
    }
    return existing;
  }
  const fresh = `tok_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  window.localStorage.setItem(QUOTA_TOKEN_KEY, fresh);
  return fresh;
}

function normalizeDiaryState(raw: DiaryState): DiaryState {
  const fallback = createClientSeedDiary();
  const safeRaw = raw && typeof raw === "object" ? raw : fallback;
  return {
    ...fallback,
    ...safeRaw,
    profile: {
      ...fallback.profile,
      ...(safeRaw.profile ?? {}),
      macro_targets_g: {
        ...fallback.profile.macro_targets_g,
        ...(safeRaw.profile?.macro_targets_g ?? {}),
      },
      target_wake_time: safeRaw.profile?.target_wake_time ?? "07:00",
    },
    meals_by_date:
      safeRaw.meals_by_date && typeof safeRaw.meals_by_date === "object"
        ? safeRaw.meals_by_date
        : {},
    exercises_by_date:
      safeRaw.exercises_by_date && typeof safeRaw.exercises_by_date === "object"
        ? safeRaw.exercises_by_date
        : {},
    water_ml_by_date:
      safeRaw.water_ml_by_date && typeof safeRaw.water_ml_by_date === "object"
        ? safeRaw.water_ml_by_date
        : {},
    sleep_by_date:
      safeRaw.sleep_by_date && typeof safeRaw.sleep_by_date === "object"
        ? safeRaw.sleep_by_date
        : {},
    weights: Array.isArray(safeRaw.weights) ? safeRaw.weights : fallback.weights,
    favorites: Array.isArray(safeRaw.favorites) ? safeRaw.favorites : fallback.favorites,
    reminders: Array.isArray(safeRaw.reminders) ? safeRaw.reminders : fallback.reminders,
  };
}

function projectMealTimestampToDate(sourceIso: string | undefined, targetDate: string): string {
  const sourceDate = sourceIso ? new Date(sourceIso) : null;
  if (sourceDate && !Number.isNaN(sourceDate.getTime())) {
    const hhmm = `${String(sourceDate.getHours()).padStart(2, "0")}:${String(
      sourceDate.getMinutes()
    ).padStart(2, "0")}`;
    return buildTimestampForDateAndTime(targetDate, hhmm) ?? new Date().toISOString();
  }
  const now = new Date();
  const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(
    2,
    "0"
  )}`;
  return buildTimestampForDateAndTime(targetDate, hhmm) ?? now.toISOString();
}

function createClientSeedDiary(): DiaryState {
  const today = getTodayIso();
  const d1 = new Date();
  d1.setDate(d1.getDate() - 1);
  const yesterday = formatLocalIsoDate(d1);
  const d2 = new Date();
  d2.setDate(d2.getDate() - 2);
  const twoDaysAgo = formatLocalIsoDate(d2);

  const profile: UserProfile = {
    weight_kg: 74.2,
    target_weight_kg: 68.0,
    height_cm: 175,
    age: 30,
    sex: "male",
    activity_level: "moderate",
    goal_type: "fat_loss",
    goal_pace_kg_per_week: -0.45,
    daily_calorie_target: 2000,
    macro_targets_g: { carbs: 195, protein: 171, fat: 55 },
    diet_preference: "balanced",
    include_exercise_in_remaining: true,
    water_goal_ml: 2750,
    weight_unit: "kg",
    share_with_partner: true,
    target_wake_time: "07:00",
  };

  const breakfastMeal: MealLogResponse = {
    entry_id: "seed_meal_bf",
    entry_type: "meal",
    execution_mode: "deterministic_replay",
    source_prompt: "1 bowl kanda poha, 2 boiled eggs, and 1 cup masala chai",
    image_thumbnail_ref: null,
    inferred_meal_slot: "breakfast",
    items: [
      {
        item_id: "itm_1",
        item_name: "Kanda Poha (Flattened Rice with Peanuts)",
        quantity: 1,
        unit: "bowl",
        portion_description: "1 bowl (180 g)",
        grams_estimated: 180,
        calories_kcal: 248,
        carbs_g: 43.9,
        protein_g: 5.8,
        fat_g: 5.8,
        micronutrients: {
          fiber_g: 4.0,
          sugar_g: 2.9,
          net_carbs_g: 39.9,
          sodium_mg: 486,
          vitamins_summary: ["Iron", "Vitamin C", "Vitamin B1"],
        },
        confidence_score: 0.94,
        ambiguity_flag: false,
        ambiguity_note: "",
        provenance: { source: "Curated_International_Index", fdc_id: "IFCT-028", match_method: "exact_grounded" },
      },
      {
        item_id: "itm_2",
        item_name: "Whole Egg (Cooked / Boiled / Scrambled)",
        quantity: 2,
        unit: "piece",
        portion_description: "2 piece (100 g)",
        grams_estimated: 100,
        calories_kcal: 155,
        carbs_g: 1.1,
        protein_g: 12.6,
        fat_g: 10.6,
        micronutrients: {
          fiber_g: 0,
          sugar_g: 1.1,
          net_carbs_g: 1.1,
          sodium_mg: 124,
          vitamins_summary: ["Vitamin B12", "Vitamin D", "Choline"],
        },
        confidence_score: 0.97,
        ambiguity_flag: false,
        ambiguity_note: "",
        provenance: { source: "USDA_FoodData_Central", fdc_id: "171287", match_method: "exact_grounded" },
      },
      {
        item_id: "itm_3",
        item_name: "Masala Chai (Milk Tea with Sugar)",
        quantity: 1,
        unit: "cup",
        portion_description: "1 cup (150 g)",
        grams_estimated: 150,
        calories_kcal: 81,
        carbs_g: 11.1,
        protein_g: 2.7,
        fat_g: 2.9,
        micronutrients: {
          fiber_g: 0,
          sugar_g: 10.2,
          net_carbs_g: 11.1,
          sodium_mg: 36,
          vitamins_summary: ["Calcium", "Antioxidants"],
        },
        confidence_score: 0.92,
        ambiguity_flag: false,
        ambiguity_note: "",
        provenance: { source: "Curated_International_Index", fdc_id: "IFCT-035", match_method: "exact_grounded" },
      },
    ],
    meal_totals: {
      calories_kcal: 484,
      carbs_g: 56.1,
      protein_g: 21.1,
      fat_g: 19.3,
      fiber_g: 4.0,
      sugar_g: 14.2,
      net_carbs_g: 52.1,
      sodium_mg: 646,
    },
    daily_goal_percentages: { calories_pct: 24.2, carbs_pct: 28.8, protein_pct: 12.3, fat_pct: 35.1 },
    review_guidance: {
      needs_user_review: false,
      caveat: "Grounded in ICMR-NIN IFCT & USDA FoodData Central. Tap Edit to adjust sugar or oil.",
    },
    safety_flags: { medical_disclaimer_shown: true, non_food_rejected: false },
    metadata: { timestamp: `${today}T08:45:00Z`, editable: true, last_edited_at: null, date: today },
  };

  const lunchMeal: MealLogResponse = {
    entry_id: "seed_meal_lunch",
    entry_type: "meal",
    execution_mode: "deterministic_replay",
    source_prompt: "2 phulka roti, 1 katori dal tadka, 1 katori paneer bhurji",
    image_thumbnail_ref: null,
    inferred_meal_slot: "lunch",
    items: [
      {
        item_id: "itm_1",
        item_name: "Whole Wheat Roti / Phulka / Chapati",
        quantity: 2,
        unit: "phulka",
        portion_description: "2 phulka (60 g)",
        grams_estimated: 60,
        calories_kcal: 178,
        carbs_g: 33.5,
        protein_g: 5.9,
        fat_g: 2.2,
        micronutrients: {
          fiber_g: 5.5,
          sugar_g: 0.8,
          net_carbs_g: 28.0,
          sodium_mg: 114,
          vitamins_summary: ["Iron", "Vitamin B1", "Fiber"],
        },
        confidence_score: 0.95,
        ambiguity_flag: false,
        ambiguity_note: "",
        provenance: { source: "Curated_International_Index", fdc_id: "IFCT-001", match_method: "exact_grounded" },
      },
      {
        item_id: "itm_2",
        item_name: "Dal Tadka / Yellow Dal (Toor / Moong)",
        quantity: 1,
        unit: "katori",
        portion_description: "1 katori (150 g)",
        grams_estimated: 150,
        calories_kcal: 168,
        carbs_g: 21.8,
        protein_g: 8.7,
        fat_g: 5.1,
        micronutrients: {
          fiber_g: 5.7,
          sugar_g: 1.8,
          net_carbs_g: 16.1,
          sodium_mg: 435,
          vitamins_summary: ["Folate", "Iron", "Potassium"],
        },
        confidence_score: 0.92,
        ambiguity_flag: false,
        ambiguity_note: "",
        provenance: { source: "Curated_International_Index", fdc_id: "IFCT-006", match_method: "exact_grounded" },
      },
      {
        item_id: "itm_3",
        item_name: "Paneer Bhurji",
        quantity: 1,
        unit: "katori",
        portion_description: "1 katori (150 g)",
        grams_estimated: 150,
        calories_kcal: 323,
        carbs_g: 7.2,
        protein_g: 20.7,
        fat_g: 23.4,
        micronutrients: {
          fiber_g: 1.7,
          sugar_g: 3.3,
          net_carbs_g: 5.5,
          sodium_mg: 480,
          vitamins_summary: ["Calcium", "Vitamin B12", "Vitamin C"],
        },
        confidence_score: 0.9,
        ambiguity_flag: true,
        ambiguity_note: "Check ghee or oil used for sauteing.",
        provenance: { source: "Curated_International_Index", fdc_id: "IFCT-014", match_method: "exact_grounded" },
      },
    ],
    meal_totals: {
      calories_kcal: 669,
      carbs_g: 62.5,
      protein_g: 35.3,
      fat_g: 30.7,
      fiber_g: 12.9,
      sugar_g: 5.9,
      net_carbs_g: 49.6,
      sodium_mg: 1029,
    },
    daily_goal_percentages: { calories_pct: 33.5, carbs_pct: 32.1, protein_pct: 20.6, fat_pct: 55.8 },
    review_guidance: {
      needs_user_review: false,
      caveat: "Grounded in Indian IFCT nutrition table. Add 1 tsp ghee if applied on phulkas.",
    },
    safety_flags: { medical_disclaimer_shown: true, non_food_rejected: false },
    metadata: { timestamp: `${today}T13:20:00Z`, editable: true, last_edited_at: null, date: today },
  };

  const todayExercise: ExerciseLogResponse = {
    entry_id: "seed_ex_tennis",
    entry_type: "exercise",
    execution_mode: "deterministic_replay",
    source_prompt: "45 minutes tennis",
    activity_normalized: "Tennis, singles/general",
    duration_minutes: 45,
    distance_km: null,
    intensity: "moderate_to_vigorous",
    met_value: 7.3,
    user_weight_kg_used: 74.2,
    calories_burned_kcal: 406,
    ai_rationale:
      "Calculated using a standard MET of 7.3 for 45 minutes of tennis, singles/general at a 74.2 kg body weight (7.3 × 74.2 × 0.75 hr = 406 kcal). Actual burn varies with rally intensity and rest intervals.",
    confidence_score: 0.9,
    provenance: { source: "Compendium_Physical_Activities_MET", met_code: "15675", match_method: "exact_grounded" },
    metadata: { timestamp: `${today}T17:30:00Z`, editable: true, last_edited_at: null, date: today },
  };

  const favorites: FavoriteTemplate[] = [
    {
      id: "fav_poha_chai",
      label: "Kanda Poha + 2 Eggs + Masala Chai",
      prompt: breakfastMeal.source_prompt,
      entry_type: "meal",
      calories_kcal: breakfastMeal.meal_totals.calories_kcal,
      carbs_g: breakfastMeal.meal_totals.carbs_g,
      protein_g: breakfastMeal.meal_totals.protein_g,
      fat_g: breakfastMeal.meal_totals.fat_g,
      saved_meal: breakfastMeal,
      usage_count: 14,
      last_used_at: today,
    },
    {
      id: "fav_ghar_thali",
      label: "Ghar Ka Thali (2 Roti + Dal + Paneer)",
      prompt: lunchMeal.source_prompt,
      entry_type: "meal",
      calories_kcal: lunchMeal.meal_totals.calories_kcal,
      carbs_g: lunchMeal.meal_totals.carbs_g,
      protein_g: lunchMeal.meal_totals.protein_g,
      fat_g: lunchMeal.meal_totals.fat_g,
      saved_meal: lunchMeal,
      usage_count: 18,
      last_used_at: today,
    },
  ];

  const mkDate = (offset: number) => {
    const dt = new Date();
    dt.setDate(dt.getDate() + offset);
    return formatLocalIsoDate(dt);
  };

  return {
    profile,
    meals_by_date: {
      [today]: [breakfastMeal, lunchMeal],
      [yesterday]: [
        { ...breakfastMeal, entry_id: "seed_y_1", metadata: { ...breakfastMeal.metadata, date: yesterday } },
        { ...lunchMeal, entry_id: "seed_y_2", metadata: { ...lunchMeal.metadata, date: yesterday } },
      ],
      [twoDaysAgo]: [{ ...lunchMeal, entry_id: "seed_y_3", metadata: { ...lunchMeal.metadata, date: twoDaysAgo } }],
    },
    exercises_by_date: {
      [today]: [todayExercise],
    },
    water_ml_by_date: {
      [today]: 1750,
      [yesterday]: 2500,
    },
    sleep_by_date: {
      [yesterday]: {
        entry_id: `seed_sleep_${yesterday}`,
        date: yesterday,
        duration_hours: 7.5,
        bedtime_hhmm: "23:30",
        wake_time_hhmm: "07:00",
        quality: 4,
        source: "seed",
        logged_at: new Date().toISOString(),
        last_edited_at: null,
      },
      [twoDaysAgo]: {
        entry_id: `seed_sleep_${twoDaysAgo}`,
        date: twoDaysAgo,
        duration_hours: 6.0,
        bedtime_hhmm: "01:00",
        wake_time_hhmm: "07:00",
        quality: 3,
        source: "seed",
        logged_at: new Date().toISOString(),
        last_edited_at: null,
      },
    },
    weights: [
      { id: "w_1", weight_kg: 75.6, recorded_at: mkDate(-21) },
      { id: "w_2", weight_kg: 75.2, recorded_at: mkDate(-14) },
      { id: "w_3", weight_kg: 74.9, recorded_at: mkDate(-9) },
      { id: "w_4", weight_kg: 74.6, recorded_at: mkDate(-5) },
      { id: "w_5", weight_kg: 74.4, recorded_at: mkDate(-2) },
      { id: "w_6", weight_kg: 74.2, recorded_at: today },
    ],
    favorites,
    reminders: [
      { id: "rem_bf", label: "Breakfast & Masala Chai Log", time: "09:00", enabled: true },
      { id: "rem_lunch", label: "Lunch Thali Reminder", time: "13:30", enabled: true },
      { id: "rem_dinner", label: "Dinner & Evening Walk", time: "20:30", enabled: false },
    ],
    updated_at: new Date().toISOString(),
  };
}

export function DiaryProvider({
  children,
  initialUser = null,
  initialMembers = [],
}: {
  children: React.ReactNode;
  initialUser?: AuthUser | null;
  initialMembers?: AuthUser[];
}) {
  const [diary, setDiary] = useState<DiaryState | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(getTodayIso);

  const [currentUser, setCurrentUser] = useState<AuthUser | null>(initialUser);
  const [members, setMembers] = useState<AuthUser[]>(initialMembers);
  const [allowDemoQuickLogin, setAllowDemoQuickLogin] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);

  const [aiStatus, setAiStatus] = useState<AiStatusInfo | null>(null);
  const [quota, setQuota] = useState<QuotaState>({ used: 0, limit: 10, remaining: 10, exhausted: false });
  const [replayOnlyMode, setReplayOnlyMode] = useState(false);
  const [quotaModalOpen, setQuotaModalOpen] = useState(false);
  const [lastExecutionMode, setLastExecutionMode] = useState<"live_ai" | "deterministic_replay">("deterministic_replay");
  const [lastProviderUsed, setLastProviderUsed] = useState<string>("ifct-usda-grounded");
  const [lastLogEvent, setLastLogEvent] = useState<LastLogEvent | null>(null);
  const [lastSafetyRefusal, setLastSafetyRefusal] = useState<SafetyRefusalResponse | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncConflictDiary, setSyncConflictDiary] = useState<DiaryState | null>(null);
  const [referralCode, setReferralCode] = useState<string | null>(null);

  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [theme, setTheme] = useState<ThemeMode>("dark");
  const [calmMode, setCalmMode] = useState(false);
  const [focusComposerSeq, setFocusComposerSeq] = useState(0);

  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [companionOpen, setCompanionOpen] = useState(false);
  const [companionTab, setCompanionTab] = useState<CompanionTab>("micronutrients");

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSaveRef = useRef<{ diary: DiaryState; user: AuthUser | null } | null>(null);
  const serverUpdatedAtRef = useRef<string | undefined>(undefined);
  const inFlightPutRef = useRef(false);
  const pendingPutQueueRef = useRef<{
    diary: DiaryState;
    keepalive?: boolean;
    forceOverwrite?: boolean;
    epoch: number;
  } | null>(null);
  const sessionEpochRef = useRef(0);
  const canPersistServerRef = useRef(true);
  const currentUserRef = useRef<AuthUser | null>(initialUser);
  currentUserRef.current = currentUser;
  const diaryRef = useRef<DiaryState | null>(null);
  diaryRef.current = diary;
  const undoStackRef = useRef<UndoEntry[]>([]);
  undoStackRef.current = undoStack;
  const logEventSeqRef = useRef(0);

  // Hydrate persisted Theme & Calm Mode preferences on client mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const storedTheme = readStorageWithLegacy(THEME_STORAGE_KEY, LEGACY_THEME_STORAGE_KEY);
      if (storedTheme === "light" || storedTheme === "dark") {
        setTheme(storedTheme);
      }
      const storedCalm = readStorageWithLegacy(CALM_STORAGE_KEY, LEGACY_CALM_STORAGE_KEY) === "true";
      setCalmMode(storedCalm);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === "dark" ? "light" : "dark";
      if (typeof document !== "undefined") {
        document.documentElement.classList.toggle("dark", next === "dark");
        document.documentElement.classList.toggle("light", next === "light");
        const themeMeta = document.querySelector('meta[name="theme-color"]');
        if (themeMeta) {
          themeMeta.setAttribute("content", next === "light" ? "#ece9e2" : "#000000");
        }
      }
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const toggleCalmMode = useCallback(() => {
    setCalmMode((prev) => {
      const next = !prev;
      if (typeof document !== "undefined") {
        if (next) document.documentElement.dataset.calm = "true";
        else delete document.documentElement.dataset.calm;
      }
      try {
        window.localStorage.setItem(CALM_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const sendDiaryToServer = useCallback(
    (next: DiaryState, options?: { keepalive?: boolean; forceOverwrite?: boolean }) => {
      if (!canPersistServerRef.current) return;
      pendingSaveRef.current = null;
      const epoch = sessionEpochRef.current;

      if (inFlightPutRef.current) {
        pendingPutQueueRef.current = {
          diary: next,
          keepalive: options?.keepalive,
          forceOverwrite: options?.forceOverwrite || pendingPutQueueRef.current?.forceOverwrite,
          epoch,
        };
        return;
      }

      inFlightPutRef.current = true;
      void fetch("/api/v1/diary", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diary: next,
          expected_updated_at: options?.forceOverwrite ? undefined : serverUpdatedAtRef.current,
        }),
        keepalive: options?.keepalive ?? false,
      })
        .then(async (res) => {
          if (epoch !== sessionEpochRef.current) return;
          if (res.ok) {
            const payload = (await res.json().catch(() => ({}))) as { updated_at?: string };
            if (payload.updated_at) {
              serverUpdatedAtRef.current = payload.updated_at;
            }
            setSyncConflictDiary(null);
            setLastSyncedAt(new Date().toISOString());
          } else if (res.status === 409) {
            const conflictData = (await res.json().catch(() => ({}))) as {
              latest_diary?: DiaryState;
            };
            if (conflictData.latest_diary) {
              setSyncConflictDiary(normalizeDiaryState(conflictData.latest_diary));
            }
            setStatusBanner(
              "Another tab updated your diary — choose Reload Latest or Keep This Tab."
            );
          } else {
            setStatusBanner("Could not save changes to server — please review your inputs.");
          }
        })
        .catch(() => {
          if (epoch !== sessionEpochRef.current) return;
          setStatusBanner("Network error while saving diary changes.");
        })
        .finally(() => {
          inFlightPutRef.current = false;
          const queued = pendingPutQueueRef.current;
          pendingPutQueueRef.current = null;
          if (queued && queued.epoch === sessionEpochRef.current) {
            sendDiaryToServer(queued.diary, {
              keepalive: queued.keepalive,
              forceOverwrite: queued.forceOverwrite,
            });
          }
        });
    },
    []
  );

  const resolveSyncConflict = useCallback(
    (strategy: "reload" | "force_local") => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      pendingSaveRef.current = null;
      pendingPutQueueRef.current = null;
      if (strategy === "reload" && syncConflictDiary) {
        canPersistServerRef.current = true;
        serverUpdatedAtRef.current = syncConflictDiary.updated_at;
        diaryRef.current = syncConflictDiary;
        undoStackRef.current = [];
        setUndoStack([]);
        setDiary(syncConflictDiary);
        setSyncConflictDiary(null);
        setLastSyncedAt(new Date().toISOString());
        setStatusBanner("Synced latest diary from server.");
      } else if (strategy === "force_local" && currentUser) {
        const localDiary = diaryRef.current ?? diary;
        if (!localDiary) return;
        canPersistServerRef.current = true;
        setSyncConflictDiary(null);
        sendDiaryToServer(localDiary, { forceOverwrite: true });
        setStatusBanner("Kept this tab's changes and synced.");
      }
    },
    [currentUser, diary, sendDiaryToServer, syncConflictDiary]
  );

  // Sync diary state to server (when signed in) or localStorage (guest)
  const persistDiary = useCallback(
    (next: DiaryState, signedInUser: AuthUser | null, options?: { immediate?: boolean }) => {
      if (signedInUser) {
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        if (options?.immediate) {
          sendDiaryToServer(next);
        } else {
          pendingSaveRef.current = { diary: next, user: signedInUser };
          saveTimerRef.current = setTimeout(() => {
            saveTimerRef.current = null;
            sendDiaryToServer(next);
          }, 250);
        }
      } else if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(next));
          setLastSyncedAt(new Date().toISOString());
        } catch {
          // Storage full
        }
      }
    },
    [sendDiaryToServer]
  );

  // Flush any pending debounced or queued server save before page unload/hide so rapid refreshes never lose edits
  useEffect(() => {
    if (typeof window === "undefined") return;
    const flushPending = () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      const unsentDiary =
        pendingSaveRef.current?.diary ?? pendingPutQueueRef.current?.diary ?? null;
      const forceOverwrite = pendingPutQueueRef.current?.forceOverwrite ?? false;
      pendingSaveRef.current = null;
      pendingPutQueueRef.current = null;
      if (currentUserRef.current && canPersistServerRef.current && unsentDiary) {
        const body = JSON.stringify({
          diary: unsentDiary,
          expected_updated_at: forceOverwrite ? undefined : serverUpdatedAtRef.current,
        });
        void fetch("/api/v1/diary", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: body.length < 60_000,
        }).catch(() => {});
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") flushPending();
    };
    window.addEventListener("beforeunload", flushPending);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("beforeunload", flushPending);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  const mutateDiary = useCallback(
    (
      updater: (prev: DiaryState) => DiaryState,
      options?: { immediate?: boolean; undoLabel?: string }
    ) => {
      const base = diaryRef.current ?? createClientSeedDiary();
      if (options?.undoLabel) {
        const nextStack = [{ label: options.undoLabel, snapshot: base }, ...undoStackRef.current].slice(
          0,
          MAX_UNDO_HISTORY
        );
        undoStackRef.current = nextStack;
        setUndoStack(nextStack);
      }
      const next = { ...updater(base), updated_at: new Date().toISOString() };
      diaryRef.current = next;
      setDiary(next);
      persistDiary(next, currentUser, options);
    },
    [currentUser, persistDiary]
  );

  const undoLastChange = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const [latest, ...rest] = stack;
    undoStackRef.current = rest;
    setUndoStack(rest);
    const restored = { ...latest.snapshot, updated_at: new Date().toISOString() };
    diaryRef.current = restored;
    setDiary(restored);
    persistDiary(restored, currentUser, { immediate: true });
    setStatusBanner(`Undid: ${latest.label}`);
  }, [currentUser, persistDiary]);

  const loadDiaryForUser = useCallback(async (user: AuthUser | null) => {
    setSyncConflictDiary(null);
    undoStackRef.current = [];
    setUndoStack([]);
    if (user) {
      try {
        const res = await fetch("/api/v1/diary");
        if (res.ok) {
          const data = (await res.json()) as { diary: DiaryState };
          const normalized = normalizeDiaryState(data.diary);
          canPersistServerRef.current = true;
          serverUpdatedAtRef.current = normalized.updated_at;
          diaryRef.current = normalized;
          setDiary(normalized);
          return;
        }
        if (res.status === 401) {
          setCurrentUser(null);
          currentUserRef.current = null;
        } else {
          canPersistServerRef.current = false;
          setStatusBanner(
            "Could not load your synced diary — refresh to retry (writes paused to protect server data)."
          );
          if (!diaryRef.current) {
            const fallback = createClientSeedDiary();
            diaryRef.current = fallback;
            setDiary(fallback);
          }
          return;
        }
      } catch {
        canPersistServerRef.current = false;
        setStatusBanner(
          "Network error loading your synced diary — refresh to retry (writes paused to protect server data)."
        );
        if (!diaryRef.current) {
          const fallback = createClientSeedDiary();
          diaryRef.current = fallback;
          setDiary(fallback);
        }
        return;
      }
    }

    canPersistServerRef.current = true;
    serverUpdatedAtRef.current = undefined;
    if (typeof window !== "undefined") {
      try {
        const raw = readStorageWithLegacy(GUEST_STORAGE_KEY, LEGACY_GUEST_STORAGE_KEY);
        if (raw) {
          const normalized = normalizeDiaryState(JSON.parse(raw) as DiaryState);
          diaryRef.current = normalized;
          setDiary(normalized);
          return;
        }
      } catch {
        // Ignore corrupt local storage
      }
    }
    const seed = createClientSeedDiary();
    diaryRef.current = seed;
    setDiary(seed);
  }, []);

  // Bootstrap auth + referral + diary
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          const refParam = params.get("ref") || params.get("via");
          if (refParam && /^[a-zA-Z0-9_-]{2,32}$/.test(refParam)) {
            const cleanRef = refParam.toUpperCase();
            window.localStorage.setItem(REFERRAL_KEY, cleanRef);
            setReferralCode(cleanRef);
          } else {
            const savedRef = readStorageWithLegacy(REFERRAL_KEY, LEGACY_REFERRAL_KEY);
            if (savedRef) setReferralCode(savedRef);
          }
        }

        const meQuery = `?session_quota_token=${encodeURIComponent(getOrCreateQuotaToken())}`;
        const meRes = await fetch(`/api/v1/auth/me${meQuery}`);
        if (meRes.ok && active) {
          const data = (await meRes.json()) as {
            user: AuthUser | null;
            members: AuthUser[];
            ai_status: AiStatusInfo;
            quota?: QuotaState;
            allow_demo_quick_login?: boolean;
          };
          setCurrentUser(data.user);
          setMembers(data.members ?? []);
          setAiStatus(data.ai_status ?? null);
          setAllowDemoQuickLogin(Boolean(data.allow_demo_quick_login));
          if (data.quota) {
            setQuota(data.quota);
          }
          if (data.ai_status?.live_ai_available) {
            setLastExecutionMode("live_ai");
            setLastProviderUsed(data.ai_status.active_primary);
          }
          await loadDiaryForUser(data.user);
        } else if (active) {
          await loadDiaryForUser(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [loadDiaryForUser]);

  const login = useCallback(
    async (username: string, pin: string) => {
      try {
        const res = await fetch("/api/v1/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, pin }),
        });
        const data = (await res.json()) as { user?: AuthUser; members?: AuthUser[]; error?: string };
        if (!res.ok || !data.user) {
          return { ok: false, error: data.error || "Login failed." };
        }
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        pendingSaveRef.current = null;
        pendingPutQueueRef.current = null;
        sessionEpochRef.current += 1;
        setCurrentUser(data.user);
        currentUserRef.current = data.user;
        if (data.members) setMembers(data.members);
        await loadDiaryForUser(data.user);
        const meRes = await fetch("/api/v1/auth/me").catch(() => null);
        if (meRes?.ok) {
          const meData = (await meRes.json()) as { quota?: QuotaState };
          if (meData.quota) setQuota(meData.quota);
        }
        setLastLogEvent(null);
        setLastSafetyRefusal(null);
        setLoginModalOpen(false);
        setStatusBanner(`Signed in as ${data.user.name}. Your Indian meal diary is now synced.`);
        return { ok: true };
      } catch {
        return { ok: false, error: "Network error while signing in. Please try again." };
      }
    },
    [loadDiaryForUser]
  );

  const demoLogin = useCallback(
    async (username: string) => {
      try {
        const res = await fetch("/api/v1/auth/demo-login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username }),
        });
        const data = (await res.json()) as { user?: AuthUser; members?: AuthUser[]; error?: string };
        if (!res.ok || !data.user) {
          return { ok: false, error: data.error || "Quick sign-in unavailable." };
        }
        if (saveTimerRef.current) {
          clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        pendingSaveRef.current = null;
        pendingPutQueueRef.current = null;
        sessionEpochRef.current += 1;
        setCurrentUser(data.user);
        currentUserRef.current = data.user;
        if (data.members) setMembers(data.members);
        await loadDiaryForUser(data.user);
        const meRes = await fetch("/api/v1/auth/me").catch(() => null);
        if (meRes?.ok) {
          const meData = (await meRes.json()) as { quota?: QuotaState };
          if (meData.quota) setQuota(meData.quota);
        }
        setLastLogEvent(null);
        setLastSafetyRefusal(null);
        setLoginModalOpen(false);
        setStatusBanner(`Signed in as ${data.user.name}.`);
        return { ok: true };
      } catch {
        return { ok: false, error: "Network error while signing in." };
      }
    },
    [loadDiaryForUser]
  );

  const logout = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingSaveRef.current = null;
    pendingPutQueueRef.current = null;
    sessionEpochRef.current += 1;
    try {
      await fetch("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // Proceed with local sign-out even if network drops
    }
    setCurrentUser(null);
    currentUserRef.current = null;
    if (typeof window !== "undefined") {
      window.location.href = "/";
      return;
    }
    await loadDiaryForUser(null);
    setLastLogEvent(null);
    setLastSafetyRefusal(null);
  }, [loadDiaryForUser]);

  const applyLogResult = useCallback(
    (result: AnyLogResponse) => {
      if (result.entry_type === "safety_refusal") {
        setLastSafetyRefusal(result);
        setStatusBanner(null);
        return;
      }
      setLastSafetyRefusal(null);
      setLastExecutionMode(result.execution_mode);

      if (result.entry_type === "meal") {
        setStatusBanner(null);
        mutateDiary((prev) => ({
          ...prev,
          meals_by_date: {
            ...prev.meals_by_date,
            [selectedDate]: [result, ...(prev.meals_by_date[selectedDate] ?? [])],
          },
        }));
      } else if (result.entry_type === "exercise") {
        setStatusBanner(null);
        mutateDiary((prev) => ({
          ...prev,
          exercises_by_date: {
            ...prev.exercises_by_date,
            [selectedDate]: [result, ...(prev.exercises_by_date[selectedDate] ?? [])],
          },
        }));
      } else if (result.entry_type === "mixed") {
        setStatusBanner(null);
        mutateDiary((prev) => {
          const newMeals = [...(prev.meals_by_date[selectedDate] ?? [])];
          const newExercises = [...(prev.exercises_by_date[selectedDate] ?? [])];
          for (const entry of result.entries) {
            if (entry.entry_type === "meal") newMeals.unshift(entry);
            else newExercises.unshift(entry);
          }
          return {
            ...prev,
            meals_by_date: { ...prev.meals_by_date, [selectedDate]: newMeals },
            exercises_by_date: { ...prev.exercises_by_date, [selectedDate]: newExercises },
          };
        });
      } else if (result.entry_type === "weight") {
        mutateDiary(
          (prev) => {
            const nextWeights = upsertWeightEntry(prev.weights, {
              id: result.entry_id,
              weightKg: result.weight_kg,
              recordedAt: selectedDate,
            });
            const latestKg = getLatestWeightEntry(nextWeights)?.weight_kg ?? result.weight_kg;
            return {
              ...prev,
              profile: { ...prev.profile, weight_kg: latestKg },
              weights: nextWeights,
            };
          },
          { immediate: true }
        );
        setStatusBanner(`Logged weight: ${result.weight_kg} kg`);
      } else if (result.entry_type === "sleep") {
        mutateDiary(
          (prev) => ({
            ...prev,
            sleep_by_date: {
              ...(prev.sleep_by_date ?? {}),
              [result.sleep_entry.date]: result.sleep_entry,
            },
          }),
          { immediate: true }
        );
        setStatusBanner(`Logged sleep: ${result.sleep_entry.duration_hours}h`);
      } else if (result.entry_type === "correction") {
        const updated = result.updated_entry;
        if (updated.entry_type === "meal") {
          mutateDiary((prev) => ({
            ...prev,
            meals_by_date: {
              ...prev.meals_by_date,
              [selectedDate]: (prev.meals_by_date[selectedDate] ?? []).map((m) =>
                m.entry_id === result.target_entry_id ? updated : m
              ),
            },
          }));
        } else {
          mutateDiary((prev) => ({
            ...prev,
            exercises_by_date: {
              ...prev.exercises_by_date,
              [selectedDate]: (prev.exercises_by_date[selectedDate] ?? []).map((e) =>
                e.entry_id === result.target_entry_id ? updated : e
              ),
            },
          }));
        }
        setStatusBanner(result.patch_summary);
      }
    },
    [mutateDiary, selectedDate]
  );

  const logText = useCallback(
    async (
      prompt: string,
      options?: {
        forceReplay?: boolean;
        mealSlot?: MealSlot;
        loggedTime?: string;
        entryMode?: "food" | "workout";
      }
    ): Promise<AnyLogResponse | null> => {
      const trimmed = prompt.trim();
      if (!trimmed || !diary) return null;

      setSubmitting(true);
      const epoch = sessionEpochRef.current;
      try {
        const todayMeals = diary.meals_by_date[selectedDate] ?? [];
        const todayExercises = diary.exercises_by_date[selectedDate] ?? [];
        const latestMeal = todayMeals[0];
        const latestExercise = todayExercises[0];

        const hasCorrectionCue =
          /\b(actually|correction|instead|it\s+was|change\s+(?:the|my|it)|update\s+(?:the|my|it)|make\s+(?:the|my|it))\b/i.test(
            trimmed
          );

        let correctionTarget: MealLogResponse | ExerciseLogResponse | undefined;
        if (hasCorrectionCue) {
          const hintsExercise =
            /\b(min|mins|minutes?|hr|hrs|hours?|walk|run|jog|tennis|yoga|gym|cycling|swim|workout|exercise)\b/i.test(
              trimmed
            ) ||
            (latestExercise &&
              latestExercise.activity_normalized
                .toLowerCase()
                .split(/[\s/,]+/)
                .some((w) => w.length >= 3 && trimmed.toLowerCase().includes(w)));

          if (hintsExercise && latestExercise) {
            correctionTarget = latestExercise;
          } else if (latestMeal) {
            correctionTarget = latestMeal;
          } else if (latestExercise) {
            correctionTarget = latestExercise;
          }
        }

        const res = await fetch("/api/v1/log/text", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            modality: "text",
            text_prompt: trimmed,
            locale: "en-IN",
            selected_date: selectedDate,
            user_profile: diary.profile,
            correction_context: correctionTarget
              ? { target_entry_id: correctionTarget.entry_id, current_entry: correctionTarget }
              : undefined,
            session_quota_token: getOrCreateQuotaToken(),
            force_replay: options?.forceReplay ?? replayOnlyMode,
          }),
        });

        const data = (await res.json()) as {
          result?: AnyLogResponse;
          meta?: { provider_used?: string; quota?: QuotaState };
          error?: string;
        };

        if (epoch !== sessionEpochRef.current) return null;
        if (!res.ok || !data.result) {
          setStatusBanner(data.error || "Could not log entry.");
          return null;
        }

        if (data.meta?.provider_used) setLastProviderUsed(data.meta.provider_used);
        if (data.meta?.quota) {
          setQuota(data.meta.quota);
          if (data.meta.quota.exhausted && !replayOnlyMode) {
            setQuotaModalOpen(true);
          }
        }

        const customTimestamp = buildTimestampForDateAndTime(selectedDate, options?.loggedTime);
        let finalResult: AnyLogResponse = data.result;

        if (finalResult.entry_type === "meal") {
          finalResult = {
            ...finalResult,
            inferred_meal_slot: options?.mealSlot ?? finalResult.inferred_meal_slot,
            metadata: {
              ...finalResult.metadata,
              timestamp: customTimestamp ?? finalResult.metadata.timestamp,
            },
          };
        } else if (finalResult.entry_type === "exercise") {
          finalResult = {
            ...finalResult,
            metadata: {
              ...finalResult.metadata,
              timestamp: customTimestamp ?? finalResult.metadata.timestamp,
            },
          };
        } else if (finalResult.entry_type === "mixed") {
          finalResult = {
            ...finalResult,
            entries: finalResult.entries.map((entry) => {
              if (entry.entry_type === "meal") {
                return {
                  ...entry,
                  inferred_meal_slot: options?.mealSlot ?? entry.inferred_meal_slot,
                  metadata: {
                    ...entry.metadata,
                    timestamp: customTimestamp ?? entry.metadata.timestamp,
                  },
                };
              }
              return {
                ...entry,
                metadata: {
                  ...entry.metadata,
                  timestamp: customTimestamp ?? entry.metadata.timestamp,
                },
              };
            }),
          };
        }

        applyLogResult(finalResult);
        setLastLogEvent({
          id: ++logEventSeqRef.current,
          modality: "text",
          result: finalResult,
        });
        return finalResult;
      } catch {
        setStatusBanner("Could not reach server. Please try again.");
        return null;
      } finally {
        setSubmitting(false);
      }
    },
    [applyLogResult, diary, replayOnlyMode, selectedDate]
  );

  const logPhoto = useCallback(
    async (params: {
      imageBase64?: string;
      thumbnailDataUrl?: string;
      caption?: string;
      samplePhotoId?: string;
    }) => {
      if (!diary) return { ok: false, error: "Diary not ready." };
      setSubmitting(true);
      const epoch = sessionEpochRef.current;
      try {
        const res = await fetch("/api/v1/log/photo", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            image_base64: params.imageBase64,
            caption: params.caption,
            sample_photo_id: params.samplePhotoId,
            locale: "en-IN",
            selected_date: selectedDate,
            user_profile: diary.profile,
            session_quota_token: getOrCreateQuotaToken(),
            force_replay: replayOnlyMode,
          }),
        });

        const data = (await res.json()) as {
          result?: MealLogResponse;
          meta?: { provider_used?: string; quota?: QuotaState; exif_stripped_segments?: number };
          error?: string;
        };

        if (epoch !== sessionEpochRef.current) {
          return { ok: false, error: "Session changed before photo finished." };
        }
        if (!res.ok || !data.result) {
          return { ok: false, error: data.error || "Could not analyze photo." };
        }

        const safeThumb =
          params.thumbnailDataUrl && params.thumbnailDataUrl.length <= 40_000
            ? params.thumbnailDataUrl
            : data.result.image_thumbnail_ref;
        const mealWithThumb: MealLogResponse = {
          ...data.result,
          image_thumbnail_ref: safeThumb,
        };

        if (data.meta?.provider_used) setLastProviderUsed(data.meta.provider_used);
        if (data.meta?.quota) {
          setQuota(data.meta.quota);
          if (data.meta.quota.exhausted && !replayOnlyMode) {
            setQuotaModalOpen(true);
          }
        }
        applyLogResult(mealWithThumb);
        setLastLogEvent({
          id: ++logEventSeqRef.current,
          modality: "photo",
          result: mealWithThumb,
        });
        setPhotoModalOpen(false);
        return { ok: true };
      } catch {
        return { ok: false, error: "Network error while analyzing photo." };
      } finally {
        setSubmitting(false);
      }
    },
    [applyLogResult, diary, replayOnlyMode, selectedDate]
  );

  const logVoice = useCallback(
    async (params: {
      audioBlob?: Blob;
      durationSec?: number;
      sampleClipId?: string;
      transcriptHint?: string;
    }) => {
      if (!diary) return { ok: false, error: "Diary not ready." };
      setSubmitting(true);
      const epoch = sessionEpochRef.current;
      try {
        let res: Response;
        if (params.audioBlob) {
          const form = new FormData();
          form.append("audio_file", params.audioBlob, "voice.webm");
          form.append("duration_sec", String(params.durationSec ?? 4));
          form.append("locale", "en-IN");
          form.append("selected_date", selectedDate);
          form.append("user_profile", JSON.stringify(diary.profile));
          form.append("session_quota_token", getOrCreateQuotaToken());
          if (replayOnlyMode) form.append("force_replay", "true");
          if (params.transcriptHint) form.append("transcript_hint", params.transcriptHint);
          res = await fetch("/api/v1/log/voice", { method: "POST", body: form });
        } else {
          res = await fetch("/api/v1/log/voice", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              sample_clip_id: params.sampleClipId,
              transcript_hint: params.transcriptHint,
              duration_sec: params.durationSec ?? 4.2,
              locale: "en-IN",
              selected_date: selectedDate,
              user_profile: diary.profile,
              session_quota_token: getOrCreateQuotaToken(),
              force_replay: replayOnlyMode,
            }),
          });
        }

        const data = (await res.json()) as {
          transcript?: string;
          log_result?: AnyLogResponse;
          meta?: { parser_provider?: string; quota?: QuotaState };
          error?: string;
        };

        if (epoch !== sessionEpochRef.current) {
          return { ok: false, error: "Session changed before voice finished." };
        }
        if (!res.ok || !data.log_result) {
          return { ok: false, error: data.error || "Voice logging failed." };
        }

        if (data.meta?.parser_provider) setLastProviderUsed(data.meta.parser_provider);
        if (data.meta?.quota) {
          setQuota(data.meta.quota);
          if (data.meta.quota.exhausted && !replayOnlyMode) {
            setQuotaModalOpen(true);
          }
        }
        applyLogResult(data.log_result);
        setLastLogEvent({
          id: ++logEventSeqRef.current,
          modality: "voice",
          result: data.log_result,
          transcript: data.transcript,
        });
        setVoiceModalOpen(false);
        if (data.log_result.entry_type !== "safety_refusal" && data.transcript) {
          setStatusBanner(`Voice logged: "${data.transcript}"`);
        }
        return { ok: true, transcript: data.transcript };
      } catch {
        return { ok: false, error: "Network error while processing voice log." };
      } finally {
        setSubmitting(false);
      }
    },
    [applyLogResult, diary, replayOnlyMode, selectedDate]
  );

  const editMealItemQuantity = useCallback(
    (mealId: string, itemId: string, newQty: number) => {
      if (!Number.isFinite(newQty) || newQty <= 0 || newQty > 10_000) {
        return { ok: false, error: "Quantity must be between 0.01 and 10,000." };
      }
      mutateDiary(
        (prev) => {
          const list = prev.meals_by_date[selectedDate] ?? [];
          const updated = list.map((meal) => {
            if (meal.entry_id !== mealId) return meal;
            const nextItems = meal.items.map((it) =>
              it.item_id === itemId ? scaleMealItemSafely(it, newQty) : it
            );
            return recalculateMealCard(meal, nextItems, prev.profile);
          });
          return {
            ...prev,
            meals_by_date: { ...prev.meals_by_date, [selectedDate]: updated },
          };
        },
        { undoLabel: "portion edit" }
      );
      return { ok: true };
    },
    [mutateDiary, selectedDate]
  );

  const swapMealItem = useCallback(
    async (mealId: string, itemId: string, newName: string, newQty: number, newUnit: string) => {
      if (!Number.isFinite(newQty) || newQty <= 0 || !newName.trim()) {
        return { ok: false, error: "Enter a valid food name and positive quantity." };
      }
      const epoch = sessionEpochRef.current;
      try {
        const res = await fetch("/api/v1/log/recalc", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ item_name: newName.trim(), quantity: newQty, unit: newUnit }),
        });
        if (epoch !== sessionEpochRef.current) {
          return { ok: false, error: "Session changed." };
        }
        const data = (await res.json()) as {
          item?: MealLogResponse["items"][number];
          error?: string;
        };
        if (!res.ok || !data.item) {
          return { ok: false, error: data.error || "Could not recalculate item." };
        }
        const replacement = { ...data.item, item_id: itemId };
        mutateDiary(
          (prev) => {
            const list = prev.meals_by_date[selectedDate] ?? [];
            const updated = list.map((meal) => {
              if (meal.entry_id !== mealId) return meal;
              const nextItems = meal.items.map((it) => (it.item_id === itemId ? replacement : it));
              return recalculateMealCard(meal, nextItems, prev.profile);
            });
            return { ...prev, meals_by_date: { ...prev.meals_by_date, [selectedDate]: updated } };
          },
          { undoLabel: "swap ingredient" }
        );
        return { ok: true };
      } catch {
        setStatusBanner("Network error while updating ingredient.");
        return { ok: false, error: "Network error while recalculating item." };
      }
    },
    [mutateDiary, selectedDate]
  );

  const removeMealItem = useCallback(
    (mealId: string, itemId: string) => {
      mutateDiary(
        (prev) => {
          const list = prev.meals_by_date[selectedDate] ?? [];
          const updated = list
            .map((meal) => {
              if (meal.entry_id !== mealId) return meal;
              const remaining = meal.items.filter((i) => i.item_id !== itemId);
              if (remaining.length === 0) return null;
              return recalculateMealCard(meal, remaining, prev.profile);
            })
            .filter(Boolean) as MealLogResponse[];
          return { ...prev, meals_by_date: { ...prev.meals_by_date, [selectedDate]: updated } };
        },
        { undoLabel: "remove ingredient" }
      );
      setStatusBanner("Ingredient removed.");
    },
    [mutateDiary, selectedDate]
  );

  const deleteMeal = useCallback(
    (mealId: string) => {
      mutateDiary(
        (prev) => ({
          ...prev,
          meals_by_date: {
            ...prev.meals_by_date,
            [selectedDate]: (prev.meals_by_date[selectedDate] ?? []).filter(
              (m) => m.entry_id !== mealId
            ),
          },
        }),
        { undoLabel: "delete meal" }
      );
      setStatusBanner("Meal deleted.");
    },
    [mutateDiary, selectedDate]
  );

  const duplicateMeal = useCallback(
    (mealId: string) => {
      mutateDiary(
        (prev) => {
          const list = prev.meals_by_date[selectedDate] ?? [];
          const source = list.find((m) => m.entry_id === mealId);
          if (!source) return prev;
          const projected = projectMealTimestampToDate(source.metadata.timestamp, selectedDate);
          const copy: MealLogResponse = recalculateMealCard(
            {
              ...source,
              entry_id: `ent_meal_${Date.now().toString(36)}`,
              metadata: { ...source.metadata, timestamp: projected, date: selectedDate },
            },
            source.items,
            prev.profile
          );
          return {
            ...prev,
            meals_by_date: { ...prev.meals_by_date, [selectedDate]: [copy, ...list] },
          };
        },
        { undoLabel: "duplicate meal" }
      );
      setStatusBanner("Meal duplicated.");
    },
    [mutateDiary, selectedDate]
  );

  const copyMealsFromDate = useCallback(
    (sourceDate: string): number => {
      const current = diaryRef.current;
      const sourceMeals = current?.meals_by_date[sourceDate] ?? [];
      if (sourceMeals.length === 0) return 0;
      const baseSuffix = Date.now().toString(36);
      mutateDiary(
        (prev) => {
          const cloned: MealLogResponse[] = sourceMeals.map((meal, idx) =>
            recalculateMealCard(
              {
                ...meal,
                entry_id: `ent_copy_${baseSuffix}_${idx}`,
                metadata: {
                  ...meal.metadata,
                  timestamp: projectMealTimestampToDate(meal.metadata.timestamp, selectedDate),
                  date: selectedDate,
                  provider_model: "copied-day-zero-ai",
                },
              },
              meal.items,
              prev.profile
            )
          );
          return {
            ...prev,
            meals_by_date: {
              ...prev.meals_by_date,
              [selectedDate]: [...cloned, ...(prev.meals_by_date[selectedDate] ?? [])],
            },
          };
        },
        { undoLabel: `copy ${sourceMeals.length} meal(s)` }
      );
      setStatusBanner(
        `Copied ${sourceMeals.length} meal${sourceMeals.length === 1 ? "" : "s"} (0 AI credits used).`
      );
      return sourceMeals.length;
    },
    [mutateDiary, selectedDate]
  );

  const saveMealToFavorites = useCallback(
    (meal: MealLogResponse) => {
      mutateDiary((prev) => {
        if (prev.favorites.some((f) => f.prompt.toLowerCase() === meal.source_prompt.toLowerCase())) {
          return prev;
        }
        const newFav: FavoriteTemplate = {
          id: `fav_${Date.now().toString(36)}`,
          label: meal.source_prompt.slice(0, 48),
          prompt: meal.source_prompt,
          entry_type: "meal",
          calories_kcal: meal.meal_totals.calories_kcal,
          carbs_g: meal.meal_totals.carbs_g,
          protein_g: meal.meal_totals.protein_g,
          fat_g: meal.meal_totals.fat_g,
          saved_meal: meal,
          usage_count: 1,
          last_used_at: selectedDate,
        };
        return { ...prev, favorites: [newFav, ...prev.favorites] };
      });
      setStatusBanner("Saved to Favorites for one-tap reuse (0 AI credits).");
    },
    [mutateDiary, selectedDate]
  );

  const deleteFavorite = useCallback(
    (favId: string) => {
      mutateDiary(
        (prev) => ({
          ...prev,
          favorites: prev.favorites.filter((f) => f.id !== favId),
        }),
        { undoLabel: "remove saved meal" }
      );
      setStatusBanner("Removed from Saved Meals.");
    },
    [mutateDiary]
  );

  const renameFavorite = useCallback(
    (favId: string, nextLabel: string) => {
      const clean = nextLabel.trim().slice(0, 80);
      if (!clean) return;
      mutateDiary((prev) => ({
        ...prev,
        favorites: prev.favorites.map((f) => (f.id === favId ? { ...f, label: clean } : f)),
      }));
    },
    [mutateDiary]
  );

  const logFavoriteInstant = useCallback(
    (favId: string) => {
      mutateDiary(
        (prev) => {
          const fav = prev.favorites.find((f) => f.id === favId);
          if (!fav?.saved_meal) return prev;
          const relogged: MealLogResponse = recalculateMealCard(
            {
              ...fav.saved_meal,
              entry_id: `ent_fav_${Date.now().toString(36)}`,
              metadata: {
                ...fav.saved_meal.metadata,
                timestamp: projectMealTimestampToDate(
                  fav.saved_meal.metadata.timestamp,
                  selectedDate
                ),
                date: selectedDate,
                provider_model: "local-favorite-zero-ai",
              },
            },
            fav.saved_meal.items,
            prev.profile
          );
          return {
            ...prev,
            meals_by_date: {
              ...prev.meals_by_date,
              [selectedDate]: [relogged, ...(prev.meals_by_date[selectedDate] ?? [])],
            },
            favorites: prev.favorites.map((f) =>
              f.id === favId ? { ...f, usage_count: f.usage_count + 1, last_used_at: selectedDate } : f
            ),
          };
        },
        { undoLabel: "log saved meal" }
      );
      setStatusBanner("Logged instantly from Favorites (0 AI calls used).");
    },
    [mutateDiary, selectedDate]
  );

  const deleteExercise = useCallback(
    (exerciseId: string) => {
      mutateDiary(
        (prev) => ({
          ...prev,
          exercises_by_date: {
            ...prev.exercises_by_date,
            [selectedDate]: (prev.exercises_by_date[selectedDate] ?? []).filter(
              (e) => e.entry_id !== exerciseId
            ),
          },
        }),
        { undoLabel: "delete workout" }
      );
      setStatusBanner("Workout deleted.");
    },
    [mutateDiary, selectedDate]
  );

  const editExerciseDuration = useCallback(
    (exerciseId: string, newMinutes: number) => {
      if (!Number.isFinite(newMinutes) || newMinutes < 1 || newMinutes > 1440) {
        return { ok: false, error: "Duration must be between 1 and 1,440 minutes." };
      }
      const roundedMins = Math.round(newMinutes);
      mutateDiary(
        (prev) => {
          const list = prev.exercises_by_date[selectedDate] ?? [];
          const updated = list.map((ex) => {
            if (ex.entry_id !== exerciseId) return ex;
            const kcal = computeMetCalories({
              metValue: ex.met_value,
              weightKg: prev.profile.weight_kg,
              durationMinutes: roundedMins,
            });
            return {
              ...ex,
              duration_minutes: roundedMins,
              calories_burned_kcal: kcal,
              user_weight_kg_used: prev.profile.weight_kg,
              ai_rationale: buildExerciseRationale({
                activity: ex.activity_normalized,
                metValue: ex.met_value,
                weightKg: prev.profile.weight_kg,
                durationMinutes: roundedMins,
                distanceKm: ex.distance_km,
                caloriesBurned: kcal,
              }),
              metadata: { ...ex.metadata, last_edited_at: new Date().toISOString() },
            };
          });
          return { ...prev, exercises_by_date: { ...prev.exercises_by_date, [selectedDate]: updated } };
        },
        { undoLabel: "edit workout duration" }
      );
      setStatusBanner(`Workout updated to ${roundedMins} min.`);
      return { ok: true };
    },
    [mutateDiary, selectedDate]
  );

  const logSleep = useCallback(
    (entry: SleepEntry) => {
      const parsed = SleepEntrySchema.safeParse(entry);
      if (!parsed.success) {
        setStatusBanner("Sleep duration must be between 0.25 and 16 hours.");
        return;
      }
      const valid = parsed.data;
      mutateDiary(
        (prev) => ({
          ...prev,
          sleep_by_date: {
            ...(prev.sleep_by_date ?? {}),
            [valid.date]: valid,
          },
        }),
        { immediate: true, undoLabel: "log sleep" }
      );
      setStatusBanner(`Logged sleep: ${valid.duration_hours}h`);
    },
    [mutateDiary]
  );

  const deleteSleep = useCallback(
    (date: string) => {
      mutateDiary(
        (prev) => {
          const nextSleep = { ...(prev.sleep_by_date ?? {}) };
          delete nextSleep[date];
          return {
            ...prev,
            sleep_by_date: nextSleep,
          };
        },
        { undoLabel: "clear sleep entry" }
      );
      setStatusBanner("Sleep entry cleared.");
    },
    [mutateDiary]
  );

  const addWater = useCallback(
    (deltaMl: number) => {
      mutateDiary(
        (prev) => {
          const current = prev.water_ml_by_date[selectedDate] ?? 0;
          const nextVal = Math.max(0, Math.min(8000, current + deltaMl));
          return {
            ...prev,
            water_ml_by_date: { ...prev.water_ml_by_date, [selectedDate]: nextVal },
          };
        },
        { undoLabel: `${deltaMl > 0 ? "+" : ""}${deltaMl} mL water` }
      );
    },
    [mutateDiary, selectedDate]
  );

  const addWeight = useCallback(
    (weightKg: number, note?: string) => {
      if (!Number.isFinite(weightKg) || weightKg < 25 || weightKg > 350) return;
      const rounded = Number(weightKg.toFixed(1));
      mutateDiary(
        (prev) => {
          const nextWeights = upsertWeightEntry(prev.weights, {
            id: `wt_${Date.now().toString(36)}`,
            weightKg: rounded,
            recordedAt: selectedDate,
            note,
          });
          const latestKg = getLatestWeightEntry(nextWeights)?.weight_kg ?? rounded;
          return {
            ...prev,
            profile: { ...prev.profile, weight_kg: latestKg },
            weights: nextWeights,
          };
        },
        { immediate: true, undoLabel: `log weight ${rounded} kg` }
      );
      setStatusBanner(`Logged weight: ${rounded} kg`);
    },
    [mutateDiary, selectedDate]
  );

  const updateProfile = useCallback(
    (patch: Partial<UserProfile>) => {
      mutateDiary(
        (prev) => applyProfileUpdateToDiary(prev, patch, selectedDate),
        { immediate: true, undoLabel: "update goals" }
      );
      setStatusBanner("Goals updated — weight, BMI & daily targets synced.");
    },
    [mutateDiary, selectedDate]
  );

  const needsOnboarding = Boolean(
    currentUser && diary && diary.profile.onboarding_completed !== true
  );

  const completeOnboarding = useCallback(
    (input: OnboardingInput) => {
      const base = diaryRef.current;
      if (!base) return;
      const { diary: nextDiary, summary } = buildOnboardedDiaryState(base, input);
      undoStackRef.current = [];
      setUndoStack([]);
      diaryRef.current = nextDiary;
      setDiary(nextDiary);
      persistDiary(nextDiary, currentUser, { immediate: true });
      setLastLogEvent(null);
      setLastSafetyRefusal(null);
      const displayName = currentUser?.name ?? "there";
      setStatusBanner(
        `Welcome, ${displayName}! BMI ${summary.bmi.bmi} (${summary.bmi.label}) · Target ${summary.dailyCalories} cal (${summary.proteinG}g P).`
      );
    },
    [currentUser, persistDiary]
  );

  const toggleReminder = useCallback(
    (id: string) => {
      mutateDiary((prev) => ({
        ...prev,
        reminders: prev.reminders.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r)),
      }));
    },
    [mutateDiary]
  );

  const updateReminderTime = useCallback(
    (id: string, nextTimeHHMM: string) => {
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(nextTimeHHMM)) return;
      mutateDiary((prev) => ({
        ...prev,
        reminders: prev.reminders.map((r) => (r.id === id ? { ...r, time: nextTimeHHMM } : r)),
      }));
    },
    [mutateDiary]
  );

  const addReminder = useCallback(
    (label: string, timeHHMM: string) => {
      const cleanLabel = label.trim().slice(0, 80);
      if (!cleanLabel || !/^([01]\d|2[0-3]):[0-5]\d$/.test(timeHHMM)) return;
      mutateDiary((prev) => {
        if (prev.reminders.length >= 30) return prev;
        return {
          ...prev,
          reminders: [
            ...prev.reminders,
            {
              id: `rem_${Date.now().toString(36)}`,
              label: cleanLabel,
              time: timeHHMM,
              enabled: true,
            },
          ],
        };
      });
      setStatusBanner(`Reminder added: ${cleanLabel}`);
    },
    [mutateDiary]
  );

  const deleteReminder = useCallback(
    (id: string) => {
      mutateDiary((prev) => ({
        ...prev,
        reminders: prev.reminders.filter((r) => r.id !== id),
      }));
    },
    [mutateDiary]
  );

  const resetDemoData = useCallback(async () => {
    const fresh = createClientSeedDiary();
    undoStackRef.current = [];
    setUndoStack([]);
    diaryRef.current = fresh;
    setDiary(fresh);
    persistDiary(fresh, currentUser, { immediate: true });
    setLastLogEvent(null);
    setLastSafetyRefusal(null);
    setStatusBanner("Demo diary reset to default Indian meal day.");
  }, [currentUser, persistDiary]);

  const clearAllSessionData = useCallback(() => {
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(GUEST_STORAGE_KEY);
      window.localStorage.removeItem(LEGACY_GUEST_STORAGE_KEY);
      window.localStorage.removeItem(QUOTA_TOKEN_KEY);
      window.localStorage.removeItem(LEGACY_QUOTA_TOKEN_KEY);
      window.localStorage.removeItem(REFERRAL_KEY);
      window.localStorage.removeItem(LEGACY_REFERRAL_KEY);
    }
    const prevOnboarded = diaryRef.current?.profile.onboarding_completed;
    const baseSeed = createClientSeedDiary();
    const empty: DiaryState = {
      ...baseSeed,
      profile: {
        ...baseSeed.profile,
        ...(prevOnboarded !== undefined ? { onboarding_completed: prevOnboarded } : {}),
      },
      meals_by_date: {},
      exercises_by_date: {},
      water_ml_by_date: {},
      sleep_by_date: {},
    };
    undoStackRef.current = [];
    setUndoStack([]);
    diaryRef.current = empty;
    setDiary(empty);
    persistDiary(empty, currentUser, { immediate: true });
    setLastLogEvent(null);
    setLastSafetyRefusal(null);
    setReferralCode(null);
    setStatusBanner("All local session entries cleared for privacy.");
  }, [currentUser, persistDiary]);

  const todayTotals = useMemo(() => {
    const meals = diary?.meals_by_date[selectedDate] ?? [];
    const exercises = diary?.exercises_by_date[selectedDate] ?? [];
    const foodKcal = meals.reduce((s, m) => s + m.meal_totals.calories_kcal, 0);
    const exerciseKcal = exercises.reduce((s, e) => s + e.calories_burned_kcal, 0);
    const target = diary?.profile.daily_calorie_target ?? 2000;
    const includeEx = diary?.profile.include_exercise_in_remaining ?? true;

    const netKcal = Math.max(0, foodKcal - (includeEx ? exerciseKcal : 0));

    return {
      foodKcal,
      exerciseKcal,
      netKcal,
      remainingKcal: target - foodKcal + (includeEx ? exerciseKcal : 0),
      carbsG: Number(meals.reduce((s, m) => s + m.meal_totals.carbs_g, 0).toFixed(1)),
      proteinG: Number(meals.reduce((s, m) => s + m.meal_totals.protein_g, 0).toFixed(1)),
      fatG: Number(meals.reduce((s, m) => s + m.meal_totals.fat_g, 0).toFixed(1)),
      fiberG: Number(meals.reduce((s, m) => s + m.meal_totals.fiber_g, 0).toFixed(1)),
      sugarG: Number(meals.reduce((s, m) => s + m.meal_totals.sugar_g, 0).toFixed(1)),
      netCarbsG: Number(meals.reduce((s, m) => s + m.meal_totals.net_carbs_g, 0).toFixed(1)),
      sodiumMg: Math.round(meals.reduce((s, m) => s + (m.meal_totals.sodium_mg ?? 0), 0)),
      waterMl: diary?.water_ml_by_date[selectedDate] ?? 0,
    };
  }, [diary, selectedDate]);

  const allMealsLast7Days = useMemo(() => {
    if (!diary) return [];
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 7);
    const cutoffIso = formatLocalIsoDate(cutoff);
    return Object.entries(diary.meals_by_date)
      .filter(([date]) => date >= cutoffIso)
      .flatMap(([, list]) => list);
  }, [diary]);

  const currentStreakDays = useMemo(() => {
    if (!diary) return 0;
    const logged = new Set(
      Object.keys(diary.meals_by_date).filter((d) => (diary.meals_by_date[d]?.length ?? 0) > 0)
    );
    if (logged.size === 0) return 0;
    const getOffset = (offset: number) => {
      const dt = new Date();
      dt.setDate(dt.getDate() + offset);
      return formatLocalIsoDate(dt);
    };
    let cursor: number | null = logged.has(getOffset(0))
      ? 0
      : logged.has(getOffset(-1))
        ? -1
        : null;
    if (cursor === null) return 0;
    let streak = 0;
    while (logged.has(getOffset(cursor))) {
      streak += 1;
      cursor -= 1;
    }
    return streak;
  }, [diary]);

  const requestFocusComposer = useCallback(() => {
    setFocusComposerSeq((n) => n + 1);
  }, []);

  const openCompanion = useCallback((tab: CompanionTab) => {
    setCompanionTab(tab);
    setCompanionOpen(true);
  }, []);

  const closeCompanion = useCallback(() => setCompanionOpen(false), []);
  const clearSafetyRefusal = useCallback(() => setLastSafetyRefusal(null), []);
  const clearStatusBanner = useCallback(() => setStatusBanner(null), []);

  const value: DiaryContextValue = {
    diary,
    loading,
    submitting,
    selectedDate,
    setSelectedDate,
    currentUser,
    members,
    allowDemoQuickLogin,
    loginModalOpen,
    setLoginModalOpen,
    login,
    demoLogin,
    logout,
    aiStatus,
    quota,
    replayOnlyMode,
    setReplayOnlyMode,
    quotaModalOpen,
    setQuotaModalOpen,
    lastExecutionMode,
    lastProviderUsed,
    lastLogEvent,
    lastSafetyRefusal,
    clearSafetyRefusal,
    statusBanner,
    clearStatusBanner,
    lastSyncedAt,
    syncConflict: Boolean(syncConflictDiary),
    resolveSyncConflict,
    canUndo: undoStack.length > 0,
    lastUndoLabel: undoStack[0]?.label ?? null,
    undoLastChange,
    theme,
    toggleTheme,
    calmMode,
    toggleCalmMode,
    currentStreakDays,
    focusComposerSeq,
    requestFocusComposer,
    referralCode,
    photoModalOpen,
    setPhotoModalOpen,
    voiceModalOpen,
    setVoiceModalOpen,
    goalModalOpen,
    setGoalModalOpen,
    companionOpen,
    companionTab,
    openCompanion,
    closeCompanion,
    logText,
    logPhoto,
    logVoice,
    editMealItemQuantity,
    swapMealItem,
    removeMealItem,
    deleteMeal,
    duplicateMeal,
    copyMealsFromDate,
    saveMealToFavorites,
    deleteFavorite,
    renameFavorite,
    logFavoriteInstant,
    deleteExercise,
    editExerciseDuration,
    logSleep,
    deleteSleep,
    addWater,
    addWeight,
    updateProfile,
    needsOnboarding,
    completeOnboarding,
    toggleReminder,
    updateReminderTime,
    addReminder,
    deleteReminder,
    resetDemoData,
    clearAllSessionData,
    todayTotals,
    allMealsLast7Days,
  };

  return <DiaryContext.Provider value={value}>{children}</DiaryContext.Provider>;
}

export function useDiary() {
  const ctx = useContext(DiaryContext);
  if (!ctx) throw new Error("useDiary must be used inside DiaryProvider");
  return ctx;
}
