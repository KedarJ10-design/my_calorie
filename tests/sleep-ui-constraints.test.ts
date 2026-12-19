import fs from "fs";
import path from "path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { UserProfileSchema, type DiaryState, type ExerciseLogResponse, type MealLogResponse, type SleepEntry } from "@/types/nutrition";

const mockDiaryState = vi.hoisted(() => ({
  value: null as unknown as {
    diary: DiaryState;
    loading: boolean;
    submitting: boolean;
    selectedDate: string;
    setSelectedDate: () => void;
    currentUser: null;
    members: never[];
    loginModalOpen: boolean;
    setLoginModalOpen: () => void;
    login: () => Promise<{ ok: boolean }>;
    logout: () => Promise<void>;
    aiStatus: null;
    quota: { used: number; limit: number; remaining: number; exhausted: boolean };
    replayOnlyMode: boolean;
    setReplayOnlyMode: () => void;
    quotaModalOpen: boolean;
    setQuotaModalOpen: () => void;
    lastExecutionMode: "deterministic_replay";
    lastProviderUsed: string;
    lastLogEvent: null;
    lastSafetyRefusal: null;
    clearSafetyRefusal: () => void;
    statusBanner: string | null;
    clearStatusBanner: () => void;
    referralCode: null;
    photoModalOpen: boolean;
    setPhotoModalOpen: () => void;
    voiceModalOpen: boolean;
    setVoiceModalOpen: () => void;
    goalModalOpen: boolean;
    setGoalModalOpen: () => void;
    companionOpen: boolean;
    companionTab: "insights" | "micronutrients" | "report" | "reminders";
    openCompanion: () => void;
    closeCompanion: () => void;
    logText: () => Promise<null>;
    logPhoto: () => Promise<{ ok: boolean }>;
    logVoice: () => Promise<{ ok: boolean }>;
    editMealItemQuantity: () => { ok: boolean };
    swapMealItem: () => Promise<{ ok: boolean }>;
    removeMealItem: () => void;
    deleteMeal: () => void;
    duplicateMeal: () => void;
    saveMealToFavorites: () => void;
    logFavoriteInstant: () => void;
    deleteExercise: () => void;
    editExerciseDuration: () => void;
    logSleep: () => void;
    deleteSleep: () => void;
    addWater: () => void;
    addWeight: () => void;
    updateProfile: () => void;
    toggleReminder: () => void;
    resetDemoData: () => Promise<void>;
    clearAllSessionData: () => void;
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
  },
}));

vi.mock("@/context/DiaryContext", () => ({
  useDiary: () => mockDiaryState.value,
}));

import { CalendarCard } from "@/components/studio/CalendarCard";
import { HeroRingsCard } from "@/components/studio/HeroRingsCard";
import { HydrationCard } from "@/components/studio/HydrationCard";
import { MealTimeline } from "@/components/studio/MealTimeline";
import { SleepCard } from "@/components/studio/SleepCard";
import { SmartLogComposer } from "@/components/studio/SmartLogComposer";
import { TogetherCard } from "@/components/studio/TogetherCard";
import { WeightTrendCard } from "@/components/studio/WeightTrendCard";
import { GoalModal } from "@/components/studio/modals/GoalModal";
import { InsightsDrawer } from "@/components/studio/modals/InsightsDrawer";

const SELECTED_DATE = "2026-12-17";

function localTs(hour: number, minute: number, dateStr = SELECTED_DATE): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d, hour, minute, 0, 0).toISOString();
}

