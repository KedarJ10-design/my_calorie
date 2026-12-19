import crypto from "crypto";
import fs from "fs";
import path from "path";
import { getPublicMembers } from "./auth";
import { checkDatabaseHealth, ensureDbSchema, getDbPool } from "./db";
import { getDataDir, isDatabaseConfigured, isVercelRuntime } from "./env";
import { parseNaturalLanguageDeterministic } from "./nutrition/nl-parser";
import {
  DiaryStateSchema,
  type DiaryState,
  type ExerciseLogResponse,
  type FavoriteTemplate,
  type MealLogResponse,
  type UserProfile,
} from "@/types/nutrition";

export { getDataDir };

const USER_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/;
const memoryFallback = new Map<string, DiaryState>();
const memoryFileMeta = new Map<
  string,
  { filePath: string; mtimeMs: number; size: number; ino: number }
>();
const memoryCheers = new Map<string, Record<string, number>>();
const userWriteLocks = new Map<string, Promise<void>>();

export class DiaryPersistenceError extends Error {
  public readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "DiaryPersistenceError";
    this.cause = cause;
  }
}

export class DiaryConflictError extends Error {
  public readonly latestDiary: DiaryState;

  constructor(latestDiary: DiaryState) {
    super("Diary was updated in another session or tab.");
    this.name = "DiaryConflictError";
    this.latestDiary = latestDiary;
  }
}

