import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { animate, spring } from "animejs";
import {
  Activity,
  BarChart2,
  ChevronLeft,
  ChevronRight,
  Flame,
  Leaf,
  Moon,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  TrendingUp,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { DiaryProvider, useDiary } from "@/context/DiaryContext";
import {
  animateGlassThumb,
  prefersReducedMotion,
  springTap,
  staggerGlassReveal,
} from "@/lib/client/apple-motion";
import type { AuthUser } from "@/types/nutrition";
import { GLASS_ATTR, LiquidGlassStage } from "./LiquidGlassStage";
import { HeroRingsCard } from "./HeroRingsCard";
import { SmartLogComposer } from "./SmartLogComposer";
import { MealTimeline } from "./MealTimeline";
import { HydrationCard } from "./HydrationCard";
import { SleepCard } from "./SleepCard";
import { WeightTrendCard } from "./WeightTrendCard";
import { CalendarCard } from "./CalendarCard";
import { TogetherCard } from "./TogetherCard";
const PhotoModal = lazy(() =>
  import("./modals/PhotoModal").then((m) => ({ default: m.PhotoModal }))
);
const VoiceModal = lazy(() =>
  import("./modals/VoiceModal").then((m) => ({ default: m.VoiceModal }))
);
const GoalModal = lazy(() =>
  import("./modals/GoalModal").then((m) => ({ default: m.GoalModal }))
);
const InsightsDrawer = lazy(() =>
  import("./modals/InsightsDrawer").then((m) => ({ default: m.InsightsDrawer }))
);
const ProfileSwitchModal = lazy(() =>
  import("./modals/ProfileSwitchModal").then((m) => ({ default: m.ProfileSwitchModal }))
);
const OnboardingModal = lazy(() =>
  import("./modals/OnboardingModal").then((m) => ({ default: m.OnboardingModal }))
);

type MobileTab = "summary" | "trends" | "sharing";

const MOBILE_TABS: Array<{ id: MobileTab; label: string; icon: typeof Activity; tint: string }> = [
  { id: "summary", label: "Summary", icon: Activity, tint: "var(--fitness-move)" },
  { id: "trends", label: "Trends", icon: TrendingUp, tint: "var(--apple-blue)" },
  { id: "sharing", label: "Sharing", icon: Users, tint: "var(--fitness-stand)" },
];

function formatLocalIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return formatLocalIso(dt);
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function TrackerShell() {
  const {
    currentUser,
    selectedDate,
    setSelectedDate,
    setLoginModalOpen,
    loginModalOpen = false,
    setGoalModalOpen,
    goalModalOpen = false,
    photoModalOpen = false,
    voiceModalOpen = false,
    companionOpen = false,
    needsOnboarding = false,
    openCompanion,
    loading,
    statusBanner,
    clearStatusBanner,
    canUndo = false,
    undoLastChange,
    syncConflict = false,
    resolveSyncConflict,
    theme = "dark",
    toggleTheme,
    calmMode = false,
    toggleCalmMode,
    currentStreakDays = 0,
    requestFocusComposer,
  } = useDiary();

  const [mobileTab, setMobileTab] = useState<MobileTab>("summary");
  const [drawerEverOpened, setDrawerEverOpened] = useState(false);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const tabThumbRef = useRef<HTMLDivElement | null>(null);
  const dateLabelRef = useRef<HTMLButtonElement | null>(null);

  const [todayIso, setTodayIso] = useState(() => formatLocalIso(new Date()));
  const anyModalOpen =
    loginModalOpen ||
    goalModalOpen ||
    photoModalOpen ||
    voiceModalOpen ||
    companionOpen ||
    needsOnboarding;

  useEffect(() => {
    if (companionOpen) setDrawerEverOpened(true);
  }, [companionOpen]);

  useEffect(() => {
    setTodayIso(formatLocalIso(new Date()));
  }, []);

  const headerDateCaption = useMemo(() => {
    try {
      const [y, m, d] = selectedDate.split("-").map(Number);
      return new Date(y, (m || 1) - 1, d || 1)
        .toLocaleDateString("en-US", {
          weekday: "long",
          month: "short",
          day: "numeric",
        })
        .toUpperCase();
    } catch {
      return selectedDate;
    }
  }, [selectedDate]);

  const stepperLabel = useMemo(() => {
    if (selectedDate === todayIso) return "Today";
    if (selectedDate === shiftIsoDate(todayIso, -1)) return "Yesterday";
    try {
      const [y, m, d] = selectedDate.split("-").map(Number);
      return new Date(y, (m || 1) - 1, d || 1).toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
      });
    } catch {
      return selectedDate;
    }
  }, [selectedDate, todayIso]);

  const mobileTitle =
    mobileTab === "summary"
      ? "Summary"
      : mobileTab === "trends"
        ? "Trends"
        : "Sharing";

  // Global power-user keyboard shortcuts (/, [, ], T, Cmd/Ctrl+Z)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (anyModalOpen) return;

      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === "z") {
        if (!isEditableEventTarget(e.target) && canUndo && undoLastChange) {
          e.preventDefault();
          undoLastChange();
        }
        return;
      }

      if (isEditableEventTarget(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "/") {
        e.preventDefault();
        setMobileTab("summary");
        requestFocusComposer?.();
      } else if (e.key === "[") {
        e.preventDefault();
        setSelectedDate(shiftIsoDate(selectedDate, -1));
      } else if (e.key === "]") {
        e.preventDefault();
        setSelectedDate(shiftIsoDate(selectedDate, 1));
      } else if (e.key.toLowerCase() === "t") {
        e.preventDefault();
        setSelectedDate(todayIso);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    anyModalOpen,
    canUndo,
    requestFocusComposer,
    selectedDate,
    setSelectedDate,
    todayIso,
    undoLastChange,
  ]);

  // Auto-dismiss non-conflict status toast after 6 seconds
  useEffect(() => {
    if (!statusBanner || syncConflict) return;
    const timer = window.setTimeout(() => clearStatusBanner(), 6000);
    return () => window.clearTimeout(timer);
  }, [clearStatusBanner, statusBanner, syncConflict]);

  // Staggered Anime.js card cascade once loaded
  useEffect(() => {
    if (loading) return;
    return staggerGlassReveal(gridRef.current, "[data-glass-card]", 55);
  }, [loading]);

  // Anime.js spring-gliding indicator on mobile floating tab bar
  useEffect(() => {
    const activeIndex = MOBILE_TABS.findIndex((t) => t.id === mobileTab);
    return animateGlassThumb(tabThumbRef.current, Math.max(0, activeIndex), MOBILE_TABS.length);
  }, [mobileTab]);

  // Subtle spring nudge on date stepper text when date shifts
  useEffect(() => {
    if (!dateLabelRef.current || prefersReducedMotion()) return;
    const anim = animate(dateLabelRef.current, {
      opacity: [0.4, 1],
      scale: [0.94, 1],
      ease: spring({ stiffness: 320, damping: 24 }),
    });
    return () => {
      anim.pause();
    };
  }, [selectedDate]);

  const avatarColor = currentUser?.id === "user_2" ? "#0A84FF" : "#FA114F";

  return (
    <>
      <LiquidGlassStage calm={calmMode}>
        <div className="relative z-10 min-h-screen pb-28 pt-2.5 lg:pb-14">
          {/* Floating Frosted Navbar — docks flush at top-0 on scroll (no top peek-through gap) */}
          <div className="sticky top-0 z-30 mx-auto max-w-[1180px] px-3 sm:px-6 lg:px-8">
            <header
              {...GLASS_ATTR}
              className="ios-glass-bar flex items-center justify-between gap-1 rounded-[22px] border px-2 py-2 sm:gap-3 sm:px-5 sm:py-2.5"
            >
              {/* Left: Mini Rings Emblem + Title + Streak Badge */}
              <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
                <a
                  href="/"
                  className="ios-glass-pill flex h-8 w-8 shrink-0 items-center justify-center rounded-full sm:h-10 sm:w-10"
                  aria-label="Back to Profile Picker"
                  title="Welcome Screen"
                >
                  <svg width="20" height="20" viewBox="0 0 32 32" className="-rotate-90 sm:h-[22px] sm:w-[22px]" aria-hidden="true">
                    <circle cx="16" cy="16" r="12" fill="none" stroke="#FA114F" strokeWidth="2.8" strokeLinecap="round" strokeDasharray="75.4" strokeDashoffset="14" />
                    <circle cx="16" cy="16" r="8.5" fill="none" stroke="#92E82A" strokeWidth="2.8" strokeLinecap="round" strokeDasharray="53.4" strokeDashoffset="16" />
                    <circle cx="16" cy="16" r="5" fill="none" stroke="#00D4FF" strokeWidth="2.8" strokeLinecap="round" strokeDasharray="31.4" strokeDashoffset="10" />
                  </svg>
                </a>
                <div className="min-w-0 leading-tight">
                  <p
                    suppressHydrationWarning
                    className="hidden truncate text-[10px] font-semibold tracking-[0.06em] text-[#A8A8B3] min-[420px]:block sm:text-[11px]"
                  >
                    {headerDateCaption}
                  </p>
                  <div className="flex min-w-0 items-center gap-2">
                    <h1 className="hidden text-[23px] font-bold tracking-[-0.025em] text-white lg:block">
                      Summary
                    </h1>
                    <h1 className="truncate text-[15px] font-bold tracking-[-0.025em] text-white sm:text-[20px] lg:hidden">
                      {mobileTitle}
                    </h1>
                    {currentStreakDays > 0 && (
                      <span
                        title={`${currentStreakDays}-day logging streak`}
                        className="tabular-nums-strict hidden items-center gap-1 rounded-full border border-[#FF9F0A]/30 bg-[#FF9F0A]/15 px-2 py-0.5 text-[11px] font-bold text-[#FF9F0A] sm:inline-flex"
                      >
                        <Flame className="h-3 w-3" />
                        {currentStreakDays}d
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Center: Date Stepper Capsule */}
              <div className="ios-glass-pill flex shrink-0 items-center gap-0.5 rounded-full p-0.5 sm:p-1">
                <button
                  type="button"
                  onClick={(e) => {
                    springTap(e.currentTarget);
                    setSelectedDate(shiftIsoDate(selectedDate, -1));
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#A8A8B3] transition hover:bg-white/10 hover:text-white sm:h-8 sm:w-8"
                  aria-label="Previous day"
                  title="Previous day ([)"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <button
                  ref={dateLabelRef}
                  type="button"
                  suppressHydrationWarning
                  onClick={() => setSelectedDate(todayIso)}
                  className="min-w-[46px] rounded-full px-1 py-1 text-center text-[11px] font-semibold text-white transition hover:bg-white/10 min-[380px]:min-w-[54px] min-[380px]:px-1.5 min-[380px]:text-[12px] sm:min-w-[82px] sm:px-2 sm:text-[13px]"
                  title="Jump to Today (T)"
                >
                  {stepperLabel}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    springTap(e.currentTarget);
                    setSelectedDate(shiftIsoDate(selectedDate, 1));
                  }}
                  className="flex h-7 w-7 items-center justify-center rounded-full text-[#A8A8B3] transition hover:bg-white/10 hover:text-white sm:h-8 sm:w-8"
                  aria-label="Next day"
                  title="Next day (])"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              {/* Right: Calm/Theme Controls, Insights, Goals & Profile */}
              <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    springTap(e.currentTarget);
                    toggleCalmMode?.();
                  }}
                  className={`ios-glass-pill hidden h-9 w-9 items-center justify-center rounded-full sm:flex ${
                    calmMode ? "text-[#30D158]" : "text-[#A8A8B3] hover:text-white"
                  }`}
                  aria-label={calmMode ? "Disable Calm Low-Power Mode" : "Enable Calm Low-Power Mode"}
                  aria-pressed={calmMode}
                  title={calmMode ? "Calm Mode On (GPU paused)" : "Enable Calm Low-Power Mode"}
                >
                  <Leaf className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    springTap(e.currentTarget);
                    toggleTheme?.();
                  }}
                  className="ios-glass-pill flex h-8 w-8 items-center justify-center rounded-full text-[#A8A8B3] hover:text-white sm:h-9 sm:w-9"
                  aria-label={theme === "dark" ? "Switch to Light Theme" : "Switch to Dark Theme"}
                  title={theme === "dark" ? "Warm Light Theme" : "OLED Dark Theme"}
                >
                  {theme === "dark" ? <Sun className="h-4 w-4 text-[#FF9F0A]" /> : <Moon className="h-4 w-4 text-[#BF5AF2]" />}
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    springTap(e.currentTarget);
                    openCompanion("insights");
                  }}
                  aria-label="Open Insights"
                  className="ios-glass-pill hidden h-9 items-center justify-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold text-white sm:inline-flex"
                >
                  <BarChart2 className="h-4 w-4 text-[#0A84FF]" />
                  <span>Insights</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    springTap(e.currentTarget);
                    setGoalModalOpen(true);
                  }}
                  className="ios-glass-pill flex h-8 w-8 items-center justify-center rounded-full text-[#A8A8B3] hover:text-white sm:h-9 sm:w-auto sm:gap-1.5 sm:px-3.5 sm:text-[13px] sm:font-semibold sm:text-white"
                  aria-label="Edit Daily Goals"
                >
                  <SlidersHorizontal className="h-4 w-4 text-[#A8A8B3]" />
                  <span className="hidden md:inline">Goals</span>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    springTap(e.currentTarget);
                    setLoginModalOpen(true);
                  }}
                  className={`flex h-8 w-8 items-center justify-center rounded-full text-[12px] font-bold ring-1 ring-white/25 transition hover:brightness-110 active:scale-95 sm:h-9 sm:w-9 ${
                    currentUser ? "text-on-accent text-white" : "text-[#A8A8B3]"
                  }`}
                  style={{
                    backgroundColor: currentUser ? avatarColor : "var(--glass-pill-bg)",
                  }}
                  aria-label={currentUser ? `Profile: ${currentUser.name}` : "Switch Profile"}
                  title={currentUser ? `${currentUser.name} · Switch Profile` : "Switch Profile"}
                >
                  {currentUser ? currentUser.avatar : <UserRound className="h-4 w-4 text-[#A8A8B3]" />}
                </button>
              </div>
            </header>
          </div>

        {/* Main Content — Single Unified DOM Tree (keeps total [glass] elements safely <= 15) */}
        <main className="mx-auto max-w-[1180px] px-4 pt-5 sm:px-6 lg:px-8">
          {loading ? (
            <div className="grid gap-5 lg:grid-cols-12">
              <div className="space-y-5 lg:col-span-7">
                <div className="apple-skeleton h-60 rounded-[24px]" />
                <div className="apple-skeleton h-40 rounded-[24px]" />
                <div className="apple-skeleton h-44 rounded-[24px]" />
              </div>
              <div className="hidden space-y-5 lg:col-span-5 lg:block">
                <div className="apple-skeleton h-32 rounded-[24px]" />
                <div className="apple-skeleton h-56 rounded-[24px]" />
                <div className="apple-skeleton h-56 rounded-[24px]" />
              </div>
            </div>
          ) : (
            <div ref={gridRef} className="grid gap-5 lg:grid-cols-12">
              {/* Primary Column: on mobile, SmartLogComposer renders first above the fold; on desktop, Activity Rings leads */}
              <div
                className={`min-w-0 flex-col gap-5 lg:col-span-7 ${
                  mobileTab === "summary" ? "flex" : "hidden lg:flex"
                }`}
              >
                <div data-glass-card className="order-2 lg:order-1">
                  <HeroRingsCard />
                </div>
                <div data-glass-card className="order-1 lg:order-2">
                  <SmartLogComposer />
                </div>
                <div data-glass-card className="order-3">
                  <MealTimeline />
                </div>
              </div>

              {/* Secondary Column (Right Rail on Desktop, Tab-Filtered on Mobile) */}
              <div className="min-w-0 space-y-5 lg:col-span-5">
                <div
                  data-glass-card
                  className={mobileTab === "summary" ? "block" : "hidden lg:block"}
                >
                  <HydrationCard />
                </div>
                <div
                  data-glass-card
                  className={mobileTab === "summary" ? "block" : "hidden lg:block"}
                >
                  <SleepCard />
                </div>
                <div
                  data-glass-card
                  className={mobileTab === "trends" ? "block" : "hidden lg:block"}
                >
                  <WeightTrendCard />
                </div>
                <div
                  data-glass-card
                  className={mobileTab === "trends" ? "block" : "hidden lg:block"}
                >
                  <CalendarCard onSelectDone={() => setMobileTab("summary")} />
                </div>
                <div
                  data-glass-card
                  className={mobileTab === "sharing" ? "block" : "hidden lg:block"}
                >
                  <TogetherCard expanded />
                </div>
              </div>
            </div>
          )}
        </main>

        {/* Floating Mobile Capsule Tab Bar */}
        <nav
          aria-label="Primary Navigation"
          className="pb-safe pointer-events-none fixed inset-x-0 bottom-3 z-30 px-4 lg:hidden"
        >
          <div
            {...GLASS_ATTR}
            className="ios-glass-bar pointer-events-auto relative mx-auto max-w-[340px] rounded-full border p-1.5"
          >
            {/* Anime.js Spring-Gliding Pill Indicator */}
            <div className="pointer-events-none absolute inset-1.5">
              <div
                ref={tabThumbRef}
                className="h-full w-1/3 rounded-full border border-white/20 bg-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
              />
            </div>

            <div className="relative z-10 grid grid-cols-3">
              {MOBILE_TABS.map((tab) => {
                const active = mobileTab === tab.id;
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setMobileTab(tab.id)}
                    className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-full text-[11px] font-semibold transition"
                    style={{ color: active ? tab.tint : "var(--apple-label-secondary)" }}
                  >
                    <Icon className="h-[20px] w-[20px]" strokeWidth={active ? 2.4 : 1.9} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </nav>
      </div>
    </LiquidGlassStage>

    {/* Global Floating Status, Undo & Multi-Tab Conflict Toast (outside WebGL stage) */}
    {(statusBanner || syncConflict) && (
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 lg:bottom-6"
      >
        <div className="ios-glass-sheet pointer-events-auto flex max-w-lg flex-wrap items-center gap-2.5 rounded-full px-4 py-2.5 text-[13px] font-medium text-white shadow-2xl">
          <span className="min-w-0 flex-1">{statusBanner}</span>

          {syncConflict && resolveSyncConflict ? (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => resolveSyncConflict("reload")}
                className="ios-glass-prominent rounded-full px-3 py-1 text-[12px] font-semibold text-white"
              >
                Reload Latest
              </button>
              <button
                type="button"
                onClick={() => resolveSyncConflict("force_local")}
                className="ios-glass-pill rounded-full px-3 py-1 text-[12px] font-semibold text-white"
              >
                Keep Mine
              </button>
            </div>
          ) : (
            canUndo &&
            undoLastChange && (
              <button
                type="button"
                onClick={() => undoLastChange()}
                className="inline-flex items-center gap-1 rounded-full border border-[#0A84FF]/40 bg-[#0A84FF]/20 px-3 py-1 text-[12px] font-semibold text-[#0A84FF] transition hover:bg-[#0A84FF]/30"
              >
                <RotateCcw className="h-3 w-3" /> Undo
              </button>
            )
          )}

          <button
            type="button"
            onClick={clearStatusBanner}
            aria-label="Dismiss toast"
            className="flex h-6 w-6 items-center justify-center rounded-full text-[#A8A8B3] hover:bg-white/10 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    )}

    {/* Native iOS Frosted Sheets & Modals (lazy-split outside WebGL stage; 0 [glass] slots consumed) */}
    <Suspense fallback={null}>
      {needsOnboarding && <OnboardingModal />}
      {photoModalOpen && <PhotoModal />}
      {voiceModalOpen && <VoiceModal />}
      {goalModalOpen && <GoalModal />}
      {drawerEverOpened && <InsightsDrawer />}
      {loginModalOpen && <ProfileSwitchModal />}
    </Suspense>
    </>
  );
}

export function TrackerAppIsland({
  initialUser,
  initialMembers,
}: {
  initialUser: AuthUser | null;
  initialMembers: AuthUser[];
}) {
  return (
    <DiaryProvider initialUser={initialUser} initialMembers={initialMembers}>
      <TrackerShell />
    </DiaryProvider>
  );
}
