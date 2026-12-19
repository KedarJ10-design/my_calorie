import React, { useEffect, useMemo, useRef, useState } from "react";
import { animate, spring } from "animejs";
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  ChevronDown,
  Clock,
  Coffee,
  Copy,
  Flame,
  Footprints,
  MoreHorizontal,
  Pencil,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  X,
} from "lucide-react";
import { useDiary } from "@/context/DiaryContext";
import { prefersReducedMotion, springTap } from "@/lib/client/apple-motion";
import {
  formatClock12h,
  formatDurationCompact,
  getMealDigestionBoost,
  predictMealDigestion,
} from "@/lib/nutrition/digestion";
import type { DigestionBoostTip, ExerciseLogResponse, MealLogResponse } from "@/types/nutrition";
import { GLASS_ATTR } from "./LiquidGlassStage";

const SLOT_COLORS: Record<string, string> = {
  breakfast: "var(--apple-orange)",
  lunch: "var(--apple-blue)",
  dinner: "var(--apple-purple)",
  snack: "var(--apple-green)",
};

function renderBoostTipIcon(actionType: DigestionBoostTip["action_type"]) {
  switch (actionType) {
    case "walk":
      return <Footprints className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#30D158]" />;
    case "drink":
      return <Coffee className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#00D4FF]" />;
    case "food":
      return <UtensilsCrossed className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#FF9F0A]" />;
    default:
      return <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#BF5AF2]" />;
  }
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + deltaDays);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(
    dt.getDate()
  ).padStart(2, "0")}`;
}

function MealTimelineCard({
  meal,
  useGlass,
  now,
  defaultBoostExpanded,
}: {
  meal: MealLogResponse;
  useGlass: boolean;
  now: Date;
  defaultBoostExpanded: boolean;
}) {
  const {
    diary,
    editMealItemQuantity,
    swapMealItem,
    removeMealItem,
    deleteMeal,
    duplicateMeal,
    saveMealToFavorites,
  } = useDiary();

  const cardRef = useRef<HTMLElement | null>(null);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [boostExpanded, setBoostExpanded] = useState(defaultBoostExpanded);
  const [editError, setEditError] = useState<string | null>(null);
  const [draftQty, setDraftQty] = useState<Record<string, string>>({});
  const [draftName, setDraftName] = useState<Record<string, string>>({});
  const [draftUnit, setDraftUnit] = useState<Record<string, string>>({});
  const [savingItemIds, setSavingItemIds] = useState<Set<string>>(() => new Set());

  // Close actions menu on outside click or Escape key
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!cardRef.current || prefersReducedMotion()) return;
    const anim = animate(cardRef.current, {
      opacity: [0, 1],
      translateY: [14, 0],
      scale: [0.98, 1],
      ease: spring({ stiffness: 240, damping: 24 }),
    });
    return () => {
      anim.pause();
    };
  }, []);

  useEffect(() => {
    if (!menuOpen || !menuRef.current || prefersReducedMotion()) return;
    const anim = animate(menuRef.current, {
      opacity: [0, 1],
      scale: [0.92, 1],
      translateY: [-6, 0],
      ease: spring({ stiffness: 320, damping: 24 }),
    });
    return () => {
      anim.pause();
    };
  }, [menuOpen]);

  const startEditing = () => {
    const qMap: Record<string, string> = {};
    const nMap: Record<string, string> = {};
    const uMap: Record<string, string> = {};
    for (const item of meal.items) {
      qMap[item.item_id] = String(item.quantity);
      nMap[item.item_id] = item.item_name;
      uMap[item.item_id] = item.unit;
    }
    setDraftQty(qMap);
    setDraftName(nMap);
    setDraftUnit(uMap);
    setEditError(null);
    setEditing(true);
    setMenuOpen(false);
  };

  const handleSaveItem = async (itemId: string) => {
    const item = meal.items.find((i) => i.item_id === itemId);
    if (!item) return;

    const rawQty = draftQty[itemId] ?? String(item.quantity);
    const parsedQty = Number(rawQty);
    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setEditError("Quantity must be greater than 0.");
      return;
    }

    const nextName = (draftName[itemId] ?? item.item_name).trim();
    const nextUnit = (draftUnit[itemId] ?? item.unit).trim() || item.unit;
    setEditError(null);

    const clearDraftForItem = () => {
      setDraftQty((p) => {
        const next = { ...p };
        delete next[itemId];
        return next;
      });
      setDraftName((p) => {
        const next = { ...p };
        delete next[itemId];
        return next;
      });
      setDraftUnit((p) => {
        const next = { ...p };
        delete next[itemId];
        return next;
      });
    };

    if (nextName !== item.item_name || nextUnit !== item.unit) {
      setSavingItemIds((prev) => new Set(prev).add(itemId));
      try {
        const res = await swapMealItem(meal.entry_id, itemId, nextName, parsedQty, nextUnit);
        if (!res.ok) {
          setEditError(res.error || "Could not update item.");
          return;
        }
        clearDraftForItem();
      } finally {
        setSavingItemIds((prev) => {
          const next = new Set(prev);
          next.delete(itemId);
          return next;
        });
      }
    } else {
      const res = editMealItemQuantity(meal.entry_id, itemId, parsedQty);
      if (!res.ok) {
        setEditError(res.error || "Invalid quantity.");
        return;
      }
      clearDraftForItem();
    }
    if (meal.items.length <= 1) {
      setEditing(false);
    }
  };

  const timeLabel = formatClock12h(new Date(meal.metadata.timestamp)) || "Today";

  const slotTint = SLOT_COLORS[meal.inferred_meal_slot] ?? "#98989F";
  const slotLabel =
    meal.inferred_meal_slot.charAt(0).toUpperCase() + meal.inferred_meal_slot.slice(1);

  const digestion = useMemo(() => predictMealDigestion(meal, now), [meal, now]);
  const digestionBoost = useMemo(() => getMealDigestionBoost(meal), [meal]);
  const isAiVerified = meal.execution_mode === "live_ai";
  const digestionColor =
    digestion.status === "digested"
      ? "var(--apple-green)"
      : digestion.status === "scheduled"
        ? "var(--apple-blue)"
        : "var(--apple-orange)";

  return (
    <article
      ref={cardRef}
      {...(useGlass ? GLASS_ATTR : {})}
      className="ios-glass-card relative rounded-[24px] p-4 sm:p-5"
    >
      {/* Top Row */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2 text-[12px]">
            <span className="inline-flex items-center gap-1.5 font-semibold" style={{ color: slotTint }}>
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: slotTint }} />
              {slotLabel}
            </span>
            <span className="text-[#98989F]">{timeLabel}</span>
            {isAiVerified ? (
              <span
                title={meal.metadata.provider_model ?? "Verified by Gemini AI"}
                className="inline-flex items-center gap-1 rounded-full border border-[#30D158]/30 bg-[#30D158]/15 px-2 py-0.5 text-[10px] font-semibold tracking-tight text-[#30D158]"
              >
                <Sparkles className="h-2.5 w-2.5" />
                AI Verified
              </span>
            ) : (
              <span
                title="Logged using offline nutrition database"
                className="inline-flex items-center gap-1 rounded-full border border-[#FF9F0A]/25 bg-[#FF9F0A]/10 px-2 py-0.5 text-[10px] font-semibold tracking-tight text-[#FFD60A]"
              >
                Offline Est.
              </span>
            )}
          </div>
          <h3 className="text-[16px] font-semibold leading-snug tracking-[-0.01em] text-white">
            {meal.source_prompt}
          </h3>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="ios-glass-pill font-rounded tabular-nums-strict rounded-full px-3 py-1 text-[13px] font-bold text-[#FA114F]">
            {meal.meal_totals.calories_kcal} cal
          </span>

          <button
            type="button"
            onClick={(e) => {
              springTap(e.currentTarget);
              if (editing) setEditing(false);
              else startEditing();
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#98989F] transition hover:bg-white/10 hover:text-white"
            aria-label="Edit meal portions"
            title="Edit portions"
          >
            {editing ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
          </button>

          <div ref={menuWrapRef} className="relative">
            <button
              type="button"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={(e) => {
                springTap(e.currentTarget);
                setMenuOpen((v) => !v);
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full text-[#A8A8B3] transition hover:bg-white/10 hover:text-white"
              aria-label="More meal actions"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {menuOpen && (
              <div
                ref={menuRef}
                role="menu"
                className="ios-glass-sheet absolute right-0 top-9 z-30 w-44 origin-top-right overflow-hidden rounded-[18px] p-1.5"
              >
                <button
                  type="button"
                  onClick={() => {
                    saveMealToFavorites(meal);
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-[13px] font-medium text-white transition hover:bg-white/10"
                >
                  <BookmarkPlus className="h-4 w-4 text-[#FF9F0A]" /> Save Meal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    duplicateMeal(meal.entry_id);
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-[13px] font-medium text-white transition hover:bg-white/10"
                >
                  <Copy className="h-4 w-4 text-[#98989F]" /> Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => {
                    deleteMeal(meal.entry_id);
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-[13px] font-medium text-[#FF453A] transition hover:bg-[#FF453A]/15"
                >
                  <Trash2 className="h-4 w-4" /> Delete
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Optional Uploaded Photo */}
      {meal.image_thumbnail_ref && meal.image_thumbnail_ref.startsWith("data:image") && (
        <div className="mt-3 overflow-hidden rounded-[16px] border border-white/10">
          <img
            src={meal.image_thumbnail_ref}
            alt={meal.source_prompt}
            className="h-36 w-full object-cover"
          />
        </div>
      )}

      {/* Clear Glass Inset Grouped Ingredient List */}
      <div className="ios-glass-surface mt-3.5 divide-y divide-white/[0.08]">
        {meal.items.map((item) => (
          <div key={item.item_id} className="px-3.5 py-2.5">
            {editing ? (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={draftName[item.item_id] ?? item.item_name}
                    onChange={(e) => setDraftName((p) => ({ ...p, [item.item_id]: e.target.value }))}
                    className="ios-glass-input min-w-0 flex-1 rounded-[10px] px-3 py-1.5 text-[13px] font-medium text-white focus:outline-none"
                    aria-label="Food item name"
                  />
                  <button
                    type="button"
                    onClick={() => removeMealItem(meal.entry_id, item.item_id)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[#FF453A] hover:bg-[#FF453A]/15"
                    title="Remove item"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.25"
                    min="0.1"
                    value={draftQty[item.item_id] ?? String(item.quantity)}
                    onChange={(e) => setDraftQty((p) => ({ ...p, [item.item_id]: e.target.value }))}
                    className="ios-glass-input w-20 rounded-[10px] px-3 py-1.5 text-[13px] font-semibold text-white focus:outline-none"
                    aria-label="Quantity"
                  />
                  <input
                    type="text"
                    value={draftUnit[item.item_id] ?? item.unit}
                    onChange={(e) => setDraftUnit((p) => ({ ...p, [item.item_id]: e.target.value }))}
                    className="ios-glass-input w-24 rounded-[10px] px-3 py-1.5 text-[13px] text-[#E5E5EA] focus:outline-none"
                    aria-label="Unit"
                  />
                  <button
                    type="button"
                    disabled={savingItemIds.has(item.item_id)}
                    onClick={() => void handleSaveItem(item.item_id)}
                    className="ios-glass-prominent ml-auto inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />{" "}
                    {savingItemIds.has(item.item_id) ? "Saving…" : "Apply"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium text-white">{item.item_name}</p>
                  <p className="text-[12px] text-[#98989F]">
                    {item.portion_description}
                    {item.ambiguity_flag && (
                      <span className="ml-1.5 font-medium text-[#FF9F0A]">· Check oil/ghee</span>
                    )}
                  </p>
                </div>
                <div className="tabular-nums-strict flex shrink-0 items-center gap-2 text-[12px] font-semibold">
                  <span className="text-white">{item.calories_kcal}</span>
                  <span className="text-[#92E82A]">P{Math.round(item.protein_g)}</span>
                  <span className="text-[#00D4FF]">C{Math.round(item.carbs_g)}</span>
                  <span className="text-[#BF5AF2]">F{Math.round(item.fat_g)}</span>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>

      {editError && (
        <p className="mt-2.5 flex items-center gap-1.5 text-[12px] font-medium text-[#FF453A]">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" /> {editError}
        </p>
      )}

      {/* Macro Summary Footer */}
      <div className="tabular-nums-strict mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] font-medium">
        <div className="flex items-center gap-3">
          <span className="text-[#92E82A]">Protein {meal.meal_totals.protein_g}g</span>
          <span className="text-[#00D4FF]">Carbs {meal.meal_totals.carbs_g}g</span>
          <span className="text-[#BF5AF2]">Fat {meal.meal_totals.fat_g}g</span>
        </div>
        <span className="text-[#98989F]">
          {Math.round(
            (meal.meal_totals.calories_kcal /
              Math.max(1, diary?.profile.daily_calorie_target ?? 2000)) *
              100
          )}
          % of Move goal
        </span>
      </div>

      {/* Per-Meal Kcal Digestion Prediction */}
      <div className="ios-glass-surface mt-3 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span
            className="inline-flex items-center gap-1.5 font-semibold"
            style={{ color: digestionColor }}
          >
            <Clock className="h-3.5 w-3.5" />
            {digestion.status === "digested"
              ? "Digested · 100%"
              : digestion.status === "scheduled"
                ? "Scheduled"
                : `Digesting · ${digestion.digestedPct}%`}
          </span>
          <span className="tabular-nums-strict font-medium text-[#98989F]">
            {digestion.status === "digested"
              ? `Completed ~${digestion.estimatedCompleteLabel}`
              : digestion.status === "scheduled"
                ? `Est. ${formatDurationCompact(digestion.totalMinutes)} · Done ~${digestion.estimatedCompleteLabel}`
                : `~${formatDurationCompact(digestion.minutesLeft)} left · Done ~${digestion.estimatedCompleteLabel}`}
          </span>
        </div>

        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${digestion.digestedPct}%`,
              backgroundColor: digestionColor,
            }}
          />
        </div>

        <div className="tabular-nums-strict mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#98989F]">
          <span>
            <strong className="text-white">{digestion.digestedKcal}</strong> /{" "}
            {meal.meal_totals.calories_kcal} cal absorbed
          </span>
          <span>
            {digestion.remainingKcal > 0 ? `${digestion.remainingKcal} cal left · ` : ""}
            {digestion.paceNote}
          </span>
        </div>

        {/* Collapsible AI Digestion Boost Suggestions (auto-expanded on latest meal only) */}
        <div className="mt-2.5 border-t border-white/[0.08] pt-2">
          <button
            type="button"
            aria-expanded={boostExpanded}
            onClick={() => setBoostExpanded((v) => !v)}
            className="flex w-full items-center justify-between gap-2 text-left"
          >
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white/90">
              <Sparkles className="h-3 w-3 text-[#00D4FF]" />
              Digestion Boost
              <span className="font-normal text-[#A8A8B3]">
                ({digestionBoost.tips.length} {digestionBoost.tips.length === 1 ? "tip" : "tips"})
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className={
                  digestionBoost.source === "ai"
                    ? "rounded-full border border-[#00D4FF]/30 bg-[#00D4FF]/15 px-2 py-0.5 text-[10px] font-semibold text-[#00D4FF]"
                    : "rounded-full border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[10px] font-medium text-[#A8A8B3]"
                }
              >
                {digestionBoost.source === "ai" ? "AI" : "Smart Tip"}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 text-[#A8A8B3] transition-transform ${
                  boostExpanded ? "rotate-180" : ""
                }`}
              />
            </span>
          </button>

          {boostExpanded && (
            <>
              {digestionBoost.summary && (
                <p className="mt-1.5 text-[11px] leading-relaxed text-[#A8A8B3]">
                  {digestionBoost.summary}
                </p>
              )}
              <div className="mt-2 space-y-1.5">
                {digestionBoost.tips.map((tip, idx) => (
                  <div
                    key={`${tip.action_type}-${idx}`}
                    className="flex items-start gap-2 rounded-[10px] bg-white/[0.04] px-2.5 py-2"
                  >
                    {renderBoostTipIcon(tip.action_type)}
                    <div className="min-w-0 flex-1 text-[11px] leading-snug">
                      <p className="font-semibold text-white">{tip.title}</p>
                      <p className="mt-0.5 text-[#A8A8B3]">{tip.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {meal.review_guidance.needs_user_review && (
        <p className="mt-2.5 rounded-[12px] border border-[#FF9F0A]/25 bg-[#FF9F0A]/15 px-3 py-2 text-[12px] text-[#FFD60A]">
          {meal.review_guidance.caveat}
        </p>
      )}
    </article>
  );
}

function ExerciseTimelineCard({
  exercise,
  useGlass,
}: {
  exercise: ExerciseLogResponse;
  useGlass: boolean;
}) {
  const { deleteExercise, editExerciseDuration } = useDiary();
  const cardRef = useRef<HTMLElement | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftMinutes, setDraftMinutes] = useState(String(exercise.duration_minutes));
  const [editError, setEditError] = useState<string | null>(null);

  useEffect(() => {
    if (!cardRef.current || prefersReducedMotion()) return;
    const anim = animate(cardRef.current, {
      opacity: [0, 1],
      translateY: [14, 0],
      scale: [0.98, 1],
      ease: spring({ stiffness: 240, damping: 24 }),
    });
    return () => {
      anim.pause();
    };
  }, []);

  const timeLabel = formatClock12h(new Date(exercise.metadata.timestamp)) || "Today";

  const handleSaveDuration = (e: React.FormEvent) => {
    e.preventDefault();
    const mins = Number(draftMinutes);
    if (!Number.isFinite(mins) || mins < 1 || mins > 1440) {
      setEditError("Enter minutes between 1 and 1,440.");
      return;
    }
    const res = editExerciseDuration(exercise.entry_id, mins);
    if (res && !res.ok) {
      setEditError(res.error || "Invalid duration.");
      return;
    }
    setEditError(null);
    setEditing(false);
  };

  return (
    <article
      ref={cardRef}
      {...(useGlass ? GLASS_ATTR : {})}
      className="ios-glass-card rounded-[24px] p-4 sm:p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#92E82A]/30 bg-[#92E82A]/15 text-[#92E82A]">
            <Flame className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[12px]">
              <span className="font-semibold text-[#92E82A]">Workout</span>
              <span className="text-[#A8A8B3]">{timeLabel}</span>
            </div>
            <h3 className="text-[16px] font-semibold text-white">{exercise.source_prompt}</h3>
            <p className="mt-0.5 text-[13px] text-[#A8A8B3]">
              {exercise.activity_normalized} · {exercise.duration_minutes} min
              {exercise.distance_km ? ` · ${exercise.distance_km} km` : ""}
            </p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-[#8E8E98]">
              {exercise.ai_rationale}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <span className="font-rounded tabular-nums-strict rounded-full border border-[#FF9F0A]/30 bg-[#FF9F0A]/15 px-3 py-1 text-[13px] font-bold text-[#FF9F0A]">
            −{exercise.calories_burned_kcal} cal
          </span>
          <button
            type="button"
            onClick={(e) => {
              springTap(e.currentTarget);
              setDraftMinutes(String(exercise.duration_minutes));
              setEditError(null);
              setEditing((v) => !v);
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#A8A8B3] transition hover:bg-white/10 hover:text-white"
            aria-label="Edit workout duration"
            title="Edit duration"
          >
            {editing ? <X className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => deleteExercise(exercise.entry_id)}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#A8A8B3] transition hover:bg-[#FF453A]/15 hover:text-[#FF453A]"
            aria-label="Delete workout"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {editing && (
        <form
          onSubmit={handleSaveDuration}
          className="ios-glass-surface mt-3 flex flex-wrap items-center gap-2 px-3 py-2.5"
        >
          <label className="text-[12px] font-medium text-[#A8A8B3]">
            Duration (min)
            <input
              type="number"
              min={1}
              max={1440}
              step={1}
              value={draftMinutes}
              onChange={(e) => setDraftMinutes(e.target.value)}
              className="ios-glass-input tabular-nums-strict ml-2 h-8 w-20 rounded-[10px] px-2.5 text-[13px] font-semibold text-white focus:outline-none"
              autoFocus
            />
          </label>
          <button
            type="submit"
            className="ios-glass-prominent ml-auto inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-white"
          >
            <Check className="h-3.5 w-3.5" /> Apply
          </button>
          {editError && (
            <p className="w-full text-[12px] font-medium text-[#FF453A]">{editError}</p>
          )}
        </form>
      )}
    </article>
  );
}

export function MealTimeline() {
  const { diary, selectedDate, submitting, copyMealsFromDate } = useDiary();
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const meals = diary?.meals_by_date[selectedDate] ?? [];
  const exercises = diary?.exercises_by_date[selectedDate] ?? [];
  const totalCount = meals.length + exercises.length;

  const prevDateIso = useMemo(() => shiftIsoDate(selectedDate, -1), [selectedDate]);
  const prevDayMealCount = diary?.meals_by_date[prevDateIso]?.length ?? 0;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <h2 className="text-[19px] font-bold tracking-[-0.02em] text-white">
          Today&apos;s Log
        </h2>
        <span className="text-[13px] font-medium text-[#A8A8B3]">
          {totalCount} {totalCount === 1 ? "entry" : "entries"}
        </span>
      </div>

      {submitting && (
        <div className="ios-glass-card p-5" aria-live="polite">
          <div className="flex items-center justify-between">
            <span className="text-[14px] font-semibold text-[#0A84FF]">
              Estimating calories and macros…
            </span>
            <span className="apple-skeleton h-3 w-16 rounded-full" />
          </div>
          <div className="mt-3 space-y-2.5">
            <div className="apple-skeleton h-4 w-2/3 rounded-lg" />
            <div className="apple-skeleton h-11 w-full rounded-[12px]" />
          </div>
        </div>
      )}

      {meals.map((meal, idx) => (
        <MealTimelineCard
          key={meal.entry_id}
          meal={meal}
          useGlass={idx < 3}
          now={now}
          defaultBoostExpanded={idx === 0}
        />
      ))}

      {exercises.map((ex, idx) => (
        <ExerciseTimelineCard key={ex.entry_id} exercise={ex} useGlass={meals.length + idx < 4} />
      ))}

      {!submitting && totalCount === 0 && (
        <div className="ios-glass-card flex flex-col items-center justify-center px-6 py-12 text-center">
          <span className="ios-glass-pill flex h-12 w-12 items-center justify-center rounded-full text-[#A8A8B3]">
            <UtensilsCrossed className="h-5 w-5" />
          </span>
          <p className="mt-3.5 text-[16px] font-semibold text-white">No entries yet</p>
          <p className="mt-1 max-w-sm text-[13px] leading-relaxed text-[#A8A8B3]">
            Type a meal or workout above — like &ldquo;2 phulka roti, 1 katori dal tadka, curd&rdquo; — or tap any quick add.
          </p>
          {prevDayMealCount > 0 && copyMealsFromDate && (
            <button
              type="button"
              onClick={(e) => {
                springTap(e.currentTarget);
                copyMealsFromDate(prevDateIso);
              }}
              className="ios-glass-pill mt-4 inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-semibold text-[#0A84FF]"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Previous Day&apos;s {prevDayMealCount}{" "}
              {prevDayMealCount === 1 ? "Meal" : "Meals"} (0 AI credits)
            </button>
          )}
        </div>
      )}
    </section>
  );
}
