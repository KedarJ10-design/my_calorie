# My Calorie — Indian & Global AI Calorie, Macro & Recovery Tracker

An Apple Fitness-inspired nutrition, workout, hydration, and sleep tracker built with **Astro 5 SSR**, **React 19 Islands**, **Tailwind CSS v4**, **Anime.js v5**, and self-hosted **Zerowing Liquid Glass** (`NeuralNoise` WebGL) — designed for everyday Indian meals (dal, roti, sabzi, poha, masala dosa, paneer, biryani, chai, Hinglish prompts) and global foods.

---

## Quickstart (Local Dev)

```bash
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000):
1. **`/` — Profile Picker:** Sign in exclusively as **V** or **K** with your PIN.
2. **`/app` — First-Login Setup & Daily Summary Dashboard:** On first login, enter your **weight** and **height** to auto-calculate BMI, healthy range, body goal, daily calories, macros, and water target.

---

## AI Engine (Live AI + Zero-Key Offline IFCT / USDA / MET Mode)

- **Works immediately with zero API keys** using the grounded English/Hinglish deterministic parser backed by **ICMR-NIN IFCT Indian dishes**, **USDA FoodData Central**, and **Compendium MET exercise formulas**.
- **Optional Live AI:** Set `GEMINI_API_KEY` (default `gemini-3.5-flash-lite`) and/or `OPENAI_API_KEY` (`gpt-4o-mini` / `whisper-1`) for live multimodal photo vision, voice transcription, and LLM insights with automatic failover.

---

## Hosting & Deployment

- **Recommended (\$0/mo, Mumbai `bom1`):** **Vercel + Neon Postgres** (auto-detected via `VERCEL=1` / `DATABASE_URL` with `@astrojs/vercel` and `vercel.json`).
- **Alternatives:** Render, Railway, Fly.io (`bom`), or hardened Docker Compose.

See [DEPLOY.md](DEPLOY.md) for step-by-step setup, secret generation, backups, and rollback steps.

---

## Commands

| Command | Description |
| --- | --- |
| `npm run dev` | Start Astro SSR dev server on `http://localhost:3000` |
| `npm run build` | Build standalone Astro Node SSR server into `dist/` |
| `npm run build:vercel` | Build Vercel serverless bundle into `.vercel/output/` |
| `npm start` | Run built server (`node dist/server/entry.mjs`) |
| `npm run preflight` | Validate required production env vars, storage/DB, and build artifacts (`node scripts/preflight.mjs --vercel` for Vercel) |
| `npm run perf:bench` | Smoke-test security headers, rate limiting, and P50/P95/P99 latency |
| `npm run lint` | Run ESLint across `src/` and `tests/` |
| `npm run typecheck` | Run `astro sync && tsc --noEmit` |
| `npm test` | Run Vitest unit, security, eval, and API integration suite |
| `npm run verify:all` | Run `lint` + `tsc --noEmit` + `test` |
