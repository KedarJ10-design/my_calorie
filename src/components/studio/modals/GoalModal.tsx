import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, BarChart2, Check, Clock, SlidersHorizontal, X } from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { animateGlassSheet, springTap } from "@/lib/client/apple-motion";
import { useDialogA11y } from "@/lib/client/use-dialog-a11y";
import { computeGoalRecommendation, GOAL_TYPE_PRESETS } from "@/lib/nutrition/goals";
import { computeSuggestedWaterGoalMl } from "@/lib/nutrition/profile-sync";
import type { DietPreference, GoalType, UserProfile } from "@/types/nutrition";

const GOAL_ORDER: GoalType[] = [
  "weight_loss",
  "fat_loss",
  "maintain",
  "weight_gain",
  "muscle_gain",
];

const DIET_OPTIONS: Array<{ value: DietPreference; label: string; desc: string }> = [
  { value: "balanced", label: "Balanced Indian", desc: "40C / 30P / 30F" },
  { value: "high_protein", label: "High-Protein", desc: "35C / 40P / 25F" },
  { value: "vegetarian", label: "Vegetarian", desc: "45C / 25P / 30F" },
  { value: "low_carb", label: "Low-Carb", desc: "20C / 35P / 45F" },
  { value: "keto", label: "Keto", desc: "5C / 25P / 70F" },
  { value: "vegan", label: "Vegan", desc: "50C / 25P / 25F" },
];

const HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => i);

function parseHHMMTo12h(hhmm: string): { hour12: number; minute: number; meridiem: "AM" | "PM" } {
  const [hRaw, mRaw] = hhmm.split(":").map(Number);
  const h24 = Number.isFinite(hRaw) ? Math.min(23, Math.max(0, hRaw)) : 7;
  const minute = Number.isFinite(mRaw) ? Math.min(59, Math.max(0, mRaw)) : 0;
  const meridiem: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { hour12, minute, meridiem };
}

function format12hToHHMM(hour12: number, minute: number, meridiem: "AM" | "PM"): string {
  const h24 = meridiem === "AM" ? (hour12 === 12 ? 0 : hour12) : hour12 === 12 ? 12 : hour12 + 12;
  return `${String(h24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

function AppleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-[30px] w-[50px] shrink-0 rounded-full border border-white/15 transition-colors ${
        checked ? "bg-[#30D158]" : "bg-white/15"
      }`}
    >
      <span
        className={`block h-[24px] w-[24px] rounded-full bg-white shadow transition-transform ${
          checked ? "translate-x-[22px]" : "translate-x-[2px]"
        }`}
      />
    </button>
  );
}

function parseBoundedNumber(
  raw: string,
  fallback: number,
  min: number,
  max: number,
  integer = false
): number {
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  const n = Number(trimmed);
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.min(max, Math.max(min, n));
  return integer ? Math.round(clamped) : Number(clamped.toFixed(1));
}

