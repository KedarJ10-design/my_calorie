import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Droplets, Flame, Ruler, Scale, Sparkles } from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { animateGlassSheet, springTap } from "@/lib/client/apple-motion";
import { useDialogA11y } from "@/lib/client/use-dialog-a11y";
import {
  calculateBmi,
  computeGoalRecommendation,
  GOAL_TYPE_PRESETS,
  kgToLbs,
  lbsToKg,
} from "@/lib/nutrition/goals";
import { computeSuggestedWaterGoalMl } from "@/lib/nutrition/profile-sync";
import type { GoalType, UserProfile } from "@/types/nutrition";

const GOAL_ORDER: GoalType[] = [
  "weight_loss",
  "fat_loss",
  "maintain",
  "weight_gain",
  "muscle_gain",
];

function formatCmToFeetInches(cm: number): string {
  const totalInches = cm / 2.54;
  const feet = Math.floor(totalInches / 12);
  const inches = Math.round(totalInches - feet * 12);
  if (inches === 12) return `${feet + 1}' 0"`;
  return `${feet}' ${inches}"`;
}

export function OnboardingModal() {
  const { currentUser, needsOnboarding = false, completeOnboarding } = useDiary();
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const weightInputRef = useRef<HTMLInputElement | null>(null);

  const [weightUnit, setWeightUnit] = useState<"kg" | "lbs">("kg");
  const [weightInput, setWeightInput] = useState("");
  const [heightInput, setHeightInput] = useState("");
  const [ageInput, setAgeInput] = useState("25");
  const [sex, setSex] = useState<"male" | "female">("male");
  const [activity, setActivity] = useState<UserProfile["activity_level"]>("moderate");
  const [goalOverride, setGoalOverride] = useState<GoalType | null>(null);
  const [error, setError] = useState<string | null>(null);

  useDialogA11y(needsOnboarding, sheetRef, () => {}, { dismissOnEscape: false });

  useEffect(() => {
    if (!needsOnboarding) return;
    const cleanupAnim = animateGlassSheet(backdropRef.current, sheetRef.current);
    const focusTimer = window.setTimeout(() => {
      weightInputRef.current?.focus();
    }, 60);
    return () => {
      window.clearTimeout(focusTimer);
      cleanupAnim?.();
    };
  }, [needsOnboarding]);

  const parsedWeightKg = useMemo(() => {
    const trimmed = weightInput.trim();
    if (!trimmed) return null;
    const raw = Number(trimmed);
    if (!Number.isFinite(raw) || raw <= 0) return null;
    const kg = weightUnit === "lbs" ? lbsToKg(raw) : Number(raw.toFixed(1));
    if (kg < 25 || kg > 350) return null;
    return kg;
  }, [weightInput, weightUnit]);

  const parsedHeightCm = useMemo(() => {
    const trimmed = heightInput.trim();
    if (!trimmed) return null;
    const raw = Number(trimmed);
    if (!Number.isFinite(raw) || raw < 100 || raw > 250) return null;
    return Number(raw.toFixed(1));
  }, [heightInput]);

  const parsedAge = useMemo(() => {
    const raw = Number(ageInput.trim());
    if (!Number.isFinite(raw)) return 25;
    return Math.round(Math.min(110, Math.max(13, raw)));
  }, [ageInput]);

  const preview = useMemo(() => {
    if (parsedWeightKg === null || parsedHeightCm === null) return null;
    const bmi = calculateBmi(parsedWeightKg, parsedHeightCm);
    const activeGoal: GoalType = goalOverride ?? bmi.recommendedGoal;
    const preset = GOAL_TYPE_PRESETS[activeGoal];
    const pace =
      activeGoal === bmi.recommendedGoal
        ? bmi.recommendedPaceKgPerWeek
        : preset.defaultPaceKgPerWeek;
    const diet =
      activeGoal === bmi.recommendedGoal ? bmi.recommendedDiet : preset.defaultDiet;

    let targetWeightKg = parsedWeightKg;
    if (activeGoal === "maintain") {
      targetWeightKg = parsedWeightKg;
    } else if (activeGoal === "weight_loss" || activeGoal === "fat_loss") {
      targetWeightKg =
        parsedWeightKg > bmi.healthyRangeKg.max
          ? bmi.healthyRangeKg.max
          : Number(Math.max(25, parsedWeightKg - 4).toFixed(1));
    } else {
      targetWeightKg =
        parsedWeightKg < bmi.healthyRangeKg.min
          ? bmi.healthyRangeKg.min
          : Number(Math.min(350, parsedWeightKg + 4).toFixed(1));
    }

    const rec = computeGoalRecommendation({
      weight_kg: parsedWeightKg,
      height_cm: parsedHeightCm,
      age: parsedAge,
      sex,
      activity_level: activity,
      goal_type: activeGoal,
      goal_pace_kg_per_week: pace,
      diet_preference: diet,
    });

    return {
      bmi,
      activeGoal,
      targetWeightKg,
      dailyCalories: rec.recommended_calories,
      macros: rec.macros,
      waterGoalMl: computeSuggestedWaterGoalMl(parsedWeightKg),
    };
  }, [parsedWeightKg, parsedHeightCm, parsedAge, sex, activity, goalOverride]);

  if (!needsOnboarding) return null;

  const handleUnitSwitch = (nextUnit: "kg" | "lbs") => {
    if (nextUnit === weightUnit) return;
    const raw = Number(weightInput.trim());
    if (Number.isFinite(raw) && raw > 0) {
      setWeightInput(String(nextUnit === "lbs" ? kgToLbs(raw) : lbsToKg(raw)));
    }
    setWeightUnit(nextUnit);
    setError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (parsedWeightKg === null) {
      setError(
        weightUnit === "lbs"
          ? "Enter a valid weight between 55 and 772 lbs."
          : "Enter a valid weight between 25 and 350 kg."
      );
      weightInputRef.current?.focus();
      return;
    }
    if (parsedHeightCm === null) {
      setError("Enter a valid height between 100 and 250 cm.");
      return;
    }
    setError(null);
    completeOnboarding?.({
      weight_kg: parsedWeightKg,
      height_cm: parsedHeightCm,
      age: parsedAge,
      sex,
      activity_level: activity,
      goal_type: goalOverride ?? undefined,
      weight_unit: weightUnit,
      clearSampleLogs: true,
    });
  };

  const fmtWeight = (kg: number) =>
    weightUnit === "lbs" ? `${kgToLbs(kg)} lbs` : `${kg} kg`;

  return (
    <div
      ref={backdropRef}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 backdrop-blur-md sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-modal-title"
    >
      <div
        ref={sheetRef}
        tabIndex={-1}
        className="ios-glass-sheet studio-scroll relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-[28px] p-5 sm:p-6"
      >
        <div className="mb-5 flex items-start gap-3">
          <span
            className="text-on-accent flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[15px] font-bold text-white ring-1 ring-white/25"
            style={{
              backgroundColor: currentUser?.id === "user_2" ? "#0A84FF" : "#FA114F",
            }}
          >
            {currentUser?.avatar ?? "V"}
          </span>
          <div className="min-w-0">
            <h2
              id="onboarding-modal-title"
              className="text-[20px] font-bold leading-tight tracking-[-0.02em] text-white"
            >
              Welcome, {currentUser?.name ?? "there"}
            </h2>
            <p className="mt-1 text-[13px] leading-snug text-[#A8A8B3]">
              Enter your weight and height so My Calorie can calculate your BMI, daily calories,
              macros, and water target.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Primary Required Inputs: Weight & Height */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="onboard-weight"
                  className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.05em] text-[#A8A8B3]"
                >
                  <Scale className="h-3.5 w-3.5 text-[#FA114F]" />
                  Weight
                </label>
                <div className="flex rounded-full border border-white/15 bg-white/[0.06] p-0.5 text-[11px] font-semibold">
                  {(["kg", "lbs"] as const).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => handleUnitSwitch(u)}
                      className={`rounded-full px-2 py-0.5 transition ${
                        weightUnit === u
                          ? "bg-[#0A84FF] text-white text-on-accent"
                          : "text-[#A8A8B3] hover:text-white"
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
              <input
                ref={weightInputRef}
                id="onboard-weight"
                type="number"
                inputMode="decimal"
                step="0.1"
                min={weightUnit === "lbs" ? 55 : 25}
                max={weightUnit === "lbs" ? 772 : 350}
                value={weightInput}
                onChange={(e) => {
                  setWeightInput(e.target.value);
                  setError(null);
                }}
                placeholder={weightUnit === "lbs" ? "e.g., 158" : "e.g., 72"}
                required
                className="ios-glass-input h-12 w-full rounded-[14px] px-3.5 text-[17px] font-semibold tabular-nums text-white placeholder:text-[14px] placeholder:font-normal placeholder:text-[#8E8E98] focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="onboard-height"
                  className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.05em] text-[#A8A8B3]"
                >
                  <Ruler className="h-3.5 w-3.5 text-[#0A84FF]" />
                  Height (cm)
                </label>
                {parsedHeightCm !== null && (
                  <span className="text-[11px] font-semibold text-[#0A84FF]">
                    ≈ {formatCmToFeetInches(parsedHeightCm)}
                  </span>
                )}
              </div>
              <input
                id="onboard-height"
                type="number"
                inputMode="decimal"
                step="0.5"
                min={100}
                max={250}
                value={heightInput}
                onChange={(e) => {
                  setHeightInput(e.target.value);
                  setError(null);
                }}
                placeholder="e.g., 175"
                required
                className="ios-glass-input h-12 w-full rounded-[14px] px-3.5 text-[17px] font-semibold tabular-nums text-white placeholder:text-[14px] placeholder:font-normal placeholder:text-[#8E8E98] focus:outline-none"
              />
            </div>
          </div>

          {/* Optional Quick Refinement (Pre-filled defaults) */}
          <div className="ios-glass-surface space-y-3 p-3.5">
            <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.45fr)] gap-2">
              <div>
                <label
                  htmlFor="onboard-age"
                  className="mb-1 block text-[11px] font-semibold text-[#A8A8B3]"
                >
                  Age
                </label>
                <input
                  id="onboard-age"
                  type="number"
                  inputMode="numeric"
                  min={13}
                  max={110}
                  value={ageInput}
                  onChange={(e) => setAgeInput(e.target.value)}
                  className="ios-glass-input h-10 w-full rounded-[12px] px-2.5 text-[14px] font-semibold tabular-nums text-white focus:outline-none"
                />
              </div>

              <div>
                <span className="mb-1 block text-[11px] font-semibold text-[#A8A8B3]">Sex</span>
                <div className="grid h-10 grid-cols-2 rounded-[12px] border border-white/15 bg-white/[0.05] p-0.5 text-[12px] font-semibold">
                  {(["male", "female"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSex(s)}
                      className={`rounded-[9px] capitalize transition ${
                        sex === s
                          ? "bg-[#0A84FF] text-white text-on-accent"
                          : "text-[#A8A8B3] hover:text-white"
                      }`}
                    >
                      {s === "male" ? "Male" : "Female"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="onboard-activity"
                  className="mb-1 block text-[11px] font-semibold text-[#A8A8B3]"
                >
                  Activity
                </label>
                <select
                  id="onboard-activity"
                  value={activity}
                  onChange={(e) => setActivity(e.target.value as UserProfile["activity_level"])}
                  className="ios-glass-input h-10 w-full rounded-[12px] px-2 text-[13px] font-medium text-white focus:outline-none"
                >
                  <option value="sedentary">Sedentary</option>
                  <option value="light">Light (1–3 d)</option>
                  <option value="moderate">Moderate (3–5 d)</option>
                  <option value="active">Active (6–7 d)</option>
                  <option value="very_active">Very Active</option>
                </select>
              </div>
            </div>

            {preview && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#A8A8B3]">
                    Goal
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#30D158]">
                    <Sparkles className="h-3 w-3" />
                    Auto: {GOAL_TYPE_PRESETS[preview.bmi.recommendedGoal].shortLabel}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {GOAL_ORDER.map((id) => {
                    const active = preview.activeGoal === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setGoalOverride(id)}
                        className={`rounded-full px-3 py-1 text-[12px] font-semibold transition ${
                          active
                            ? "bg-[#FA114F] text-white text-on-accent"
                            : "ios-glass-pill text-[#A8A8B3] hover:text-white"
                        }`}
                      >
                        {GOAL_TYPE_PRESETS[id].shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Live Calculated Plan Preview */}
          {preview ? (
            <div className="ios-glass-surface space-y-3 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span className="text-[22px] font-bold tabular-nums text-white">
                    BMI {preview.bmi.bmi}
                  </span>
                  <span
                    className="text-on-accent rounded-full px-2.5 py-0.5 text-[11px] font-bold text-white"
                    style={{ backgroundColor: preview.bmi.color }}
                  >
                    {preview.bmi.label}
                  </span>
                </div>
                <span className="text-[12px] font-medium text-[#A8A8B3]">
                  Healthy {fmtWeight(preview.bmi.healthyRangeKg.min)}–
                  {fmtWeight(preview.bmi.healthyRangeKg.max)}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-[12px] border border-white/10 bg-white/[0.04] px-2 py-2.5">
                  <p className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold text-[#A8A8B3]">
                    <Flame className="h-3 w-3 text-[#FA114F]" /> Daily
                  </p>
                  <p className="mt-0.5 text-[16px] font-bold tabular-nums text-white">
                    {preview.dailyCalories}
                  </p>
                  <p className="text-[10px] text-[#A8A8B3]">kcal</p>
                </div>
                <div className="rounded-[12px] border border-white/10 bg-white/[0.04] px-2 py-2.5">
                  <p className="text-[11px] font-semibold text-[#A8A8B3]">Target</p>
                  <p className="mt-0.5 text-[16px] font-bold tabular-nums text-white">
                    {weightUnit === "lbs"
                      ? kgToLbs(preview.targetWeightKg)
                      : preview.targetWeightKg}
                  </p>
                  <p className="text-[10px] text-[#A8A8B3]">{weightUnit}</p>
                </div>
                <div className="rounded-[12px] border border-white/10 bg-white/[0.04] px-2 py-2.5">
                  <p className="inline-flex items-center justify-center gap-1 text-[11px] font-semibold text-[#A8A8B3]">
                    <Droplets className="h-3 w-3 text-[#00D4FF]" /> Water
                  </p>
                  <p className="mt-0.5 text-[16px] font-bold tabular-nums text-white">
                    {(preview.waterGoalMl / 1000).toFixed(2)}
                  </p>
                  <p className="text-[10px] text-[#A8A8B3]">L/day</p>
                </div>
              </div>

              <div className="flex items-center justify-between text-[12px] font-semibold">
                <span className="text-[#92E82A]">Protein {preview.macros.protein}g</span>
                <span className="text-[#00D4FF]">Carbs {preview.macros.carbs}g</span>
                <span className="text-[#BF5AF2]">Fat {preview.macros.fat}g</span>
              </div>
            </div>
          ) : (
            <div className="ios-glass-surface px-4 py-3 text-center text-[13px] text-[#A8A8B3]">
              Enter both your weight and height above to preview your personalized plan.
            </div>
          )}

          {error && (
            <p
              role="alert"
              aria-live="polite"
              className="rounded-[14px] border border-[#FF453A]/30 bg-[#FF453A]/15 px-3.5 py-2.5 text-[13px] font-medium text-[#FF6961]"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!preview}
            onClick={(e) => springTap(e.currentTarget)}
            className="ios-glass-prominent flex h-12 w-full items-center justify-center gap-2 rounded-[16px] text-[15px] font-semibold text-white disabled:opacity-45"
          >
            Save &amp; Start Tracking
            <ArrowRight className="h-4 w-4" />
          </button>

          <p className="text-center text-[11px] text-[#A8A8B3]">
            You can adjust goals, pace, and diet anytime in Goals.
          </p>
        </form>
      </div>
    </div>
  );
}
