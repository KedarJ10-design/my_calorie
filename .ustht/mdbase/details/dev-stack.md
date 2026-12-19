# Tech Stack & Architecture

## 2026-12-19
- Runtime: Astro 5 SSR (`@astrojs/node` standalone), React 19 Islands, Tailwind CSS v4, Anime.js v5 (unused `framer-motion` removed), Zod v3, Vitest v3.
- AI Engine: Primary Google Gemini (`GEMINI_MODEL`, default `gemini-3.5-flash-lite`) via `x-goog-api-key` header -> Secondary OpenAI `gpt-4o-mini` / `whisper-1` -> Deterministic grounded ICMR-NIN IFCT + USDA + Compendium MET parser.
- Persistence: Per-user atomic JSON files in `.journable-data/` with `.bak` recovery, corrupt-file quarantine, write locks, and optimistic concurrency checks, plus `.journable-data/cheers.json` for daily partner cheers.
