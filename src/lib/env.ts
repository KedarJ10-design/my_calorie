import path from "path";

function readStaticImportMetaEnv(key: string): string | undefined {
  try {
    switch (key) {
      case "AUTH_SECRET":
        return import.meta.env.AUTH_SECRET;
      case "USER1_ID":
        return import.meta.env.USER1_ID;
      case "USER1_NAME":
        return import.meta.env.USER1_NAME;
      case "USER1_USERNAME":
        return import.meta.env.USER1_USERNAME;
      case "USER1_PIN":
        return import.meta.env.USER1_PIN;
      case "USER1_AVATAR":
        return import.meta.env.USER1_AVATAR;
      case "USER2_ID":
        return import.meta.env.USER2_ID;
      case "USER2_NAME":
        return import.meta.env.USER2_NAME;
      case "USER2_USERNAME":
        return import.meta.env.USER2_USERNAME;
      case "USER2_PIN":
        return import.meta.env.USER2_PIN;
      case "USER2_AVATAR":
        return import.meta.env.USER2_AVATAR;
      case "NODE_ENV":
        return import.meta.env.NODE_ENV;
      case "TRUST_PROXY":
        return import.meta.env.TRUST_PROXY;
      case "AI_PRIMARY_PROVIDER":
        return import.meta.env.AI_PRIMARY_PROVIDER;
      case "GEMINI_API_KEY":
        return import.meta.env.GEMINI_API_KEY;
      case "GEMINI_MODEL":
        return import.meta.env.GEMINI_MODEL;
      case "OPENAI_API_KEY":
        return import.meta.env.OPENAI_API_KEY;
      case "OPENAI_TEXT_MODEL":
        return import.meta.env.OPENAI_TEXT_MODEL;
      case "OPENAI_VISION_MODEL":
        return import.meta.env.OPENAI_VISION_MODEL;
      case "OPENAI_STT_MODEL":
        return import.meta.env.OPENAI_STT_MODEL;
      case "DEMO_SESSION_AI_QUOTA":
        return import.meta.env.DEMO_SESSION_AI_QUOTA;
      case "DEMO_SESSION_LIVE_AI_LIMIT":
        return import.meta.env.DEMO_SESSION_LIVE_AI_LIMIT;
      case "ALLOW_DEMO_QUICK_LOGIN":
        return import.meta.env.ALLOW_DEMO_QUICK_LOGIN;
      case "DATA_DIR":
        return import.meta.env.DATA_DIR;
      case "ALLOWED_ORIGINS":
        return import.meta.env.ALLOWED_ORIGINS;
      case "ALLOW_DEFAULT_PINS":
        return import.meta.env.ALLOW_DEFAULT_PINS;
      case "TRUST_PROXY_HOPS":
        return import.meta.env.TRUST_PROXY_HOPS;
      case "APP_VERSION":
        return import.meta.env.APP_VERSION;
      case "PUBLIC_SITE_URL":
        return import.meta.env.PUBLIC_SITE_URL;
      case "DATABASE_URL":
        return import.meta.env.DATABASE_URL;
      case "POSTGRES_URL":
        return import.meta.env.POSTGRES_URL;
      case "VERCEL":
        return import.meta.env.VERCEL;
      case "VERCEL_ENV":
        return import.meta.env.VERCEL_ENV;
      case "VERCEL_URL":
        return import.meta.env.VERCEL_URL;
      default:
        return undefined;
    }
  } catch {
    return undefined;
  }
}

/**
 * Isomorphic environment variable lookup that works across Node SSR,
 * Vite/Astro dev & preview (`import.meta.env`), and Vitest.
 */
export function getEnv(key: string, fallback = ""): string {
  if (typeof process !== "undefined" && process.env && key in process.env) {
    const raw = process.env[key];
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      return trimmed.length > 0 ? trimmed : fallback;
    }
  }

  const metaVal = readStaticImportMetaEnv(key);
  if (typeof metaVal === "string") {
    const trimmed = metaVal.trim();
    if (trimmed.length > 0) return trimmed;
  }

  return fallback;
}

export function isProduction(): boolean {
  if (getEnv("NODE_ENV") === "production") {
    return true;
  }
  try {
    return import.meta.env.PROD === true;
  } catch {
    return false;
  }
}

export function isVercelRuntime(): boolean {
  return getEnv("VERCEL") === "1";
}

export function getDatabaseUrl(): string {
  return getEnv("DATABASE_URL") || getEnv("POSTGRES_URL");
}

export function isDatabaseConfigured(): boolean {
  return getDatabaseUrl().length > 0;
}

export function isProxyTrusted(): boolean {
  const configured = getEnv("TRUST_PROXY").toLowerCase();
  if (configured === "false") return false;
  if (configured === "true") return true;
  return isVercelRuntime();
}

export function getDataDir(): string {
  const configured = getEnv("DATA_DIR");
  if (configured) {
    return path.resolve(configured);
  }
  return path.join(process.cwd(), ".journable-data");
}
