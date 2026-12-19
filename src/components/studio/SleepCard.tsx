import React, { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, ChevronDown, Clock, Minus, Moon, Pencil, Plus, Sparkles, Trash2, Utensils } from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { animateGlassThumb, springTap } from "@/lib/client/apple-motion";
import {
  calculateDurationFromBedWake,
  computeDigestionAlignedSleep,
  computeRecommendedSleepDuration,
  evaluateSleepComparison,
} from "@/lib/nutrition/sleep";
import { UserProfileSchema, type SleepEntry } from "@/types/nutrition";
import { GLASS_ATTR } from "./LiquidGlassStage";

type InputMode = "hours" | "bed_wake";

const QUICK_HOURS = [6, 7, 7.5, 8, 9] as const;
const QUALITY_LEVELS = [1, 2, 3, 4, 5] as const;
const HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => i);
const DEFAULT_PROFILE = UserProfileSchema.parse({});

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
    dt.getDate()
  ).padStart(2, "0")}`;
}

function dateToHHMM(d: Date): string {
  if (Number.isNaN(d.getTime())) return "23:15";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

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

function formatSignedDelta(deltaHours: number): string {
  const rounded = Number(deltaHours.toFixed(2));
  if (Math.abs(rounded) < 0.01) return "0h";
  return rounded > 0 ? `+${rounded}h` : `−${Math.abs(rounded)}h`;
}

function Clock12Picker({
  label,
  valueHHMM,
  onChangeHHMM,
}: {
  label: string;
  valueHHMM: string;
  onChangeHHMM: (nextHHMM: string) => void;
}) {
  const parts = useMemo(() => parseHHMMTo12h(valueHHMM), [valueHHMM]);

  return (
    <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.04] p-2.5">
      <p className="mb-1.5 text-[11px] font-medium text-[#98989F]">{label}</p>
      <div
        className="ios-glass-input flex h-9 items-center justify-between gap-1 rounded-[10px] px-2.5 text-[13px] font-semibold text-white"
        role="group"
        aria-label={`${label} (12-hour clock)`}
      >
        <div className="flex items-center gap-1">
          <Clock className="mr-0.5 h-3.5 w-3.5 shrink-0 text-[#BF5AF2]" />
          <select
            value={parts.hour12}
            onChange={(e) =>
              onChangeHHMM(format12hToHHMM(Number(e.target.value), parts.minute, parts.meridiem))
            }
            aria-label={`${label} hour`}
            className="tabular-nums-strict cursor-pointer bg-transparent text-[13px] font-semibold text-white focus:outline-none [color-scheme:dark]"
          >
            {HOURS_12.map((h) => (
              <option key={h} value={h} className="bg-[#1C1C1E] text-white">
                {h}
              </option>
            ))}
          </select>
          <span className="text-[#98989F]">:</span>
          <select
            value={parts.minute}
            onChange={(e) =>
              onChangeHHMM(format12hToHHMM(parts.hour12, Number(e.target.value), parts.meridiem))
            }
            aria-label={`${label} minute`}
            className="tabular-nums-strict cursor-pointer bg-transparent text-[13px] font-semibold text-white focus:outline-none [color-scheme:dark]"
          >
            {MINUTES_60.map((m) => (
              <option key={m} value={m} className="bg-[#1C1C1E] text-white">
                {String(m).padStart(2, "0")}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={(e) => {
            springTap(e.currentTarget);
            const nextMeridiem = parts.meridiem === "AM" ? "PM" : "AM";
            onChangeHHMM(format12hToHHMM(parts.hour12, parts.minute, nextMeridiem));
          }}
          aria-label={`Toggle ${label} AM or PM`}
          className="rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-bold tracking-wide text-white transition hover:bg-white/25"
        >
          {parts.meridiem}
        </button>
      </div>
    </div>
  );
}

export function SleepCard() {
  const { diary, selectedDate, logSleep, deleteSleep } = useDiary();

  const profile = diary?.profile ?? DEFAULT_PROFILE;
  const todayMeals = useMemo(() => diary?.meals_by_date[selectedDate] ?? [], [diary, selectedDate]);
  const todayExercises = useMemo(
    () => diary?.exercises_by_date[selectedDate] ?? [],
    [diary, selectedDate]
  );
  const todaySleep = diary?.sleep_by_date?.[selectedDate] ?? null;
  const previousNightHours = diary?.sleep_by_date?.[shiftIsoDate(selectedDate, -1)]?.duration_hours;

  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const recommended = useMemo(
    () =>
      computeRecommendedSleepDuration({
        profile,
        exercises: todayExercises,
        previousNightHours,
      }),
    [profile, todayExercises, previousNightHours]
  );

  const alignment = useMemo(
    () =>
      computeDigestionAlignedSleep({
        selectedDate,
        meals: todayMeals,
        profile,
        recommended,
        loggedSleep: todaySleep,
        now,
      }),
    [selectedDate, todayMeals, profile, recommended, todaySleep, now]
  );

  const comparison = useMemo(
    () =>
      todaySleep
        ? evaluateSleepComparison({
            loggedSleep: todaySleep,
            recommended,
            alignment,
            profile,
            exercises: todayExercises,
          })
        : null,
    [todaySleep, recommended, alignment, profile, todayExercises]
  );

  const [mode, setMode] = useState<InputMode>("hours");
  const [editorExpanded, setEditorExpanded] = useState<boolean>(() => !todaySleep);
  const [durationHours, setDurationHours] = useState<number>(recommended.recommendedHours);
  const [bedtimeHHMM, setBedtimeHHMM] = useState<string>(() =>
    dateToHHMM(alignment.recommendedBedtimeAt)
  );
  const [wakeTimeHHMM, setWakeTimeHHMM] = useState<string>(profile.target_wake_time ?? "07:00");
  const [quality, setQuality] = useState<number | undefined>(undefined);

  const modeThumbRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return animateGlassThumb(modeThumbRef.current, mode === "hours" ? 0 : 1, 2);
  }, [mode, editorExpanded, todaySleep]);

  // Sync unlogged wake-time draft when profile.target_wake_time changes
  useEffect(() => {
    if (!todaySleep && profile.target_wake_time) {
      setWakeTimeHHMM(profile.target_wake_time);
    }
  }, [profile.target_wake_time, todaySleep]);

  // Sync draft controls when switching dates or loading/clearing an entry
  useEffect(() => {
    if (todaySleep) {
      setEditorExpanded(false);
      setDurationHours(todaySleep.duration_hours);
      setQuality(todaySleep.quality);
      if (todaySleep.bedtime_hhmm && todaySleep.wake_time_hhmm) {
        setBedtimeHHMM(todaySleep.bedtime_hhmm);
        setWakeTimeHHMM(todaySleep.wake_time_hhmm);
        if (todaySleep.source === "bed_wake") {
          setMode("bed_wake");
        }
      } else {
        setBedtimeHHMM(dateToHHMM(alignment.recommendedBedtimeAt));
        setWakeTimeHHMM(profile.target_wake_time ?? "07:00");
      }
    } else {
      setEditorExpanded(true);
      setDurationHours(recommended.recommendedHours);
      setBedtimeHHMM(dateToHHMM(alignment.recommendedBedtimeAt));
      setWakeTimeHHMM(profile.target_wake_time ?? "07:00");
      setQuality(undefined);
    }
    // Intentionally sync on date / logged entry identity changes rather than every minute tick
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate, todaySleep?.entry_id, todaySleep?.logged_at, todaySleep?.last_edited_at]);

  const bedWakeCalc = useMemo(
    () => calculateDurationFromBedWake(bedtimeHHMM, wakeTimeHHMM),
    [bedtimeHHMM, wakeTimeHHMM]
  );

  const adjustHours = (delta: number, btn?: HTMLButtonElement) => {
    if (btn) springTap(btn);
    setDurationHours((prev) => {
      const next = Math.round((prev + delta) * 4) / 4;
      return Math.min(16, Math.max(0.25, next));
    });
  };

  const handleSave = (btn?: HTMLButtonElement) => {
    if (btn) springTap(btn);
    if (mode === "bed_wake" && !bedWakeCalc.ok) return;

    const finalDuration = mode === "bed_wake" && bedWakeCalc.ok ? bedWakeCalc.hours : durationHours;
    const nowIso = new Date().toISOString();

    const entry: SleepEntry = {
      entry_id: todaySleep?.entry_id ?? `slp_${selectedDate}_${Date.now().toString(36)}`,
      date: selectedDate,
      duration_hours: Number(finalDuration.toFixed(2)),
      bedtime_hhmm: mode === "bed_wake" ? bedtimeHHMM : null,
      wake_time_hhmm: mode === "bed_wake" ? wakeTimeHHMM : null,
      quality,
      source: mode === "bed_wake" ? "bed_wake" : "manual",
      logged_at: todaySleep?.logged_at ?? nowIso,
      last_edited_at: todaySleep ? nowIso : null,
    };
    logSleep(entry);
    setEditorExpanded(false);
  };

  const statusColor = comparison
    ? comparison.status === "aligned"
      ? "var(--apple-green)"
      : comparison.status === "severe_deficit"
        ? "var(--apple-red)"
        : comparison.status === "surplus"
          ? "var(--fitness-stand)"
          : "var(--apple-orange)"
    : "var(--apple-purple)";

  const statusPillLabel = comparison
    ? comparison.status === "aligned"
      ? "Aligned"
      : comparison.status === "late_meal_conflict"
        ? "Late Meal"
        : comparison.durationStatus === "surplus"
          ? `${formatSignedDelta(comparison.deltaHours)} Surplus`
          : `${formatSignedDelta(comparison.deltaHours)} Deficit`
    : null;

  const barScaleMax = comparison
    ? Math.max(10, comparison.loggedHours, comparison.recommendedHours)
    : 10;
  const actualBarPct = comparison
    ? Math.min(100, Math.round((comparison.loggedHours / barScaleMax) * 100))
    : 0;
  const expectedBarPct = comparison
    ? Math.min(100, Math.round((comparison.recommendedHours / barScaleMax) * 100))
    : 0;

  return (
    <section {...GLASS_ATTR} className="ios-glass-card rounded-[24px] p-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#BF5AF2]/30 bg-[#BF5AF2]/15 text-[#BF5AF2]">
            <Moon className="h-5 w-5" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[17px] font-bold tracking-[-0.015em] text-white">Sleep</h2>
              <span className="ios-glass-pill tabular-nums-strict rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-[#BF5AF2]">
                Target {recommended.recommendedHours}h
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-[#98989F]">
              {todaySleep
                ? `Logged ${todaySleep.duration_hours}h${
                    todaySleep.quality ? ` · Quality ${todaySleep.quality}/5` : ""
                  }`
                : "Digestion-aligned recovery window"}
            </p>
          </div>
        </div>

        {statusPillLabel && (
          <div className="flex flex-col items-end gap-1">
            <span
              className="tabular-nums-strict rounded-full border px-2.5 py-0.5 text-[11px] font-bold"
              style={{
                color: statusColor,
                borderColor: `color-mix(in srgb, ${statusColor} 32%, transparent)`,
                backgroundColor: `color-mix(in srgb, ${statusColor} 14%, transparent)`,
              }}
            >
              {statusPillLabel}
            </span>
            {comparison?.hasLateMealConflict && comparison.durationStatus !== "aligned" && (
              <span className="rounded-full border border-[#FF9F0A]/30 bg-[#FF9F0A]/15 px-2 py-0.5 text-[10px] font-bold text-[#FF9F0A]">
                Late Meal
              </span>
            )}
          </div>
        )}
      </div>

      {/* R2: Digestion-Aligned Sleep Window Strip */}
      <div className="ios-glass-surface mt-4 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-[12px] font-semibold text-white">
              Recommended:{" "}
              <span className="tabular-nums-strict text-[#BF5AF2]">
                {recommended.recommendedHours}h
              </span>{" "}
              <span className="tabular-nums-strict font-normal text-[#98989F]">
                ({recommended.healthyRange.min}–{recommended.healthyRange.max}h range)
              </span>
            </p>
          </div>
          {alignment.digestionDelayedBedtime && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#FF9F0A]/30 bg-[#FF9F0A]/15 px-2 py-0.5 text-[10px] font-semibold text-[#FF9F0A]">
              <Utensils className="h-2.5 w-2.5" />
              Digestion shift
            </span>
          )}
        </div>

        <div className="mt-2.5 grid grid-cols-3 gap-2">
          <div className="rounded-[10px] border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5">
            <p className="text-[10px] font-medium text-[#98989F]">Best bedtime</p>
            <p className="tabular-nums-strict mt-0.5 text-[12px] font-bold text-white">
              {alignment.recommendedBedtimeLabel}
            </p>
          </div>
          <div className="rounded-[10px] border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5">
            <p className="text-[10px] font-medium text-[#98989F]">Wake</p>
            <p className="tabular-nums-strict mt-0.5 text-[12px] font-bold text-[#00D4FF]">
              {alignment.recommendedWakeLabel}
            </p>
          </div>
          <div className="rounded-[10px] border border-white/[0.08] bg-white/[0.04] px-2.5 py-1.5">
            <p className="text-[10px] font-medium text-[#98989F]">Dinner cutoff</p>
            <p className="tabular-nums-strict mt-0.5 text-[12px] font-bold text-[#30D158]">
              {alignment.dinnerCutoffLabel}
            </p>
          </div>
        </div>

        <p className="mt-2.5 text-[11px] leading-snug text-[#D1D1D6]">
          {alignment.anchorMealLabel && alignment.digestionClearanceLabel ? (
            <>
              <span className="font-semibold text-white">Clearance:</span>{" "}
              {alignment.requiredBufferHours}h after {alignment.anchorMealLabel} →{" "}
              <span className="font-semibold text-[#BF5AF2]">
                {alignment.digestionClearanceLabel}
              </span>
            </>
          ) : (
            <>
              No meals logged for this date — standard 3h evening digestion buffer applies (aim for
              dinner before <span className="font-semibold text-white">{alignment.dinnerCutoffLabel}</span>).
            </>
          )}
        </p>

        <ul className="mt-2 space-y-1 border-t border-white/[0.07] pt-2">
          {recommended.rationale.map((line, idx) => (
            <li key={idx} className="flex items-start gap-1.5 text-[11px] leading-snug text-[#98989F]">
              <Sparkles className="mt-0.5 h-3 w-3 shrink-0 text-[#BF5AF2]" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </div>

      {/* R1: Logging Controls (auto-collapsed once logged to reduce right-rail clutter) */}
      {todaySleep && !editorExpanded ? (
        <div className="mt-3.5 flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              springTap(e.currentTarget);
              setEditorExpanded(true);
            }}
            className="ios-glass-pill flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[12px] text-[13px] font-semibold text-white"
          >
            <Pencil className="h-3.5 w-3.5 text-[#BF5AF2]" />
            <span>Edit Logged Sleep</span>
            <ChevronDown className="h-3.5 w-3.5 text-[#A8A8B3]" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              springTap(e.currentTarget);
              deleteSleep(selectedDate);
            }}
            aria-label="Clear logged sleep"
            className="ios-glass-pill flex h-9 items-center justify-center gap-1.5 rounded-[12px] px-3 text-[12px] font-semibold text-[#FF453A] hover:border-[#FF453A]/40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Clear</span>
          </button>
        </div>
      ) : (
      <div className="mt-4 space-y-3">
        {/* Mode Toggle: Hours | Bed & Wake */}
        <div
          role="tablist"
          aria-label="Sleep logging mode"
          className="ios-glass-surface relative rounded-[12px] p-1"
        >
          <div className="pointer-events-none absolute inset-1">
            <div
              ref={modeThumbRef}
              className="h-full w-1/2 rounded-[8px] border border-white/20 bg-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
            />
          </div>
          <div className="relative z-10 grid grid-cols-2">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "hours"}
              onClick={() => setMode("hours")}
              className={`rounded-[8px] py-1.5 text-[12px] font-semibold transition ${
                mode === "hours" ? "text-white" : "text-[#98989F] hover:text-white"
              }`}
            >
              Hours
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "bed_wake"}
              onClick={() => setMode("bed_wake")}
              className={`rounded-[8px] py-1.5 text-[12px] font-semibold transition ${
                mode === "bed_wake" ? "text-white" : "text-[#98989F] hover:text-white"
              }`}
            >
              Bed &amp; Wake
            </button>
          </div>
        </div>

        {mode === "hours" ? (
          <div className="ios-glass-surface space-y-3 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[#98989F]">Duration slept</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={(e) => adjustHours(-0.25, e.currentTarget)}
                  disabled={durationHours <= 0.25}
                  aria-label="Decrease sleep by 15 minutes"
                  className="ios-glass-pill flex h-7 w-7 items-center justify-center rounded-full text-[#98989F] hover:text-white disabled:opacity-35"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="font-rounded tabular-nums-strict min-w-[54px] text-center text-[20px] font-bold text-[#BF5AF2]">
                  {durationHours}h
                </span>
                <button
                  type="button"
                  onClick={(e) => adjustHours(0.25, e.currentTarget)}
                  disabled={durationHours >= 16}
                  aria-label="Increase sleep by 15 minutes"
                  className="ios-glass-pill flex h-7 w-7 items-center justify-center rounded-full text-[#98989F] hover:text-white disabled:opacity-35"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <input
              type="range"
              min={3}
              max={12}
              step={0.25}
              value={Math.min(12, Math.max(3, durationHours))}
              onChange={(e) => setDurationHours(Number(e.target.value))}
              aria-label="Hours slept slider"
              className="w-full accent-[#BF5AF2]"
            />

            <div className="flex flex-wrap gap-1.5">
              {QUICK_HOURS.map((h) => {
                const active = Math.abs(durationHours - h) < 0.01;
                return (
                  <button
                    key={h}
                    type="button"
                    onClick={(e) => {
                      springTap(e.currentTarget);
                      setDurationHours(h);
                    }}
                    className={`tabular-nums-strict rounded-full px-3 py-1 text-[12px] font-semibold transition ${
                      active
                        ? "border border-[#BF5AF2]/60 bg-[#BF5AF2]/25 text-white"
                        : "ios-glass-pill text-[#98989F] hover:text-white"
                    }`}
                  >
                    {h}h
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div className="ios-glass-surface space-y-2.5 p-3.5">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Clock12Picker
                label="Bedtime"
                valueHHMM={bedtimeHHMM}
                onChangeHHMM={setBedtimeHHMM}
              />
              <Clock12Picker
                label="Wake Time"
                valueHHMM={wakeTimeHHMM}
                onChangeHHMM={setWakeTimeHHMM}
              />
            </div>

            {bedWakeCalc.ok ? (
              <div className="flex items-center justify-between text-[12px]">
                <span className="text-[#98989F]">Calculated sleep span</span>
                <span className="font-rounded tabular-nums-strict font-bold text-[#BF5AF2]">
                  Calculated: {bedWakeCalc.hours}h
                </span>
              </div>
            ) : (
              <p className="flex items-center gap-1.5 text-[12px] font-medium text-[#FF453A]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{bedWakeCalc.error}</span>
              </p>
            )}
          </div>
        )}

        {/* Optional 1-5 Quality Rating Pills */}
        <div className="flex items-center justify-between gap-2 px-0.5">
          <span className="text-[12px] font-medium text-[#98989F]">Quality (optional)</span>
          <div className="flex items-center gap-1.5" role="group" aria-label="Sleep quality rating">
            {QUALITY_LEVELS.map((q) => {
              const active = quality === q;
              return (
                <button
                  key={q}
                  type="button"
                  onClick={(e) => {
                    springTap(e.currentTarget);
                    setQuality((prev) => (prev === q ? undefined : q));
                  }}
                  aria-pressed={active}
                  aria-label={`Sleep quality ${q} out of 5`}
                  className={`tabular-nums-strict flex h-7 w-7 items-center justify-center rounded-full text-[12px] font-semibold transition ${
                    active
                      ? "border border-[#BF5AF2]/60 bg-[#BF5AF2]/25 text-white"
                      : "ios-glass-pill text-[#98989F] hover:text-white"
                  }`}
                >
                  {q}
                </button>
              );
            })}
          </div>
        </div>

        {/* Save / Update + Clear Actions */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={mode === "bed_wake" && !bedWakeCalc.ok}
            onClick={(e) => handleSave(e.currentTarget)}
            className="ios-glass-prominent flex h-10 flex-1 items-center justify-center gap-1.5 rounded-[14px] text-[13px] font-semibold text-white disabled:opacity-40"
          >
            <Check className="h-4 w-4" />
            <span>{todaySleep ? "Update Sleep" : "Log Sleep"}</span>
          </button>

          {todaySleep && (
            <button
              type="button"
              onClick={(e) => {
                springTap(e.currentTarget);
                deleteSleep(selectedDate);
              }}
              aria-label="Clear logged sleep"
              className="ios-glass-pill flex h-10 items-center justify-center gap-1.5 rounded-[14px] px-3.5 text-[13px] font-semibold text-[#FF453A] hover:border-[#FF453A]/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
          {todaySleep && (
            <button
              type="button"
              onClick={() => setEditorExpanded(false)}
              className="ios-glass-pill flex h-10 items-center justify-center rounded-[14px] px-3 text-[12px] font-semibold text-[#A8A8B3] hover:text-white"
            >
              Done
            </button>
          )}
        </div>
      </div>
      )}

      {/* R3: Actual vs. Expected Comparison, Effects & Solutions */}
      {comparison && (
        <div className="ios-glass-surface mt-4 space-y-3 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13px] font-bold text-white">Actual vs. Expected</span>
            <div className="flex items-center gap-1.5">
              {comparison.hasLateMealConflict && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#FF9F0A]/35 bg-[#FF9F0A]/15 px-2 py-0.5 text-[10px] font-semibold text-[#FF9F0A]">
                  <AlertTriangle className="h-3 w-3" />
                  {alignment.mealToBedGapHours !== null
                    ? `${alignment.mealToBedGapHours}h gap vs ${alignment.requiredBufferHours}h needed`
                    : `Needs ${alignment.requiredBufferHours}h meal buffer`}
                </span>
              )}
              <span
                className="tabular-nums-strict rounded-full px-2 py-0.5 text-[11px] font-bold"
                style={{
                  color: statusColor,
                  backgroundColor: `color-mix(in srgb, ${statusColor} 16%, transparent)`,
                }}
              >
                {comparison.deltaHours === 0 ? "On Target" : formatSignedDelta(comparison.deltaHours)}
              </span>
            </div>
          </div>

          {/* Dual Progress Comparison Bar (Solid Apple Colors Only — Zero Gradients) */}
          <div className="space-y-1.5">
            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span className="text-[#98989F]">Actual</span>
                <span className="tabular-nums-strict font-semibold text-white">
                  {comparison.loggedHours}h
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{ width: `${actualBarPct}%`, backgroundColor: statusColor }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex justify-between text-[11px]">
                <span className="text-[#98989F]">Expected</span>
                <span className="tabular-nums-strict font-semibold text-[#BF5AF2]">
                  {comparison.recommendedHours}h
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-[#BF5AF2] transition-all duration-300"
                  style={{ width: `${expectedBarPct}%` }}
                />
              </div>
            </div>
          </div>

          <p className="text-[12px] leading-snug text-[#E5E5EA]">{comparison.summary}</p>

          <div className="space-y-2 border-t border-white/[0.08] pt-2.5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#98989F]">
                Potential Effects
              </p>
              <ul className="mt-1 space-y-1">
                {comparison.effects.map((eff, i) => (
                  <li key={i} className="flex items-start gap-1.5 text-[11px] leading-snug text-[#D1D1D6]">
                    <span
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: statusColor }}
                    />
                    <span>{eff}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[#30D158]">
                Actionable Solutions
              </p>
              <ul className="mt-1 space-y-1">
                {comparison.solutions.map((sol, i) => (
                  <li key={i} className="flex items-start gap-1.5 text-[11px] leading-snug text-[#D1D1D6]">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#30D158]" />
                    <span>{sol}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