export function GoalModal() {
  const { goalModalOpen, setGoalModalOpen, diary, updateProfile, todayTotals, openCompanion } =
    useDiary();
  const profile = diary?.profile;
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);

  const [weightInput, setWeightInput] = useState(String(profile?.weight_kg ?? 74.2));
  const [targetWeightInput, setTargetWeightInput] = useState(String(profile?.target_weight_kg ?? 68.0));
  const [heightInput, setHeightInput] = useState(String(profile?.height_cm ?? 175));
  const [ageInput, setAgeInput] = useState(String(profile?.age ?? 30));
  const [waterGoalInput, setWaterGoalInput] = useState(String(profile?.water_goal_ml ?? 2750));
  const [sex, setSex] = useState<"male" | "female">(profile?.sex ?? "male");
  const [activity, setActivity] = useState<UserProfile["activity_level"]>(
    profile?.activity_level ?? "moderate"
  );
  const [goalType, setGoalType] = useState<GoalType>(profile?.goal_type ?? "fat_loss");
  const [pace, setPace] = useState(profile?.goal_pace_kg_per_week ?? -0.45);
  const [diet, setDiet] = useState<DietPreference>(profile?.diet_preference ?? "balanced");
  const [manualKcal, setManualKcal] = useState<string>("");
  const [includeExercise, setIncludeExercise] = useState(
    profile?.include_exercise_in_remaining ?? true
  );
  const [sharePartner, setSharePartner] = useState(profile?.share_with_partner ?? true);
  const [targetWakeTime, setTargetWakeTime] = useState(profile?.target_wake_time ?? "07:00");

  useEffect(() => {
    if (!goalModalOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current || !profile) return;
    wasOpenRef.current = true;
    setWeightInput(String(profile.weight_kg));
    setTargetWeightInput(String(profile.target_weight_kg));
    setHeightInput(String(profile.height_cm));
    setAgeInput(String(profile.age));
    setWaterGoalInput(String(profile.water_goal_ml ?? 2750));
    setSex(profile.sex);
    setActivity(profile.activity_level);
    setGoalType(profile.goal_type ?? "weight_loss");
    setPace(profile.goal_pace_kg_per_week);
    setDiet(profile.diet_preference);
    setIncludeExercise(profile.include_exercise_in_remaining);
    setSharePartner(profile.share_with_partner);
    setTargetWakeTime(profile.target_wake_time ?? "07:00");
    const formulaCalc = computeGoalRecommendation({
      weight_kg: profile.weight_kg,
      height_cm: profile.height_cm,
      age: profile.age,
      sex: profile.sex,
      activity_level: profile.activity_level,
      goal_type: profile.goal_type ?? "weight_loss",
      goal_pace_kg_per_week: profile.goal_pace_kg_per_week,
      diet_preference: profile.diet_preference,
      current_day_food_kcal: todayTotals.foodKcal,
    });
    if (
      typeof profile.daily_calorie_target === "number" &&
      profile.daily_calorie_target !== formulaCalc.recommended_calories
    ) {
      setManualKcal(String(profile.daily_calorie_target));
    } else {
      setManualKcal("");
    }
  }, [goalModalOpen, profile, todayTotals.foodKcal]);

  const weightKg = parseBoundedNumber(weightInput, profile?.weight_kg ?? 74.2, 25, 350);
  const targetWeightKg = parseBoundedNumber(targetWeightInput, profile?.target_weight_kg ?? 68.0, 25, 350);
  const heightCm = parseBoundedNumber(heightInput, profile?.height_cm ?? 175, 100, 250);
  const age = parseBoundedNumber(ageInput, profile?.age ?? 30, 13, 110, true);
  const waterGoalMl = parseBoundedNumber(waterGoalInput, profile?.water_goal_ml ?? 2750, 500, 8000, true);

  useDialogA11y(goalModalOpen, sheetRef, () => setGoalModalOpen(false));

  useEffect(() => {
    if (!goalModalOpen) return;
    const cleanupAnim = animateGlassSheet(backdropRef.current, sheetRef.current);

    return () => {
      cleanupAnim?.();
    };
  }, [goalModalOpen]);

  const calc = useMemo(
    () =>
      computeGoalRecommendation({
        weight_kg: weightKg,
        height_cm: heightCm,
        age,
        sex,
        activity_level: activity,
        goal_type: goalType,
        goal_pace_kg_per_week: pace,
        diet_preference: diet,
        manual_calorie_override: manualKcal ? Number(manualKcal) : undefined,
        current_day_food_kcal: todayTotals.foodKcal,
      }),
    [activity, age, diet, goalType, heightCm, manualKcal, pace, sex, todayTotals.foodKcal, weightKg]
  );

  const wakeParts = useMemo(() => parseHHMMTo12h(targetWakeTime), [targetWakeTime]);

  if (!goalModalOpen) return null;

  const selectGoalType = (nextGoal: GoalType, btn?: HTMLButtonElement) => {
    if (btn) springTap(btn);
    const preset = GOAL_TYPE_PRESETS[nextGoal];
    setGoalType(nextGoal);
    setPace(preset.defaultPaceKgPerWeek);
    setDiet(preset.defaultDiet);
    setManualKcal("");
  };

  const applyBmiSuggestion = (btn: HTMLButtonElement) => {
    springTap(btn);
    setGoalType(calc.bmi.recommendedGoal);
    setTargetWeightInput(String(calc.bmi.suggestedTargetKg));
    setWaterGoalInput(String(computeSuggestedWaterGoalMl(weightKg)));
    setPace(calc.bmi.recommendedPaceKgPerWeek);
    setDiet(calc.bmi.recommendedDiet);
    setManualKcal("");
  };

  const persistGoals = () => {
    updateProfile({
      weight_kg: weightKg,
      target_weight_kg: targetWeightKg,
      height_cm: heightCm,
      age,
      sex,
      activity_level: activity,
      goal_type: goalType,
      goal_pace_kg_per_week: pace,
      diet_preference: diet,
      daily_calorie_target: calc.recommended_calories,
      macro_targets_g: calc.macros,
      water_goal_ml: waterGoalMl,
      include_exercise_in_remaining: includeExercise,
      share_with_partner: sharePartner,
      target_wake_time: targetWakeTime,
    });
  };

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    persistGoals();
    setGoalModalOpen(false);
  };

  const handleSaveAndOpenAiCoach = (btn: HTMLButtonElement) => {
    springTap(btn);
    persistGoals();
    setGoalModalOpen(false);
    openCompanion("insights");
  };

  const bmiBarPct = Math.min(100, Math.max(0, ((calc.bmi.bmi - 14) / (36 - 14)) * 100));
  const bmiInkVar =
    calc.bmi.color === "#30D158"
      ? "var(--apple-green)"
      : calc.bmi.color === "#00D4FF"
        ? "var(--fitness-stand)"
        : calc.bmi.color === "#FF9F0A"
          ? "var(--apple-orange)"
          : calc.bmi.color === "#FA114F"
            ? "var(--fitness-move)"
            : "var(--apple-red)";

  return (
    <div
      ref={backdropRef}
      onClick={(e) => {
        if (e.target === e.currentTarget) setGoalModalOpen(false);
      }}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/65 p-3 backdrop-blur-md sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="goal-modal-title"
    >
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="ios-glass-sheet studio-scroll relative max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-[28px] p-5 sm:p-6"
      >
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/25 sm:hidden" />

        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full border border-[#FA114F]/30 bg-[#FA114F]/15 text-[#FA114F]">
              <SlidersHorizontal className="h-5 w-5" />
            </span>
            <div>
              <h2 id="goal-modal-title" className="text-[18px] font-bold text-white">
                BMI &amp; Daily Goals
              </h2>
              <p className="text-[12px] text-[#98989F]">
                BMI-guided targets · Mifflin-St Jeor &amp; Gemini AI
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setGoalModalOpen(false)}
            className="ios-glass-pill flex h-8 w-8 items-center justify-center rounded-full text-[#98989F] hover:text-white"
            aria-label="Close goal settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleApply} className="space-y-4">
          {/* Live BMI Assessment & Auto-Suggestion Card */}
          <div className="ios-glass-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <span className="font-rounded tabular-nums-strict text-[24px] font-bold text-white">
                  BMI {calc.bmi.bmi.toFixed(1)}
                </span>
                <span
                  className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                  style={{
                    backgroundColor: `color-mix(in srgb, ${bmiInkVar} 18%, transparent)`,
                    color: bmiInkVar,
                  }}
                >
                  {calc.bmi.label}
                </span>
              </div>
              <button
                type="button"
                onClick={(e) => applyBmiSuggestion(e.currentTarget)}
                className="ios-glass-pill rounded-full px-3 py-1 text-[11px] font-semibold text-[#0A84FF]"
              >
                Use BMI Suggestion
              </button>
            </div>

            {/* BMI Spectrum Indicator */}
            <div className="relative mt-3 h-2 w-full">
              <div className="h-full w-full overflow-hidden rounded-full bg-white/10">
                <div className="grid h-full w-full grid-cols-4 opacity-70">
                  <span className="bg-[#00D4FF]" />
                  <span className="bg-[#30D158]" />
                  <span className="bg-[#FF9F0A]" />
                  <span className="bg-[#FA114F]" />
                </div>
              </div>
              <span
                className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-black bg-white shadow"
                style={{ left: `${bmiBarPct}%` }}
              />
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#98989F]">
              <span>
                Healthy weight:{" "}
                <strong className="text-white">
                  {calc.bmi.healthyRangeKg.min}–{calc.bmi.healthyRangeKg.max} kg
                </strong>
              </span>
              <span>
                Suggested:{" "}
                <strong style={{ color: bmiInkVar }}>
                  {GOAL_TYPE_PRESETS[calc.bmi.recommendedGoal].label}
                </strong>
              </span>
            </div>
            <p className="mt-1.5 text-[12px] leading-snug text-[#D1D1D6]">{calc.bmi.guidance}</p>
          </div>

          {/* 5 Explicit Body Goal Options */}
          <div>
            <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.05em] text-[#98989F]">
              Body Goal
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {GOAL_ORDER.map((id) => {
                const opt = GOAL_TYPE_PRESETS[id];
                const active = goalType === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={(e) => selectGoalType(id, e.currentTarget)}
                    className={`rounded-[14px] px-3 py-2.5 text-left transition ${
                      active
                        ? "border border-[#FA114F] bg-[#FA114F]/20"
                        : "ios-glass-surface hover:bg-white/10"
                    }`}
                  >
                    <p className="text-[13px] font-semibold text-white">{opt.label}</p>
                    <p className="mt-0.5 text-[10px] leading-snug text-[#98989F]">
                      {opt.defaultPaceKgPerWeek === 0
                        ? "0 kg/wk"
                        : `${opt.defaultPaceKgPerWeek > 0 ? "+" : ""}${opt.defaultPaceKgPerWeek} kg/wk`}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {[
              {
                label: "Weight (kg)",
                val: weightInput,
                set: setWeightInput,
                min: 25,
                max: 350,
                step: "0.1",
                onBlurNormalize: () => setWeightInput(String(weightKg)),
              },
              {
                label: "Target (kg)",
                val: targetWeightInput,
                set: setTargetWeightInput,
                min: 25,
                max: 350,
                step: "0.1",
                onBlurNormalize: () => setTargetWeightInput(String(targetWeightKg)),
              },
              {
                label: "Height (cm)",
                val: heightInput,
                set: setHeightInput,
                min: 100,
                max: 250,
                step: "1",
                onBlurNormalize: () => setHeightInput(String(heightCm)),
              },
              {
                label: "Age",
                val: ageInput,
                set: setAgeInput,
                min: 13,
                max: 110,
                step: "1",
                onBlurNormalize: () => setAgeInput(String(age)),
              },
            ].map((f) => (
              <label key={f.label} className="block text-[12px] font-medium text-[#98989F]">
                {f.label}
                <input
                  type="number"
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  value={f.val}
                  onChange={(e) => f.set(e.target.value)}
                  onBlur={f.onBlurNormalize}
                  className="ios-glass-input tabular-nums-strict mt-1.5 h-10 w-full rounded-[12px] px-3 text-[15px] font-semibold text-white focus:outline-none"
                />
              </label>
            ))}
          </div>

          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.65fr)] gap-2.5 sm:grid-cols-2">
            <label className="block text-[12px] font-medium text-[#98989F]">
              Sex
              <select
                value={sex}
                onChange={(e) => setSex(e.target.value as "male" | "female")}
                className="ios-glass-input mt-1.5 h-10 w-full rounded-[12px] bg-[#1C1C1E] px-3 text-[14px] font-medium text-white focus:outline-none"
              >
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </label>

            <label className="block text-[12px] font-medium text-[#98989F]">
              Activity Level
              <select
                value={activity}
                onChange={(e) => setActivity(e.target.value as UserProfile["activity_level"])}
                className="ios-glass-input mt-1.5 h-10 w-full rounded-[12px] bg-[#1C1C1E] px-2.5 text-[13px] font-medium text-white focus:outline-none sm:px-3 sm:text-[14px]"
              >
                <option value="sedentary">Sedentary</option>
                <option value="light">Light (1–3 d/wk)</option>
                <option value="moderate">Moderate (3–5 d/wk)</option>
                <option value="active">Active (6–7 d/wk)</option>
                <option value="very_active">Very Active</option>
              </select>
            </label>
          </div>

          {/* Weekly Pace Slider */}
          <div className="ios-glass-surface p-3.5">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium text-[#98989F]">Weekly Pace</span>
              <span className="font-semibold text-[#FA114F]">
                {pace < 0
                  ? `Lose ${Math.abs(pace)} kg/wk`
                  : pace > 0
                    ? `Gain ${pace} kg/wk`
                    : "Maintain"}
              </span>
            </div>
            <input
              type="range"
              min="-0.9"
              max="0.6"
              step="0.05"
              value={pace}
              onChange={(e) => {
                setPace(Number(e.target.value));
                setManualKcal("");
              }}
              className="mt-2.5 w-full accent-[#FA114F]"
            />
          </div>

          {/* Macro Split Presets */}
          <div>
            <p className="mb-2 text-[12px] font-semibold uppercase tracking-[0.05em] text-[#98989F]">
              Macro Split
            </p>
            <div className="grid grid-cols-3 gap-2">
              {DIET_OPTIONS.map((opt) => {
                const active = diet === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={(e) => {
                      springTap(e.currentTarget);
                      setDiet(opt.value);
                    }}
                    className={`rounded-[14px] px-2.5 py-2 text-left transition ${
                      active
                        ? "border border-[#0A84FF] bg-[#0A84FF]/20"
                        : "ios-glass-surface hover:bg-white/10"
                    }`}
                  >
                    <p className="text-[13px] font-semibold text-white">{opt.label}</p>
                    <p className="text-[11px] text-[#98989F]">{opt.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Calculated Target Preview */}
          <div className="ios-glass-surface tabular-nums-strict flex items-center justify-between p-4">
            <div>
              <p className="text-[12px] font-medium text-[#98989F]">
                BMR {calc.bmr} · TDEE {calc.tdee}
              </p>
              <p className="font-rounded mt-0.5 text-[24px] font-bold text-[#FA114F]">
                {calc.recommended_calories}{" "}
                <span className="text-[14px] font-semibold text-[#98989F]">cal / day</span>
              </p>
            </div>
            <div className="space-y-0.5 text-right text-[13px] font-semibold">
              <p className="text-[#92E82A]">Protein {calc.macros.protein}g</p>
              <p className="text-[#00D4FF]">Carbs {calc.macros.carbs}g</p>
              <p className="text-[#BF5AF2]">Fat {calc.macros.fat}g</p>
            </div>
          </div>

          {calc.validation.daily_target_validation.calorie_floor_warning && (
            <div className="flex items-start gap-2.5 rounded-[14px] border border-[#FF9F0A]/30 bg-[#FF9F0A]/15 p-3.5 text-[12px] text-[#FFD60A]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF9F0A]" />
              <span>{calc.validation.daily_target_validation.warning_message}</span>
            </div>
          )}

          {/* Clear Glass Settings Toggles */}
          <div className="ios-glass-surface divide-y divide-white/[0.09] overflow-hidden px-4">
            <div className="flex items-center justify-between gap-2 py-3">
              <span className="text-[14px] font-medium text-white">Manual Calorie Override</span>
              <input
                type="number"
                min={800}
                max={6000}
                placeholder={String(calc.recommended_calories)}
                value={manualKcal}
                onChange={(e) => setManualKcal(e.target.value)}
                className="ios-glass-input tabular-nums-strict h-8 w-24 rounded-[10px] px-2.5 text-right text-[14px] font-semibold text-white placeholder:text-[#6E6E73] focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between gap-2 py-3">
              <span className="text-[14px] font-medium text-white">Daily Water Goal (mL)</span>
              <input
                type="number"
                min={500}
                max={8000}
                step={50}
                value={waterGoalInput}
                onChange={(e) => setWaterGoalInput(e.target.value)}
                onBlur={() => setWaterGoalInput(String(waterGoalMl))}
                aria-label="Daily Water Goal in mL"
                className="ios-glass-input tabular-nums-strict h-8 w-24 rounded-[10px] px-2.5 text-right text-[14px] font-semibold text-white focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-[14px] font-medium text-white">
                Reduce Kcal by Workouts Done
              </span>
              <AppleSwitch
                checked={includeExercise}
                onChange={setIncludeExercise}
                label="Reduce daily calories by workout burn"
              />
            </div>
            <div className="flex items-center justify-between py-3">
              <span className="text-[14px] font-medium text-white">Share Rings in Sharing Tab</span>
              <AppleSwitch
                checked={sharePartner}
                onChange={setSharePartner}
                label="Share progress with partner"
              />
            </div>
            <div className="flex items-center justify-between gap-2 py-3">
              <span className="text-[14px] font-medium text-white">Target Wake Time</span>
              <div
                className="ios-glass-input inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12px] font-semibold text-white"
                role="group"
                aria-label="Target Wake Time (12-hour clock)"
              >
                <Clock className="mr-0.5 h-3.5 w-3.5 shrink-0 text-[#BF5AF2]" />
                <select
                  value={wakeParts.hour12}
                  onChange={(e) =>
                    setTargetWakeTime(
                      format12hToHHMM(Number(e.target.value), wakeParts.minute, wakeParts.meridiem)
                    )
                  }
                  aria-label="Target wake hour"
                  className="tabular-nums-strict cursor-pointer bg-transparent text-[12px] font-semibold text-white focus:outline-none [color-scheme:dark]"
                >
                  {HOURS_12.map((h) => (
                    <option key={h} value={h} className="bg-[#1C1C1E] text-white">
                      {h}
                    </option>
                  ))}
                </select>
                <span className="text-[#98989F]">:</span>
                <select
                  value={wakeParts.minute}
                  onChange={(e) =>
                    setTargetWakeTime(
                      format12hToHHMM(wakeParts.hour12, Number(e.target.value), wakeParts.meridiem)
                    )
                  }
                  aria-label="Target wake minute"
                  className="tabular-nums-strict cursor-pointer bg-transparent text-[12px] font-semibold text-white focus:outline-none [color-scheme:dark]"
                >
                  {MINUTES_60.map((m) => (
                    <option key={m} value={m} className="bg-[#1C1C1E] text-white">
                      {String(m).padStart(2, "0")}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={(e) => {
                    springTap(e.currentTarget);
                    const nextMeridiem = wakeParts.meridiem === "AM" ? "PM" : "AM";
                    setTargetWakeTime(
                      format12hToHHMM(wakeParts.hour12, wakeParts.minute, nextMeridiem)
                    );
                  }}
                  aria-label="Toggle Target Wake AM or PM"
                  className="ml-0.5 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-bold tracking-wide text-white transition hover:bg-white/25"
                >
                  {wakeParts.meridiem}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="submit"
              className="ios-glass-prominent flex h-12 items-center justify-center gap-2 rounded-[16px] text-[15px] font-semibold text-white"
            >
              <Check className="h-4 w-4" /> Save Goals
            </button>
            <button
              type="button"
              onClick={(e) => handleSaveAndOpenAiCoach(e.currentTarget)}
              className="ios-glass-pill flex h-12 items-center justify-center gap-2 rounded-[16px] text-[14px] font-semibold text-white"
            >
              <BarChart2 className="h-4 w-4 text-[#0A84FF]" /> Save &amp; AI Plan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