function makeMeal(id: string, hour: number, minute: number, kcal = 520, fatG = 16): MealLogResponse {
  return {
    entry_id: id,
    entry_type: "meal",
    execution_mode: "deterministic_replay",
    source_prompt: `Sample meal ${id}`,
    image_thumbnail_ref: null,
    inferred_meal_slot: hour >= 19 ? "dinner" : hour >= 12 ? "lunch" : "breakfast",
    items: [
      {
        item_id: `${id}_item`,
        item_name: "Dal Roti Bowl",
        quantity: 1,
        unit: "serving",
        portion_description: "1 serving (250 g)",
        grams_estimated: 250,
        calories_kcal: kcal,
        carbs_g: 60,
        protein_g: 24,
        fat_g: fatG,
        micronutrients: {
          fiber_g: 8,
          sugar_g: 4,
          net_carbs_g: 52,
          sodium_mg: 400,
          vitamins_summary: ["Iron", "Vitamin B1"],
        },
        confidence_score: 0.94,
        ambiguity_flag: false,
        ambiguity_note: "",
        provenance: {
          source: "Curated_International_Index",
          fdc_id: "IFCT-001",
          match_method: "exact_grounded",
        },
      },
    ],
    meal_totals: {
      calories_kcal: kcal,
      carbs_g: 60,
      protein_g: 24,
      fat_g: fatG,
      fiber_g: 8,
      sugar_g: 4,
      net_carbs_g: 52,
      sodium_mg: 400,
    },
    daily_goal_percentages: { calories_pct: 26, carbs_pct: 30, protein_pct: 15, fat_pct: 28 },
    review_guidance: { needs_user_review: false, caveat: "" },
    safety_flags: { medical_disclaimer_shown: true, non_food_rejected: false },
    metadata: {
      timestamp: localTs(hour, minute),
      editable: true,
      last_edited_at: null,
      date: SELECTED_DATE,
    },
  };
}

function makeExercise(id: string): ExerciseLogResponse {
  return {
    entry_id: id,
    entry_type: "exercise",
    execution_mode: "deterministic_replay",
    source_prompt: "45 minutes tennis",
    activity_normalized: "Tennis",
    duration_minutes: 45,
    distance_km: null,
    intensity: "moderate_to_vigorous",
    met_value: 7.3,
    user_weight_kg_used: 74,
    calories_burned_kcal: 406,
    ai_rationale: "MET estimate",
    confidence_score: 0.9,
    provenance: {
      source: "Compendium_Physical_Activities_MET",
      met_code: "15675",
      match_method: "exact_grounded",
    },
    metadata: {
      timestamp: localTs(17, 30),
      editable: true,
      last_edited_at: null,
      date: SELECTED_DATE,
    },
  };
}

function buildDiaryContextMock({
  meals = [],
  exercises = [],
  sleepEntry = null,
  goalModalOpen = false,
  companionOpen = false,
  companionTab = "report" as const,
}: {
  meals?: MealLogResponse[];
  exercises?: ExerciseLogResponse[];
  sleepEntry?: SleepEntry | null;
  goalModalOpen?: boolean;
  companionOpen?: boolean;
  companionTab?: "insights" | "micronutrients" | "report" | "reminders";
} = {}) {
  const profile = UserProfileSchema.parse({
    age: 30,
    target_wake_time: "07:00",
    goal_type: "maintain",
    goal_pace_kg_per_week: 0,
  });

  const sleepByDate: Record<string, SleepEntry> = {};
  if (sleepEntry) {
    sleepByDate[SELECTED_DATE] = sleepEntry;
  }

  const diary: DiaryState = {
    profile,
    meals_by_date: { [SELECTED_DATE]: meals },
    exercises_by_date: { [SELECTED_DATE]: exercises },
    water_ml_by_date: { [SELECTED_DATE]: 1750 },
    sleep_by_date: sleepByDate,
    weights: [{ id: "wt_1", weight_kg: 74, recorded_at: SELECTED_DATE }],
    favorites: [],
    reminders: [{ id: "rem_1", label: "Dinner Cutoff", time: "20:00", enabled: true }],
    updated_at: new Date().toISOString(),
  };

  const foodKcal = meals.reduce((s, m) => s + m.meal_totals.calories_kcal, 0);
  const exerciseKcal = exercises.reduce((s, e) => s + e.calories_burned_kcal, 0);

  return {
    diary,
    loading: false,
    submitting: false,
    selectedDate: SELECTED_DATE,
    setSelectedDate: vi.fn(),
    currentUser: null,
    members: [],
    loginModalOpen: false,
    setLoginModalOpen: vi.fn(),
    login: vi.fn(async () => ({ ok: true })),
    logout: vi.fn(async () => {}),
    aiStatus: null,
    quota: { used: 0, limit: 10, remaining: 10, exhausted: false },
    replayOnlyMode: false,
    setReplayOnlyMode: vi.fn(),
    quotaModalOpen: false,
    setQuotaModalOpen: vi.fn(),
    lastExecutionMode: "deterministic_replay" as const,
    lastProviderUsed: "ifct-usda-grounded",
    lastLogEvent: null,
    lastSafetyRefusal: null,
    clearSafetyRefusal: vi.fn(),
    statusBanner: null,
    clearStatusBanner: vi.fn(),
    referralCode: null,
    photoModalOpen: false,
    setPhotoModalOpen: vi.fn(),
    voiceModalOpen: false,
    setVoiceModalOpen: vi.fn(),
    goalModalOpen,
    setGoalModalOpen: vi.fn(),
    companionOpen,
    companionTab,
    openCompanion: vi.fn(),
    closeCompanion: vi.fn(),
    logText: vi.fn(async () => null),
    logPhoto: vi.fn(async () => ({ ok: true })),
    logVoice: vi.fn(async () => ({ ok: true })),
    editMealItemQuantity: vi.fn(() => ({ ok: true })),
    swapMealItem: vi.fn(async () => ({ ok: true })),
    removeMealItem: vi.fn(),
    deleteMeal: vi.fn(),
    duplicateMeal: vi.fn(),
    saveMealToFavorites: vi.fn(),
    logFavoriteInstant: vi.fn(),
    deleteExercise: vi.fn(),
    editExerciseDuration: vi.fn(),
    logSleep: vi.fn(),
    deleteSleep: vi.fn(),
    addWater: vi.fn(),
    addWeight: vi.fn(),
    updateProfile: vi.fn(),
    toggleReminder: vi.fn(),
    resetDemoData: vi.fn(async () => {}),
    clearAllSessionData: vi.fn(),
    todayTotals: {
      foodKcal,
      exerciseKcal,
      netKcal: Math.max(0, foodKcal - exerciseKcal),
      remainingKcal: 2000 - foodKcal + exerciseKcal,
      carbsG: 120,
      proteinG: 50,
      fatG: 30,
      fiberG: 16,
      sugarG: 8,
      netCarbsG: 104,
      sodiumMg: 800,
      waterMl: 1750,
    },
    allMealsLast7Days: meals,
  };
}

