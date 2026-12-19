import React, { useEffect, useMemo, useRef, useState } from "react";
import { animate, spring, stagger } from "animejs";
import { Plus, X } from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { animateGlassThumb, prefersReducedMotion, springTap } from "@/lib/client/apple-motion";
import { calculateBmi, GOAL_TYPE_PRESETS } from "@/lib/nutrition/goals";
import { getLatestWeightEntry } from "@/lib/nutrition/profile-sync";
import { AnimatedNumber } from "./AnimatedNumber";
import { GLASS_ATTR } from "./LiquidGlassStage";

type RangeKey = "week" | "month" | "year" | "all";
const RANGES: Array<{ id: RangeKey; label: string }> = [
  { id: "week", label: "W" },
  { id: "month", label: "M" },
  { id: "year", label: "Y" },
  { id: "all", label: "All" },
];

export function WeightTrendCard() {
  const { diary, addWeight, setGoalModalOpen } = useDiary();
  const [range, setRange] = useState<RangeKey>("month");
  const [adding, setAdding] = useState(false);
  const [val, setVal] = useState("");

  const formRef = useRef<HTMLFormElement | null>(null);
  const segThumbRef = useRef<HTMLDivElement | null>(null);
  const lineRef = useRef<SVGPolylineElement | null>(null);
  const chartSvgRef = useRef<SVGSVGElement | null>(null);

  const weights = useMemo(() => diary?.weights ?? [], [diary]);
  const targetKg = diary?.profile.target_weight_kg ?? 68;
  const heightCm = diary?.profile.height_cm ?? 175;
  const goalType = diary?.profile.goal_type ?? "weight_loss";
  const latestWeight = useMemo(() => getLatestWeightEntry(weights), [weights]);
  const currentKg = diary?.profile.weight_kg ?? latestWeight?.weight_kg ?? 74.2;
  const bmi = useMemo(() => calculateBmi(currentKg, heightCm), [currentKg, heightCm]);
  const goalPreset = GOAL_TYPE_PRESETS[goalType];

  useEffect(() => {
    const activeIndex = RANGES.findIndex((r) => r.id === range);
    return animateGlassThumb(segThumbRef.current, Math.max(0, activeIndex), RANGES.length);
  }, [range]);

  useEffect(() => {
    if (!adding || !formRef.current || prefersReducedMotion()) return;
    const anim = animate(formRef.current, {
      opacity: [0, 1],
      translateY: [-8, 0],
      scale: [0.98, 1],
      ease: spring({ stiffness: 280, damping: 24 }),
    });
    return () => {
      anim.pause();
    };
  }, [adding]);

  const filtered = useMemo(() => {
    const now = Date.now();
    const dayMs = 86_400_000;
    const cutoff =
      range === "week"
        ? now - 7 * dayMs
        : range === "month"
          ? now - 31 * dayMs
          : range === "year"
            ? now - 365 * dayMs
            : 0;
    const sorted = weights
      .slice()
      .sort((a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime());
    const list = sorted.filter((w) => new Date(w.recorded_at).getTime() >= cutoff);
    return list.length > 0 ? list : sorted.slice(-6);
  }, [range, weights]);

  const W = 320;
  const H = 108;
  const padX = 14;
  const padY = 14;
  const vals = [...filtered.map((p) => p.weight_kg), targetKg];
  const minVal = Math.min(...vals) - 1;
  const maxVal = Math.max(...vals) + 1;
  const span = Math.max(1, maxVal - minVal);

  const toY = (kg: number) => H - padY - ((kg - minVal) / span) * (H - padY * 2);
  const points = filtered.map((p, i) => {
    const x =
      filtered.length === 1
        ? W / 2
        : padX + (i / (filtered.length - 1)) * (W - padX * 2);
    return { x, y: toY(p.weight_kg), kg: p.weight_kg };
  });

  const polyline = points.map((p) => `${p.x},${p.y}`).join(" ");
  const targetY = toY(targetKg);

  // Anime.js SVG line draw + staggered data point pop whenever range or weights change
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const anims: Array<{ pause: () => void }> = [];

    const polyEl = lineRef.current;
    if (polyEl && typeof polyEl.getTotalLength === "function") {
      const len = polyEl.getTotalLength();
      if (len > 0) {
        polyEl.style.strokeDasharray = `${len}`;
        anims.push(
          animate(polyEl, {
            strokeDashoffset: [len, 0],
            duration: 540,
            ease: "outExpo",
          })
        );
      }
    }

    if (chartSvgRef.current) {
      const dots = chartSvgRef.current.querySelectorAll<SVGCircleElement>("[data-weight-dot]");
      if (dots.length > 0) {
        anims.push(
          animate(dots, {
            opacity: [0, 1],
            delay: stagger(45, { start: 120 }),
            duration: 280,
            ease: "outQuad",
          })
        );
      }
    }

    return () => {
      anims.forEach((a) => a.pause());
    };
  }, [polyline]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(val);
    if (!Number.isFinite(num) || num < 25 || num > 350) return;
    addWeight(num);
    setVal("");
    setAdding(false);
  };

  const bmiInkVar =
    bmi.color === "#30D158"
      ? "var(--apple-green)"
      : bmi.color === "#00D4FF"
        ? "var(--fitness-stand)"
        : bmi.color === "#FF9F0A"
          ? "var(--apple-orange)"
          : bmi.color === "#FA114F"
            ? "var(--fitness-move)"
            : "var(--apple-red)";

  return (
    <section {...GLASS_ATTR} className="ios-glass-card rounded-[24px] p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[14px] font-medium text-[#98989F]">Body Weight</p>
          <div className="mt-0.5 flex items-baseline gap-2">
            <p className="font-rounded tabular-nums-strict text-[24px] font-bold leading-tight text-white">
              <AnimatedNumber value={currentKg} decimals={1} suffix=" kg" />
            </p>
            <span className="text-[13px] font-medium text-[#30D158]">
              Goal {targetKg.toFixed(1)} kg
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            springTap(e.currentTarget);
            setAdding((v) => !v);
          }}
          className="ios-glass-pill inline-flex h-8 items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-[#0A84FF]"
        >
          {adding ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
          <span>{adding ? "Cancel" : "Add"}</span>
        </button>
      </div>

      {adding && (
        <form ref={formRef} onSubmit={handleAdd} className="mt-3 flex gap-2">
          <input
            type="number"
            step="0.1"
            min="25"
            max="350"
            value={val}
            onChange={(e) => setVal(e.target.value)}
            placeholder={`${currentKg.toFixed(1)} kg`}
            className="ios-glass-input h-10 flex-1 rounded-[12px] px-3.5 text-[14px] font-medium text-white placeholder:text-[#6E6E73] focus:outline-none"
            autoFocus
          />
          <button
            type="submit"
            className="ios-glass-prominent h-10 rounded-[12px] px-4 text-[14px] font-semibold text-white"
          >
            Save
          </button>
        </form>
      )}

      {/* BMI & Active Body Goal Strip */}
      <div className="ios-glass-surface mt-3.5 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-rounded tabular-nums-strict text-[14px] font-bold text-white">
              BMI {bmi.bmi.toFixed(1)}
            </span>
            <span
              className="rounded-full px-2 py-0.5 text-[11px] font-bold"
              style={{
                backgroundColor: `color-mix(in srgb, ${bmiInkVar} 18%, transparent)`,
                color: bmiInkVar,
              }}
            >
              {bmi.label}
            </span>
          </div>
          <button
            type="button"
            onClick={(e) => {
              springTap(e.currentTarget);
              setGoalModalOpen(true);
            }}
            className="ios-glass-pill rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
          >
            {goalPreset.label}
          </button>
        </div>
        <p className="tabular-nums-strict mt-1 text-[11px] text-[#98989F]">
          Healthy {bmi.healthyRangeKg.min}–{bmi.healthyRangeKg.max} kg · BMI suggests{" "}
          <span style={{ color: bmiInkVar }} className="font-semibold">
            {GOAL_TYPE_PRESETS[bmi.recommendedGoal].label}
          </span>
        </p>
      </div>

      {/* Authentic iOS Liquid Glass Segmented Control with Sliding Thumb */}
      <div className="ios-glass-surface relative mt-4 rounded-[12px] p-1">
        <div className="pointer-events-none absolute inset-1">
          <div
            ref={segThumbRef}
            className="h-full w-1/4 rounded-[8px] border border-white/20 bg-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
          />
        </div>
        <div className="relative z-10 grid grid-cols-4">
          {RANGES.map((r) => {
            const active = range === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setRange(r.id)}
                className={`rounded-[8px] py-1.5 text-[13px] font-semibold transition ${
                  active ? "text-white" : "text-[#98989F] hover:text-white"
                }`}
              >
                {r.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Clear Glass Weight Plot with Anime.js Line Draw */}
      <div className="ios-glass-surface mt-3 p-3">
        <svg ref={chartSvgRef} viewBox={`0 0 ${W} ${H}`} className="h-[108px] w-full overflow-visible">
          <line
            x1={padX}
            y1={targetY}
            x2={W - padX}
            y2={targetY}
            stroke="#30D158"
            strokeOpacity="0.6"
            strokeDasharray="4 4"
            strokeWidth="1.5"
          />
          {points.length > 1 && (
            <polyline
              ref={lineRef}
              fill="none"
              stroke="#0A84FF"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={polyline}
            />
          )}
          {points.map((pt, i) => (
            <circle
              key={i}
              data-weight-dot
              cx={pt.x}
              cy={pt.y}
              r={i === points.length - 1 ? 4.5 : 3}
              fill={i === points.length - 1 ? "#0A84FF" : "#FFFFFF"}
              stroke="#141418"
              strokeWidth="1.75"
            />
          ))}
        </svg>
      </div>
    </section>
  );
}
