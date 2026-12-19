# Bug Report — Goal / Weight / Profile Update Pipeline (`journlable`) — 2026-12-18

## Summary
- Critical: 0 open, 3 fixed
- Intermediate: 0 open, 3 fixed
- Normal: 0 open, 0 fixed

## 🔴 Critical
*(All resolved — see ✅ Resolved below)*

## 🟡 Intermediate
*(All resolved — see ✅ Resolved below)*

## 🟢 Normal
*(None identified)*

## ✅ Resolved

### BUG-001: Saving Goals updates `profile.weight_kg` without syncing `diary.weights`, leaving `WeightTrendCard` weight & BMI stale — Fixed 2026-12-18
- **File:** `src/context/DiaryContext.tsx:1387`, `src/components/studio/WeightTrendCard.tsx:33`
- **Issue:** `updateProfile()` only patched `prev.profile` and never updated `prev.weights`, while `WeightTrendCard` computed `currentKg = latestWeight?.weight_kg ?? diary?.profile.weight_kg` from the raw array tail `weights[weights.length - 1]`.
- **Trigger:** Open **BMI & Daily Goals**, change Weight from `74.2` to `93`, and click **Save Goals**.
- **Impact:** `WeightTrendCard` continued showing `74.2 kg` and the stale `BMI 24.0 (Healthy)` instead of `93.0 kg` (`BMI 30.0 Obese`) until the user manually added a separate weigh-in. Confirmed in `.journable-data/diary_user_1.json`.
- **Suggested Fix:** Sync `weight_kg` updates into `diary.weights` via chronological same-day upsert (`applyProfileUpdateToDiary` in `src/lib/nutrition/profile-sync.ts`) and prioritize `diary?.profile.weight_kg` (with chronological latest fallback) in `WeightTrendCard`.
- **Status:** Resolved

### BUG-002: `GoalModal` numeric inputs snap to hardcoded defaults mid-typing and `persistDiary` silently swallows `PUT /api/v1/diary` validation errors — Fixed 2026-12-18
- **File:** `src/components/studio/modals/GoalModal.tsx:344`, `src/context/DiaryContext.tsx:586`
- **Issue:** `onChange={(e) => f.set(Number(e.target.value) || f.fallback)}` immediately overwrote empty fields with `70`/`65`/`170`/`28` while editing, and could submit out-of-range or fractional `age` values that failed `DiaryStateSchema.safeParse` on `PUT /api/v1/diary`, while `persistDiary()` discarded non-2xx responses with `void fetch(...)`.
- **Trigger:** Clear the Weight or Age field in `GoalModal` to type a new value, or submit an out-of-bounds/fractional value and reload the page.
- **Impact:** Fighting cursor while typing, and silent data loss on reload if `PUT /api/v1/diary` returned HTTP `400`.
- **Suggested Fix:** Use controlled string draft inputs in `GoalModal` with clamped parsing (`parseBoundedNumber`) and `sanitizeProfilePatch` in `DiaryContext`, and inspect `res.ok` in `persistDiary` to surface a visible `statusBanner` on persistence failures.
- **Status:** Resolved

### BUG-003: `TogetherCard` fetches `/api/v1/together` immediately on `diary?.updated_at`, racing 250ms ahead of debounced `PUT /api/v1/diary` — Fixed 2026-12-18
- **File:** `src/components/studio/TogetherCard.tsx:71`, `src/context/DiaryContext.tsx:585`
- **Issue:** `mutateDiary` updated `diary.updated_at` synchronously while scheduling `PUT /api/v1/diary` on a `250ms` timer; `TogetherCard`'s `useEffect` immediately fetched `/api/v1/together`, reading pre-save disk data.
- **Trigger:** Save new daily calorie/macro/water goals while signed in and look at the **Sharing** card.
- **Impact:** Sharing card displayed the old `daily_calorie_target` until another unrelated mutation occurred later.
- **Suggested Fix:** Expose `lastSyncedAt` in `DiaryContext` updated only after `PUT /api/v1/diary` resolves `res.ok` (or guest `localStorage` write completes), and trigger `TogetherCard` refresh on `lastSyncedAt`.
- **Status:** Resolved

### BUG-004: Logged meals show stale `% of Move goal`, `GoalModal` lacks `Water Goal (mL)` control, and `TogetherCard` ignores real `protein_target_g` & `water_goal_ml` — Fixed 2026-12-18
- **File:** `src/components/studio/MealTimeline.tsx:374`, `src/components/studio/TogetherCard.tsx:118`, `src/components/studio/modals/GoalModal.tsx:167`
- **Issue:** `MealTimeline` rendered cached `meal.daily_goal_percentages.calories_pct` from log time instead of active `profile.daily_calorie_target`; `TogetherCard` divided by hardcoded `140` protein and `2500` water despite `PartnerSummary` supplying `protein_target_g` and `water_goal_ml`; `GoalModal` didn't let users adjust/auto-scale `water_goal_ml`.
- **Trigger:** Update daily calorie/macro targets or weight after logging meals for the day.
- **Impact:** Meal cards and Sharing rings displayed percentages relative to outdated/hardcoded goals.
- **Suggested Fix:** Compute Move goal % live in `MealTimeline` (and recalculate stored `daily_goal_percentages` in `applyProfileUpdateToDiary`), use `p.protein_target_g` and `p.water_goal_ml` in `TogetherCard`, and add an editable `Daily Water Goal (mL)` field (with BMI-button auto-suggestion) in `GoalModal`.
- **Status:** Resolved

### BUG-005: `GoalModal` wipes unsaved form edits whenever `profile` object identity updates while open — Fixed 2026-12-18
- **File:** `src/components/studio/modals/GoalModal.tsx:96`
- **Issue:** `useEffect` depended on `[goalModalOpen, profile]`, resetting every form input whenever `profile` re-instantiated while the dialog was open.
- **Trigger:** Open `GoalModal`, start editing fields, and have any background diary mutation update `diary`.
- **Impact:** In-progress edits in `GoalModal` were silently overwritten.
- **Suggested Fix:** Track open transitions via `wasOpenRef` so drafts hydrate strictly on `false -> true` modal open, and emit a confirmation `statusBanner` on save.
- **Status:** Resolved

### BUG-006: Rapid page reload within 250ms of saving Goals/Weight/Sleep can drop the debounced `PUT /api/v1/diary` request — Fixed 2026-12-18
- **File:** `src/context/DiaryContext.tsx:585`
- **Issue:** All mutations went through a `250ms` `setTimeout` debounce with no `beforeunload` flush.
- **Trigger:** Click **Save Goals** and refresh the tab immediately (`< 250ms`).
- **Impact:** `PUT /api/v1/diary` never fired before unload, reverting changes after reload.
- **Suggested Fix:** Flush high-intent updates (`updateProfile`, `addWeight`, `logSleep`) immediately (`{ immediate: true }`) and register a `beforeunload`/`visibilitychange` `keepalive: true` flush for any pending debounced saves.
- **Status:** Resolved
