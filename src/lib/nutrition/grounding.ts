import { USDA_FOOD_DB, type FoodReferenceRecord } from "./usda-db";
import type {
  DailyGoalPercentages,
  MealItem,
  MealLogResponse,
  MealTotals,
  UserProfile,
} from "@/types/nutrition";

const GENERIC_UNIT_TO_GRAMS: Record<string, number> = {
  g: 1,
  gm: 1,
  gms: 1,
  gram: 1,
  grams: 1,
  kg: 1000,
  oz: 28.35,
  ounce: 28.35,
  ounces: 28.35,
  lb: 453.59,
  lbs: 453.59,
  ml: 1,
  l: 1000,
  cup: 200,
  cups: 200,
  tbsp: 15,
  tablespoon: 15,
  tablespoons: 15,
  tsp: 5,
  teaspoon: 5,
  teaspoons: 5,
  slice: 32,
  slices: 32,
  piece: 100,
  pieces: 100,
  pcs: 100,
  bowl: 300,
  bowls: 300,
  plate: 340,
  plates: 340,
  glass: 250,
  glasses: 250,
  mug: 300,
  can: 355,
  cans: 355,
  bottle: 355,
  packet: 210,
  pack: 210,
  scoop: 33,
  scoops: 33,
  handful: 28,
  serving: 160,
  servings: 160,
  small: 90,
  medium: 140,
  large: 200,
  katori: 150,
  ladle: 100,
  spoon: 10,
  roti: 35,
  phulka: 30,
  chapati: 35,
  bhakri: 60,
  paratha: 95,
  naan: 90,
  poori: 35,
  puri: 35,
  idli: 55,
  dosa: 110,
  vada: 60,
  samosa: 85,
  chilla: 75,
  cutting: 100,
  omelette: 120,
  omelet: 120,
  tortilla: 50,
};

export interface CandidateMealItem {
  item_name: string;
  quantity: number;
  unit: string;
  prep_method?: string;
  estimated_grams?: number;
  /** Optional LLM fallback estimates used only if DB similarity < 0.78 */
  llm_fallback?: {
    calories_kcal: number;
    carbs_g: number;
    protein_g: number;
    fat_g: number;
    fiber_g?: number;
    sugar_g?: number;
    sodium_mg?: number;
    vitamins_summary?: string[];
  };
  confidence_hint?: number;
  ambiguity_flag?: boolean;
  ambiguity_note?: string;
}

export function normalizeUnit(unit: string): string {
  const cleaned = unit.toLowerCase().trim().replace(/\.$/, "");
  const singularMap: Record<string, string> = {
    gm: "g",
    gms: "g",
    grams: "g",
    gram: "g",
    kgs: "kg",
    kilogram: "kg",
    kilograms: "kg",
    ounces: "oz",
    ounce: "oz",
    pound: "lb",
    pounds: "lb",
    mls: "ml",
    milliliter: "ml",
    milliliters: "ml",
    millilitre: "ml",
    millilitres: "ml",
    liter: "l",
    liters: "l",
    litre: "l",
    litres: "l",
    cups: "cup",
    slices: "slice",
    pieces: "piece",
    pcs: "piece",
    bowls: "bowl",
    plates: "plate",
    glasses: "glass",
    mugs: "mug",
    cans: "can",
    bottles: "bottle",
    packets: "packet",
    packs: "pack",
    scoops: "scoop",
    tablespoons: "tbsp",
    tablespoon: "tbsp",
    teaspoons: "tsp",
    teaspoon: "tsp",
    servings: "serving",
    tacos: "taco",
    rolls: "roll",
    fillets: "fillet",
    breasts: "breast",
    eggs: "egg",
    strips: "strip",
    bars: "bar",
    squares: "square",
    wraps: "wrap",
    sandwiches: "sandwich",
    burgers: "burger",
    katoris: "katori",
    rotis: "roti",
    phulkas: "phulka",
    chapatis: "chapati",
    chapattis: "chapati",
    bhakris: "bhakri",
    parathas: "paratha",
    paranthas: "paratha",
    naans: "naan",
    pooris: "poori",
    puris: "puri",
    idlis: "idli",
    dosas: "dosa",
    vadas: "vada",
    samosas: "samosa",
    chillas: "chilla",
    omelettes: "omelette",
    omelets: "omelet",
    dates: "date",
    almonds: "almond",
    walnuts: "walnut",
    cashews: "cashew",
    pistachios: "pistachio",
    spoons: "spoon",
    ladles: "ladle",
  };
  return singularMap[cleaned] ?? (cleaned || "serving");
}