export async function withUserWriteLock<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  const prev = userWriteLocks.get(userId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = prev.then(() => current);
  userWriteLocks.set(userId, queued);

  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (userWriteLocks.get(userId) === queued) {
      userWriteLocks.delete(userId);
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ensureDataDir(): boolean {
  const dir = getDataDir();
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

export function checkStorageReady(): { ok: boolean } {
  const dir = getDataDir();
  try {
    if (!ensureDataDir()) return { ok: false };
    if (!fs.statSync(dir).isDirectory()) return { ok: false };
    fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function checkStorageReadyAsync(): Promise<{
  ok: boolean;
  backend: "postgres" | "filesystem" | "ephemeral_unconfigured";
}> {
  if (isDatabaseConfigured()) {
    const ok = await checkDatabaseHealth();
    return { ok, backend: "postgres" };
  }
  if (isVercelRuntime()) {
    return { ok: false, backend: "ephemeral_unconfigured" };
  }
  return { ok: checkStorageReady().ok, backend: "filesystem" };
}

function recordFileMeta(userId: string, filePath: string): void {
  try {
    const stat = fs.statSync(filePath);
    memoryFileMeta.set(userId, {
      filePath,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      ino: stat.ino,
    });
  } catch {
    memoryFileMeta.delete(userId);
  }
}

function formatLocalIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function getDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return formatLocalIsoDate(d);
}

export function createSeedDiaryState(userId = "guest"): DiaryState {
  const isUser2 = userId === "user_2";
  const today = getDateOffset(0);
  const yesterday = getDateOffset(-1);
  const twoDaysAgo = getDateOffset(-2);
  const threeDaysAgo = getDateOffset(-3);

  const profile: UserProfile = isUser2
    ? {
        weight_kg: 61.5,
        target_weight_kg: 57.0,
        height_cm: 163,
        age: 28,
        sex: "female",
        activity_level: "moderate",
        goal_type: "fat_loss",
        goal_pace_kg_per_week: -0.35,
        daily_calorie_target: 1650,
        macro_targets_g: { carbs: 165, protein: 124, fat: 55 },
        diet_preference: "high_protein",
        include_exercise_in_remaining: true,
        water_goal_ml: 2500,
        weight_unit: "kg",
        share_with_partner: true,
        target_wake_time: "07:00",
        onboarding_completed: false,
      }
    : {
        weight_kg: 74.2,
        target_weight_kg: 68.0,
        height_cm: 175,
        age: 30,
        sex: "male",
        activity_level: "moderate",
        goal_type: "fat_loss",
        goal_pace_kg_per_week: -0.45,
        daily_calorie_target: 2000,
        macro_targets_g: { carbs: 195, protein: 171, fat: 55 },
        diet_preference: "balanced",
        include_exercise_in_remaining: true,
        water_goal_ml: 2750,
        weight_unit: "kg",
        share_with_partner: true,
        target_wake_time: "07:00",
        onboarding_completed: false,
      };

  const localIsoTimestamp = (date: string, hh: number, mm: number): string => {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(y || 2026, (m || 1) - 1, d || 1, hh, mm, 0, 0).toISOString();
  };

  const SLOT_LOCAL_TIME: Record<"breakfast" | "lunch" | "dinner" | "snack", [number, number]> = {
    breakfast: [8, 30],
    lunch: [13, 15],
    dinner: [20, 0],
    snack: [16, 30],
  };

  const makeMeal = (prompt: string, date: string, slot: "breakfast" | "lunch" | "dinner" | "snack"): MealLogResponse => {
    const res = parseNaturalLanguageDeterministic({
      prompt,
      profile,
      executionMode: "deterministic_replay",
      selectedDate: date,
      providerModel: "seeded-indian-ifct",
    });
    if (res.entry_type === "meal") {
      const [hh, mm] = SLOT_LOCAL_TIME[slot];
      return {
        ...res,
        inferred_meal_slot: slot,
        metadata: {
          ...res.metadata,
          timestamp: localIsoTimestamp(date, hh, mm),
        },
      };
    }
    throw new Error("Expected meal in seed");
  };

  const makeExercises = (prompt: string, date: string): ExerciseLogResponse[] => {
    const res = parseNaturalLanguageDeterministic({
      prompt,
      profile,
      executionMode: "deterministic_replay",
      selectedDate: date,
      providerModel: "seeded-met",
    });
    const ts = localIsoTimestamp(date, 17, 30);
    if (res.entry_type === "exercise") {
      return [{ ...res, metadata: { ...res.metadata, timestamp: ts } }];
    }
    if (res.entry_type === "mixed") {
      return res.entries
        .filter((e): e is ExerciseLogResponse => e.entry_type === "exercise")
        .map((e) => ({ ...e, metadata: { ...e.metadata, timestamp: ts } }));
    }
    throw new Error("Expected exercise in seed");
  };

  const breakfastToday = isUser2
    ? makeMeal("2 besan chilla, 1 katori curd, and 1 cup masala chai", today, "breakfast")
    : makeMeal("1 bowl kanda poha, 2 boiled eggs, and 1 cup masala chai", today, "breakfast");

  const lunchToday = isUser2
    ? makeMeal("2 phulka roti, 1 katori palak paneer, and 1 katori dal tadka", today, "lunch")
    : makeMeal("2 phulka roti, 1 katori dal tadka, 150g paneer bhurji, and 1 katori raita", today, "lunch");

  const exercisesToday = isUser2
    ? makeExercises("40 minutes yoga and 25 minutes brisk walk", today)
    : makeExercises("45 minutes tennis", today);

  const mealYesterday1 = makeMeal("1 masala dosa, 1 katori sambar, and 2 tbsp coconut chutney", yesterday, "breakfast");
  const mealYesterday2 = makeMeal("1 plate chicken biryani and 1 katori boondi raita", yesterday, "lunch");
  const mealYesterday3 = makeMeal("2 roti, 1 katori bhindi masala, and 1 katori moong dal", yesterday, "dinner");
  const exYesterday = makeExercises("3km light jog", yesterday);

  const meal2Days1 = makeMeal("2 aloo paratha, 1 katori curd, and 1 cup masala chai", twoDaysAgo, "breakfast");
  const meal2Days2 = makeMeal("1 katori rajma masala, 1 katori jeera rice, and garden salad", twoDaysAgo, "lunch");
  const meal3Days1 = makeMeal("3 steamed idli, 1 katori sambar, and 1 cup filter coffee", threeDaysAgo, "breakfast");
  const meal3Days2 = makeMeal("1 plate tandoori chicken, 1 garlic naan, and 1 katori dal tadka", threeDaysAgo, "dinner");

  const fav1Meal = makeMeal("1 bowl kanda poha and 1 cup masala chai", today, "breakfast");
  const fav2Meal = makeMeal("2 phulka roti, 1 katori dal tadka, and 100g paneer bhurji", today, "lunch");
  const fav3Meal = makeMeal("3 steamed idli and 1 katori sambar", today, "breakfast");
  const fav4Meal = makeMeal("1 plate tandoori chicken and 1 katori raita", today, "dinner");

  const favorites: FavoriteTemplate[] = [
    {
      id: "fav_poha_chai",
      label: "Kanda Poha + Masala Chai",
      prompt: "1 bowl kanda poha and 1 cup masala chai",
      entry_type: "meal",
      calories_kcal: fav1Meal.meal_totals.calories_kcal,
      carbs_g: fav1Meal.meal_totals.carbs_g,
      protein_g: fav1Meal.meal_totals.protein_g,
      fat_g: fav1Meal.meal_totals.fat_g,
      saved_meal: fav1Meal,
      usage_count: 14,
      last_used_at: today,
    },
    {
      id: "fav_dal_roti_paneer",
      label: "Ghar Ka Thali (2 Roti + Dal + Paneer)",
      prompt: "2 phulka roti, 1 katori dal tadka, and 100g paneer bhurji",
      entry_type: "meal",
      calories_kcal: fav2Meal.meal_totals.calories_kcal,
      carbs_g: fav2Meal.meal_totals.carbs_g,
      protein_g: fav2Meal.meal_totals.protein_g,
      fat_g: fav2Meal.meal_totals.fat_g,
      saved_meal: fav2Meal,
      usage_count: 19,
      last_used_at: today,
    },
    {
      id: "fav_idli_sambar",
      label: "3 Steamed Idli + Sambar",
      prompt: "3 steamed idli and 1 katori sambar",
      entry_type: "meal",
      calories_kcal: fav3Meal.meal_totals.calories_kcal,
      carbs_g: fav3Meal.meal_totals.carbs_g,
      protein_g: fav3Meal.meal_totals.protein_g,
      fat_g: fav3Meal.meal_totals.fat_g,
      saved_meal: fav3Meal,
      usage_count: 9,
      last_used_at: yesterday,
    },
    {
      id: "fav_tandoori",
      label: "High-Protein Tandoori Chicken + Raita",
      prompt: "1 plate tandoori chicken and 1 katori raita",
      entry_type: "meal",
      calories_kcal: fav4Meal.meal_totals.calories_kcal,
      carbs_g: fav4Meal.meal_totals.carbs_g,
      protein_g: fav4Meal.meal_totals.protein_g,
      fat_g: fav4Meal.meal_totals.fat_g,
      saved_meal: fav4Meal,
      usage_count: 7,
      last_used_at: twoDaysAgo,
    },
  ];

  const baseWeight = profile.weight_kg;
  const weights = [
    { id: "wt_1", weight_kg: Number((baseWeight + 1.4).toFixed(1)), recorded_at: getDateOffset(-21) },
    { id: "wt_2", weight_kg: Number((baseWeight + 1.1).toFixed(1)), recorded_at: getDateOffset(-14) },
    { id: "wt_3", weight_kg: Number((baseWeight + 0.7).toFixed(1)), recorded_at: getDateOffset(-10) },
    { id: "wt_4", weight_kg: Number((baseWeight + 0.5).toFixed(1)), recorded_at: getDateOffset(-6) },
    { id: "wt_5", weight_kg: Number((baseWeight + 0.2).toFixed(1)), recorded_at: getDateOffset(-3) },
    { id: "wt_6", weight_kg: baseWeight, recorded_at: today },
  ];

  const nowIso = new Date().toISOString();

  return {
    profile,
    meals_by_date: {
      [today]: [breakfastToday, lunchToday],
      [yesterday]: [mealYesterday1, mealYesterday2, mealYesterday3],
      [twoDaysAgo]: [meal2Days1, meal2Days2],
      [threeDaysAgo]: [meal3Days1, meal3Days2],
    },
    exercises_by_date: {
      [today]: exercisesToday,
      [yesterday]: exYesterday,
    },
    water_ml_by_date: {
      [today]: isUser2 ? 1500 : 1750,
      [yesterday]: 2500,
      [twoDaysAgo]: 2250,
    },
    sleep_by_date: {
      [yesterday]: {
        entry_id: `seed_sleep_${yesterday}`,
        date: yesterday,
        duration_hours: 7.5,
        bedtime_hhmm: "23:30",
        wake_time_hhmm: "07:00",
        quality: 4,
        source: "seed",
        logged_at: nowIso,
        last_edited_at: null,
      },
      [twoDaysAgo]: {
        entry_id: `seed_sleep_${twoDaysAgo}`,
        date: twoDaysAgo,
        duration_hours: 6.0,
        bedtime_hhmm: "01:00",
        wake_time_hhmm: "07:00",
        quality: 3,
        source: "seed",
        logged_at: nowIso,
        last_edited_at: null,
      },
    },
    weights,
    favorites,
    reminders: [
      { id: "rem_bf", label: "Breakfast & Chai Log", time: "09:00", enabled: true },
      { id: "rem_lunch", label: "Lunch Thali Nudge", time: "13:30", enabled: true },
      { id: "rem_dinner", label: "Dinner & Walk Check-in", time: "20:30", enabled: false },
    ],
    updated_at: nowIso,
  };
}

function getUserFilePath(userId: string): string {
  if (!USER_ID_PATTERN.test(userId)) {
    throw new Error("Invalid userId: must match /^[a-zA-Z0-9_-]{1,64}$/");
  }
  const resolvedBase = path.resolve(getDataDir());
  const resolvedTarget = path.resolve(resolvedBase, `diary_${userId}.json`);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error("Resolved user diary path escaped data directory");
  }
  return resolvedTarget;
}

function writeFileAtomicSync(filePath: string, content: string): void {
  const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, content, { encoding: "utf8", mode: 0o600 });
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        fs.renameSync(tmpPath, filePath);
        return;
      } catch (err) {
        lastErr = err;
        const code = (err as { code?: string })?.code;
        if (code === "EPERM" || code === "EBUSY" || code === "EACCES") {
          try {
            Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20 * (attempt + 1));
          } catch {
            // SharedArrayBuffer unavailable; retry immediately
          }
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw new DiaryPersistenceError("Failed to atomically write diary file", err);
  }
}

function tryReadValidatedDiary(filePath: string): { ok: true; data: DiaryState } | { ok: false; corrupt: boolean } {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return { ok: false, corrupt: false };
  }

  try {
    const parsed = JSON.parse(raw);
    const validated = DiaryStateSchema.safeParse(parsed);
    if (validated.success) {
      return { ok: true, data: validated.data as DiaryState };
    }
    return { ok: false, corrupt: true };
  } catch {
    return { ok: false, corrupt: true };
  }
}

