import React, { useEffect, useRef } from "react";
import { animate, spring } from "animejs";
import { Droplets, Minus } from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { prefersReducedMotion, springTap } from "@/lib/client/apple-motion";
import { AnimatedNumber } from "./AnimatedNumber";
import { GLASS_ATTR } from "./LiquidGlassStage";

export function HydrationCard() {
  const { diary, todayTotals, addWater } = useDiary();

  const waterMl = todayTotals.waterMl;
  const waterGoal = diary?.profile.water_goal_ml ?? 2750;
  const pct = Math.min(100, Math.round((waterMl / Math.max(1, waterGoal)) * 100));

  const barRef = useRef<HTMLDivElement | null>(null);
  const dropRef = useRef<HTMLSpanElement | null>(null);
  const prevPctRef = useRef<number>(pct);

  useEffect(() => {
    const el = barRef.current;
    if (!el) return;

    if (prefersReducedMotion()) {
      el.style.width = `${pct}%`;
      prevPctRef.current = pct;
      return;
    }

    const anim = animate(el, {
      width: [`${prevPctRef.current}%`, `${pct}%`],
      ease: spring({ stiffness: 175, damping: 22, mass: 1 }),
    });
    prevPctRef.current = pct;

    return () => {
      anim.pause();
    };
  }, [pct]);

  const handleWaterAdjust = (delta: number, btn: HTMLButtonElement) => {
    springTap(btn);
    addWater(delta);
    if (dropRef.current && !prefersReducedMotion()) {
      animate(dropRef.current, {
        scale: [1, 1.18, 1],
        rotate: delta > 0 ? [0, -10, 6, 0] : [0, 6, 0],
        ease: spring({ stiffness: 320, damping: 14 }),
      });
    }
  };

  return (
    <section {...GLASS_ATTR} className="ios-glass-card rounded-[24px] p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            ref={dropRef}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#00D4FF]/30 bg-[#00D4FF]/15 text-[#00D4FF]"
          >
            <Droplets className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[14px] font-medium text-[#98989F]">Water</p>
            <p className="font-rounded tabular-nums-strict flex items-baseline gap-1 text-[22px] font-bold leading-tight text-[#00D4FF]">
              <AnimatedNumber value={waterMl} />
              <span className="text-[15px] font-semibold text-[#98989F]">
                /{waterGoal} mL
              </span>
            </p>
          </div>
        </div>

        <span className="ios-glass-pill tabular-nums-strict rounded-full px-2.5 py-0.5 text-[12px] font-semibold text-[#98989F]">
          {pct}%
        </span>
      </div>

      {/* Liquid Glass Linear Fill Track */}
      <div
        className="mt-4 h-3 w-full overflow-hidden rounded-full border border-white/10 bg-[#00D4FF]/15 p-0.5"
        role="progressbar"
        aria-label="Daily water intake"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          ref={barRef}
          className="h-full rounded-full bg-[#00D4FF] shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Interactive Liquid Glass Controls */}
      <div className="mt-4 flex items-center gap-2">
        <button
          type="button"
          onClick={(e) => handleWaterAdjust(-250, e.currentTarget)}
          disabled={waterMl <= 0}
          className="ios-glass-pill flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#98989F] hover:text-white disabled:opacity-35"
          aria-label="Remove 250 mL water"
        >
          <Minus className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={(e) => handleWaterAdjust(250, e.currentTarget)}
          className="ios-glass-pill h-9 flex-1 rounded-full text-[13px] font-semibold text-white"
        >
          +250 mL
        </button>

        <button
          type="button"
          onClick={(e) => handleWaterAdjust(500, e.currentTarget)}
          className="h-9 flex-1 rounded-full border border-[#00D4FF]/35 bg-[#00D4FF]/20 text-[13px] font-semibold text-[#00D4FF] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] backdrop-blur-md transition hover:bg-[#00D4FF]/30 active:scale-[0.97]"
        >
          +500 mL
        </button>
      </div>
    </section>
  );
}