const PREP_MODIFIER_TOKENS = new Set([
  "crispy",
  "crunchy",
  "fresh",
  "hot",
  "cold",
  "warm",
  "iced",
  "homemade",
  "cooked",
  "raw",
  "steamed",
  "boiled",
  "grilled",
  "baked",
  "roasted",
  "fried",
  "deep",
  "pan",
  "seared",
  "sauteed",
  "air",
  "plain",
  "regular",
  "style",
  "tadka",
  "unsweetened",
  "sweetened",
  "spicy",
  "light",
  "extra",
  "scrambled",
  "poached",
  "ghee",
  "butter",
  "oil",
]);

function stemToken(token: string): string {
  if (token.length > 4 && token.endsWith("ies")) return `${token.slice(0, -3)}y`;
  if (token.length > 3 && token.endsWith("s") && !token.endsWith("ss") && !token.endsWith("us")) {
    return token.slice(0, -1);
  }
  return token;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF\u3040-\u30FF\u4E00-\u9FFF\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length > 1 && !["with", "and", "of", "in", "on", "for", "a", "an", "the"].includes(t));
}

function tokenMatches(a: string, bSet: Set<string>): boolean {
  return bSet.has(a) || bSet.has(stemToken(a));
}

function buildTokenSet(tokens: string[]): Set<string> {
  const set = new Set<string>();
  for (const t of tokens) {
    set.add(t);
    set.add(stemToken(t));
  }
  return set;
}

