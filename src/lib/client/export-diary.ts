import type { DiaryState } from "@/types/nutrition";

/**
 * Escapes CSV cell values and neutralizes spreadsheet formula injection
 * (`=`, `+`, `-`, `@`, tab, CR) so exported files open safely in Excel/Sheets.
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(formulaSafe)) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return formulaSafe;
}

export function buildDiaryCsv(diary: DiaryState): string {
  const headers = [
    "date",
    "entry_type",
    "slot_or_activity",
    "description",
    "calories_kcal",
    "protein_g",
    "carbs_g",
    "fat_g",
    "fiber_g",
    "water_ml",
    "sleep_hours",
  ];

  const rows: string[][] = [];
  const allDates = new Set<string>([
    ...Object.keys(diary.meals_by_date),
    ...Object.keys(diary.exercises_by_date),
    ...Object.keys(diary.water_ml_by_date),
    ...Object.keys(diary.sleep_by_date ?? {}),
  ]);

  const sortedDates = Array.from(allDates).sort().reverse();

  for (const date of sortedDates) {
    const meals = diary.meals_by_date[date] ?? [];
    for (const m of meals) {
      rows.push([
        date,
        "meal",
        m.inferred_meal_slot,
        m.source_prompt,
        String(m.meal_totals.calories_kcal),
        String(m.meal_totals.protein_g),
        String(m.meal_totals.carbs_g),
        String(m.meal_totals.fat_g),
        String(m.meal_totals.fiber_g),
        "",
        "",
      ]);
    }

    const exercises = diary.exercises_by_date[date] ?? [];
    for (const ex of exercises) {
      rows.push([
        date,
        "exercise",
        ex.activity_normalized,
        `${ex.source_prompt} (${ex.duration_minutes} min)`,
        String(-ex.calories_burned_kcal),
        "",
        "",
        "",
        "",
        "",
        "",
      ]);
    }

    const waterMl = diary.water_ml_by_date[date];
    const sleep = diary.sleep_by_date?.[date];
    if (waterMl !== undefined || sleep) {
      rows.push([
        date,
        "daily_recovery",
        "water_and_sleep",
        sleep?.note ?? "",
        "",
        "",
        "",
        "",
        "",
        waterMl !== undefined ? String(waterMl) : "",
        sleep ? String(sleep.duration_hours) : "",
      ]);
    }
  }

  return [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => r.map(escapeCsvCell).join(",")),
  ].join("\n");
}

export function buildDiaryJson(diary: DiaryState): string {
  return JSON.stringify(
    {
      exported_at: new Date().toISOString(),
      app: "My Calorie",
      version: "2.0",
      diary,
    },
    null,
    2
  );
}

export function triggerBrowserDownload(filename: string, content: string, mimeType: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
