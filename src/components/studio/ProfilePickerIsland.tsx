import React, { useEffect, useRef, useState } from "react";
import { animate, spring, stagger } from "animejs";
import { ChevronRight, KeyRound, Loader2 } from "lucide-react";
import { prefersReducedMotion, springTap } from "@/lib/client/apple-motion";
import type { AuthUser } from "@/types/nutrition";
import { GLASS_ATTR, LiquidGlassStage } from "./LiquidGlassStage";

interface ProfilePickerIslandProps {
  initialUser: AuthUser | null;
  members: AuthUser[];
  aiLive: boolean;
  aiProvider: string;
  allowDemoQuickLogin?: boolean;
}

const AVATAR_TINTS = ["#FA114F", "#0A84FF"] as const;

export function ProfilePickerIsland({
  initialUser,
  members,
  aiLive,
  aiProvider,
  allowDemoQuickLogin = false,
}: ProfilePickerIslandProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pinModeUser, setPinModeUser] = useState<AuthUser | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const emblemRef = useRef<SVGSVGElement | null>(null);
  const emblemBoxRef = useRef<HTMLDivElement | null>(null);
  const pinCardRef = useRef<HTMLFormElement | null>(null);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  const displayMembers: AuthUser[] =
    members.length >= 2
      ? members
      : [
          { id: "user_1", name: "V", username: "v", avatar: "V", role: "member" },
          { id: "user_2", name: "K", username: "k", avatar: "K", role: "member" },
        ];

  // Anime.js v5 spring cascade + concentric Activity Ring draw on mount
  useEffect(() => {
    if (prefersReducedMotion()) return;

    const anims: Array<{ pause: () => void }> = [];

    if (containerRef.current) {
      const items = containerRef.current.querySelectorAll<HTMLElement>("[data-apple-reveal]");
      if (items.length > 0) {
        anims.push(
          animate(items, {
            translateY: [20, 0],
            scale: [0.97, 1],
            opacity: [0, 1],
            delay: stagger(65),
            ease: spring({ stiffness: 210, damping: 24, mass: 1 }),
          })
        );
      }
    }

    if (emblemBoxRef.current) {
      anims.push(
        animate(emblemBoxRef.current, {
          scale: [0.85, 1],
          opacity: [0, 1],
          ease: spring({ stiffness: 240, damping: 20 }),
        })
      );
    }

    if (emblemRef.current) {
      const rings = emblemRef.current.querySelectorAll<SVGCircleElement>("[data-ring-arc]");
      rings.forEach((ring, i) => {
        const targetOffset = Number(ring.dataset.targetOffset ?? "0");
        const fullCircumference = Number(ring.dataset.circumference ?? "120");
        anims.push(
          animate(ring, {
            strokeDashoffset: [fullCircumference, targetOffset],
            delay: 140 + i * 95,
            ease: spring({ stiffness: 145, damping: 20, mass: 1 }),
          })
        );
      });
    }

    return () => {
      anims.forEach((a) => a.pause());
    };
  }, []);

  // Focus and animate PIN glass card when opened
  useEffect(() => {
    if (!pinModeUser) return;
    pinInputRef.current?.focus();
    if (!pinCardRef.current || prefersReducedMotion()) return;
    const anim = animate(pinCardRef.current, {
      opacity: [0, 1],
      translateY: [-8, 0],
      scale: [0.97, 1],
      ease: spring({ stiffness: 280, damping: 24 }),
    });
    return () => {
      anim.pause();
    };
  }, [pinModeUser]);

  const signInAndEnter = async (member: AuthUser, enteredPin: string) => {
    setBusyId(member.id);
    setError(null);
    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: member.username, pin: enteredPin }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setPinModeUser(member);
        setPin("");
        setError(data.error || "Invalid profile or PIN.");
        setBusyId(null);
        return;
      }
      window.location.href = "/app";
    } catch {
      setError("Could not reach the server. Please try again.");
      setBusyId(null);
    }
  };

  const quickDemoEnter = async (member: AuthUser) => {
    setBusyId(member.id);
    setError(null);
    try {
      const res = await fetch("/api/v1/auth/demo-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: member.username }),
      });
      if (!res.ok) {
        setPinModeUser(member);
        setBusyId(null);
        return;
      }
      window.location.href = "/app";
    } catch {
      setError("Could not reach the server. Please try again.");
      setBusyId(null);
    }
  };

  const handleMemberTap = (member: AuthUser, el: HTMLButtonElement) => {
    if (busyId) return;
    springTap(el);
    if (initialUser?.id === member.id) {
      window.location.href = "/app";
      return;
    }
    if (allowDemoQuickLogin) {
      void quickDemoEnter(member);
      return;
    }
    setPinModeUser(member);
    setPin("");
    setError(null);
  };

  const handlePinChange = (raw: string) => {
    const cleaned = raw.replace(/\s+/g, "").slice(0, 32);
    setPin(cleaned);
    setError(null);
  };

  const handleCustomPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinModeUser || !pin.trim() || busyId) return;
    await signInAndEnter(pinModeUser, pin.trim());
  };

  const emblemRings = [
    { r: 26, color: "#FA114F", track: "rgba(250, 17, 79, 0.24)", pct: 0.84 },
    { r: 19, color: "#92E82A", track: "rgba(146, 232, 42, 0.22)", pct: 0.72 },
    { r: 12, color: "#00D4FF", track: "rgba(0, 212, 255, 0.22)", pct: 0.64 },
  ];

  return (
    <LiquidGlassStage>
      <main className="relative z-10 flex min-h-screen items-center justify-center px-4 py-10">
        <div ref={containerRef} className="w-full max-w-[440px]">
          {/* Zerowing Liquid Glass Concentric 3-Ring Emblem */}
          <div data-apple-reveal className="mb-8 flex flex-col items-center text-center">
            <div
              ref={emblemBoxRef}
              {...GLASS_ATTR}
              className="ios-glass-card mb-5 flex h-20 w-20 items-center justify-center rounded-[24px]"
            >
              <svg
                ref={emblemRef}
                width="56"
                height="56"
                viewBox="0 0 64 64"
                className="-rotate-90"
                aria-hidden="true"
              >
                {emblemRings.map((ring) => {
                  const circ = 2 * Math.PI * ring.r;
                  const targetOffset = circ * (1 - ring.pct);
                  return (
                    <g key={ring.r}>
                      <circle
                        cx="32"
                        cy="32"
                        r={ring.r}
                        fill="none"
                        stroke={ring.track}
                        strokeWidth="5.2"
                      />
                      <circle
                        data-ring-arc
                        data-circumference={circ.toFixed(2)}
                        data-target-offset={targetOffset.toFixed(2)}
                        cx="32"
                        cy="32"
                        r={ring.r}
                        fill="none"
                        stroke={ring.color}
                        strokeWidth="5.2"
                        strokeLinecap="round"
                        strokeDasharray={circ}
                        strokeDashoffset={targetOffset}
                      />
                    </g>
                  );
                })}
              </svg>
            </div>

            <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-[#98989F]">
              My Calorie
            </p>
            <h1 className="mt-1.5 text-[32px] font-bold leading-tight tracking-[-0.025em] text-white">
              Who&apos;s tracking today?
            </h1>
            <p className="mt-2 max-w-[340px] text-[15px] leading-snug text-[#98989F]">
              Log Indian and everyday meals in plain language. Close your daily nutrition rings.
            </p>
          </div>

          {/* Prominent Zerowing Liquid Glass Continue CTA */}
          {initialUser && (
            <div data-apple-reveal className="mb-4">
              <a
                {...GLASS_ATTR}
                href="/app"
                className="ios-glass-prominent flex h-[52px] w-full items-center justify-between rounded-[18px] px-5 text-[16px] font-semibold text-white"
              >
                <span>Continue as {initialUser.name}</span>
                <ChevronRight className="h-5 w-5 opacity-90" />
              </a>
            </div>
          )}

          {/* Zerowing Liquid Glass Profile Card */}
          <div data-apple-reveal {...GLASS_ATTR} className="ios-glass-card overflow-hidden rounded-[24px]">
            <div className="px-4 pb-2 pt-3.5">
              <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#98989F]">
                Profiles
              </p>
            </div>

            <div className="divide-y divide-white/[0.09]">
              {displayMembers.map((member, idx) => {
                const isCurrent = initialUser?.id === member.id;
                const isSelected = pinModeUser?.id === member.id;
                const isBusy = busyId === member.id;
                const tint = AVATAR_TINTS[idx % AVATAR_TINTS.length];

                return (
                  <button
                    key={member.id}
                    type="button"
                    disabled={busyId !== null}
                    onClick={(e) => handleMemberTap(member, e.currentTarget)}
                    className={`flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-white/[0.07] active:bg-white/[0.11] disabled:opacity-60 ${
                      isSelected ? "bg-white/[0.07]" : ""
                    }`}
                  >
                    <div className="flex items-center gap-3.5">
                      <span
                        className="text-on-accent flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[14px] font-bold text-white shadow-inner ring-1 ring-white/25"
                        style={{ backgroundColor: tint }}
                      >
                        {isBusy ? (
                          <Loader2 className="h-5 w-5 animate-spin text-white" />
                        ) : (
                          member.avatar
                        )}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-[17px] font-semibold tracking-[-0.01em] text-white">
                            {member.name}
                          </span>
                          {isCurrent && (
                            <span className="rounded-full bg-[#30D158]/20 px-2 py-0.5 text-[11px] font-semibold text-[#30D158] ring-1 ring-[#30D158]/30">
                              Signed In
                            </span>
                          )}
                        </div>
                        <p className="text-[13px] text-[#A8A8B3]">
                          {isCurrent
                            ? "Tap to open Summary"
                            : allowDemoQuickLogin
                              ? "Tap for local quick sign-in"
                              : "Tap to enter PIN"}
                        </p>
                      </div>
                    </div>

                    <ChevronRight className="h-5 w-5 shrink-0 text-white/35" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Collapsible Auto-Submit PIN Entry */}
          {pinModeUser && (
            <form
              ref={pinCardRef}
              {...GLASS_ATTR}
              onSubmit={handleCustomPinSubmit}
              className="ios-glass-card mt-3.5 rounded-[24px] p-4"
            >
              <div className="mb-2.5 flex items-center justify-between">
                <label htmlFor="custom-pin" className="text-[13px] font-semibold text-[#A8A8B3]">
                  Enter PIN for {pinModeUser.name}
                </label>
                <div className="flex gap-1.5">
                  {displayMembers.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setPinModeUser(m);
                        setPin("");
                        setError(null);
                      }}
                      className={`rounded-full px-2.5 py-0.5 text-[12px] font-medium transition ${
                        pinModeUser.id === m.id
                          ? "bg-white/15 text-white ring-1 ring-white/20"
                          : "text-[#A8A8B3] hover:text-white"
                      }`}
                    >
                      {m.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A8A8B3]" />
                  <input
                    ref={pinInputRef}
                    id="custom-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={pin}
                    onChange={(e) => handlePinChange(e.target.value)}
                    placeholder="4-digit PIN"
                    className="ios-glass-input h-11 w-full rounded-[14px] pl-10 pr-3.5 text-[15px] font-medium tracking-widest text-white placeholder:tracking-normal placeholder:text-[#8E8E98] focus:outline-none"
                    autoFocus
                    required
                  />
                </div>
                <button
                  type="submit"
                  disabled={busyId !== null || !pin.trim()}
                  className="ios-glass-prominent h-11 rounded-[14px] px-5 text-[15px] font-semibold text-white disabled:opacity-50"
                >
                  Unlock
                </button>
              </div>
            </form>
          )}

          {error && (
            <p
              role="alert"
              aria-live="polite"
              className="mt-3 rounded-[16px] border border-[#FF453A]/30 bg-[#FF453A]/15 px-4 py-2.5 text-[13px] font-medium text-[#FF6961] backdrop-blur-md"
            >
              {error}
            </p>
          )}

          {/* Secondary Pill Action */}
          <div data-apple-reveal className="mt-5 flex items-center justify-center px-1 text-[14px]">
            <button
              {...GLASS_ATTR}
              type="button"
              onClick={(e) => {
                springTap(e.currentTarget);
                setPinModeUser((prev) => (prev ? null : displayMembers[0]));
                setPin("");
                setError(null);
              }}
              className="ios-glass-pill rounded-full px-5 py-2 font-medium text-[#A8A8B3] hover:text-white"
            >
              {pinModeUser ? "Hide PIN" : "Enter PIN"}
            </button>
          </div>

          {/* Minimal Grounding Caption */}
          <div
            data-apple-reveal
            className="mt-8 flex items-center justify-center gap-2 text-[12px] text-[#6E6E73]"
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: aiLive ? "#30D158" : "#0A84FF" }}
            />
            <span>
              {aiLive
                ? `AI Ready (${aiProvider}) · Indian IFCT + USDA`
                : "Indian IFCT + USDA Nutrition Engine"}
            </span>
          </div>
        </div>
      </main>
    </LiquidGlassStage>
  );
}
