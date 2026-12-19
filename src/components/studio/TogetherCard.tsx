import React, { useEffect, useRef, useState } from "react";
import { animate, spring } from "animejs";
import { Flame, Heart } from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { prefersReducedMotion } from "@/lib/client/apple-motion";
import type { PartnerSummary } from "@/lib/storage";
import { GLASS_ATTR } from "./LiquidGlassStage";

function PartnerMiniRings({
  moveRatio,
  proteinRatio,
  waterRatio,
}: {
  moveRatio: number;
  proteinRatio: number;
  waterRatio: number;
}) {
  const rings = [
    { r: 18, color: "#FA114F", track: "rgba(250,17,79,0.22)", ratio: moveRatio },
    { r: 13, color: "#92E82A", track: "rgba(146,232,42,0.20)", ratio: proteinRatio },
    { r: 8, color: "#00D4FF", track: "rgba(0,212,255,0.20)", ratio: waterRatio },
  ];

  return (
    <svg width="46" height="46" viewBox="0 0 44 44" className="shrink-0 -rotate-90" aria-hidden="true">
      {rings.map((ring) => {
        const circ = 2 * Math.PI * ring.r;
        const clamped = Math.min(1, Math.max(0.04, ring.ratio));
        const targetOffset = circ * (1 - clamped);
        return (
          <g key={ring.r}>
            <circle cx="22" cy="22" r={ring.r} fill="none" stroke={ring.track} strokeWidth="3.6" />
            <circle
              data-partner-ring
              data-circ={circ.toFixed(2)}
              data-target={targetOffset.toFixed(2)}
              cx="22"
              cy="22"
              r={ring.r}
              fill="none"
              stroke={ring.color}
              strokeWidth="3.6"
              strokeLinecap="round"
              strokeDasharray={circ}
              strokeDashoffset={targetOffset}
            />
          </g>
        );
      })}
    </svg>
  );
}

