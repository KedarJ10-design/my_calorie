import React, { useEffect, useMemo, useRef, useState } from "react";
import { animate, spring, stagger } from "animejs";
import { Award, Check, Copy, Download, Plus, RotateCcw, Share2, Trash2, X } from "lucide-react";
import { useDiary, type CompanionTab } from "@/context/DiaryContext";
import { animateGlassThumb, prefersReducedMotion, springTap } from "@/lib/client/apple-motion";
import { buildDiaryCsv, buildDiaryJson, triggerBrowserDownload } from "@/lib/client/export-diary";
import { useDialogA11y } from "@/lib/client/use-dialog-a11y";
import { formatHHMMTo12h } from "@/lib/nutrition/digestion";
import { computeRecommendedSleepDuration } from "@/lib/nutrition/sleep";
import type { NutritionInsightsResponse } from "@/types/nutrition";

const DRAWER_TABS: Array<{ id: CompanionTab; label: string }> = [
  { id: "insights", label: "Insights" },
  { id: "micronutrients", label: "Micros" },
  { id: "report", label: "Report" },
  { id: "reminders", label: "Alerts" },
];

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
    dt.getDate()
  ).padStart(2, "0")}`;
}

const REMINDER_HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const REMINDER_MINUTES = [0, 15, 30, 45];

function parseHHMM12(hhmm: string): { hour12: number; minute: number; meridiem: "AM" | "PM" } {
  const [hRaw, mRaw] = hhmm.split(":").map(Number);
  const h24 = Number.isFinite(hRaw) ? Math.min(23, Math.max(0, hRaw)) : 9;
  const m = Number.isFinite(mRaw) ? Math.min(59, Math.max(0, mRaw)) : 0;
  const meridiem: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { hour12, minute: m, meridiem };
}

function toHHMM24(hour12: number, minute: number, meridiem: "AM" | "PM"): string {
  const h24 = meridiem === "AM" ? (hour12 === 12 ? 0 : hour12) : hour12 === 12 ? 12 : hour12 + 12;
  return `${String(h24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function InsightsDrawer() {
  const {
    companionOpen,
    companionTab,
    openCompanion,
    closeCompanion,
    diary,
    currentUser,
    selectedDate,
    todayTotals,
    allMealsLast7Days,
    toggleReminder,
    updateReminderTime,
    addReminder,
    deleteReminder,
    resetDemoData,
    clearAllSessionData,
    replayOnlyMode,
    referralCode,
    currentStreakDays = 0,
  } = useDiary();

  const [insights, setInsights] = useState<NutritionInsightsResponse | null>(null);
  const [loadingInsights, setLoadingInsights] = useState(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);
  const [insightsRetrySeq, setInsightsRetrySeq] = useState(0);
  const [copied, setCopied] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [newRemLabel, setNewRemLabel] = useState("");
  const [newRemTime, setNewRemTime] = useState("16:30");

  const backdropRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const tabThumbRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

  const activeTab: CompanionTab = DRAWER_TABS.some((t) => t.id === companionTab)
    ? companionTab
    : "insights";

  const isVisible = companionOpen && Boolean(diary);

  useDialogA11y(isVisible, panelRef, closeCompanion);

  useEffect(() => {
    if (!isVisible) return;

    const anims: Array<{ pause: () => void }> = [];
    if (!prefersReducedMotion()) {
      if (backdropRef.current) {
        anims.push(animate(backdropRef.current, { opacity: [0, 1], duration: 200, ease: "outQuad" }));
      }
      if (panelRef.current) {
        anims.push(
          animate(panelRef.current, {
            translateX: ["100%", "0%"],
            ease: spring({ stiffness: 250, damping: 28 }),
          })
        );
      }
    }

    return () => {
      anims.forEach((a) => a.pause());
    };
  }, [isVisible]);

  // Anime.js sliding Liquid Glass segmented thumb
  useEffect(() => {
    if (!isVisible) return;
    const idx = DRAWER_TABS.findIndex((t) => t.id === activeTab);
    return animateGlassThumb(tabThumbRef.current, Math.max(0, idx), DRAWER_TABS.length);
  }, [activeTab, isVisible]);

  // Staggered reveal on tab body switch
  useEffect(() => {
    if (!isVisible || !bodyRef.current || prefersReducedMotion()) return;
    const cards = bodyRef.current.querySelectorAll<HTMLElement>("[data-drawer-item]");
    if (!cards.length) return;
    const anim = animate(cards, {
      opacity: [0, 1],
      translateY: [10, 0],
      delay: stagger(45),
      ease: spring({ stiffness: 260, damping: 24 }),
    });
    return () => {
      anim.pause();
    };
  }, [activeTab, isVisible, loadingInsights]);

  const sleepEntriesLast7Days = useMemo(() => {
    if (!diary?.sleep_by_date) return [];
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 7);
    const cutoffIso = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(
      cutoff.getDate()
    ).padStart(2, "0")}`;
    return Object.entries(diary.sleep_by_date)
      .filter(([date]) => date >= cutoffIso)
      .map(([, entry]) => entry);
  }, [diary]);

  const exercisesLast7Days = useMemo(() => {
    if (!diary?.exercises_by_date) return [];
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - 7);
    const cutoffIso = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, "0")}-${String(
      cutoff.getDate()
    ).padStart(2, "0")}`;
    return Object.entries(diary.exercises_by_date)
      .filter(([date]) => date >= cutoffIso)
      .flatMap(([, list]) => list);
  }, [diary]);

  // Reset cached insights whenever signed-in user switches
  useEffect(() => {
    setInsights(null);
    setInsightsError(null);
  }, [currentUser?.id]);

  // Strip persisted photo thumbnails before sending meals to /api/v1/insights
  const sanitizedMealsForInsights = useMemo(
    () =>
      allMealsLast7Days.map((m) =>
        m.image_thumbnail_ref ? { ...m, image_thumbnail_ref: null } : m
      ),
    [allMealsLast7Days]
  );

  // Narrow digest prevents re-fetching AI insights on unrelated water/reminder edits
  const insightsDigest = useMemo(() => {
    if (!diary) return "";
    const mealSig = sanitizedMealsForInsights
      .map((m) => `${m.entry_id}:${m.meal_totals.calories_kcal}:${m.meal_totals.protein_g}`)
      .join(",");
    const exSig = exercisesLast7Days
      .map((e) => `${e.entry_id}:${e.duration_minutes}:${e.calories_burned_kcal}`)
      .join(",");
    const slSig = sleepEntriesLast7Days
      .map((s) => `${s.entry_id}:${s.duration_hours}`)
      .join(",");
    const p = diary.profile;
    const pSig = `${p.weight_kg}|${p.target_weight_kg}|${p.height_cm}|${p.age}|${p.sex}|${p.goal_type}|${p.diet_preference}|${p.daily_calorie_target}|${p.macro_targets_g.protein}|${p.macro_targets_g.carbs}|${p.macro_targets_g.fat}|${p.water_goal_ml}|${p.target_wake_time ?? ""}|${p.activity_level}|${p.goal_pace_kg_per_week}`;
    return `${currentUser?.id ?? "guest"}|${replayOnlyMode}|${pSig}|${mealSig}|${exSig}|${slSig}|${insightsRetrySeq}`;
  }, [
    currentUser?.id,
    diary,
    exercisesLast7Days,
    insightsRetrySeq,
    replayOnlyMode,
    sanitizedMealsForInsights,
    sleepEntriesLast7Days,
  ]);

  const insightsPayloadRef = useRef({
    meals: sanitizedMealsForInsights,
    exercises: exercisesLast7Days,
    sleep_entries: sleepEntriesLast7Days,
    user_profile: diary?.profile,
    water_avg_ml: todayTotals.waterMl,
    force_replay: replayOnlyMode,
  });
  insightsPayloadRef.current = {
    meals: sanitizedMealsForInsights,
    exercises: exercisesLast7Days,
    sleep_entries: sleepEntriesLast7Days,
    user_profile: diary?.profile,
    water_avg_ml: todayTotals.waterMl,
    force_replay: replayOnlyMode,
  };

  useEffect(() => {
    if (!companionOpen || activeTab !== "insights" || !insightsDigest) return;
    const payload = insightsPayloadRef.current;
    if (!payload.user_profile) return;
    let active = true;
    setLoadingInsights(true);
    setInsightsError(null);
    fetch("/api/v1/insights", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })
      .then(async (r) => {
        if (!r.ok) {
          const errBody = await r.json().catch(() => null);
          throw new Error(
            (errBody && typeof errBody.error === "string" && errBody.error) ||
              `Could not load insights (${r.status}).`
          );
        }
        return r.json();
      })
      .then((d) => {
        if (active && d) setInsights(d as NutritionInsightsResponse);
      })
      .catch((err: unknown) => {
        if (active) {
          setInsightsError(
            err instanceof Error ? err.message : "Could not load insights right now."
          );
        }
      })
      .finally(() => {
        if (active) setLoadingInsights(false);
      });
    return () => {
      active = false;
    };
  }, [activeTab, companionOpen, insightsDigest]);

  if (!companionOpen || !diary) return null;

  const todayMeals = diary.meals_by_date[selectedDate] ?? [];
  const todayExercises = diary.exercises_by_date[selectedDate] ?? [];
  const todaySleep = diary.sleep_by_date?.[selectedDate] ?? null;
  const previousNightHours = diary.sleep_by_date?.[shiftIsoDate(selectedDate, -1)]?.duration_hours;
  const recommendedSleep = computeRecommendedSleepDuration({
    profile: diary.profile,
    exercises: todayExercises,
    previousNightHours,
  });
  const uniqueVitamins = Array.from(
    new Set(todayMeals.flatMap((m) => m.items.flatMap((i) => i.micronutrients.vitamins_summary)))
  );
  const waterGoal = diary.profile.water_goal_ml || 2500;

  const copyShareableReport = async () => {
    const sleepSummary = todaySleep
      ? `${todaySleep.duration_hours}h / Target ${recommendedSleep.recommendedHours}h${
          todaySleep.bedtime_hhmm && todaySleep.wake_time_hhmm
            ? ` (${formatHHMMTo12h(todaySleep.bedtime_hhmm)}–${formatHHMMTo12h(todaySleep.wake_time_hhmm)})`
            : ""
        }`
      : `Not logged (Target ${recommendedSleep.recommendedHours}h)`;

    const summary = [
      `My Calorie Summary (${selectedDate})`,
      `Net Move: ${todayTotals.netKcal} / ${diary.profile.daily_calorie_target} cal (Food ${todayTotals.foodKcal} − Workouts ${todayTotals.exerciseKcal} cal)`,
      `Macros: Protein ${todayTotals.proteinG}g | Carbs ${todayTotals.carbsG}g | Fat ${todayTotals.fatG}g | Fiber ${todayTotals.fiberG}g`,
      `Water: ${todayTotals.waterMl} / ${waterGoal} mL`,
      `Sleep: ${sleepSummary}`,
      `Meals: ${todayMeals.map((m) => `${m.inferred_meal_slot}: ${m.source_prompt} (${m.meal_totals.calories_kcal} cal)`).join("; ")}`,
    ].join("\n");
    try {
      await navigator.clipboard?.writeText(summary);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div
      ref={backdropRef}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeCompanion();
      }}
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Nutrition Details and Insights"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className="ios-glass-sheet flex h-full w-full max-w-md flex-col border-l border-white/[0.15]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pb-3 pt-5">
          <div>
            <h2 className="text-[20px] font-bold tracking-[-0.02em] text-white">
              Nutrition Details
            </h2>
            <p className="text-[12px] text-[#98989F]">7-day insights, micros &amp; daily summary</p>
          </div>
          <button
            type="button"
            onClick={closeCompanion}
            className="ios-glass-pill flex h-8 w-8 items-center justify-center rounded-full text-[#98989F] hover:text-white"
            aria-label="Close nutrition details"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Liquid Glass Segmented Tab Control with Sliding Thumb */}
        <div className="px-5 pb-4">
          <div className="ios-glass-surface relative rounded-[12px] p-1">
            <div className="pointer-events-none absolute inset-1">
              <div
                ref={tabThumbRef}
                className="h-full w-1/4 rounded-[8px] border border-white/20 bg-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
              />
            </div>
            <div className="relative z-10 grid grid-cols-4">
              {DRAWER_TABS.map((t) => {
                const isSelected = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => openCompanion(t.id)}
                    className={`rounded-[8px] py-1.5 text-[12px] font-semibold transition ${
                      isSelected ? "text-white" : "text-[#98989F] hover:text-white"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Body */}
        <div ref={bodyRef} className="studio-scroll flex-1 overflow-y-auto px-5 pb-5">
          {activeTab === "insights" && (
            <div className="space-y-3">
              {loadingInsights ? (
                <div className="space-y-3" aria-live="polite">
                  <div className="apple-skeleton h-24 w-full rounded-[16px]" />
                  <div className="apple-skeleton h-24 w-full rounded-[16px]" />
                  <div className="apple-skeleton h-20 w-full rounded-[16px]" />
                </div>
              ) : insightsError ? (
                <div className="ios-glass-surface space-y-3 p-4 text-center">
                  <p className="text-[13px] font-medium text-[#FF6961]">{insightsError}</p>
                  <button
                    type="button"
                    onClick={() => setInsightsRetrySeq((n) => n + 1)}
                    className="ios-glass-pill rounded-full px-4 py-1.5 text-[12px] font-semibold text-[#0A84FF]"
                  >
                    Retry Insights
                  </button>
                </div>
              ) : insights ? (
                <>
                  <div data-drawer-item className="ios-glass-surface p-4">
                    <div className="flex items-center justify-between text-[12px] font-semibold">
                      <span className="text-[#98989F]">
                        {insights.entries_analyzed} meals analyzed (7d)
                      </span>
                      <span className="text-[#30D158]">
                        {insights.adherence_score}% adherence
                      </span>
                    </div>
                    <p className="mt-2 text-[14px] leading-relaxed text-white">
                      {insights.macro_balance_summary}
                    </p>
                  </div>
                  {insights.insights.map((ins, i) => (
                    <div key={i} data-drawer-item className="ios-glass-surface p-4">
                      <p className="text-[14px] font-semibold text-white">{ins.title}</p>
                      <p className="mt-1 text-[13px] text-[#98989F]">{ins.observation}</p>
                      <p className="mt-2.5 rounded-[12px] border border-white/[0.08] bg-white/[0.04] px-3 py-2 text-[13px] text-[#E5E5EA]">
                        {ins.suggestion}
                      </p>
                    </div>
                  ))}
                  <p className="text-[11px] leading-relaxed text-[#6E6E73]">{insights.disclaimer}</p>
                </>
              ) : null}
            </div>
          )}

          {activeTab === "micronutrients" && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  { label: "Fiber", value: `${todayTotals.fiberG} g`, sub: "Goal 28 g", tint: "var(--apple-green)" },
                  { label: "Net Carbs", value: `${todayTotals.netCarbsG} g`, sub: "Carbs − Fiber", tint: "var(--fitness-stand)" },
                  { label: "Sugar", value: `${todayTotals.sugarG} g`, sub: "Limit <36 g", tint: "var(--apple-purple)" },
                  { label: "Sodium", value: `${todayTotals.sodiumMg} mg`, sub: "Limit 2,300 mg", tint: "var(--apple-orange)" },
                ].map((c) => (
                  <div key={c.label} data-drawer-item className="ios-glass-surface tabular-nums-strict p-4">
                    <p className="text-[12px] font-semibold" style={{ color: c.tint }}>
                      {c.label}
                    </p>
                    <p className="font-rounded mt-1 text-[22px] font-bold text-white">{c.value}</p>
                    <p className="mt-0.5 text-[11px] text-[#98989F]">{c.sub}</p>
                  </div>
                ))}
              </div>

              <div data-drawer-item className="ios-glass-surface p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.05em] text-[#98989F]">
                  Vitamins &amp; Minerals Logged
                </p>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {uniqueVitamins.length > 0 ? (
                    uniqueVitamins.map((v) => (
                      <span
                        key={v}
                        className="ios-glass-pill rounded-full px-3 py-1 text-[12px] font-medium text-white"
                      >
                        {v}
                      </span>
                    ))
                  ) : (
                    <span className="text-[13px] text-[#98989F]">
                      Log a meal to view logged vitamins and minerals.
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === "report" && (
            <div className="space-y-4">
              <div
                data-drawer-item
                className="ios-glass-surface tabular-nums-strict divide-y divide-white/[0.09] overflow-hidden px-4 text-[14px]"
              >
                <div className="flex justify-between py-3">
                  <span className="text-[#98989F]">Date</span>
                  <span className="font-semibold text-white">{selectedDate}</span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-[#98989F]">Net Move</span>
                  <span className="font-semibold text-[#FA114F]">
                    {todayTotals.netKcal} / {diary.profile.daily_calorie_target} cal
                  </span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-[#98989F]">Food Intake</span>
                  <span className="font-semibold text-white">{todayTotals.foodKcal} cal</span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-[#98989F]">Workouts Burned</span>
                  <span className="font-semibold text-[#FF9F0A]">−{todayTotals.exerciseKcal} cal</span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-[#98989F]">P / C / F</span>
                  <span className="font-semibold text-white">
                    {todayTotals.proteinG}g / {todayTotals.carbsG}g / {todayTotals.fatG}g
                  </span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-[#98989F]">Weight</span>
                  <span className="font-semibold text-[#30D158]">
                    {diary.profile.weight_kg} → {diary.profile.target_weight_kg} kg
                  </span>
                </div>
                <div className="flex justify-between gap-2 py-3">
                  <span className="text-[#98989F]">Sleep</span>
                  <span
                    className={`text-right font-semibold ${
                      todaySleep ? "text-[#BF5AF2]" : "text-[#98989F]"
                    }`}
                  >
                    {todaySleep
                      ? `${todaySleep.duration_hours}h · Target ${recommendedSleep.recommendedHours}h${
                          todaySleep.bedtime_hhmm && todaySleep.wake_time_hhmm
                            ? ` (${formatHHMMTo12h(todaySleep.bedtime_hhmm)}–${formatHHMMTo12h(
                                todaySleep.wake_time_hhmm
                              )})`
                            : ""
                        }`
                      : `Not logged · Target ${recommendedSleep.recommendedHours}h`}
                  </span>
                </div>
              </div>

              <button
                data-drawer-item
                type="button"
                onClick={(e) => {
                  springTap(e.currentTarget);
                  void copyShareableReport();
                }}
                className="ios-glass-prominent flex h-11 w-full items-center justify-center gap-2 rounded-[14px] text-[15px] font-semibold text-white"
              >
                {copied ? (
                  <>
                    <Check className="h-4 w-4" /> Copied Summary
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" /> Copy Daily Summary
                  </>
                )}
              </button>

              {/* Power-User Data Export (CSV + Full JSON Backup) */}
              <div data-drawer-item className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    springTap(e.currentTarget);
                    triggerBrowserDownload(
                      `my-calorie-diary-${selectedDate}.csv`,
                      buildDiaryCsv(diary),
                      "text/csv;charset=utf-8"
                    );
                  }}
                  className="ios-glass-pill flex h-10 items-center justify-center gap-1.5 rounded-[12px] text-[13px] font-semibold text-white"
                >
                  <Download className="h-3.5 w-3.5 text-[#30D158]" /> Export CSV
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    springTap(e.currentTarget);
                    triggerBrowserDownload(
                      `my-calorie-backup-${selectedDate}.json`,
                      buildDiaryJson(diary),
                      "application/json;charset=utf-8"
                    );
                  }}
                  className="ios-glass-pill flex h-10 items-center justify-center gap-1.5 rounded-[12px] text-[13px] font-semibold text-white"
                >
                  <Download className="h-3.5 w-3.5 text-[#0A84FF]" /> Backup JSON
                </button>
              </div>

              {/* Power-User Milestones & Partner Invite Sharing */}
              <div data-drawer-item className="ios-glass-surface space-y-3 p-4">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-[0.05em] text-[#A8A8B3]">
                    <Award className="h-3.5 w-3.5 text-[#FF9F0A]" /> Milestones
                  </span>
                  {referralCode && (
                    <span className="rounded-full border border-[#0A84FF]/30 bg-[#0A84FF]/15 px-2 py-0.5 text-[10px] font-semibold text-[#0A84FF]">
                      Ref: {referralCode}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {currentStreakDays >= 3 && (
                    <span className="rounded-full border border-[#FF9F0A]/30 bg-[#FF9F0A]/15 px-2.5 py-1 text-[11px] font-semibold text-[#FF9F0A]">
                      {currentStreakDays}d Consistency Streak
                    </span>
                  )}
                  {todayTotals.proteinG >= diary.profile.macro_targets_g.protein * 0.9 && (
                    <span className="rounded-full border border-[#92E82A]/30 bg-[#92E82A]/15 px-2.5 py-1 text-[11px] font-semibold text-[#92E82A]">
                      Protein Target Hit
                    </span>
                  )}
                  {todayTotals.waterMl >= waterGoal && (
                    <span className="rounded-full border border-[#00D4FF]/30 bg-[#00D4FF]/15 px-2.5 py-1 text-[11px] font-semibold text-[#00D4FF]">
                      Hydration Closed
                    </span>
                  )}
                  {todayTotals.fiberG >= 25 && (
                    <span className="rounded-full border border-[#30D158]/30 bg-[#30D158]/15 px-2.5 py-1 text-[11px] font-semibold text-[#30D158]">
                      Fiber 25g+
                    </span>
                  )}
                  {currentStreakDays < 3 &&
                    todayTotals.proteinG < diary.profile.macro_targets_g.protein * 0.9 &&
                    todayTotals.waterMl < waterGoal &&
                    todayTotals.fiberG < 25 && (
                      <span className="text-[12px] text-[#A8A8B3]">
                        Log 3 consecutive days or close a macro/water ring to unlock badges.
                      </span>
                    )}
                </div>

                <button
                  type="button"
                  onClick={async (e) => {
                    springTap(e.currentTarget);
                    const code = (currentUser?.username || "FRIEND").toUpperCase();
                    const origin =
                      typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";
                    try {
                      await navigator.clipboard?.writeText(
                        `Track Indian & everyday meals with me on My Calorie: ${origin}/app?ref=${code}`
                      );
                      setCopiedInvite(true);
                      setTimeout(() => setCopiedInvite(false), 1800);
                    } catch {
                      setCopiedInvite(false);
                    }
                  }}
                  className="ios-glass-pill flex h-9 w-full items-center justify-center gap-1.5 rounded-[12px] text-[12px] font-semibold text-[#0A84FF]"
                >
                  {copiedInvite ? (
                    <>
                      <Check className="h-3.5 w-3.5" /> Invite Link Copied
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" /> Copy Partner Invite Link
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {activeTab === "reminders" && (
            <div className="space-y-3">
              <div
                data-drawer-item
                className="ios-glass-surface divide-y divide-white/[0.09] overflow-hidden px-4"
              >
                {diary.reminders.map((rem) => {
                  const parts = parseHHMM12(rem.time);
                  return (
                    <div key={rem.id} className="flex items-center justify-between gap-2 py-3.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px] font-semibold text-white">{rem.label}</p>
                        {updateReminderTime ? (
                          <div className="mt-1 inline-flex items-center gap-1 text-[12px] text-[#A8A8B3]">
                            <select
                              aria-label={`${rem.label} hour`}
                              value={parts.hour12}
                              onChange={(e) =>
                                updateReminderTime(
                                  rem.id,
                                  toHHMM24(Number(e.target.value), parts.minute, parts.meridiem)
                                )
                              }
                              className="tabular-nums-strict cursor-pointer rounded bg-white/[0.08] px-1.5 py-0.5 text-[11px] font-semibold text-white focus:outline-none [color-scheme:dark]"
                            >
                              {REMINDER_HOURS_12.map((h) => (
                                <option key={h} value={h} className="bg-[#1C1C1E] text-white">
                                  {h}
                                </option>
                              ))}
                            </select>
                            <span>:</span>
                            <select
                              aria-label={`${rem.label} minute`}
                              value={
                                REMINDER_MINUTES.includes(parts.minute) ? parts.minute : 0
                              }
                              onChange={(e) =>
                                updateReminderTime(
                                  rem.id,
                                  toHHMM24(parts.hour12, Number(e.target.value), parts.meridiem)
                                )
                              }
                              className="tabular-nums-strict cursor-pointer rounded bg-white/[0.08] px-1.5 py-0.5 text-[11px] font-semibold text-white focus:outline-none [color-scheme:dark]"
                            >
                              {REMINDER_MINUTES.map((m) => (
                                <option key={m} value={m} className="bg-[#1C1C1E] text-white">
                                  {String(m).padStart(2, "0")}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() =>
                                updateReminderTime(
                                  rem.id,
                                  toHHMM24(
                                    parts.hour12,
                                    parts.minute,
                                    parts.meridiem === "AM" ? "PM" : "AM"
                                  )
                                )
                              }
                              className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-bold text-white"
                            >
                              {parts.meridiem}
                            </button>
                          </div>
                        ) : (
                          <p className="text-[12px] text-[#A8A8B3]">{formatHHMMTo12h(rem.time)}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {deleteReminder && (
                          <button
                            type="button"
                            onClick={() => deleteReminder(rem.id)}
                            aria-label={`Delete ${rem.label}`}
                            className="flex h-7 w-7 items-center justify-center rounded-full text-[#A8A8B3] hover:bg-[#FF453A]/15 hover:text-[#FF453A]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={rem.enabled}
                          onClick={() => toggleReminder(rem.id)}
                          className={`relative h-[30px] w-[50px] shrink-0 rounded-full border border-white/15 transition-colors ${
                            rem.enabled ? "bg-[#30D158]" : "bg-white/15"
                          }`}
                          aria-label={`Toggle ${rem.label}`}
                        >
                          <span
                            className={`block h-[24px] w-[24px] rounded-full bg-white shadow transition-transform ${
                              rem.enabled ? "translate-x-[22px]" : "translate-x-[2px]"
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {addReminder && (
                <form
                  data-drawer-item
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newRemLabel.trim()) return;
                    addReminder(newRemLabel, newRemTime);
                    setNewRemLabel("");
                  }}
                  className="ios-glass-surface space-y-2.5 p-3.5"
                >
                  <p className="text-[12px] font-semibold uppercase tracking-[0.05em] text-[#A8A8B3]">
                    Add Custom Reminder
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newRemLabel}
                      onChange={(e) => setNewRemLabel(e.target.value)}
                      placeholder="e.g., Evening Chai & Hydration"
                      className="ios-glass-input h-9 min-w-0 flex-1 rounded-[10px] px-3 text-[13px] text-white placeholder:text-[#8E8E98] focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!newRemLabel.trim()}
                      className="ios-glass-prominent inline-flex h-9 items-center gap-1 rounded-[10px] px-3 text-[12px] font-semibold text-white disabled:opacity-40"
                    >
                      <Plus className="h-3.5 w-3.5" /> Add
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 text-[12px] text-[#A8A8B3]">
                    <span>At:</span>
                    {(() => {
                      const p = parseHHMM12(newRemTime);
                      return (
                        <>
                          <select
                            aria-label="New reminder hour"
                            value={p.hour12}
                            onChange={(e) =>
                              setNewRemTime(toHHMM24(Number(e.target.value), p.minute, p.meridiem))
                            }
                            className="tabular-nums-strict cursor-pointer rounded bg-white/[0.08] px-1.5 py-0.5 text-[12px] font-semibold text-white focus:outline-none [color-scheme:dark]"
                          >
                            {REMINDER_HOURS_12.map((h) => (
                              <option key={h} value={h} className="bg-[#1C1C1E] text-white">
                                {h}
                              </option>
                            ))}
                          </select>
                          <span>:</span>
                          <select
                            aria-label="New reminder minute"
                            value={p.minute}
                            onChange={(e) =>
                              setNewRemTime(toHHMM24(p.hour12, Number(e.target.value), p.meridiem))
                            }
                            className="tabular-nums-strict cursor-pointer rounded bg-white/[0.08] px-1.5 py-0.5 text-[12px] font-semibold text-white focus:outline-none [color-scheme:dark]"
                          >
                            {REMINDER_MINUTES.map((m) => (
                              <option key={m} value={m} className="bg-[#1C1C1E] text-white">
                                {String(m).padStart(2, "0")}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              setNewRemTime(
                                toHHMM24(p.hour12, p.minute, p.meridiem === "AM" ? "PM" : "AM")
                              )
                            }
                            className="rounded bg-white/15 px-2 py-0.5 text-[11px] font-bold text-white"
                          >
                            {p.meridiem}
                          </button>
                        </>
                      );
                    })()}
                  </div>
                </form>
              )}
            </div>
          )}
        </div>

        {/* Footer Controls */}
        <div className="flex items-center justify-between gap-2 border-t border-white/[0.1] px-5 py-3.5">
          <button
            type="button"
            onClick={(e) => {
              springTap(e.currentTarget);
              void resetDemoData();
            }}
            className="ios-glass-pill inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-white"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[#98989F]" /> Reset Day
          </button>
          <button
            type="button"
            onClick={(e) => {
              springTap(e.currentTarget);
              clearAllSessionData();
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#FF453A]/35 bg-[#FF453A]/15 px-3.5 text-[13px] font-semibold text-[#FF453A] backdrop-blur-md transition hover:bg-[#FF453A]/25"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear Data
          </button>
        </div>
      </div>
    </div>
  );
}
