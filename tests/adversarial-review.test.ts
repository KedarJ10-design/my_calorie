import type { APIContext } from "astro";
import { beforeEach, describe, expect, it } from "vitest";
import { orchestrateTextLog } from "@/lib/ai/gateway";
import { groundMealItem, matchFoodRecord } from "@/lib/nutrition/grounding";
import { parseNaturalLanguageDeterministic } from "@/lib/nutrition/nl-parser";
import { resetQuotaStoreForTests } from "@/lib/security/rate-limit";
import { createSeedDiaryState } from "@/lib/storage";
import { POST as logoutPost } from "@/pages/api/v1/auth/logout";
import { POST as photoPost } from "@/pages/api/v1/log/photo";
import { MealLogResponseSchema, UserProfileSchema } from "@/types/nutrition";

const profile = UserProfileSchema.parse({});

describe("Adversarial Review & Edge-Case Regression Suite", () => {
  beforeEach(() => {
    resetQuotaStoreForTests();
  });

  it("does not misparse '45 minutes tennis' as 45 miles (distance_km must be null)", () => {
    const res = parseNaturalLanguageDeterministic({
      prompt: "45 minutes tennis",
      profile,
      executionMode: "deterministic_replay",
    });
    expect(res.entry_type).toBe("exercise");
    if (res.entry_type === "exercise") {
      expect(res.duration_minutes).toBe(45);
      expect(res.distance_km).toBeNull();
      expect(res.ai_rationale).not.toContain("km");
    }
  });

  it("parses multi-exercise prompt '40 minutes yoga and 25 minutes brisk walk' without dropping an exercise or inventing 64 km", () => {
    const res = parseNaturalLanguageDeterministic({
      prompt: "40 minutes yoga and 25 minutes brisk walk",
      profile,
      executionMode: "deterministic_replay",
    });
    expect(res.entry_type).toBe("mixed");
    if (res.entry_type === "mixed") {
      expect(res.entries).toHaveLength(2);
      const ex1 = res.entries[0];
      const ex2 = res.entries[1];
      expect(ex1.entry_type).toBe("exercise");
      expect(ex2.entry_type).toBe("exercise");
      if (ex1.entry_type === "exercise" && ex2.entry_type === "exercise") {
        expect(ex1.distance_km).toBeNull();
        expect(ex2.distance_km).toBeNull();
        expect(ex1.duration_minutes + ex2.duration_minutes).toBe(65);
      }
    }
  });

  it("does not eat Indian dish names as units in '2 idli sambar' or '2 samosa chaat'", () => {
    const res = parseNaturalLanguageDeterministic({
      prompt: "2 idli sambar",
      profile,
      executionMode: "deterministic_replay",
    });
    const meal = MealLogResponseSchema.parse(res);
    const names = meal.items.map((i) => i.item_name.toLowerCase());
    expect(names.some((n) => n.includes("idli"))).toBe(true);
    expect(names.some((n) => n.includes("sambar"))).toBe(true);
    const idliItem = meal.items.find((i) => i.item_name.toLowerCase().includes("idli"));
    expect(idliItem?.quantity).toBe(2);
  });

  it("parses complex multi-clause Hinglish prompt 'subah 2 paratha makkhan ke sath aur shaam ko 1 plate pani puri + 1 cutting chai'", () => {
    const res = parseNaturalLanguageDeterministic({
      prompt: "subah 2 paratha makkhan ke sath aur shaam ko 1 plate pani puri + 1 cutting chai",
      profile,
      executionMode: "deterministic_replay",
    });
    const meal = MealLogResponseSchema.parse(res);
    const names = meal.items.map((i) => i.item_name.toLowerCase());
    expect(names.some((n) => n.includes("paratha"))).toBe(true);
    expect(names.some((n) => n.includes("butter") || n.includes("makkhan"))).toBe(true);
    expect(names.some((n) => n.includes("pani puri") || n.includes("golgappa"))).toBe(true);
    expect(names.some((n) => n.includes("chai"))).toBe(true);

    const parathaItem = meal.items.find((i) => i.item_name.toLowerCase().includes("paratha"));
    expect(parathaItem?.quantity).toBe(2);
    expect(meal.meal_totals.calories_kcal).toBeGreaterThanOrEqual(750);
    expect(meal.meal_totals.calories_kcal).toBeLessThanOrEqual(1250);
  });

  it("uses word-boundary matching so 'eggplant', 'veggie', and 'steamed vegetables' never false-match Whole Egg or Tea", () => {
    const eggplant = matchFoodRecord("eggplant");
    expect(eggplant.record?.name.toLowerCase() ?? "").not.toContain("whole egg");

    const veggie = matchFoodRecord("veggie");
    expect(veggie.record?.name.toLowerCase() ?? "").not.toContain("whole egg");

    const veggies = matchFoodRecord("steamed vegetables");
    expect(veggies.record?.name.toLowerCase() ?? "").not.toContain("tea");
    expect(veggies.record?.name.toLowerCase() ?? "").not.toContain("chai");
  });

  it("grounds Indian 'curd' / 'dahi' to Indian Homemade Curd (not Nonfat Greek Yogurt with 15g protein)", () => {
    const curd = groundMealItem({ item_name: "curd", quantity: 1, unit: "katori" }, 0);
    expect(curd.item_name.toLowerCase()).toMatch(/curd|dahi/);
    expect(curd.protein_g).toBeGreaterThan(3);
    expect(curd.protein_g).toBeLessThan(8);
    expect(curd.fat_g).toBeGreaterThan(2);

    const dahi = groundMealItem({ item_name: "dahi", quantity: 1, unit: "katori" }, 0);
    expect(dahi.item_name.toLowerCase()).toMatch(/curd|dahi/);
  });

  it("returns unique entry_id and accurate selectedDate on semantic cache hits", async () => {
    const first = await orchestrateTextLog({
      rawPrompt: "1 cup masala chai",
      locale: "en-IN",
      profile,
      selectedDate: "2026-12-08",
    });
    const second = await orchestrateTextLog({
      rawPrompt: "1 cup masala chai",
      locale: "en-IN",
      profile,
      selectedDate: "2026-12-09",
    });

    expect(first.result.entry_type).toBe("meal");
    expect(second.result.entry_type).toBe("meal");
    if (first.result.entry_type === "meal" && second.result.entry_type === "meal") {
      expect(second.result.entry_id).not.toBe(first.result.entry_id);
      expect(first.result.metadata.date).toBe("2026-12-08");
      expect(second.result.metadata.date).toBe("2026-12-09");
    }
  });

  it("handles unit-changing corrections ('make the poha 100 g') without 100x bowl explosion and supports word numbers ('half katori')", () => {
    const baseMeal = MealLogResponseSchema.parse(
      parseNaturalLanguageDeterministic({
        prompt: "1 bowl kanda poha and 1 katori dal tadka",
        profile,
        executionMode: "deterministic_replay",
      })
    );

    const gramCorrection = parseNaturalLanguageDeterministic({
      prompt: "actually make the poha 100 g",
      profile,
      executionMode: "deterministic_replay",
      correctionContext: { target_entry_id: baseMeal.entry_id, current_entry: baseMeal },
    });
    expect(gramCorrection.entry_type).toBe("correction");
    if (gramCorrection.entry_type === "correction" && gramCorrection.updated_entry.entry_type === "meal") {
      const poha = gramCorrection.updated_entry.items[0];
      expect(poha.unit).toBe("g");
      expect(poha.quantity).toBe(100);
      expect(poha.calories_kcal).toBeGreaterThan(100);
      expect(poha.calories_kcal).toBeLessThan(200);
    }

    const halfCorrection = parseNaturalLanguageDeterministic({
      prompt: "actually make the dal half katori",
      profile,
      executionMode: "deterministic_replay",
      correctionContext: { target_entry_id: baseMeal.entry_id, current_entry: baseMeal },
    });
    expect(halfCorrection.entry_type).toBe("correction");
    if (halfCorrection.entry_type === "correction" && halfCorrection.updated_entry.entry_type === "meal") {
      const dal = halfCorrection.updated_entry.items[1];
      expect(dal.quantity).toBe(0.5);
    }

    // Should NOT hijack a brand new meal mentioning 'make' as a correction of poha
    const newMeal = parseNaturalLanguageDeterministic({
      prompt: "make 2 boiled eggs and 1 slice whole wheat toast",
      profile,
      executionMode: "deterministic_replay",
      correctionContext: { target_entry_id: baseMeal.entry_id, current_entry: baseMeal },
    });
    expect(newMeal.entry_type).toBe("meal");
  });

  it("rejects unknown sample_photo_id with 400 and sets Secure cookie parity on HTTPS logout", async () => {
    const badPhoto = await photoPost({
      request: new Request("http://localhost:3000/api/v1/log/photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sample_photo_id: "nonexistent_id_999" }),
      }),
    } as unknown as APIContext);
    expect(badPhoto.status).toBe(400);

    const httpsLogout = await logoutPost({
      request: new Request("https://journable.example.com/api/v1/auth/logout", { method: "POST" }),
    } as unknown as APIContext);
    expect(httpsLogout.headers.get("set-cookie") || "").toContain("Secure");
  });

  it("handles size modifiers ('1 small bowl poha', 'half plate biryani') and seeds clean Priya diary without bogus km or Greek yogurt for curd", () => {
    const smallPoha = MealLogResponseSchema.parse(
      parseNaturalLanguageDeterministic({
        prompt: "1 small bowl poha and half plate chicken biryani",
        profile,
        executionMode: "deterministic_replay",
      })
    );
    expect(smallPoha.items).toHaveLength(2);
    expect(smallPoha.items[0].quantity).toBe(0.75);
    expect(smallPoha.items[1].quantity).toBe(0.5);

    const priyaDiary = createSeedDiaryState("user_2");
    const todayKey = Object.keys(priyaDiary.exercises_by_date).sort().reverse()[0];
    const todayEx = priyaDiary.exercises_by_date[todayKey];
    expect(todayEx).toHaveLength(2);
    for (const ex of todayEx) {
      expect(ex.distance_km).toBeNull();
    }
    const todayBf = priyaDiary.meals_by_date[todayKey][0];
    const curdItem = todayBf.items.find((i) => i.item_name.toLowerCase().includes("curd"));
    expect(curdItem).toBeDefined();
    expect(curdItem?.item_name.toLowerCase()).not.toContain("greek");
  });

  it("parses standalone weigh-ins ('72.5 kg', '160 lbs') without hijacking food weights ('1 kg paneer')", () => {
    const kgRes = parseNaturalLanguageDeterministic({
      prompt: "72.5 kg",
      profile,
      executionMode: "deterministic_replay",
    });
    expect(kgRes.entry_type).toBe("weight");
    if (kgRes.entry_type === "weight") {
      expect(kgRes.weight_kg).toBe(72.5);
      expect(kgRes.display_unit).toBe("kg");
    }

    const lbsRes = parseNaturalLanguageDeterministic({
      prompt: "160 lbs",
      profile,
      executionMode: "deterministic_replay",
    });
    expect(lbsRes.entry_type).toBe("weight");
    if (lbsRes.entry_type === "weight") {
      expect(lbsRes.display_unit).toBe("lbs");
      expect(lbsRes.weight_kg).toBeCloseTo(72.6, 1);
    }

    const foodRes = parseNaturalLanguageDeterministic({
      prompt: "1 kg paneer",
      profile,
      executionMode: "deterministic_replay",
    });
    expect(foodRes.entry_type).toBe("meal");
  });

  it("picks the replacement quantity (not the rejected old quantity) in 'actually 3 rotis instead of 2'", () => {
    const baseMeal = MealLogResponseSchema.parse(
      parseNaturalLanguageDeterministic({
        prompt: "2 phulka roti, 1 katori dal tadka, and 100g paneer bhurji",
        profile,
        executionMode: "deterministic_replay",
      })
    );

    const corrected = parseNaturalLanguageDeterministic({
      prompt: "actually 3 rotis instead of 2",
      profile,
      executionMode: "deterministic_replay",
      correctionContext: { target_entry_id: baseMeal.entry_id, current_entry: baseMeal },
    });
    expect(corrected.entry_type).toBe("correction");
    if (corrected.entry_type === "correction" && corrected.updated_entry.entry_type === "meal") {
      const roti = corrected.updated_entry.items[0];
      expect(roti.quantity).toBe(3);
      expect(corrected.patch_summary).toContain("to 3");
      expect(corrected.updated_entry.meal_totals.calories_kcal).toBeGreaterThan(
        baseMeal.meal_totals.calories_kcal
      );
    }

    const leadingInstead = parseNaturalLanguageDeterministic({
      prompt: "instead of 2 rotis make it 4 rotis",
      profile,
      executionMode: "deterministic_replay",
      correctionContext: { target_entry_id: baseMeal.entry_id, current_entry: baseMeal },
    });
    expect(leadingInstead.entry_type).toBe("correction");
    if (leadingInstead.entry_type === "correction" && leadingInstead.updated_entry.entry_type === "meal") {
      expect(leadingInstead.updated_entry.items[0].quantity).toBe(4);
    }
  });
});
