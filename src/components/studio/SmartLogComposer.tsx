import React, { useEffect, useMemo, useRef, useState } from "react";
import { animate, spring } from "animejs";
import {
  AlertTriangle,
  ArrowUp,
  Bookmark,
  Camera,
  Clock,
  Flame,
  Loader2,
  Mic,
  Trash2,
  Utensils,
  X,
} from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { animateGlassThumb, prefersReducedMotion, springTap } from "@/lib/client/apple-motion";
import type { MealSlot } from "@/types/nutrition";
import { GLASS_ATTR } from "./LiquidGlassStage";

type LogMode = "food" | "workout";

const MEAL_SLOTS: Array<{ id: MealSlot; label: string; color: string }> = [
  { id: "breakfast", label: "Breakfast", color: "#FF9F0A" },
  { id: "lunch", label: "Lunch", color: "#0A84FF" },
  { id: "dinner", label: "Dinner", color: "#BF5AF2" },
  { id: "snack", label: "Snacks", color: "#30D158" },
];

const FOOD_QUICK_CHIPS = [
  { label: "2 Roti + Dal + Paneer", prompt: "2 phulka roti, 1 katori dal tadka, and 100g paneer bhurji" },
  { label: "Poha + Eggs + Chai", prompt: "1 bowl kanda poha, 2 boiled eggs, and 1 cup masala chai" },
  { label: "Masala Dosa + Sambar", prompt: "1 masala dosa, 1 katori sambar, and 2 tbsp coconut chutney" },
  { label: "Aloo Paratha + Curd", prompt: "2 aloo paratha makkhan ke sath aur 1 katori curd" },
];

const WORKOUT_QUICK_CHIPS = [
  { label: "30m Brisk Walk", prompt: "30 minutes brisk walk" },
  { label: "45m Cricket", prompt: "45 minutes cricket" },
  { label: "30m Badminton", prompt: "30 minutes badminton" },
  { label: "20m Surya Namaskar", prompt: "20 minutes surya namaskar" },
  { label: "45m Gym Weights", prompt: "45 minutes strength training gym workout" },
];

function getDefaultMealSlot(): MealSlot {
  const hour = new Date().getHours();
  if (hour < 11) return "breakfast";
  if (hour < 16) return "lunch";
  if (hour < 19) return "snack";
  return "dinner";
}

