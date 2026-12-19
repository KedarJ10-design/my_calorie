import React, { useEffect, useRef } from "react";
import { animate } from "animejs";

interface AnimatedNumberProps {
  value: number;
  className?: string;
  suffix?: string;
  prefix?: string;
  decimals?: number;
}

/**
 * Pure Anime.js v5 smooth numeric counter (tabular-nums).
 */
export function AnimatedNumber({
  value,
  className = "",
  suffix = "",
  prefix = "",
  decimals = 0,
}: AnimatedNumberProps) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const prevRef = useRef<number>(value);

  useEffect(() => {
    const el = spanRef.current;
    if (!el) return;

    const format = (n: number) =>
      `${prefix}${decimals > 0 ? n.toFixed(decimals) : Math.round(n).toLocaleString()}${suffix}`;

    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      el.textContent = format(value);
      prevRef.current = value;
      return;
    }

    const state = { v: prevRef.current };
    const anim = animate(state, {
      v: value,
      duration: 420,
      ease: "outExpo",
      onUpdate: () => {
        el.textContent = format(state.v);
      },
    });
    prevRef.current = value;
    return () => {
      anim.pause();
    };
  }, [decimals, prefix, suffix, value]);

  const initial = `${prefix}${
    decimals > 0 ? value.toFixed(decimals) : Math.round(value).toLocaleString()
  }${suffix}`;

  return (
    <span ref={spanRef} className={`tabular-nums-strict ${className}`}>
      {initial}
    </span>
  );
}