export function matchFoodRecord(itemName: string): {
  record: FoodReferenceRecord | null;
  similarity: number;
  matchMethod: "exact_grounded" | "fuzzy_grounded" | "llm_estimate";
} {
  const rawQuery = itemName.toLowerCase().trim();
  if (!rawQuery) return { record: null, similarity: 0, matchMethod: "llm_estimate" };

  // Strip trailing sugar-removal modifiers when paired with a beverage/dish name
  const strippedQuery = rawQuery
    .replace(/\b(?:without\s+sugar|no\s+sugar|sugar[- ]free|bina\s+cheeni|unsweetened)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  const query = strippedQuery.length > 0 ? strippedQuery : rawQuery;

  // 1. Exact name or alias match
  for (const rec of USDA_FOOD_DB) {
    const recNameLower = rec.name.toLowerCase();
    if (
      rawQuery === recNameLower ||
      query === recNameLower ||
      rec.aliases.some((a) => {
        const al = a.toLowerCase();
        return al === rawQuery || al === query;
      })
    ) {
      return { record: rec, similarity: 1.0, matchMethod: "exact_grounded" };
    }
  }

  let bestRecord: FoodReferenceRecord | null = null;
  let bestScore = 0;

  const queryTokens = tokenize(query);
  if (queryTokens.length === 0) {
    return { record: null, similarity: 0, matchMethod: "llm_estimate" };
  }
  const queryTokenSet = buildTokenSet(queryTokens);

  for (const rec of USDA_FOOD_DB) {
    const recNameLower = rec.name.toLowerCase();

    // 2. Score each alias independently using weighted token recall + precision.
    // Never use reverse substring containment (alias containing query) so "coconut"
    // never matches "coconut chutney" and "peanut" never matches "peanut butter".
    for (const alias of rec.aliases) {
      const aTokens = tokenize(alias);
      if (aTokens.length === 0) continue;

      let matchedAliasCount = 0;
      for (const at of aTokens) {
        if (tokenMatches(at, queryTokenSet)) matchedAliasCount += 1;
      }

      const aliasRecall = matchedAliasCount / aTokens.length;
      if (aliasRecall < 1 && !(aTokens.length >= 3 && aliasRecall >= 0.75)) {
        continue;
      }

      const aTokenSet = buildTokenSet(aTokens);
      let matchedWeight = 0;
      let unmatchedWeight = 0;

      for (const qt of queryTokens) {
        if (tokenMatches(qt, aTokenSet)) {
          matchedWeight += 1.0;
        } else {
          // Prep/cooking modifiers incur a minor penalty; unmatched food nouns (e.g. "pie" in "apple pie")
          // incur a heavy penalty so compound dishes never false-match single ingredients.
          unmatchedWeight += PREP_MODIFIER_TOKENS.has(qt) || PREP_MODIFIER_TOKENS.has(stemToken(qt)) ? 0.14 : 1.5;
        }
      }

      if (matchedWeight === 0) continue;

      const precision = matchedWeight / (matchedWeight + unmatchedWeight);
      const lengthBonus = Math.min(0.06, aTokens.length * 0.02);
      const score = Math.min(0.98, aliasRecall * (precision * 0.93 + lengthBonus));

      if (score > bestScore) {
        bestScore = score;
        bestRecord = rec;
      }
    }

    // 3. Secondary check against record display name tokens (e.g. "whole wheat chapati" -> "Whole Wheat Roti / Phulka / Chapati")
    const nameTokens = tokenize(recNameLower);
    if (nameTokens.length > 0) {
      const nameTokenSet = buildTokenSet(nameTokens);
      let matchedWeight = 0;
      let unmatchedWeight = 0;
      let matchedCount = 0;
      for (const qt of queryTokens) {
        if (tokenMatches(qt, nameTokenSet)) {
          matchedWeight += 1.0;
          matchedCount += 1;
        } else {
          unmatchedWeight += PREP_MODIFIER_TOKENS.has(qt) || PREP_MODIFIER_TOKENS.has(stemToken(qt)) ? 0.14 : 1.5;
        }
      }
      if (matchedCount >= 2 || (queryTokens.length === 1 && nameTokens.length === 1 && matchedCount === 1)) {
        const precision = matchedWeight / (matchedWeight + unmatchedWeight);
        const nameRecall = Math.min(1, matchedCount / Math.min(queryTokens.length, nameTokens.length));
        const score = Math.min(0.95, precision * 0.88 + nameRecall * 0.05);
        if (score > bestScore) {
          bestScore = score;
          bestRecord = rec;
        }
      }
    }
  }

  if (bestRecord && bestScore >= 0.78) {
    return {
      record: bestRecord,
      similarity: Number(bestScore.toFixed(2)),
      matchMethod: bestScore >= 0.92 ? "exact_grounded" : "fuzzy_grounded",
    };
  }

  return { record: null, similarity: Number(bestScore.toFixed(2)), matchMethod: "llm_estimate" };
}

export function resolveGrams(
  record: FoodReferenceRecord | null,
  quantity: number,
  unit: string,
  explicitGrams?: number
): number {
  const safeQty = Number.isFinite(quantity) && quantity > 0 ? quantity : 1;
  const normUnit = normalizeUnit(unit);

  // 1. Explicit mass & volume units are always deterministic
  if (normUnit === "g") return safeQty;
  if (normUnit === "kg") return safeQty * 1000;
  if (normUnit === "oz") return safeQty * 28.35;
  if (normUnit === "lb" || normUnit === "lbs") return safeQty * 453.59;
  if (normUnit === "ml") return safeQty;
  if (normUnit === "l") return safeQty * 1000;

  // 2. When record matches and unit is an explicit non-"serving" household unit,
  // honor deterministic record/generic unit weights instead of letting LLM estimates override.
  if (record && normUnit !== "serving") {
    if (record.unit_grams?.[normUnit]) {
      return safeQty * record.unit_grams[normUnit];
    }
    if (normUnit === record.default_unit) {
      return safeQty * record.default_serving_g;
    }
    if (GENERIC_UNIT_TO_GRAMS[normUnit]) {
      return safeQty * GENERIC_UNIT_TO_GRAMS[normUnit];
    }
  }

  // 3. Explicit gram estimate (for generic "serving" or ungrounded dishes)
  if (explicitGrams && Number.isFinite(explicitGrams) && explicitGrams > 0) {
    return explicitGrams;
  }

  // 4. Matched record default / serving fallback
  if (record) {
    if (record.unit_grams?.[normUnit]) {
      return safeQty * record.unit_grams[normUnit];
    }
    if (normUnit === "serving" || normUnit === record.default_unit) {
      return safeQty * record.default_serving_g;
    }
  }

  // 5. Generic household unit fallback (also applies when record is null)
  const generic = GENERIC_UNIT_TO_GRAMS[normUnit];
  if (generic) {
    return safeQty * generic;
  }

  return safeQty * (record?.default_serving_g ?? 160);
}

/**
 * Validates Atwater macro-to-calorie coherence (4*C + 4*P + 9*F).
 * If calories deviate beyond +-20% (allowing fiber/alcohol variance) on an ungrounded LLM estimate,
 * normalizes calories to Atwater estimate so cards stay numerically coherent.
 */
export function enforceAtwaterCoherence(macros: {
  calories_kcal: number;
  carbs_g: number;
  protein_g: number;
  fat_g: number;
  fiber_g?: number;
}): { calories_kcal: number; coherent: boolean } {
  const safeC = Math.max(0, macros.carbs_g);
  const safeP = Math.max(0, macros.protein_g);
  const safeF = Math.max(0, macros.fat_g);
  const fiber = Math.max(0, macros.fiber_g ?? 0);

  // Fiber yields ~2 kcal/g instead of 4 kcal/g
  const netCarbs = Math.max(0, safeC - fiber);
  const atwaterKcal = Math.round(netCarbs * 4 + fiber * 2 + safeP * 4 + safeF * 9);
  const rawAtwater = Math.round(safeC * 4 + safeP * 4 + safeF * 9);

  if (macros.calories_kcal <= 0 && rawAtwater > 0) {
    return { calories_kcal: atwaterKcal, coherent: false };
  }

  const diffRatio =
    rawAtwater > 20 ? Math.abs(macros.calories_kcal - atwaterKcal) / Math.max(rawAtwater, 1) : 0;

  if (diffRatio > 0.25) {
    return { calories_kcal: atwaterKcal, coherent: false };
  }
  return { calories_kcal: Math.round(macros.calories_kcal), coherent: true };
}

const SWEETENED_BEVERAGE_IDS = new Set(["IFCT-035", "IFCT-037", "IFCT-057", "IFCT-058", "174852"]);
const COUNTABLE_NUT_IDS = new Set(["170567", "170187", "170162", "170184"]);

function parsePrepTokens(prepMethod?: string, itemName?: string): Set<string> {
  const tokens = new Set<string>();
  if (prepMethod) {
    for (const raw of prepMethod.toLowerCase().split(/[\s,;]+/)) {
      const cleaned = raw.trim();
      if (cleaned) tokens.add(cleaned);
    }
  }
  if (itemName && /\b(?:unsweetened|without\s+sugar|no\s+sugar|sugar[- ]free|bina\s+cheeni)\b/i.test(itemName)) {
    tokens.add("unsweetened");
  }
  return tokens;
}

export function groundMealItem(candidate: CandidateMealItem, index: number): MealItem {
  const safeQty = Number.isFinite(candidate.quantity) && candidate.quantity > 0 ? candidate.quantity : 1;
  const normUnit = normalizeUnit(candidate.unit || "serving");
  const { record, similarity, matchMethod } = matchFoodRecord(candidate.item_name);
  const prepTokens = parsePrepTokens(candidate.prep_method, candidate.item_name);

  if (record) {
    // Countable nuts logged with a bare integer count ("5 almonds", "2 walnuts") should resolve
    // per piece instead of multiplying a 28g handful by the nut count.
    const effectiveUnit =
      COUNTABLE_NUT_IDS.has(record.fdc_id) &&
      normUnit === "serving" &&
      safeQty >= 2 &&
      Number.isInteger(safeQty) &&
      !candidate.estimated_grams
        ? "piece"
        : normUnit;
    const grams = Math.max(1, Math.round(resolveGrams(record, safeQty, effectiveUnit, candidate.estimated_grams)));
    const factor = grams / 100;

    // Canonical cooking-fat additions scaled by portion size, never double-adding to already-fried/fat items
    const isAlreadyFriedOrFat =
      record.category === "fat" ||
      /\b(samosa|poori|puri|bhatura|bhature|vada|fries|paratha|butter\s+naan|ghee|butter|oil|pakora|kachori|gulab\s+jamun|jalebi|fried)\b/i.test(
        record.name
      );

    let baseOilFat = 0;
    let baseOilKcal = 0;
    if (!isAlreadyFriedOrFat) {
      if (prepTokens.has("deep-fried") || (prepTokens.has("deep") && prepTokens.has("fried"))) {
        baseOilFat = 10.0;
        baseOilKcal = 90;
      } else if (
        prepTokens.has("pan-fried") ||
        prepTokens.has("fried") ||
        prepTokens.has("pan-seared") ||
        prepTokens.has("sauteed") ||
        (prepTokens.has("tadka") && !/tadka/i.test(record.name))
      ) {
        baseOilFat = 4.5;
        baseOilKcal = 41;
      } else if (prepTokens.has("ghee") || prepTokens.has("butter")) {
        baseOilFat = 4.0;
        baseOilKcal = 36;
      } else if (prepTokens.has("air-fried")) {
        baseOilFat = 1.5;
        baseOilKcal = 14;
      }
    }

    const portionScale = Math.max(0.4, Math.min(3.0, grams / 150));
    const oilFatBonus = baseOilFat > 0 ? Number((baseOilFat * portionScale).toFixed(1)) : 0;
    const oilKcalBonus = baseOilKcal > 0 ? Math.round(baseOilKcal * portionScale) : 0;

    let carbs_g = Number((record.carbs_per_100g * factor).toFixed(1));
    const protein_g = Number((record.protein_per_100g * factor).toFixed(1));
    const fat_g = Number((record.fat_per_100g * factor + oilFatBonus).toFixed(1));
    const fiber_g = Number((record.fiber_per_100g * factor).toFixed(1));
    let sugar_g = Number((record.sugar_per_100g * factor).toFixed(1));
    const sodium_mg = Math.round(record.sodium_mg_per_100g * factor);
    let calories_kcal = Math.round(record.kcal_per_100g * factor + oilKcalBonus);

    // Reduce added-sugar carbs & calories when "unsweetened" is requested on sweetened beverages
    const isUnsweetenedSweetBeverage =
      prepTokens.has("unsweetened") &&
      record.category === "beverage" &&
      (SWEETENED_BEVERAGE_IDS.has(record.fdc_id) || record.sugar_per_100g >= 6);

    if (isUnsweetenedSweetBeverage && sugar_g > 0) {
      const removedSugar = Number((sugar_g * 0.85).toFixed(1));
      sugar_g = Number(Math.max(0, sugar_g - removedSugar).toFixed(1));
      carbs_g = Number(Math.max(0, carbs_g - removedSugar).toFixed(1));
      calories_kcal = Math.max(0, Math.round(calories_kcal - removedSugar * 4));
    }

    const net_carbs_g = Number(Math.max(0, carbs_g - fiber_g).toFixed(1));

    const displayUnit = effectiveUnit === "serving" ? record.default_unit : effectiveUnit;
    const portionDesc =
      displayUnit === "g"
        ? `${grams} g`
        : `${safeQty} ${displayUnit} (${grams} g)`;

    const hasHiddenFatCaveat =
      /salad|curry|stir fry|pasta|biryani|ramen|steak|salmon/i.test(record.name.toLowerCase()) &&
      oilFatBonus === 0;

    return {
      item_id: `itm_${index + 1}`,
      item_name: record.name,
      quantity: safeQty,
      unit: displayUnit,
      portion_description: portionDesc,
      grams_estimated: grams,
      calories_kcal,
      carbs_g,
      protein_g,
      fat_g,
      micronutrients: {
        fiber_g,
        sugar_g,
        net_carbs_g,
        sodium_mg,
        vitamins_summary: record.vitamins,
      },
      confidence_score: Number(
        Math.min(0.97, Math.max(0.76, candidate.confidence_hint ?? similarity)).toFixed(2)
      ),
      ambiguity_flag: Boolean(candidate.ambiguity_flag || hasHiddenFatCaveat),
      ambiguity_note:
        candidate.ambiguity_note ||
        (hasHiddenFatCaveat
          ? "Check cooking oil, butter, or dressing if added."
          : ""),
      provenance: {
        source: record.source,
        fdc_id: record.fdc_id,
        match_method: matchMethod,
      },
    };
  }

  // Fallback to LLM structured estimate (total macros for the stated quantity & unit)
  // or generic baseline scaled linearly by grams / 160.
  const grams = Math.max(1, Math.round(resolveGrams(null, safeQty, normUnit, candidate.estimated_grams)));
  const scale = grams / 160;
  const fb = candidate.llm_fallback;
  const fallbackCarbs = Number(Math.max(0, fb ? fb.carbs_g : 26 * scale).toFixed(1));
  const fallbackProtein = Number(Math.max(0, fb ? fb.protein_g : 12 * scale).toFixed(1));
  const fallbackFat = Number(Math.max(0, fb ? fb.fat_g : 9 * scale).toFixed(1));
  const fallbackFiber = Number(Math.max(0, fb?.fiber_g ?? 2.5 * scale).toFixed(1));
  const fallbackSugar = Number(Math.max(0, fb?.sugar_g ?? 3.5 * scale).toFixed(1));
  const fallbackSodium = Math.round(Math.max(0, fb?.sodium_mg ?? 320 * scale));
  const rawCalories = fb?.calories_kcal ?? Math.round(fallbackCarbs * 4 + fallbackProtein * 4 + fallbackFat * 9);
  const { calories_kcal } = enforceAtwaterCoherence({
    calories_kcal: rawCalories,
    carbs_g: fallbackCarbs,
    protein_g: fallbackProtein,
    fat_g: fallbackFat,
    fiber_g: fallbackFiber,
  });

  return {
    item_id: `itm_${index + 1}`,
    item_name: candidate.item_name.trim(),
    quantity: safeQty,
    unit: normUnit,
    portion_description: normUnit === "g" ? `${grams} g` : `${safeQty} ${normUnit} (~${grams} g)`,
    grams_estimated: grams,
    calories_kcal,
    carbs_g: fallbackCarbs,
    protein_g: fallbackProtein,
    fat_g: fallbackFat,
    micronutrients: {
      fiber_g: fallbackFiber,
      sugar_g: fallbackSugar,
      net_carbs_g: Number(Math.max(0, fallbackCarbs - fallbackFiber).toFixed(1)),
      sodium_mg: fallbackSodium,
      vitamins_summary: fb?.vitamins_summary ?? ["Estimated Nutrition"],
    },
    confidence_score: Number(Math.min(0.74, candidate.confidence_hint ?? 0.68).toFixed(2)),
    ambiguity_flag: true,
    ambiguity_note:
      candidate.ambiguity_note ||
      "Custom/regional dish estimated without exact USDA match; tap Edit to adjust portion.",
    provenance: {
      source: "AI_Estimated_Prior",
      fdc_id: null,
      match_method: "llm_estimate",
    },
  };
}

export function computeMealTotals(items: MealItem[]): MealTotals {
  let calories = 0;
  let carbs = 0;
  let protein = 0;
  let fat = 0;
  let fiber = 0;
  let sugar = 0;
  let sodium = 0;

  for (const item of items) {
    calories += Math.max(0, item.calories_kcal);
    carbs += Math.max(0, item.carbs_g);
    protein += Math.max(0, item.protein_g);
    fat += Math.max(0, item.fat_g);
    fiber += Math.max(0, item.micronutrients.fiber_g);
    sugar += Math.max(0, item.micronutrients.sugar_g);
    sodium += Math.max(0, item.micronutrients.sodium_mg);
  }

  return {
    calories_kcal: Math.round(calories),
    carbs_g: Number(carbs.toFixed(1)),
    protein_g: Number(protein.toFixed(1)),
    fat_g: Number(fat.toFixed(1)),
    fiber_g: Number(fiber.toFixed(1)),
    sugar_g: Number(sugar.toFixed(1)),
    net_carbs_g: Number(Math.max(0, carbs - fiber).toFixed(1)),
    sodium_mg: Math.round(sodium),
  };
}

export function computeDailyGoalPercentages(
  totals: MealTotals,
  profile: Pick<UserProfile, "daily_calorie_target" | "macro_targets_g">
): DailyGoalPercentages {
  const calTarget = Math.max(1, profile.daily_calorie_target);
  const cTarget = Math.max(1, profile.macro_targets_g.carbs);
  const pTarget = Math.max(1, profile.macro_targets_g.protein);
  const fTarget = Math.max(1, profile.macro_targets_g.fat);

  return {
    calories_pct: Number(((totals.calories_kcal / calTarget) * 100).toFixed(1)),
    carbs_pct: Number(((totals.carbs_g / cTarget) * 100).toFixed(1)),
    protein_pct: Number(((totals.protein_g / pTarget) * 100).toFixed(1)),
    fat_pct: Number(((totals.fat_g / fTarget) * 100).toFixed(1)),
  };
}

/**
 * Atomic, zero-out-proof inline item scaler (addresses ClevelandChick review bug).
 * Rejects <= 0 or NaN quantities and scales all macros/micronutrients proportionally.
 */
export function scaleMealItemSafely(item: MealItem, newQuantity: number): MealItem {
  if (!Number.isFinite(newQuantity) || newQuantity <= 0) {
    throw new Error("Quantity must be a positive number greater than 0.");
  }
  const safeQuantity = Math.max(0.01, Number(newQuantity.toFixed(2)));
  const prevQty = item.quantity > 0 ? item.quantity : 1;
  const ratio = safeQuantity / prevQty;

  const carbs_g = Number((item.carbs_g * ratio).toFixed(1));
  const protein_g = Number((item.protein_g * ratio).toFixed(1));
  const fat_g = Number((item.fat_g * ratio).toFixed(1));
  const fiber_g = Number((item.micronutrients.fiber_g * ratio).toFixed(1));
  const sugar_g = Number((item.micronutrients.sugar_g * ratio).toFixed(1));
  const grams = item.grams_estimated ? Math.max(1, Math.round(item.grams_estimated * ratio)) : undefined;

  return {
    ...item,
    quantity: safeQuantity,
    grams_estimated: grams,
    portion_description:
      item.unit === "g"
        ? `${Math.round(safeQuantity)} g`
        : grams
        ? `${safeQuantity} ${item.unit} (${grams} g)`
        : `${safeQuantity} ${item.unit}`,
    calories_kcal: Math.round(item.calories_kcal * ratio),
    carbs_g,
    protein_g,
    fat_g,
    micronutrients: {
      ...item.micronutrients,
      fiber_g,
      sugar_g,
      net_carbs_g: Number(Math.max(0, carbs_g - fiber_g).toFixed(1)),
      sodium_mg: Math.round(item.micronutrients.sodium_mg * ratio),
    },
    ambiguity_flag: false,
  };
}

export function recalculateMealCard(
  meal: MealLogResponse,
  updatedItems: MealItem[],
  profile: Pick<UserProfile, "daily_calorie_target" | "macro_targets_g">
): MealLogResponse {
  if (updatedItems.length === 0) {
    throw new Error("A meal must contain at least one item.");
  }
  const totals = computeMealTotals(updatedItems);
  const percentages = computeDailyGoalPercentages(totals, profile);
  return {
    ...meal,
    items: updatedItems,
    meal_totals: totals,
    daily_goal_percentages: percentages,
    metadata: {
      ...meal.metadata,
      last_edited_at: new Date().toISOString(),
    },
  };
}