function getShiftedTimeHHMM(deltaMinutes: number): string {
  const dt = new Date(Date.now() + deltaMinutes * 60_000);
  const hh = String(dt.getHours()).padStart(2, "0");
  const mm = String(dt.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function getCurrentTimeHHMM(): string {
  return getShiftedTimeHHMM(0);
}

function parseHHMMTo12h(hhmm: string): { hour12: number; minute: number; meridiem: "AM" | "PM" } {
  const [hRaw, mRaw] = hhmm.split(":").map(Number);
  const h24 = Number.isFinite(hRaw) ? Math.min(23, Math.max(0, hRaw)) : 12;
  const minute = Number.isFinite(mRaw) ? Math.min(59, Math.max(0, mRaw)) : 0;
  const meridiem: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { hour12, minute, meridiem };
}

function format12hToHHMM(hour12: number, minute: number, meridiem: "AM" | "PM"): string {
  const h24 = meridiem === "AM" ? (hour12 === 12 ? 0 : hour12) : hour12 === 12 ? 12 : hour12 + 12;
  return `${String(h24).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

const HOURS_12 = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => i);

export function SmartLogComposer() {
  const {
    diary,
    submitting,
    logText,
    logFavoriteInstant,
    deleteFavorite,
    setPhotoModalOpen,
    setVoiceModalOpen,
    lastSafetyRefusal,
    clearSafetyRefusal,
    lastExecutionMode,
    lastProviderUsed,
    quota,
    replayOnlyMode,
    setReplayOnlyMode,
    focusComposerSeq = 0,
  } = useDiary();

  const [logMode, setLogMode] = useState<LogMode>("food");
  const [mealSlot, setMealSlot] = useState<MealSlot>(getDefaultMealSlot);
  const [loggedTime, setLoggedTime] = useState<string>(getCurrentTimeHHMM);
  const [input, setInput] = useState("");
  const [favoritesOpen, setFavoritesOpen] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const modeThumbRef = useRef<HTMLDivElement | null>(null);
  const slotRowRef = useRef<HTMLDivElement | null>(null);
  const favPanelRef = useRef<HTMLDivElement | null>(null);
  const autoPanelRef = useRef<HTMLDivElement | null>(null);
  const userEditedTimeRef = useRef(false);

  useEffect(() => {
    const syncClock = () => {
      if (!userEditedTimeRef.current) {
        setLoggedTime(getCurrentTimeHHMM());
      }
    };
    syncClock();
    const id = window.setInterval(syncClock, 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (focusComposerSeq > 0) {
      inputRef.current?.focus();
      inputRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [focusComposerSeq]);

  const favorites = useMemo(() => diary?.favorites ?? [], [diary]);

  const autocompleteMatches = useMemo(() => {
    if (logMode !== "food") return [];
    const q = input.trim().toLowerCase();
    if (q.length < 2) return [];
    return favorites.filter(
      (f) => f.label.toLowerCase().includes(q) || f.prompt.toLowerCase().includes(q)
    );
  }, [favorites, input, logMode]);

  useEffect(() => {
    return animateGlassThumb(modeThumbRef.current, logMode === "food" ? 0 : 1, 2);
  }, [logMode]);

  useEffect(() => {
    if (!slotRowRef.current || prefersReducedMotion()) return;
    const anim = animate(slotRowRef.current, {
      opacity: [0.4, 1],
      translateY: [-4, 0],
      ease: spring({ stiffness: 300, damping: 24 }),
    });
    return () => {
      anim.pause();
    };
  }, [logMode]);

  useEffect(() => {
    if (!favoritesOpen || !favPanelRef.current || prefersReducedMotion()) return;
    const anim = animate(favPanelRef.current, {
      opacity: [0, 1],
      translateY: [-8, 0],
      scale: [0.98, 1],
      ease: spring({ stiffness: 280, damping: 24 }),
    });
    return () => {
      anim.pause();
    };
  }, [favoritesOpen]);

  useEffect(() => {
    if (autocompleteMatches.length === 0 || !autoPanelRef.current || prefersReducedMotion()) return;
    const anim = animate(autoPanelRef.current, {
      opacity: [0, 1],
      translateY: [-6, 0],
      ease: spring({ stiffness: 300, damping: 24 }),
    });
    return () => {
      anim.pause();
    };
  }, [autocompleteMatches.length]);

  const handleModeChange = (nextMode: LogMode) => {
    setLogMode(nextMode);
    if (nextMode === "workout") {
      setFavoritesOpen(false);
    }
  };

  const resolveSubmitTimeAndReset = async (promptText: string) => {
    const effectiveTime = userEditedTimeRef.current ? loggedTime : getCurrentTimeHHMM();
    if (!userEditedTimeRef.current) setLoggedTime(effectiveTime);
    await logText(promptText, {
      mealSlot: logMode === "food" ? mealSlot : undefined,
      loggedTime: effectiveTime,
      entryMode: logMode,
    });
    userEditedTimeRef.current = false;
    setLoggedTime(getCurrentTimeHHMM());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = input.trim();
    if (!clean || submitting) return;
    setInput("");
    setFavoritesOpen(false);
    await resolveSubmitTimeAndReset(clean);
  };

  const activeChips = logMode === "food" ? FOOD_QUICK_CHIPS : WORKOUT_QUICK_CHIPS;
  const timeParts = useMemo(() => parseHHMMTo12h(loggedTime), [loggedTime]);

  return (
    <section {...GLASS_ATTR} className="ios-glass-card rounded-[24px] p-5">
      {/* Row 0: Header + Interactive Live AI / Instant Offline Mode Toggle */}
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[17px] font-bold tracking-[-0.015em] text-white">
            {logMode === "food" ? "Log Meal" : "Log Workout"}
          </h2>
          <kbd className="hidden rounded-md border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-semibold text-[#A8A8B3] lg:inline">
            /
          </kbd>
        </div>

        <button
          type="button"
          onClick={(e) => {
            springTap(e.currentTarget);
            setReplayOnlyMode(!replayOnlyMode);
          }}
          title={
            replayOnlyMode
              ? "Instant Offline IFCT/USDA mode active (0 AI credits). Click to re-enable Live AI."
              : "Click to toggle Instant Offline IFCT/USDA mode (0ms, 0 AI credits)."
          }
          className="ios-glass-pill inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium text-[#A8A8B3] hover:text-white"
        >
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            style={{
              backgroundColor: submitting
                ? "#FF9F0A"
                : replayOnlyMode || quota?.exhausted
                  ? "#00D4FF"
                  : "#30D158",
            }}
          />
          <span className="truncate">
            {replayOnlyMode
              ? "Instant Offline (0ms)"
              : quota?.exhausted
                ? "Offline IFCT (Quota Used)"
                : lastExecutionMode === "live_ai"
                  ? `${lastProviderUsed}${quota ? ` · ${quota.remaining} left` : ""}`
                  : "Indian IFCT + USDA"}
          </span>
        </button>
      </div>

      {/* Row 1: Food / Workout Liquid Glass Sliding Switch Tab */}
      <div
        role="tablist"
        aria-label="Log entry type"
        className="ios-glass-surface relative mb-3.5 rounded-[14px] p-1"
      >
        <div className="pointer-events-none absolute inset-1">
          <div
            ref={modeThumbRef}
            className="h-full w-1/2 rounded-[10px] border border-white/20 bg-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
          />
        </div>
        <div className="relative z-10 grid grid-cols-2">
          <button
            type="button"
            role="tab"
            aria-selected={logMode === "food"}
            onClick={() => handleModeChange("food")}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-[10px] text-[13px] font-semibold transition ${
              logMode === "food" ? "text-white" : "text-[#98989F] hover:text-white"
            }`}
          >
            <Utensils
              className="h-3.5 w-3.5"
              style={{ color: logMode === "food" ? "#FA114F" : "currentColor" }}
            />
            <span>Food</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={logMode === "workout"}
            onClick={() => handleModeChange("workout")}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-[10px] text-[13px] font-semibold transition ${
              logMode === "workout" ? "text-white" : "text-[#98989F] hover:text-white"
            }`}
          >
            <Flame
              className="h-3.5 w-3.5"
              style={{ color: logMode === "workout" ? "#92E82A" : "currentColor" }}
            />
            <span>Workout</span>
          </button>
        </div>
      </div>

      {/* Row 2: Breakfast / Lunch / Dinner / Snacks + Time Picker */}
      <div
        ref={slotRowRef}
        className="mb-3 flex flex-wrap items-center justify-between gap-2"
      >
        {logMode === "food" ? (
          <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Meal type">
            {MEAL_SLOTS.map((slot) => {
              const active = mealSlot === slot.id;
              return (
                <button
                  key={slot.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={(e) => {
                    springTap(e.currentTarget);
                    setMealSlot(slot.id);
                  }}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-semibold transition ${
                    active
                      ? "border border-white/25 bg-white/[0.16] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)]"
                      : "ios-glass-pill text-[#98989F] hover:text-white"
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: slot.color }}
                  />
                  <span>{slot.label}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#92E82A]">
            <Flame className="h-3.5 w-3.5" />
            Workout time
          </span>
        )}

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center gap-1" aria-label="Quick time presets">
            {[
              { label: "Now", delta: 0 },
              { label: "−30m", delta: -30 },
              { label: "−1h", delta: -60 },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={(e) => {
                  springTap(e.currentTarget);
                  userEditedTimeRef.current = preset.delta !== 0;
                  setLoggedTime(getShiftedTimeHHMM(preset.delta));
                }}
                className="ios-glass-pill h-7 rounded-full px-2 text-[11px] font-semibold text-[#A8A8B3] hover:text-white"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div
            className="ios-glass-input inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12px] font-semibold text-white"
            role="group"
            aria-label="Log time (12-hour clock)"
          >
            <Clock className="mr-0.5 h-3.5 w-3.5 shrink-0 text-[#A8A8B3]" />
            <select
              value={timeParts.hour12}
              onChange={(e) => {
                userEditedTimeRef.current = true;
                setLoggedTime(
                  format12hToHHMM(Number(e.target.value), timeParts.minute, timeParts.meridiem)
                );
              }}
              aria-label="Hour"
              className="tabular-nums-strict cursor-pointer bg-transparent text-[12px] font-semibold text-white focus:outline-none [color-scheme:dark]"
            >
              {HOURS_12.map((h) => (
                <option key={h} value={h} className="bg-[#1C1C1E] text-white">
                  {h}
                </option>
              ))}
            </select>
            <span className="text-[#A8A8B3]">:</span>
            <select
              value={timeParts.minute}
              onChange={(e) => {
                userEditedTimeRef.current = true;
                setLoggedTime(
                  format12hToHHMM(timeParts.hour12, Number(e.target.value), timeParts.meridiem)
                );
              }}
              aria-label="Minute"
              className="tabular-nums-strict cursor-pointer bg-transparent text-[12px] font-semibold text-white focus:outline-none [color-scheme:dark]"
            >
              {MINUTES_60.map((m) => (
                <option key={m} value={m} className="bg-[#1C1C1E] text-white">
                  {String(m).padStart(2, "0")}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={(e) => {
                springTap(e.currentTarget);
                userEditedTimeRef.current = true;
                const nextMeridiem = timeParts.meridiem === "AM" ? "PM" : "AM";
                setLoggedTime(format12hToHHMM(timeParts.hour12, timeParts.minute, nextMeridiem));
              }}
              aria-label="Toggle AM or PM"
              className="ml-0.5 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-bold tracking-wide text-white transition hover:bg-white/25"
            >
              {timeParts.meridiem}
            </button>
          </div>
        </div>
      </div>

      {/* Row 3 & Row 4: Full-Width Compose Input + Action Bar */}
      <form onSubmit={handleSubmit} className="space-y-3">
        <div className="ios-glass-input flex w-full items-center gap-2 rounded-[16px] px-4 py-1">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              logMode === "food"
                ? 'e.g. "2 phulka roti, 1 katori dal tadka, curd"'
                : 'e.g. "30 min brisk walk", "45 min cricket", "20 min surya namaskar"'
            }
            className="min-w-0 flex-1 bg-transparent py-2.5 text-[15px] text-white placeholder:text-[#6E6E73] focus:outline-none"
            disabled={submitting}
            aria-label={logMode === "food" ? "What did you eat?" : "What workout did you do?"}
          />
          {input.length > 0 && !submitting && (
            <button
              type="button"
              onClick={() => setInput("")}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/15 text-[#98989F] transition hover:text-white"
              aria-label="Clear input"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {/* Dedicated Liquid Glass Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {logMode === "food" && (
              <button
                type="button"
                onClick={(e) => {
                  springTap(e.currentTarget);
                  setPhotoModalOpen(true);
                }}
                className="ios-glass-pill inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-white"
                aria-label="Log meal by photo"
              >
                <Camera className="h-4 w-4 text-[#0A84FF]" />
                <span>Photo</span>
              </button>
            )}

            <button
              type="button"
              onClick={(e) => {
                springTap(e.currentTarget);
                setVoiceModalOpen(true);
              }}
              className="ios-glass-pill inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-white"
              aria-label={logMode === "food" ? "Log meal by voice" : "Log workout by voice"}
            >
              <Mic className="h-4 w-4 text-[#FA114F]" />
              <span>Voice</span>
            </button>

            {logMode === "food" && (
              <button
                type="button"
                onClick={(e) => {
                  springTap(e.currentTarget);
                  setFavoritesOpen((v) => !v);
                }}
                className={`ios-glass-pill inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-white ${
                  favoritesOpen ? "border-white/30 bg-white/15" : ""
                }`}
                aria-label="Toggle saved meals"
              >
                <Bookmark className="h-4 w-4 text-[#FF9F0A]" />
                <span>Saved</span>
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || !input.trim()}
            className={`inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold transition ${
              submitting || !input.trim()
                ? "border border-white/10 bg-white/[0.06] text-[#6E6E73]"
                : "ios-glass-prominent text-white"
            }`}
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <>
                <span>{logMode === "food" ? "Log Meal" : "Log Workout"}</span>
                <ArrowUp className="h-4 w-4" strokeWidth={2.5} />
              </>
            )}
          </button>
        </div>
      </form>

      {/* Instant Prefix Auto-Complete (Food Mode) */}
      {autocompleteMatches.length > 0 && (
        <div
          ref={autoPanelRef}
          className="ios-glass-surface mt-3 flex flex-wrap items-center gap-2 px-3.5 py-2.5"
        >
          <span className="text-[12px] font-semibold text-[#30D158]">Saved match</span>
          {autocompleteMatches.slice(0, 3).map((fav) => (
            <button
              key={fav.id}
              type="button"
              onClick={(e) => {
                springTap(e.currentTarget);
                logFavoriteInstant(fav.id);
                setInput("");
              }}
              className="ios-glass-pill rounded-full px-3 py-1 text-[12px] font-medium text-white"
            >
              {fav.label}{" "}
              <span className="tabular-nums-strict text-[#98989F]">
                {fav.calories_kcal} cal
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Collapsible Saved Favorites (Food Mode) */}
      {logMode === "food" && favoritesOpen && (
        <div ref={favPanelRef} className="ios-glass-surface mt-3 p-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-[12px] font-semibold uppercase tracking-[0.05em] text-[#98989F]">
              Saved Meals
            </span>
            <button
              type="button"
              onClick={() => setFavoritesOpen(false)}
              className="text-[#98989F] hover:text-white"
              aria-label="Close saved meals"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="divide-y divide-white/[0.09]">
            {favorites.length === 0 ? (
              <p className="py-3 text-[12px] text-[#A8A8B3]">
                No saved meals yet — tap &ldquo;Save Meal&rdquo; in any meal&apos;s menu for 1-tap reuse.
              </p>
            ) : (
              favorites.map((fav) => (
                <div key={fav.id} className="flex items-center justify-between gap-2 py-2.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      springTap(e.currentTarget);
                      logFavoriteInstant(fav.id);
                      setFavoritesOpen(false);
                    }}
                    className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left transition hover:opacity-85"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold text-white">{fav.label}</p>
                      <p className="truncate text-[12px] text-[#A8A8B3]">{fav.prompt}</p>
                    </div>
                    <span className="ios-glass-pill tabular-nums-strict shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-semibold text-[#FA114F]">
                      +{fav.calories_kcal}
                    </span>
                  </button>
                  {deleteFavorite && (
                    <button
                      type="button"
                      onClick={() => deleteFavorite(fav.id)}
                      aria-label={`Remove ${fav.label} from saved meals`}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#A8A8B3] transition hover:bg-[#FF453A]/15 hover:text-[#FF453A]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Row 5: Mode-Aware Liquid Glass Quick-Add Pills */}
      <div className="mt-4 flex flex-wrap items-center gap-1.5 border-t border-white/[0.09] pt-3.5">
        <span className="mr-1 text-[12px] font-medium text-[#98989F]">Quick add</span>
        {activeChips.map((chip) => (
          <button
            key={chip.label}
            type="button"
            disabled={submitting}
            onClick={(e) => {
              springTap(e.currentTarget);
              void resolveSubmitTimeAndReset(chip.prompt);
            }}
            className="ios-glass-pill rounded-full px-3 py-1 text-[12px] font-medium text-white/90 disabled:opacity-40"
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Live AI Quota Exhausted Inline Notice */}
      {quota?.exhausted && !replayOnlyMode && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded-[14px] border border-[#00D4FF]/30 bg-[#00D4FF]/10 px-3.5 py-2 text-[12px] text-[#E5E5EA]">
          <span>
            Live AI session quota reached — continuing automatically with unlimited Offline IFCT/USDA grounding.
          </span>
        </div>
      )}

      {/* Safety Refusal Notice */}
      {lastSafetyRefusal && (
        <div className="mt-3 rounded-[16px] border border-[#FF9F0A]/30 bg-[#FF9F0A]/15 p-3.5 text-[13px] text-[#FFD60A] backdrop-blur-md">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#FF9F0A]" />
              <div>
                <p className="font-semibold text-white">
                  {lastSafetyRefusal.empathetic_message}
                </p>
                {lastSafetyRefusal.support_resources.map((r) => (
                  <p key={r.label} className="mt-1 text-[12px] text-[#E5E5EA]">
                    <strong className="text-white">{r.label}:</strong> {r.contact}
                  </p>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={clearSafetyRefusal}
              aria-label="Dismiss safety notice"
              className="shrink-0 text-[#98989F] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