function stripHtmlTags(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function assertNoRaw24hClocks(html: string, label: string) {
  expect(html, `${label} must not render <input type="time">`).not.toMatch(
    /<input[^>]*type=["']time["']/i
  );
  const text = stripHtmlTags(html);
  const matches = [...text.matchAll(/\b(\d{1,2}):(\d{2})(?:\s*(AM|PM))?\b/gi)];
  for (const m of matches) {
    const meridiem = m[3];
    const hour = Number(m[1]);
    expect(meridiem, `Found raw 24h clock "${m[0]}" in ${label}: "${text}"`).toBeTruthy();
    expect(hour).toBeGreaterThanOrEqual(1);
    expect(hour).toBeLessThanOrEqual(12);
  }
}

function readWorkspaceFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

describe("M3: Sleep UI constraints — Glass budget, zero gradients, and strict 12h AM/PM format", () => {
  beforeEach(() => {
    mockDiaryState.value = buildDiaryContextMock();
  });

  it("enforces /app [glass] element budget <= 15 statically and in worst-case rendered output", () => {
    // 1. Static source check on GLASS_ATTR usage
    const sleepCardSrc = readWorkspaceFile("src/components/studio/SleepCard.tsx");
    const sleepGlassSpreads = sleepCardSrc.match(/\{\.\.\.GLASS_ATTR\}/g) ?? [];
    expect(sleepGlassSpreads.length).toBe(1);

    for (const modalPath of [
      "src/components/studio/modals/GoalModal.tsx",
      "src/components/studio/modals/InsightsDrawer.tsx",
      "src/components/studio/modals/PhotoModal.tsx",
      "src/components/studio/modals/VoiceModal.tsx",
      "src/components/studio/modals/ProfileSwitchModal.tsx",
    ]) {
      const modalSrc = readWorkspaceFile(modalPath);
      expect(modalSrc.match(/GLASS_ATTR/g) ?? []).toHaveLength(0);
    }

    // 2. Worst-case live SSR render with 3 meals + 2 exercises (hits MealTimeline's max 4 [glass] cap) + logged sleep + open modals
    mockDiaryState.value = buildDiaryContextMock({
      meals: [
        makeMeal("m1", 8, 30),
        makeMeal("m2", 12, 30),
        makeMeal("m3", 19, 30),
      ],
      exercises: [makeExercise("e1"), makeExercise("e2")],
      sleepEntry: {
        entry_id: "slp_1",
        date: SELECTED_DATE,
        duration_hours: 7.5,
        bedtime_hhmm: "23:30",
        wake_time_hhmm: "07:00",
        quality: 4,
        source: "bed_wake",
        logged_at: "2026-12-18T07:05:00.000Z",
        last_edited_at: null,
      },
      goalModalOpen: true,
      companionOpen: true,
      companionTab: "report",
    });

    const cardsHtml = [
      renderToStaticMarkup(React.createElement(HeroRingsCard)),
      renderToStaticMarkup(React.createElement(SmartLogComposer)),
      renderToStaticMarkup(React.createElement(MealTimeline)),
      renderToStaticMarkup(React.createElement(HydrationCard)),
      renderToStaticMarkup(React.createElement(SleepCard)),
      renderToStaticMarkup(React.createElement(WeightTrendCard)),
      renderToStaticMarkup(React.createElement(CalendarCard, { onSelectDone: () => {} })),
      renderToStaticMarkup(React.createElement(TogetherCard, { expanded: true })),
      renderToStaticMarkup(React.createElement(GoalModal)),
      renderToStaticMarkup(React.createElement(InsightsDrawer)),
    ].join("\n");

    const renderedCardGlassCount = (cardsHtml.match(/\sglass=""/g) ?? []).length;
    // TrackerAppIsland shell contributes exactly 2 GLASS_ATTR elements (header + mobile nav bar)
    const trackerShellSrc = readWorkspaceFile("src/components/studio/TrackerAppIsland.tsx");
    const shellGlassCount = (trackerShellSrc.match(/\{\.\.\.GLASS_ATTR\}/g) ?? []).length;
    expect(shellGlassCount).toBe(2);

    const totalAppGlassCount = shellGlassCount + renderedCardGlassCount;
    expect(totalAppGlassCount).toBe(13);
    expect(totalAppGlassCount).toBeLessThanOrEqual(15);
  });

  it("contains zero background color gradients in modified source files, stylesheets, and rendered HTML", () => {
    const gradientRegex = /linear-gradient|radial-gradient|conic-gradient|bg-gradient-/i;
    const filesToCheck = [
      "src/components/studio/SleepCard.tsx",
      "src/components/studio/TrackerAppIsland.tsx",
      "src/components/studio/HeroRingsCard.tsx",
      "src/components/studio/modals/GoalModal.tsx",
      "src/components/studio/modals/InsightsDrawer.tsx",
      "src/context/DiaryContext.tsx",
      "src/styles/global.css",
      "src/styles/tokens.css",
    ];

    for (const file of filesToCheck) {
      const content = readWorkspaceFile(file);
      expect(content, `Forbidden gradient found in ${file}`).not.toMatch(gradientRegex);
    }

    mockDiaryState.value = buildDiaryContextMock({
      meals: [makeMeal("m1", 20, 30, 800, 32)],
      sleepEntry: {
        entry_id: "slp_grad",
        date: SELECTED_DATE,
        duration_hours: 6.0,
        bedtime_hhmm: "01:00",
        wake_time_hhmm: "07:00",
        source: "bed_wake",
        logged_at: "2026-12-18T07:05:00.000Z",
        last_edited_at: null,
      },
      goalModalOpen: true,
      companionOpen: true,
      companionTab: "report",
    });

    const rendered = [
      renderToStaticMarkup(React.createElement(SleepCard)),
      renderToStaticMarkup(React.createElement(HeroRingsCard)),
      renderToStaticMarkup(React.createElement(GoalModal)),
      renderToStaticMarkup(React.createElement(InsightsDrawer)),
    ].join("\n");

    expect(rendered).not.toMatch(gradientRegex);
  });

  it("displays all clock times strictly in 12h AM/PM format and never uses <input type='time'> across SleepCard, HeroRingsCard, GoalModal, and InsightsDrawer", () => {
    for (const file of [
      "src/components/studio/SleepCard.tsx",
      "src/components/studio/HeroRingsCard.tsx",
      "src/components/studio/modals/GoalModal.tsx",
      "src/components/studio/modals/InsightsDrawer.tsx",
    ]) {
      const src = readWorkspaceFile(file);
      expect(src, `${file} must not reference <input type="time">`).not.toMatch(
        /type\s*=\s*["']time["']/i
      );
    }

    // Scenario A: Unlogged empty-meals state (R2 recommendations)
    mockDiaryState.value = buildDiaryContextMock({ meals: [] });
    const emptySleepHtml = renderToStaticMarkup(React.createElement(SleepCard));
    assertNoRaw24hClocks(emptySleepHtml, "SleepCard (empty meals)");
    expect(emptySleepHtml).toContain("Recommended:");
    expect(emptySleepHtml).toContain("Best bedtime");
    expect(emptySleepHtml).toContain("Dinner cutoff");
    expect(emptySleepHtml).toMatch(/\b(?:1[0-2]|[1-9]):[0-5]\d\s*(?:AM|PM)\b/);

    // Scenario B: Severe deficit + late heavy meal conflict (R3 effects & solutions)
    mockDiaryState.value = buildDiaryContextMock({
      meals: [makeMeal("m_late", 22, 0, 880, 35)],
      exercises: [makeExercise("ex_1")],
      sleepEntry: {
        entry_id: "slp_deficit",
        date: SELECTED_DATE,
        duration_hours: 5.5,
        bedtime_hhmm: "23:30",
        wake_time_hhmm: "05:00",
        quality: 2,
        source: "bed_wake",
        logged_at: "2026-12-18T05:05:00.000Z",
        last_edited_at: null,
      },
      goalModalOpen: true,
      companionOpen: true,
      companionTab: "report",
    });

    const deficitSleepHtml = renderToStaticMarkup(React.createElement(SleepCard));
    assertNoRaw24hClocks(deficitSleepHtml, "SleepCard (deficit + late meal)");
    expect(deficitSleepHtml).toContain("Actual vs. Expected");
    expect(deficitSleepHtml).toContain("Potential Effects");
    expect(deficitSleepHtml).toContain("Actionable Solutions");
    expect(deficitSleepHtml).toContain("Late Meal");
    expect(deficitSleepHtml).toMatch(/\b(?:1[0-2]|[1-9]):[0-5]\d\s*(?:AM|PM)\b/);

    const heroHtml = renderToStaticMarkup(React.createElement(HeroRingsCard));
    assertNoRaw24hClocks(heroHtml, "HeroRingsCard");
    expect(heroHtml).not.toContain("8h wake ~");
    expect(heroHtml).toMatch(/\b(?:1[0-2]|[1-9]):[0-5]\d\s*(?:AM|PM)\b/);

    const goalHtml = renderToStaticMarkup(React.createElement(GoalModal));
    assertNoRaw24hClocks(goalHtml, "GoalModal");
    expect(goalHtml).toContain("Target Wake Time");

    const drawerHtml = renderToStaticMarkup(React.createElement(InsightsDrawer));
    assertNoRaw24hClocks(drawerHtml, "InsightsDrawer (report)");
    expect(drawerHtml).toContain("Sleep");
    expect(drawerHtml).toContain("11:30 PM");
    expect(drawerHtml).toContain("5:00 AM");

    // Scenario C: Aligned and Surplus comparisons
    mockDiaryState.value = buildDiaryContextMock({
      meals: [makeMeal("m_early", 19, 0, 520, 14)],
      sleepEntry: {
        entry_id: "slp_aligned",
        date: SELECTED_DATE,
        duration_hours: 7.75,
        bedtime_hhmm: "23:15",
        wake_time_hhmm: "07:00",
        quality: 5,
        source: "bed_wake",
        logged_at: "2026-12-18T07:05:00.000Z",
        last_edited_at: null,
      },
    });
    const alignedHtml = renderToStaticMarkup(React.createElement(SleepCard));
    assertNoRaw24hClocks(alignedHtml, "SleepCard (aligned)");
    expect(alignedHtml).toContain("Aligned");

    mockDiaryState.value = buildDiaryContextMock({
      meals: [makeMeal("m_early", 19, 0, 520, 14)],
      sleepEntry: {
        entry_id: "slp_surplus",
        date: SELECTED_DATE,
        duration_hours: 10.0,
        bedtime_hhmm: "21:00",
        wake_time_hhmm: "07:00",
        source: "bed_wake",
        logged_at: "2026-12-18T07:05:00.000Z",
        last_edited_at: null,
      },
    });
    const surplusHtml = renderToStaticMarkup(React.createElement(SleepCard));
    assertNoRaw24hClocks(surplusHtml, "SleepCard (surplus)");
    expect(surplusHtml).toContain("Surplus");
  });
});
