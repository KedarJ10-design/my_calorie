import React, { useEffect, useMemo, useRef, useState } from "react";
import { animate, spring, stagger } from "animejs";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { prefersReducedMotion, springTap } from "@/lib/client/apple-motion";
import { GLASS_ATTR } from "./LiquidGlassStage";

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const DAY_HEADERS = ["M", "T", "W", "T", "F", "S", "S"];

function toIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function MiniActivityRing({
  moveRatio,
  proteinRatio,
  size = 28,
}: {
  moveRatio: number;
  proteinRatio: number;
  size?: number;
}) {
  const rOuter = 11;
  const rInner = 7;
  const cOuter = 2 * Math.PI * rOuter;
  const cInner = 2 * Math.PI * rInner;
  const mClamp = Math.min(1, Math.max(0, moveRatio));
  const pClamp = Math.min(1, Math.max(0, proteinRatio));
  const mTarget = cOuter * (1 - Math.max(0.06, mClamp));
  const pTarget = cInner * (1 - Math.max(0.06, pClamp));

  return (
    <svg width={size} height={size} viewBox="0 0 28 28" className="-rotate-90" aria-hidden="true">
      <circle cx="14" cy="14" r={rOuter} fill="none" stroke="rgba(250,17,79,0.22)" strokeWidth="3" />
      {mClamp > 0 && (
        <circle
          data-mini-ring
          data-circ={cOuter.toFixed(2)}
          data-target={mTarget.toFixed(2)}
          cx="14"
          cy="14"
          r={rOuter}
          fill="none"
          stroke="#FA114F"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={cOuter}
          strokeDashoffset={mTarget}
        />
      )}
      <circle cx="14" cy="14" r={rInner} fill="none" stroke="rgba(146,232,42,0.2)" strokeWidth="2.8" />
      {pClamp > 0 && (
        <circle
          data-mini-ring
          data-circ={cInner.toFixed(2)}
          data-target={pTarget.toFixed(2)}
          cx="14"
          cy="14"
          r={rInner}
          fill="none"
          stroke="#92E82A"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeDasharray={cInner}
          strokeDashoffset={pTarget}
        />
      )}
    </svg>
  );
}

