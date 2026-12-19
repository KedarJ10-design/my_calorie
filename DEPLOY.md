# Deploying My Calorie

My Calorie runs on **Vercel Free (Hobby) + Postgres** (recommended — \$0/mo in Mumbai `bom1`) or as a standalone **Node.js 22 Docker/Render/Railway/Fly.io** container using file-backed atomic JSON persistence (`DATA_DIR=/data`).

---

## 1. Recommended: Vercel + Neon Postgres (\$0/mo · Mumbai `bom1`)

My Calorie auto-switches to `@astrojs/vercel` (`maxDuration: 60s`, region `bom1` in `vercel.json`) whenever `VERCEL=1` and automatically persists diaries, partner cheers, and revoked sessions in Postgres whenever `DATABASE_URL` (or `POSTGRES_URL`) is set. Database tables are created automatically on first request (`user_diaries`, `partner_cheers`, `revoked_sessions`).

### Step-by-Step (5 minutes)
1. **Push this project to GitHub** (private repo recommended).
2. **Import into Vercel**:
   - Go to [vercel.com/new](https://vercel.com/new) → select your GitHub repo.
   - Framework Preset is auto-detected as **Astro** (no build overrides needed).
3. **Attach a free Postgres database**:
   - In your Vercel project → **Storage** tab → **Browse Marketplace** → add **Neon Postgres** (or **Supabase Postgres**).
   - Connect it to your project so Vercel injects `DATABASE_URL` (or `POSTGRES_URL`) automatically.
4. **Set Environment Variables** (Project → **Settings → Environment Variables**):
   - Generate `AUTH_SECRET` locally with `openssl rand -hex 32` (never reuse dev placeholders).
   - Add:
     - `AUTH_SECRET` = `<64-char random hex>`
     - `USER1_PIN` = `<strong PIN, 4-32 chars, not 1234/5678>`
     - `USER2_PIN` = `<strong PIN, 4-32 chars, not 1234/5678>`
     - `ALLOWED_ORIGINS` = `https://<your-project>.vercel.app`
     - `ALLOW_DEMO_QUICK_LOGIN` = `false`
     - `GEMINI_API_KEY` = *(optional; default model `gemini-3.5-flash-lite`)*
     - `OPENAI_API_KEY` = *(optional secondary failover)*
5. **Deploy & Verify**:
   - Click **Deploy**.
   - Open `https://<your-project>.vercel.app/api/v1/health` and confirm:
     `{"status":"ok","app":"my-calorie","storage":"ok","storage_backend":"postgres",...}`

> **Note on Vercel serverless limits:** Photo uploads are capped at **4 MB** request body / **3 MB** decoded image (`PhotoModal` compresses images client-side first). Login/AI burst rate limiters are best-effort in serverless memory; revoked sessions and all user data persist permanently in Postgres.

Local Vercel verification:
```bash
npm run build:vercel
node scripts/preflight.mjs --vercel
```

---

## 2. Generate Production Secrets

Never deploy with dev placeholders or default PINs (`1234` / `5678`). In `NODE_ENV=production`, default PIN login is **blocked** unless `ALLOW_DEFAULT_PINS=true`.

```bash
# Strong 64-char hex AUTH_SECRET
openssl rand -hex 32
```

Required production environment variables (self-hosted / Docker / Render / Fly / Railway):

| Variable | Example / Notes |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | `3000` |
| `DATABASE_URL` | Required on Vercel (`postgres://...`); optional elsewhere |
| `DATA_DIR` | `/data` (mount a persistent disk/volume when not using Postgres) |
| `TRUST_PROXY` | Auto-enabled on Vercel; set `true` behind Render/Railway/Fly/Caddy/Nginx |
| `TRUST_PROXY_HOPS` | `1` (number of trusted reverse proxies appending `X-Forwarded-For`) |
| `ALLOWED_ORIGINS` | `https://mycalorie.yourdomain.com` (exact comma-separated origins) |
| `AUTH_SECRET` | Random 32+ char secret from `openssl rand -hex 32` |
| `USER1_PIN` | Strong PIN (4–32 chars, not `1234` / `5678`) |
| `USER2_PIN` | Strong PIN (4–32 chars, not `1234` / `5678`) |
| `ALLOW_DEMO_QUICK_LOGIN` | `false` |
| `GEMINI_API_KEY` | Optional (default model `gemini-3.5-flash-lite`) |
| `OPENAI_API_KEY` | Optional secondary failover (`gpt-4o-mini` / `whisper-1`) |

---

## 3. Alternative Persistent-Disk Hosts

### Render (Blueprint included)
1. Push this repo to GitHub.
2. In Render, choose **New → Blueprint** and select `render.yaml`.
3. Provide `USER1_PIN`, `USER2_PIN`, `ALLOWED_ORIGINS`, and optional `GEMINI_API_KEY`.
4. Render builds the `Dockerfile`, mounts the 1 GB persistent disk at `/data`, auto-generates `AUTH_SECRET`, and monitors `/api/v1/health`.

### Railway (`railway.json` included)
1. Create a new project from the GitHub repo (Railway auto-detects `railway.json` + `Dockerfile`).
2. Add a **Volume** mounted at `/data`.
3. Set the required environment variables above.

### Fly.io (`fly.toml` included)
```bash
fly apps create my-calorie
fly volumes create my_calorie_data --region bom --size 1
fly secrets set \
  AUTH_SECRET="$(openssl rand -hex 32)" \
  USER1_PIN="replace-with-strong-pin-1" \
  USER2_PIN="replace-with-strong-pin-2" \
  ALLOWED_ORIGINS="https://my-calorie.fly.dev"
fly deploy
```

### Self-Hosted Docker Compose + Caddy HTTPS
1. Copy `.env.example` to `.env` and fill in strong `AUTH_SECRET`, `USER1_PIN`, `USER2_PIN`, and `ALLOWED_ORIGINS`.
2. Start the hardened container (`read_only: true`, `cap_drop: [ALL]`, `no-new-privileges`, non-root `node` user):
   ```bash
   docker compose up -d --build
   docker compose exec my-calorie node scripts/preflight.mjs
   ```
3. Example `Caddyfile` for automatic TLS:
   ```caddyfile
   mycalorie.yourdomain.com {
     reverse_proxy 127.0.0.1:3000
   }
   ```

---

## 4. Backups, Restore & Rollback

- **Vercel / Postgres:** Enable Neon/Supabase automatic branching & backups, or run `pg_dump "$DATABASE_URL" > my-calorie-backup.sql`. Users can also export JSON/CSV anytime inside **Insights → Report**.
- **Docker Compose (`/data`):**
  ```bash
  docker run --rm -v my_calorie_data:/data -v "$PWD:/backup" alpine \
    tar czf /backup/my-calorie-backup-$(date +%F).tar.gz -C /data .
  ```
- **Rollback:** Promote the previous deployment snapshot in Vercel (or Render/Railway/Fly) without wiping Postgres or `/data`. Rotating `AUTH_SECRET` immediately invalidates all active session cookies.
