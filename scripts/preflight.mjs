import fs from "node:fs";
import path from "node:path";

const PLACEHOLDER_SECRETS = new Set([
  "my-calorie-local-dev-secret-change-in-production-32chars",
  "journable-local-dev-secret-change-in-production-32chars",
  "journable-local-dev-secret-change-in-prod",
]);

function loadDotEnvIfRequested() {
  if (!process.argv.includes("--load-env")) return;
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function getEnv(key, fallback = "") {
  const val = process.env[key];
  return typeof val === "string" ? val.trim() || fallback : fallback;
}

loadDotEnvIfRequested();

const vercelFlag = process.argv.includes("--vercel");
const databaseUrl = getEnv("DATABASE_URL") || getEnv("POSTGRES_URL");
const isVercelMode = vercelFlag || getEnv("VERCEL") === "1";
const useDbMode = isVercelMode || Boolean(databaseUrl);

const results = [];
const check = (name, ok, detail, required = true) => {
  results.push({ name, ok, detail, required });
  const tag = ok ? "PASS" : required ? "FAIL" : "WARN";
  console.log(`[${tag}] ${name}: ${detail}`);
};

// 1. AUTH_SECRET
const authSecret = getEnv("AUTH_SECRET");
check(
  "AUTH_SECRET",
  Boolean(authSecret) && authSecret.length >= 32 && !PLACEHOLDER_SECRETS.has(authSecret),
  !authSecret
    ? "Missing AUTH_SECRET (generate with: openssl rand -hex 32)"
    : PLACEHOLDER_SECRETS.has(authSecret)
      ? "AUTH_SECRET uses a dev placeholder"
      : authSecret.length < 32
        ? `AUTH_SECRET is too short (${authSecret.length} < 32 chars)`
        : `Configured (${authSecret.length} chars)`
);

// 2. USER1_PIN & USER2_PIN
const allowDefaultPins = getEnv("ALLOW_DEFAULT_PINS", "false").toLowerCase() === "true";
for (const key of ["USER1_PIN", "USER2_PIN"]) {
  const pin = getEnv(key);
  const isDefault = pin === "1234" || pin === "5678";
  const ok = Boolean(pin) && pin.length >= 4 && (!isDefault || allowDefaultPins);
  const detail = !pin
    ? `Missing ${key} (set a strong PIN >= 4 chars)`
    : pin.length < 4
      ? `${key} is shorter than 4 chars`
      : isDefault && !allowDefaultPins
        ? `${key} uses default PIN (${pin}); blocked in production`
        : isDefault
          ? `${key} uses default PIN (allowed via ALLOW_DEFAULT_PINS=true)`
          : "Configured";
  check(key, ok, detail);
}

// 3. ALLOW_DEMO_QUICK_LOGIN
const demoQuickLogin = getEnv("ALLOW_DEMO_QUICK_LOGIN", "false").toLowerCase() === "true";
check(
  "ALLOW_DEMO_QUICK_LOGIN",
  !demoQuickLogin,
  demoQuickLogin ? "Must be false in production" : "Disabled"
);

// 4. Persistence backend (Postgres for Vercel / DB mode, writable DATA_DIR for Node/Docker mode)
if (useDbMode) {
  let validPgUrl = false;
  try {
    const parsed = new URL(databaseUrl);
    validPgUrl = parsed.protocol === "postgres:" || parsed.protocol === "postgresql:";
  } catch {
    validPgUrl = false;
  }
  check(
    "DATABASE_URL",
    validPgUrl,
    validPgUrl
      ? "Valid Postgres connection URL configured (Neon/Supabase/Postgres)"
      : "Missing or invalid DATABASE_URL / POSTGRES_URL (expected postgres:// or postgresql://)"
  );
} else {
  const dataDir = path.resolve(getEnv("DATA_DIR", path.join(process.cwd(), ".journable-data")));
  let dataDirOk = false;
  let dataDirDetail = "";
  try {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    fs.accessSync(dataDir, fs.constants.R_OK | fs.constants.W_OK);
    dataDirOk = fs.statSync(dataDir).isDirectory();
    dataDirDetail = `Readable & writable (${dataDir})`;
  } catch (err) {
    dataDirDetail = `Not writable (${dataDir}): ${err instanceof Error ? err.message : String(err)}`;
  }
  check("DATA_DIR", dataDirOk, dataDirDetail);
}

// 5. Production build artifact
const nodeEntryPath = path.resolve(process.cwd(), "dist/server/entry.mjs");
const vercelConfigPath = path.resolve(process.cwd(), ".vercel/output/config.json");
const buildPresent = isVercelMode
  ? fs.existsSync(vercelConfigPath) || fs.existsSync(nodeEntryPath)
  : fs.existsSync(nodeEntryPath);
check(
  "BUILD_ARTIFACT",
  buildPresent,
  isVercelMode
    ? fs.existsSync(vercelConfigPath)
      ? ".vercel/output/config.json present"
      : "Run npm run build:vercel first"
    : fs.existsSync(nodeEntryPath)
      ? "dist/server/entry.mjs present"
      : "Run npm run build first"
);

// 6. Advisory checks
const trustProxyEffective =
  getEnv("TRUST_PROXY", "").toLowerCase() === "true" ||
  (isVercelMode && getEnv("TRUST_PROXY", "").toLowerCase() !== "false");
check(
  "TRUST_PROXY",
  trustProxyEffective,
  trustProxyEffective
    ? isVercelMode
      ? "Auto-enabled for Vercel Edge proxy (x-vercel-forwarded-for)"
      : `Enabled (TRUST_PROXY_HOPS=${getEnv("TRUST_PROXY_HOPS", "1")})`
    : "Set TRUST_PROXY=true when deployed behind Render/Railway/Fly/Caddy/Nginx",
  false
);

check(
  "ALLOWED_ORIGINS",
  Boolean(getEnv("ALLOWED_ORIGINS")),
  getEnv("ALLOWED_ORIGINS")
    ? `Configured (${getEnv("ALLOWED_ORIGINS")})`
    : "Recommended: set ALLOWED_ORIGINS=https://your-app.vercel.app in production",
  false
);

const hasAi = Boolean(getEnv("GEMINI_API_KEY") || getEnv("OPENAI_API_KEY"));
check(
  "AI_PROVIDER",
  true,
  hasAi
    ? `Live AI key configured (GEMINI_MODEL=${getEnv("GEMINI_MODEL", "gemini-3.5-flash-lite")})`
    : "No live AI key set — app runs in zero-key Indian IFCT/USDA/MET deterministic mode",
  false
);

const failedRequired = results.filter((r) => r.required && !r.ok);
if (failedRequired.length > 0) {
  console.error(`\nPreflight failed (${failedRequired.length} required check(s) failed).`);
  process.exit(1);
}
console.log(
  `\nPreflight passed: My Calorie is ready to deploy${isVercelMode ? " to Vercel" : ""}.`
);