export function readUserDiary(userId: string): DiaryState {
  const filePath = getUserFilePath(userId);
  const bakPath = `${filePath}.bak`;

  if (ensureDataDir()) {
    if (fs.existsSync(filePath)) {
      // Fast-path: skip re-reading & re-validating JSON when file stat metadata is unchanged
      const cached = memoryFallback.get(userId);
      const meta = memoryFileMeta.get(userId);
      if (cached && meta && meta.filePath === filePath) {
        try {
          const stat = fs.statSync(filePath);
          if (stat.mtimeMs === meta.mtimeMs && stat.size === meta.size && stat.ino === meta.ino) {
            return cached;
          }
        } catch {
          // Fall through to full read
        }
      }

      const primary = tryReadValidatedDiary(filePath);
      if (primary.ok) {
        memoryFallback.set(userId, primary.data);
        recordFileMeta(userId, filePath);
        return primary.data;
      }

      if (!primary.corrupt) {
        // Transient read failure (e.g., EPERM/EBUSY lock): prefer latest in-memory state before .bak
        const mem = memoryFallback.get(userId);
        if (mem) return mem;
        const bakFallback = fs.existsSync(bakPath) ? tryReadValidatedDiary(bakPath) : null;
        if (bakFallback?.ok) return bakFallback.data;
        return createSeedDiaryState(userId);
      }

      // Corrupt JSON or failed schema validation: quarantine instead of overwriting in place
      const corruptPath = path.join(getDataDir(), `diary_${userId}.corrupt.${Date.now()}.json`);
      try {
        fs.renameSync(filePath, corruptPath);
      } catch {
        // If quarantine rename fails, still try .bak without overwriting
      }

      if (fs.existsSync(bakPath)) {
        const bak = tryReadValidatedDiary(bakPath);
        if (bak.ok) {
          try {
            writeFileAtomicSync(filePath, JSON.stringify(bak.data, null, 2));
            recordFileMeta(userId, filePath);
          } catch {
            // Non-fatal on restore write; still return recovered backup
          }
          memoryFallback.set(userId, bak.data);
          return bak.data;
        }
      }
    }

    const seeded = createSeedDiaryState(userId);
    try {
      writeFileAtomicSync(filePath, JSON.stringify(seeded, null, 2));
      recordFileMeta(userId, filePath);
    } catch {
      // Fall back to memory if initial seed write fails
    }
    memoryFallback.set(userId, seeded);
    return seeded;
  }

  const cached = memoryFallback.get(userId);
  if (cached) return cached;
  const seeded = createSeedDiaryState(userId);
  memoryFallback.set(userId, seeded);
  return seeded;
}