export function CalendarCard({ onSelectDone }: { onSelectDone?: () => void }) {
  const { diary, selectedDate, setSelectedDate } = useDiary();
  const [showMonth, setShowMonth] = useState(false);

  const weekStripRef = useRef<HTMLDivElement | null>(null);
  const monthPanelRef = useRef<HTMLDivElement | null>(null);

  const parsedSelected = useMemo(() => {
    const [y, m, d] = selectedDate.split("-").map(Number);
    return {
      year: y || new Date().getFullYear(),
      month: (m || 1) - 1,
      day: d || new Date().getDate(),
    };
  }, [selectedDate]);

  const [viewYear, setViewYear] = useState(parsedSelected.year);
  const [viewMonth, setViewMonth] = useState(parsedSelected.month);

  useEffect(() => {
    setViewYear(parsedSelected.year);
    setViewMonth(parsedSelected.month);
  }, [parsedSelected.month, parsedSelected.year]);

  const dailyTarget = diary?.profile.daily_calorie_target ?? 2000;
  const proteinTarget = diary?.profile.macro_targets_g.protein ?? 150;

  const getRatios = (iso: string) => {
    const meals = diary?.meals_by_date[iso] ?? [];
    if (meals.length === 0) return { move: 0, protein: 0 };
    const food = meals.reduce((s, m) => s + m.meal_totals.calories_kcal, 0);
    const protein = meals.reduce((s, m) => s + m.meal_totals.protein_g, 0);
    return {
      move: food / Math.max(1, dailyTarget),
      protein: protein / Math.max(1, proteinTarget),
    };
  };

  // Compute Monday–Sunday week containing selectedDate for Apple Fitness Weekly Strip
  const weekDays = useMemo(() => {
    const base = new Date(parsedSelected.year, parsedSelected.month, parsedSelected.day);
    const dow = (base.getDay() + 6) % 7;
    const monday = new Date(base);
    monday.setDate(base.getDate() - dow);
    return Array.from({ length: 7 }).map((_, i) => {
      const dt = new Date(monday);
      dt.setDate(monday.getDate() + i);
      return {
        label: DAY_HEADERS[i],
        dayNum: dt.getDate(),
        iso: toIso(dt),
      };
    });
  }, [parsedSelected.day, parsedSelected.month, parsedSelected.year]);

  const weekKey = weekDays[0]?.iso ?? "";
  const weekRatiosSignature = weekDays
    .map((wd) => {
      const r = getRatios(wd.iso);
      return `${wd.iso}:${r.move.toFixed(2)}:${r.protein.toFixed(2)}`;
    })
    .join("|");

  // Anime.js staggered spring draw of the weekly mini-rings (only when week or ratios actually change)
  useEffect(() => {
    if (!weekStripRef.current || prefersReducedMotion()) return;
    const arcs = weekStripRef.current.querySelectorAll<SVGCircleElement>("[data-mini-ring]");
    if (!arcs.length) return;
    const anims: Array<{ pause: () => void }> = [];
    arcs.forEach((arc, i) => {
      const circ = Number(arc.dataset.circ ?? "69");
      const target = Number(arc.dataset.target ?? "0");
      anims.push(
        animate(arc, {
          strokeDashoffset: [circ, target],
          delay: i * 45,
          ease: spring({ stiffness: 170, damping: 22 }),
        })
      );
    });
    return () => {
      anims.forEach((a) => a.pause());
    };
  }, [weekKey, weekRatiosSignature]);

  // Smooth expand reveal for Month View
  useEffect(() => {
    if (!showMonth || !monthPanelRef.current || prefersReducedMotion()) return;
    const anim = animate(monthPanelRef.current, {
      opacity: [0, 1],
      translateY: [-8, 0],
      ease: spring({ stiffness: 260, damping: 24 }),
    });
    const cells = monthPanelRef.current.querySelectorAll<HTMLElement>("[data-month-cell]");
    const cellAnim =
      cells.length > 0
        ? animate(cells, {
            opacity: [0, 1],
            scale: [0.9, 1],
            delay: stagger(10),
            duration: 240,
            ease: "outQuad",
          })
        : null;

    return () => {
      anim.pause();
      cellAnim?.pause();
    };
  }, [showMonth, viewMonth, viewYear]);

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDayJs = new Date(viewYear, viewMonth, 1).getDay();
  const leadingBlanks = (firstDayJs + 6) % 7;

  const shiftMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  return (
    <section {...GLASS_ATTR} className="ios-glass-card rounded-[24px] p-5">
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <h2 className="text-[17px] font-bold tracking-[-0.015em] text-white">
          Weekly Activity
        </h2>
        <button
          type="button"
          onClick={(e) => {
            springTap(e.currentTarget);
            setShowMonth((v) => !v);
          }}
          className="ios-glass-pill rounded-full px-3 py-1 text-[12px] font-semibold text-[#0A84FF]"
        >
          {showMonth ? "Hide Month" : "Month View"}
        </button>
      </div>

      {/* Apple Fitness Weekly Mini-Rings Strip */}
      <div ref={weekStripRef} className="grid grid-cols-7 gap-1">
        {weekDays.map((wd) => {
          const isSelected = wd.iso === selectedDate;
          const ratios = getRatios(wd.iso);
          return (
            <button
              key={wd.iso}
              type="button"
              onClick={(e) => {
                springTap(e.currentTarget);
                setSelectedDate(wd.iso);
                onSelectDone?.();
              }}
              className={`flex flex-col items-center gap-1 rounded-[14px] py-2 transition ${
                isSelected
                  ? "border border-white/20 bg-white/[0.13] shadow-[inset_0_1px_0_rgba(255,255,255,0.24)]"
                  : "border border-transparent hover:bg-white/[0.06]"
              }`}
            >
              <span
                className={`text-[11px] font-semibold ${
                  isSelected ? "text-white" : "text-[#98989F]"
                }`}
              >
                {wd.label}
              </span>
              <MiniActivityRing moveRatio={ratios.move} proteinRatio={ratios.protein} size={28} />
              <span
                className={`tabular-nums-strict text-[11px] font-semibold ${
                  isSelected ? "text-[#0A84FF]" : "text-[#6E6E73]"
                }`}
              >
                {wd.dayNum}
              </span>
            </button>
          );
        })}
      </div>

      {/* Expandable Full Month Calendar */}
      {showMonth && (
        <div ref={monthPanelRef} className="mt-4 border-t border-white/[0.09] pt-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-[14px] font-semibold text-white">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => shiftMonth(-1)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#98989F] hover:bg-white/10 hover:text-white"
                aria-label="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => shiftMonth(1)}
                className="flex h-7 w-7 items-center justify-center rounded-full text-[#98989F] hover:bg-white/10 hover:text-white"
                aria-label="Next month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[#6E6E73]">
            {DAY_HEADERS.map((d, idx) => (
              <span key={idx} className="py-1">
                {d}
              </span>
            ))}
          </div>

          <div className="mt-1 grid grid-cols-7 gap-1">
            {Array.from({ length: leadingBlanks }).map((_, i) => (
              <span key={`blank-${i}`} />
            ))}
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
              const isSelected = iso === selectedDate;
              const ratios = getRatios(iso);
              const hasLogs = ratios.move > 0;
              return (
                <button
                  key={iso}
                  data-month-cell
                  type="button"
                  onClick={() => {
                    setSelectedDate(iso);
                    onSelectDone?.();
                  }}
                  className={`tabular-nums-strict relative flex h-9 flex-col items-center justify-center rounded-[10px] text-[12px] font-semibold transition ${
                    isSelected
                      ? "ios-glass-prominent text-white"
                      : hasLogs
                        ? "border border-white/10 bg-white/[0.08] text-white hover:bg-white/[0.14]"
                        : "text-[#98989F] hover:bg-white/[0.06]"
                  }`}
                >
                  <span>{day}</span>
                  {hasLogs && !isSelected && (
                    <span
                      className="mt-0.5 h-1 w-1 rounded-full"
                      style={{
                        backgroundColor:
                          ratios.move > 1.15
                            ? "#FF453A"
                            : ratios.move >= 0.8
                              ? "#92E82A"
                              : "#FA114F",
                      }}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