export function TogetherCard({ expanded = false }: { expanded?: boolean }) {
  const { currentUser, lastSyncedAt } = useDiary();
  const [partners, setPartners] = useState<PartnerSummary[]>([]);
  const [cheers, setCheers] = useState<Record<string, number>>({});
  const [syncOk, setSyncOk] = useState<boolean>(true);
  const [cheerHint, setCheerHint] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const userEpochRef = useRef(0);
  const cheerSeqRef = useRef<Record<string, number>>({});

  useEffect(() => {
    userEpochRef.current += 1;
    setCheers({});
    setCheerHint(null);
  }, [currentUser?.id]);

  useEffect(() => {
    let active = true;
    const epoch = userEpochRef.current;
    fetch("/api/v1/together")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((d: { partners?: PartnerSummary[] }) => {
        if (!active || epoch !== userEpochRef.current) return;
        setSyncOk(true);
        const list = d.partners ?? [];
        setPartners(list);
        const serverCheers: Record<string, number> = {};
        for (const p of list) {
          serverCheers[p.id] = p.today_cheers ?? 0;
        }
        setCheers(serverCheers);
      })
      .catch(() => {
        if (active && epoch === userEpochRef.current) setSyncOk(false);
      });
    return () => {
      active = false;
    };
  }, [currentUser, lastSyncedAt]);

  // Animate partner concentric Activity Rings smoothly when partner data arrives
  useEffect(() => {
    if (!listRef.current || partners.length === 0 || prefersReducedMotion()) return;
    const arcs = listRef.current.querySelectorAll<SVGCircleElement>("[data-partner-ring]");
    if (!arcs.length) return;
    const anims: Array<{ pause: () => void }> = [];
    arcs.forEach((arc, i) => {
      const circ = Number(arc.dataset.circ ?? "100");
      const target = Number(arc.dataset.target ?? "0");
      anims.push(
        animate(arc, {
          strokeDashoffset: [circ, target],
          delay: i * 50,
          ease: spring({ stiffness: 165, damping: 21 }),
        })
      );
    });
    return () => {
      anims.forEach((a) => a.pause());
    };
  }, [partners]);

  const triggerCheer = (id: string, target: HTMLButtonElement) => {
    setCheerHint(null);
    const epoch = userEpochRef.current;
    const seq = (cheerSeqRef.current[id] ?? 0) + 1;
    cheerSeqRef.current[id] = seq;
    setCheers((prev) => ({ ...prev, [id]: (prev[id] ?? 0) + 1 }));
    if (currentUser) {
      void fetch("/api/v1/together/cheer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target_id: id }),
      })
        .then(async (r) => {
          if (epoch !== userEpochRef.current) return;
          if (!r.ok) {
            setCheers((prev) => ({ ...prev, [id]: Math.max(0, (prev[id] ?? 1) - 1) }));
            const body = await r.json().catch(() => null);
            setCheerHint(
              (body && typeof body.error === "string" && body.error) ||
                "Could not send cheer right now."
            );
            return;
          }
          const data = (await r.json()) as { today_cheers?: number };
          if (
            cheerSeqRef.current[id] === seq &&
            typeof data.today_cheers === "number"
          ) {
            setCheers((prev) => ({ ...prev, [id]: data.today_cheers! }));
          }
        })
        .catch(() => {
          if (epoch !== userEpochRef.current) return;
          setCheers((prev) => ({ ...prev, [id]: Math.max(0, (prev[id] ?? 1) - 1) }));
          setCheerHint("Offline — cheer not saved.");
        });
    }
    if (prefersReducedMotion()) return;
    animate(target, {
      scale: [1, 1.18, 0.96, 1],
      translateY: [0, -3, 0],
      ease: spring({ stiffness: 360, damping: 14 }),
    });
  };

  return (
    <section {...GLASS_ATTR} className="ios-glass-card rounded-[24px] p-5">
      <div className="mb-3.5 flex items-center justify-between">
        <h2 className="text-[17px] font-bold tracking-[-0.015em] text-white">Sharing</h2>
        <span
          className={`ios-glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
            syncOk ? "text-[#30D158]" : "text-[#FF9F0A]"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${syncOk ? "bg-[#30D158]" : "bg-[#FF9F0A]"}`}
          />
          {syncOk ? "Synced" : "Offline"}
        </span>
      </div>

      {cheerHint && (
        <p className="mb-2.5 rounded-[12px] border border-[#FF9F0A]/30 bg-[#FF9F0A]/15 px-3 py-1.5 text-[12px] font-medium text-[#FFD60A]">
          {cheerHint}
        </p>
      )}

      <div ref={listRef} className="space-y-3">
        {partners.map((p) => {
          const moveRatio = p.sharing_enabled
            ? p.today_calories / Math.max(1, p.daily_calorie_target)
            : 0;
          const proteinRatio = p.sharing_enabled
            ? p.today_protein_g / Math.max(1, p.protein_target_g || 140)
            : 0;
          const waterRatio = p.sharing_enabled
            ? p.water_ml / Math.max(1, p.water_goal_ml || 2500)
            : 0;
          const cheerCount = cheers[p.id] ?? p.today_cheers ?? 0;

          return (
            <div key={p.id} className="ios-glass-surface p-3.5">
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-3">
                  <PartnerMiniRings
                    moveRatio={moveRatio}
                    proteinRatio={proteinRatio}
                    waterRatio={waterRatio}
                  />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <p className="text-[15px] font-semibold text-white">{p.name}</p>
                      {currentUser?.id === p.id && (
                        <span className="rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-[#A8A8B3]">
                          You
                        </span>
                      )}
                    </div>
                    {p.sharing_enabled ? (
                      <p className="tabular-nums-strict text-[13px] font-medium">
                        <span className="text-[#FA114F]">{p.today_calories}</span>
                        <span className="text-[#A8A8B3]">/{p.daily_calorie_target} cal</span>
                        <span className="mx-1.5 text-[#8E8E98]">·</span>
                        <span className="text-[#92E82A]">P {p.today_protein_g}g</span>
                      </p>
                    ) : (
                      <p className="text-[12px] text-[#A8A8B3]">Sharing paused</p>
                    )}
                  </div>
                </div>

                {p.sharing_enabled && (
                  <button
                    type="button"
                    onClick={(e) => triggerCheer(p.id, e.currentTarget)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#FA114F]/35 bg-[#FA114F]/20 px-3 text-[12px] font-semibold text-[#FA114F] shadow-[inset_0_1px_0_rgba(255,255,255,0.24)] backdrop-blur-md transition hover:bg-[#FA114F]/30"
                  >
                    <Heart className="h-3.5 w-3.5 fill-current" />
                    <span>{cheerCount > 0 ? cheerCount : "Cheer"}</span>
                  </button>
                )}
              </div>

              {p.sharing_enabled && (
                <div className="mt-2.5 flex items-center gap-3 text-[12px] font-medium text-[#98989F]">
                  <span className="inline-flex items-center gap-1 text-white">
                    <Flame className="h-3.5 w-3.5 text-[#FF9F0A]" /> {p.streak_days}d streak
                  </span>
                  <span>+{p.today_exercise_kcal} burn</span>
                  <span className="text-[#00D4FF]">{p.water_ml} mL</span>
                </div>
              )}

              {expanded && p.recent_meals.length > 0 && (
                <div className="mt-2.5 space-y-1 border-t border-white/[0.08] pt-2">
                  {p.recent_meals.slice(0, 3).map((m, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between text-[12px] text-[#98989F]"
                    >
                      <span className="truncate pr-2">{m.title}</span>
                      <span className="tabular-nums-strict shrink-0 font-semibold text-white">
                        {m.calories_kcal} cal
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