async function writeFileAtomic(
  filePath: string,
  content: string,
  validateBackup?: (existingPath: string) => boolean
): Promise<void> {
  const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  const bakPath = `${filePath}.bak`;

  try {
    await fs.promises.writeFile(tmpPath, content, { encoding: "utf8", mode: 0o600 });

    if (validateBackup && fs.existsSync(filePath) && validateBackup(filePath)) {
      try {
        await fs.promises.copyFile(filePath, bakPath);
      } catch {
        // Best-effort backup
      }
    }

    let lastErr: unknown;
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await fs.promises.rename(tmpPath, filePath);
        return;
      } catch (err) {
        lastErr = err;
        const code = (err as { code?: string })?.code;
        if (code === "EPERM" || code === "EBUSY" || code === "EACCES") {
          await sleep(25 * (attempt + 1));
          continue;
        }
        throw err;
      }
    }
    throw lastErr;
  } catch (err) {
    await fs.promises.unlink(tmpPath).catch(() => {});
    throw new DiaryPersistenceError("Failed to persist user diary atomically", err);
  }
}

export async function readUserDiaryAsync(userId: string): Promise<DiaryState> {
  if (!USER_ID_PATTERN.test(userId)) {
    throw new Error("Invalid userId: must match /^[a-zA-Z0-9_-]{1,64}$/");
  }
  if (!isDatabaseConfigured()) {
    return readUserDiary(userId);
  }

  await ensureDbSchema();
  const pool = getDbPool();
  const existing = await pool.query<{ diary_json: unknown }>(
    "SELECT diary_json FROM user_diaries WHERE user_id = $1",
    [userId]
  );

  if (existing.rows.length > 0) {
    const parsed = DiaryStateSchema.safeParse(existing.rows[0].diary_json);
    if (parsed.success) {
      return parsed.data as DiaryState;
    }
  }

  const seeded = createSeedDiaryState(userId);
  await pool.query(
    `INSERT INTO user_diaries (user_id, diary_json, updated_at)
     VALUES ($1, $2::jsonb, $3::timestamptz)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId, JSON.stringify(seeded), seeded.updated_at]
  );

  const reloaded = await pool.query<{ diary_json: unknown }>(
    "SELECT diary_json FROM user_diaries WHERE user_id = $1",
    [userId]
  );
  if (reloaded.rows.length > 0) {
    const parsed = DiaryStateSchema.safeParse(reloaded.rows[0].diary_json);
    if (parsed.success) {
      return parsed.data as DiaryState;
    }
  }
  return seeded;
}

export async function writeUserDiary(
  userId: string,
  state: DiaryState,
  options?: { expectedUpdatedAt?: string }
): Promise<DiaryState> {
  if (!USER_ID_PATTERN.test(userId)) {
    throw new Error("Invalid userId: must match /^[a-zA-Z0-9_-]{1,64}$/");
  }

  if (isDatabaseConfigured()) {
    await ensureDbSchema();
    const client = await getDbPool().connect();
    try {
      await client.query("BEGIN");
      const currentRes = await client.query<{ diary_json: unknown }>(
        "SELECT diary_json FROM user_diaries WHERE user_id = $1 FOR UPDATE",
        [userId]
      );
      const currentParsed =
        currentRes.rows.length > 0
          ? DiaryStateSchema.safeParse(currentRes.rows[0].diary_json)
          : null;
      const current = currentParsed?.success ? (currentParsed.data as DiaryState) : null;

      if (
        options?.expectedUpdatedAt &&
        current?.updated_at &&
        current.updated_at !== options.expectedUpdatedAt
      ) {
        await client.query("ROLLBACK");
        throw new DiaryConflictError(current);
      }

      const prevMs = current ? Date.parse(current.updated_at || "") : 0;
      const nextIso = new Date(
        Math.max(Date.now(), Number.isFinite(prevMs) ? prevMs + 1 : 0)
      ).toISOString();
      const stamped: DiaryState = { ...state, updated_at: nextIso };

      await client.query(
        `INSERT INTO user_diaries (user_id, diary_json, updated_at)
         VALUES ($1, $2::jsonb, $3::timestamptz)
         ON CONFLICT (user_id) DO UPDATE
         SET diary_json = EXCLUDED.diary_json, updated_at = EXCLUDED.updated_at`,
        [userId, JSON.stringify(stamped), nextIso]
      );
      await client.query("COMMIT");
      return stamped;
    } catch (err) {
      await client.query("ROLLBACK").catch(() => {});
      if (err instanceof DiaryConflictError) throw err;
      throw new DiaryPersistenceError("Failed to persist user diary to Postgres", err);
    } finally {
      client.release();
    }
  }

  const filePath = getUserFilePath(userId);
  return withUserWriteLock(userId, async () => {
    if (!ensureDataDir()) {
      throw new DiaryPersistenceError("Diary storage directory is unavailable or not writable");
    }

    const current = fs.existsSync(filePath) ? tryReadValidatedDiary(filePath) : null;
    if (
      options?.expectedUpdatedAt &&
      current?.ok &&
      current.data.updated_at &&
      current.data.updated_at !== options.expectedUpdatedAt
    ) {
      throw new DiaryConflictError(current.data);
    }

    const prevMs = current?.ok ? Date.parse(current.data.updated_at || "") : 0;
    const nextIso = new Date(
      Math.max(Date.now(), Number.isFinite(prevMs) ? prevMs + 1 : 0)
    ).toISOString();
    const stamped: DiaryState = { ...state, updated_at: nextIso };
    await writeFileAtomic(
      filePath,
      JSON.stringify(stamped, null, 2),
      (p) => tryReadValidatedDiary(p).ok
    );
    memoryFallback.set(userId, stamped);
    recordFileMeta(userId, filePath);
    return stamped;
  });
}

function getCheersFilePath(): string {
  return path.join(getDataDir(), "cheers.json");
}

function readAllCheersMap(): Record<string, Record<string, number>> {
  if (ensureDataDir()) {
    const file = getCheersFilePath();
    if (fs.existsSync(file)) {
      try {
        const raw = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          return raw as Record<string, Record<string, number>>;
        }
      } catch {
        return {};
      }
    }
    return {};
  }
  const out: Record<string, Record<string, number>> = {};
  for (const [k, v] of memoryCheers.entries()) {
    out[k] = { ...v };
  }
  return out;
}

export function readTodayCheers(dateKey = getDateOffset(0)): Record<string, number> {
  const all = readAllCheersMap();
  return { ...(all[dateKey] ?? {}) };
}

export async function readTodayCheersAsync(dateKey = getDateOffset(0)): Promise<Record<string, number>> {
  if (!isDatabaseConfigured()) {
    return readTodayCheers(dateKey);
  }
  await ensureDbSchema();
  const res = await getDbPool().query<{ target_member_id: string; cheer_count: number }>(
    "SELECT target_member_id, cheer_count FROM partner_cheers WHERE day_key = $1",
    [dateKey]
  );
  const out: Record<string, number> = {};
  for (const row of res.rows) {
    out[row.target_member_id] = Number(row.cheer_count) || 0;
  }
  return out;
}

export async function incrementPartnerCheer(
  targetMemberId: string,
  dateKey = getDateOffset(0)
): Promise<number> {
  if (!USER_ID_PATTERN.test(targetMemberId)) {
    throw new Error("Invalid member ID");
  }
  if (isDatabaseConfigured()) {
    await ensureDbSchema();
    const pool = getDbPool();
    const cutoff = getDateOffset(-14);
    await pool.query("DELETE FROM partner_cheers WHERE day_key < $1", [cutoff]).catch(() => {});
    const res = await pool.query<{ cheer_count: number }>(
      `INSERT INTO partner_cheers (day_key, target_member_id, cheer_count)
       VALUES ($1, $2, 1)
       ON CONFLICT (day_key, target_member_id) DO UPDATE
       SET cheer_count = LEAST(999, partner_cheers.cheer_count + 1)
       RETURNING cheer_count`,
      [dateKey, targetMemberId]
    );
    return Number(res.rows[0]?.cheer_count ?? 1);
  }
  return withUserWriteLock("__cheers__", async () => {
    const all = readAllCheersMap();
    // Retain only the most recent 14 days of cheer counts
    const pruned: Record<string, Record<string, number>> = {};
    const cutoff = getDateOffset(-14);
    for (const [day, counts] of Object.entries(all)) {
      if (day >= cutoff) pruned[day] = counts;
    }

    const dayCounts = { ...(pruned[dateKey] ?? {}) };
    const nextCount = Math.min(999, (dayCounts[targetMemberId] ?? 0) + 1);
    dayCounts[targetMemberId] = nextCount;
    pruned[dateKey] = dayCounts;

    if (ensureDataDir()) {
      await writeFileAtomic(
        getCheersFilePath(),
        JSON.stringify(pruned, null, 2),
        (p) => {
          try {
            const parsed = JSON.parse(fs.readFileSync(p, "utf8"));
            return Boolean(parsed && typeof parsed === "object" && !Array.isArray(parsed));
          } catch {
            return false;
          }
        }
      );
    } else {
      memoryCheers.set(dateKey, dayCounts);
    }
    return nextCount;
  });
}

export interface PartnerSummary {
  id: string;
  name: string;
  avatar: string;
  today_calories: number;
  daily_calorie_target: number;
  today_protein_g: number;
  protein_target_g: number;
  today_exercise_kcal: number;
  water_ml: number;
  water_goal_ml: number;
  streak_days: number;
  today_cheers: number;
  recent_meals: Array<{
    title: string;
    calories_kcal: number;
    protein_g: number;
    slot: string;
    timestamp: string;
  }>;
  sharing_enabled: boolean;
}

function computeConsecutiveStreak(diary: DiaryState, today: string, yesterday: string): number {
  const loggedDateSet = new Set(
    Object.keys(diary.meals_by_date).filter((d) => (diary.meals_by_date[d]?.length ?? 0) > 0)
  );
  if (loggedDateSet.size === 0) return 0;

  let cursorOffset: number | null = null;
  if (loggedDateSet.has(today)) {
    cursorOffset = 0;
  } else if (loggedDateSet.has(yesterday)) {
    cursorOffset = -1;
  } else {
    return 0;
  }

  let streak = 0;
  while (true) {
    const dateKey = getDateOffset(cursorOffset);
    if (!loggedDateSet.has(dateKey)) break;
    streak += 1;
    cursorOffset -= 1;
  }
  return streak;
}

function buildPartnerSummary(
  member: { id: string; name: string; avatar: string },
  diary: DiaryState,
  today: string,
  yesterday: string,
  todayCheers: Record<string, number>,
  authenticated: boolean
): PartnerSummary {
  const todayMeals = diary.meals_by_date[today] ?? [];
  const todayExercises = diary.exercises_by_date[today] ?? [];
  const todayCalories = todayMeals.reduce((sum, m) => sum + m.meal_totals.calories_kcal, 0);
  const todayProtein = Number(todayMeals.reduce((sum, m) => sum + m.meal_totals.protein_g, 0).toFixed(1));
  const todayExercise = todayExercises.reduce((sum, e) => sum + e.calories_burned_kcal, 0);

  const shareEnabled = diary.profile.share_with_partner !== false;
  const streakDays = shareEnabled ? computeConsecutiveStreak(diary, today, yesterday) : 0;

  return {
    id: member.id,
    name: member.name,
    avatar: member.avatar,
    today_calories: shareEnabled ? todayCalories : 0,
    daily_calorie_target: shareEnabled ? diary.profile.daily_calorie_target : 0,
    today_protein_g: shareEnabled ? todayProtein : 0,
    protein_target_g: shareEnabled ? diary.profile.macro_targets_g.protein : 0,
    today_exercise_kcal: shareEnabled ? todayExercise : 0,
    water_ml: shareEnabled ? diary.water_ml_by_date[today] ?? 0 : 0,
    water_goal_ml: shareEnabled ? diary.profile.water_goal_ml : 0,
    streak_days: streakDays,
    today_cheers: authenticated && shareEnabled ? todayCheers[member.id] ?? 0 : 0,
    recent_meals:
      authenticated && shareEnabled
        ? todayMeals.slice(0, 4).map((m) => ({
            title: m.source_prompt,
            calories_kcal: m.meal_totals.calories_kcal,
            protein_g: m.meal_totals.protein_g,
            slot: m.inferred_meal_slot,
            timestamp: m.metadata.timestamp,
          }))
        : [],
    sharing_enabled: shareEnabled,
  };
}

export function getTwoPersonTogetherFeed({
  authenticated = false,
}: { authenticated?: boolean } = {}): PartnerSummary[] {
  const members = getPublicMembers();
  const today = getDateOffset(0);
  const yesterday = getDateOffset(-1);
  const todayCheers = authenticated ? readTodayCheers(today) : {};

  return members.map((member) => {
    // Unauthenticated callers receive safe demo summaries without reading private disk logs
    const diary = authenticated ? readUserDiary(member.id) : createSeedDiaryState(member.id);
    return buildPartnerSummary(member, diary, today, yesterday, todayCheers, authenticated);
  });
}

export async function getTwoPersonTogetherFeedAsync({
  authenticated = false,
}: { authenticated?: boolean } = {}): Promise<PartnerSummary[]> {
  if (!isDatabaseConfigured()) {
    return getTwoPersonTogetherFeed({ authenticated });
  }
  const members = getPublicMembers();
  const today = getDateOffset(0);
  const yesterday = getDateOffset(-1);
  const [todayCheers, diaries] = await Promise.all([
    authenticated ? readTodayCheersAsync(today) : Promise.resolve<Record<string, number>>({}),
    Promise.all(
      members.map((m) => (authenticated ? readUserDiaryAsync(m.id) : Promise.resolve(createSeedDiaryState(m.id))))
    ),
  ]);

  return members.map((member, idx) =>
    buildPartnerSummary(member, diaries[idx], today, yesterday, todayCheers, authenticated)
  );
}
