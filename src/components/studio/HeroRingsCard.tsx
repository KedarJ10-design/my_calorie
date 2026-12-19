import React, { useEffect, useMemo, useRef, useState } from "react";
import { animate, spring, stagger } from "animejs";
import { ChevronRight, Clock, Moon } from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { prefersReducedMotion, springTap } from "@/lib/client/apple-motion";
import { computeDayDigestionSummary } from "@/lib/nutrition/digestion";
import {
  computeDigestionAlignedSleep,
  computeRecommendedSleepDuration,
} from "@/lib/nutrition/sleep";
import { UserProfileSchema } from "@/types/nutrition";
import { AnimatedNumber } from "./AnimatedNumber";
import { GLASS_ATTR } from "./LiquidGlassStage";

const DEFAULT_PROFILE = UserProfileSchema.parse({});

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
    dt.getDate()
  ).padStart(2, "0")}`;
}

interface RingSpec {
  id: string;
  label: string;
  value: number;
  target: number;
  unit: string;
  radius: number;
  color: string;
  textColor: string;
  track: string;
}

export function HeroRingsCard() {
  const { diary, selectedDate, todayTotals, openCompanion } = useDiary();

  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const targetKcal = diary?.profile.daily_calorie_target ?? 2000;
  const macroTargets = diary?.profile.macro_targets_g ?? { carbs: 195, protein: 171, fat: 55 };
  const includeExercise = diary?.profile.include_exercise_in_remaining ?? true;

  const todayMeals = useMemo(() => diary?.meals_by_date[selectedDate] ?? [], [diary, selectedDate]);
  const todayExercises = useMemo(
    () => diary?.exercises_by_date[selectedDate] ?? [],
    [diary, selectedDate]
  );

  const profile = diary?.profile ?? DEFAULT_PROFILE;
  const todaySleep = diary?.sleep_by_date?.[selectedDate] ?? null;
  const previousNightHours = diary?.sleep_by_date?.[shiftIsoDate(selectedDate, -1)]?.duration_hours;

  const dayDigestion = useMemo(
    () => computeDayDigestionSummary(todayMeals, todayExercises, now),
    [now, todayExercises, todayMeals]
  );

  const sleepRecommended = useMemo(
    () =>
      computeRecommendedSleepDuration({
        profile,
        exercises: todayExercises,
        previousNightHours,
      }),
    [profile, todayExercises, previousNightHours]
  );

  const sleepAlignment = useMemo(
    () =>
      computeDigestionAlignedSleep({
        selectedDate,
        meals: todayMeals,
        profile,
        recommended: sleepRecommended,
        loggedSleep: todaySleep,
        now,
      }),
    [now, profile, selectedDate, sleepRecommended, todayMeals, todaySleep]
  );

  const rings = useMemo<RingSpec[]>(
    () => [
      {
        id: "move",
        label: "Move",
        value: Math.round(todayTotals.netKcal),
        target: targetKcal,
        unit: "CAL",
        radius: 76,
        color: "#FA114F",
        textColor: "var(--fitness-move)",
        track: "rgba(250, 17, 79, 0.22)",
      },
      {
        id: "protein",
        label: "Protein",
        value: Math.round(todayTotals.proteinG),
        target: macroTargets.protein,
        unit: "G",
        radius: 56,
        color: "#92E82A",
        textColor: "var(--fitness-exercise)",
        track: "rgba(146, 232, 42, 0.20)",
      },
      {
        id: "carbs",
        label: "Carbs",
        value: Math.round(todayTotals.carbsG),
        target: macroTargets.carbs,
        unit: "G",
        radius: 36,
        color: "#00D4FF",
        textColor: "var(--fitness-stand)",
        track: "rgba(0, 212, 255, 0.20)",
      },
    ],
    [
      todayTotals.netKcal,
      todayTotals.proteinG,
      todayTotals.carbsG,
      targetKcal,
      macroTargets.protein,
      macroTargets.carbs,
    ]
  );

  const circleRefs = useRef<Record<string, SVGCircleElement | null>>({});
  const prevOffsetsRef = useRef<Record<string, number>>({});
  const ringStageRef = useRef<HTMLDivElement | null>(null);
  const statsGridRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(false);

  // Staggered entrance for bottom 4 glass stat tiles
  useEffect(() => {
    if (!statsGridRef.current || prefersReducedMotion()) return;
    const tiles = statsGridRef.current.querySelectorAll<HTMLElement>("[data-stat-tile]");
    if (!tiles.length) return;
    const anim = animate(tiles, {
      opacity: [0, 1],
      translateY: [10, 0],
      delay: stagger(55, { start: 180 }),
      ease: spring({ stiffness: 220, damping: 24 }),
    });
    return () => {
      anim.pause();
    };
  }, []);

  // Animate all 3 concentric Apple Fitness Activity Rings + celebratory pulse on updates
  useEffect(() => {
    const reduced = prefersReducedMotion();
    const anims: Array<{ pause: () => void }> = [];

    rings.forEach((ring, idx) => {
      const el = circleRefs.current[ring.id];
      if (!el) return;

      const circ = 2 * Math.PI * ring.radius;
      const ratio = Math.min(1, Math.max(0.02, ring.value / Math.max(1, ring.target)));
      const nextOffset = circ * (1 - ratio);
      const fromOffset = prevOffsetsRef.current[ring.id] ?? circ;

      if (reduced) {
        el.style.strokeDashoffset = String(nextOffset);
        prevOffsetsRef.current[ring.id] = nextOffset;
        return;
      }

      const anim = animate(el, {
        strokeDashoffset: [fromOffset, nextOffset],
        delay: prevOffsetsRef.current[ring.id] === undefined ? idx * 85 : 0,
        ease: spring({ stiffness: 150, damping: 21, mass: 1 }),
      });
      anims.push(anim);
      prevOffsetsRef.current[ring.id] = nextOffset;
    });

    if (mountedRef.current && ringStageRef.current && !reduced) {
      anims.push(
        animate(ringStageRef.current, {
          scale: [1, 1.045, 1],
          ease: spring({ stiffness: 280, damping: 16 }),
        })
      );
    }
    mountedRef.current = true;

    return () => {
      anims.forEach((a) => a.pause());
    };
  }, [rings]);

  const overBudget = todayTotals.remainingKcal < 0;

  return (
    <section {...GLASS_ATTR} className="ios-glass-card rounded-[24px] p-5 sm:p-6">
      {/* Apple Fitness Card Header */}
      <div className="mb-5 flex items-center justify-between">
        <h2 className="text-[19px] font-bold tracking-[-0.02em] text-white">
          Activity Rings
        </h2>
        <button
          type="button"
          onClick={(e) => {
            springTap(e.currentTarget);
            openCompanion("micronutrients");
          }}
          className="ios-glass-pill inline-flex items-center gap-0.5 rounded-full px-3 py-1 text-[13px] font-semibold text-[#0A84FF]"
        >
          <span>Show More</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Concentric 3-Ring Graphic + Apple Fitness Colored Readouts */}
      <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-center sm:gap-8">
        <div
          ref={ringStageRef}
          className="relative flex h-[184px] w-[184px] shrink-0 items-center justify-center rounded-full border border-white/[0.09] bg-white/[0.03] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]"
        >
          <svg
            width="172"
            height="172"
            viewBox="0 0 180 180"
            className="-rotate-90"
            role="img"
            aria-label={`Activity Rings: Net Move ${Math.round(todayTotals.netKcal)} of ${targetKcal} calories, Protein ${Math.round(todayTotals.proteinG)} of ${macroTargets.protein} grams, Carbs ${Math.round(todayTotals.carbsG)} of ${macroTargets.carbs} grams`}
          >
            {rings.map((ring) => {
              const circ = 2 * Math.PI * ring.radius;
              const ratio = Math.min(1, Math.max(0.02, ring.value / Math.max(1, ring.target)));
              const initialOffset = circ * (1 - ratio);
              return (
                <g key={ring.id}>
                  <circle
                    cx="90"
                    cy="90"
                    r={ring.radius}
                    fill="none"
                    stroke={ring.track}
                    strokeWidth="15"
                  />
                  <circle
                    ref={(node) => {
                      circleRefs.current[ring.id] = node;
                    }}
                    cx="90"
                    cy="90"
                    r={ring.radius}
                    fill="none"
                    stroke={ring.color}
                    strokeWidth="15"
                    strokeLinecap="round"
                    strokeDasharray={circ}
                    strokeDashoffset={initialOffset}
                  />
                </g>
              );
            })}
          </svg>
        </div>

        {/* Stacked Apple Fitness Metric Readouts */}
        <div className="w-full flex-1 space-y-3.5">
          {rings.map((ring) => {
            const pct = Math.round((ring.value / Math.max(1, ring.target)) * 100);
            return (
              <div key={ring.id} className="flex items-baseline justify-between gap-2">
                <div>
                  <p className="text-[14px] font-medium text-white/90">{ring.label}</p>
                  <p
                    className="font-rounded tabular-nums-strict flex items-baseline gap-1 text-[24px] font-bold leading-tight tracking-[-0.02em]"
                    style={{ color: ring.textColor }}
                  >
                    <AnimatedNumber value={ring.value} />
                    <span className="text-[19px] font-semibold opacity-75">
                      /{ring.target}
                    </span>
                    <span className="ml-0.5 text-[13px] font-bold tracking-wide">
                      {ring.unit}
                    </span>
                  </p>
                  {ring.id === "move" && includeExercise && todayTotals.exerciseKcal > 0 && (
                    <p className="tabular-nums-strict mt-0.5 text-[11px] font-medium text-[#98989F]">
                      {Math.round(todayTotals.foodKcal).toLocaleString()} eaten −{" "}
                      <span className="text-[#FF9F0A]">
                        {Math.round(todayTotals.exerciseKcal).toLocaleString()} workout
                      </span>
                    </p>
                  )}
                </div>
                <span className="ios-glass-pill tabular-nums-strict rounded-full px-2.5 py-0.5 text-[12px] font-semibold text-[#98989F]">
                  {pct}%
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom Liquid Glass Secondary Stats Strip */}
      <div ref={statsGridRef} className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div data-stat-tile className="ios-glass-surface px-3.5 py-2.5">
          <p className="text-[12px] font-medium text-[#98989F]">
            {overBudget ? "Over Goal" : "Remaining"}
          </p>
          <p
            className={`font-rounded tabular-nums-strict mt-0.5 text-[17px] font-bold ${
              overBudget ? "text-[#FF453A]" : "text-white"
            }`}
          >
            <AnimatedNumber value={Math.abs(Math.round(todayTotals.remainingKcal))} />
            <span className="ml-1 text-[11px] font-semibold text-[#98989F]">CAL</span>
          </p>
        </div>

        <div data-stat-tile className="ios-glass-surface px-3.5 py-2.5">
          <p className="text-[12px] font-medium text-[#98989F]">Fat</p>
          <p className="font-rounded tabular-nums-strict mt-0.5 text-[17px] font-bold text-[#BF5AF2]">
            <AnimatedNumber value={Math.round(todayTotals.fatG)} />
            <span className="text-[12px] font-semibold text-[#98989F]">
              /{macroTargets.fat}g
            </span>
          </p>
        </div>

        <div data-stat-tile className="ios-glass-surface px-3.5 py-2.5">
          <p className="text-[12px] font-medium text-[#98989F]">Workouts</p>
          <p className="font-rounded tabular-nums-strict mt-0.5 text-[17px] font-bold text-[#FF9F0A]">
            {todayTotals.exerciseKcal > 0 ? "−" : ""}
            <AnimatedNumber value={Math.round(todayTotals.exerciseKcal)} />
            <span className="ml-1 text-[11px] font-semibold text-[#98989F]">CAL</span>
          </p>
        </div>

        <div data-stat-tile className="ios-glass-surface px-3.5 py-2.5">
          <p className="text-[12px] font-medium text-[#98989F]">Fiber</p>
          <p className="font-rounded tabular-nums-strict mt-0.5 text-[17px] font-bold text-[#30D158]">
            <AnimatedNumber value={Math.round(todayTotals.fiberG)} />
            <span className="ml-0.5 text-[12px] font-semibold text-[#98989F]">g</span>
          </p>
        </div>
      </div>

      {/* Live Daily Digestion & Absorption Prediction Strip */}
      {todayMeals.length > 0 && (
        <div className="ios-glass-surface mt-3 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <span className="tabular-nums-strict inline-flex items-center gap-1.5 font-semibold text-white">
              <Clock className="h-3.5 w-3.5 text-[#00D4FF]" />
              Digested{" "}
              <span className="text-[#00D4FF]">
                {dayDigestion.totalDigestedKcal.toLocaleString()}
              </span>
              <span className="text-[#98989F]">
                /{dayDigestion.totalEatenKcal.toLocaleString()} cal ({dayDigestion.overallDigestedPct}%)
              </span>
            </span>
            <span className="tabular-nums-strict text-[11px] font-medium text-[#98989F]">
              {dayDigestion.totalStillDigestingKcal > 0
                ? `${dayDigestion.totalStillDigestingKcal.toLocaleString()} cal absorbing${
                    dayDigestion.nextClearAtLabel ? ` · Est. clear ~${dayDigestion.nextClearAtLabel}` : ""
                  }`
                : "All logged meals digested"}
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${dayDigestion.overallDigestedPct}%`,
                backgroundColor:
                  dayDigestion.overallDigestedPct >= 100 ? "#30D158" : "#00D4FF",
              }}
            />
          </div>

          <div className="mt-2.5 border-t border-white/[0.08] pt-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
              <span
                className="inline-flex items-center gap-1.5 font-semibold"
                style={{
                  color: sleepAlignment.digestionDelayedBedtime
                    ? "var(--apple-orange)"
                    : "var(--apple-purple)",
                }}
              >
                <Moon className="h-3.5 w-3.5" />
                {sleepAlignment.digestionDelayedBedtime && sleepAlignment.digestionClearanceLabel
                  ? `Sleep · Bed ~${sleepAlignment.recommendedBedtimeLabel} (clears ${sleepAlignment.digestionClearanceLabel})`
                  : `Sleep · Target ${sleepRecommended.recommendedHours}h · Bed ${sleepAlignment.recommendedBedtimeLabel}`}
              </span>
              <span className="tabular-nums-strict text-[11px] font-medium text-[#98989F]">
                {`Wake ${sleepAlignment.recommendedWakeLabel} · Dinner cutoff ${sleepAlignment.dinnerCutoffLabel}`}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-[#98989F]">
              {todaySleep
                ? `Logged ${todaySleep.duration_hours}h vs ${sleepRecommended.recommendedHours}h target.`
                : sleepAlignment.anchorMealLabel
                  ? `${sleepAlignment.requiredBufferHours}h digestion buffer after ${sleepAlignment.anchorMealLabel}.`
                  : `Target ${sleepRecommended.recommendedHours}h (${sleepRecommended.healthyRange.min}–${sleepRecommended.healthyRange.max}h).`}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
