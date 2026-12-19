import type { CandidateMealItem } from "@/lib/nutrition/grounding";

export interface SamplePhotoScenario {
  id: string;
  title: string;
  subtitle: string;
  cuisine: string;
  accentColor: string;
  emoji: string;
  defaultCaption: string;
  candidates: CandidateMealItem[];
  caveat: string;
}

export interface SampleVoiceClip {
  id: string;
  label: string;
  language: string;
  durationSec: number;
  transcript: string;
}

export const QUICK_TRY_PROMPTS: Array<{ label: string; prompt: string; tag: string }> = [
  {
    label: "Ghar Ka Thali (2 Roti + Dal + Paneer)",
    prompt: "2 phulka roti, 1 katori dal tadka, 1 katori paneer bhurji, and 1 katori raita",
    tag: "Indian Lunch",
  },
  {
    label: "Kanda Poha + Masala Chai",
    prompt: "1 bowl kanda poha, 2 boiled eggs, and 1 cup masala chai",
    tag: "Indian Breakfast",
  },
  {
    label: "Masala Dosa + Sambar",
    prompt: "1 masala dosa, 1 katori sambar, and 2 tbsp coconut chutney",
    tag: "South Indian",
  },
  {
    label: "Chicken Biryani + Raita",
    prompt: "1 plate chicken biryani and 1 katori boondi raita",
    tag: "Indian Dinner",
  },
  {
    label: "Hinglish: 2 Roti aur Rajma",
    prompt: "2 roti aur 1 katori rajma masala aur 1 katori curd",
    tag: "Hinglish",
  },
  {
    label: "Aloo Paratha + Curd",
    prompt: "2 aloo paratha, 1 tsp desi ghee, and 1 katori curd",
    tag: "North Indian",
  },
  {
    label: "45 min Tennis",
    prompt: "45 minutes tennis",
    tag: "Exercise",
  },
  {
    label: "Run 5km + Protein Shake",
    prompt: "ran 5km and had 1 scoop whey protein shake",
    tag: "Mixed",
  },
];

export const SAMPLE_PHOTO_SCENARIOS: SamplePhotoScenario[] = [
  {
    id: "photo_north_indian_thali",
    title: "Homestyle North Indian Thali",
    subtitle: "2 Phulka Roti · Dal Tadka · Palak Paneer · Cucumber Raita",
    cuisine: "North Indian",
    accentColor: "#F27900",
    emoji: "🍛",
    defaultCaption: "2 whole wheat phulkas, 1 katori dal tadka, 1 katori palak paneer, 1 tsp ghee",
    candidates: [
      { item_name: "roti", quantity: 2, unit: "phulka", confidence_hint: 0.93 },
      { item_name: "dal tadka", quantity: 1, unit: "katori", confidence_hint: 0.9 },
      {
        item_name: "palak paneer",
        quantity: 1,
        unit: "katori",
        confidence_hint: 0.85,
        ambiguity_flag: true,
        ambiguity_note: "Cream/oil in spinach gravy varies; tap Edit if restaurant-style.",
      },
      { item_name: "desi ghee", quantity: 1, unit: "tsp", confidence_hint: 0.82 },
    ],
    caveat: "Detected homemade Indian thali. Ghee/tadka oil estimated at 1 tsp — tap Edit to adjust.",
  },
  {
    id: "photo_masala_dosa",
    title: "South Indian Masala Dosa Platter",
    subtitle: "Crispy Masala Dosa · Sambar · Coconut Chutney",
    cuisine: "South Indian",
    accentColor: "#00A1C1",
    emoji: "🥞",
    defaultCaption: "1 crispy masala dosa cooked in oil, 1 katori sambar, 2 tbsp coconut chutney",
    candidates: [
      {
        item_name: "masala dosa",
        quantity: 1,
        unit: "piece",
        confidence_hint: 0.91,
        ambiguity_flag: true,
        ambiguity_note: "Restaurant dosas often use extra butter/oil; adjust quantity or add 1 tsp ghee if ghee roast.",
      },
      { item_name: "sambar", quantity: 1, unit: "katori", confidence_hint: 0.92 },
      { item_name: "coconut chutney", quantity: 2, unit: "tbsp", confidence_hint: 0.86 },
    ],
    caveat: "Potato masala stuffing and coconut chutney included; tap Edit if Ghee Roast.",
  },
  {
    id: "photo_biryani_bowl",
    title: "Hyderabadi Chicken Biryani & Raita",
    subtitle: "Spiced Basmati Rice · Marinated Chicken · Boondi Raita",
    cuisine: "Indian Classic",
    accentColor: "#472DEF",
    emoji: "🍲",
    defaultCaption: "1 medium plate chicken biryani with 1 katori boondi raita",
    candidates: [
      {
        item_name: "chicken biryani",
        quantity: 1,
        unit: "plate",
        confidence_hint: 0.87,
        ambiguity_flag: true,
        ambiguity_note: "Mixed rice dishes vary in oil/ghee and chicken-to-rice ratio.",
      },
      { item_name: "boondi raita", quantity: 1, unit: "katori", confidence_hint: 0.9 },
    ],
    caveat: "Biryani depth estimated at ~350 g plate; scale portion if half-plate or handi.",
  },
  {
    id: "photo_grilled_salmon",
    title: "Grilled Salmon, Broccoli & Brown Rice",
    subtitle: "6 oz Atlantic Salmon · Steamed Broccoli · 1 cup Brown Rice",
    cuisine: "High-Protein Bowl",
    accentColor: "#1089DC",
    emoji: "🐟",
    defaultCaption: "Grilled salmon 6oz, steamed broccoli 1 cup, brown rice 1 cup",
    candidates: [
      { item_name: "grilled salmon", quantity: 6, unit: "oz", confidence_hint: 0.94 },
      { item_name: "steamed broccoli", quantity: 1, unit: "cup", confidence_hint: 0.95 },
      { item_name: "brown rice", quantity: 1, unit: "cup", confidence_hint: 0.92 },
    ],
    caveat: "Cooking oil not visible; add 1 tbsp olive oil if pan-seared.",
  },
];

export const SAMPLE_VOICE_CLIPS: SampleVoiceClip[] = [
  {
    id: "voice_poha_chai",
    label: "English (India) · Breakfast",
    language: "en-IN",
    durationSec: 4.1,
    transcript: "I had one bowl of kanda poha, two boiled eggs, and a cup of masala chai for breakfast",
  },
  {
    id: "voice_hinglish_lunch",
    label: "Hinglish · Ghar Ka Lunch",
    language: "hi-IN",
    durationSec: 4.6,
    transcript: "2 phulka roti aur 1 katori dal tadka aur 1 katori paneer bhurji",
  },
  {
    id: "voice_south_indian",
    label: "South Indian · Tiffin",
    language: "en-IN",
    durationSec: 3.8,
    transcript: "Three steamed idlis with one katori sambar and two tablespoons coconut chutney",
  },
  {
    id: "voice_workout_snack",
    label: "Mixed · Walk + Snack",
    language: "en-US",
    durationSec: 4.4,
    transcript: "40 minutes brisk walk and had 1 bowl roasted makhana and 1 glass chaas",
  },
];
