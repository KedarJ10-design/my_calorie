import crypto from "crypto";
import fs from "fs";
import path from "path";
import { ensureDbSchema, getDbPool } from "@/lib/db";
import { getDataDir, getEnv, isDatabaseConfigured, isProduction, isProxyTrusted } from "@/lib/env";
import type { AuthUser } from "@/types/nutrition";

export type { AuthUser };

export const AUTH_COOKIE_NAME = "my_calorie_session";
const LEGACY_AUTH_COOKIE_NAME = "journable_session";
export const SESSION_COOKIE_NAME = AUTH_COOKIE_NAME;
const SESSION_TTL_SEC = 60 * 60 * 24 * 30; // 30 days
const MIN_PROD_SECRET_LEN = 32;
const DEV_FALLBACK_SECRET = "my-calorie-local-dev-secret-change-in-production-32chars";
const LEGACY_DEV_PLACEHOLDER = "journable-local-dev-secret-change-in-production-32chars";
const LEGACY_DEV_PLACEHOLDER_SHORT = "journable-local-dev-secret-change-in-prod";
const DEFAULT_USER1_PIN = "1234";
const DEFAULT_USER2_PIN = "5678";
const MAX_REVOKED_JTIS = 2000;

let ephemeralProdSecret: string | null = null;
let warnedAboutProdSecret = false;
let warnedAboutDefaultPins = false;
let warnedAboutBlockedDefaultPins = false;

/** Bounded denylist of explicitly logged-out session JTIs (`jti -> expSec`), persisted when running server. */
const revokedSessionJtis = new Map<string, number>();
let loadedRevokedDir: string | null = null;

function shouldPersistRevokedJtis(): boolean {
  if (isDatabaseConfigured()) return false;
  return process.env.VITEST !== "true" || Boolean(getEnv("DATA_DIR"));
}

function getRevokedSessionsFilePath(): string {
  return path.join(getDataDir(), "revoked-sessions.json");
}

function ensureRevokedLoaded(): void {
  if (!shouldPersistRevokedJtis()) return;
  const dir = getDataDir();
  if (loadedRevokedDir === dir) return;
  loadedRevokedDir = dir;
  revokedSessionJtis.clear();
  try {
    const file = getRevokedSessionsFilePath();
    if (!fs.existsSync(file)) return;
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
    const now = Math.floor(Date.now() / 1000);
    for (const [jti, exp] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof exp === "number" && Number.isFinite(exp) && exp > now) {
        revokedSessionJtis.set(jti, exp);
      }
    }
    pruneRevokedSessions(now);
  } catch {
    // Non-fatal: continue with in-memory denylist
  }
}

function persistRevokedJtis(): void {
  if (!shouldPersistRevokedJtis()) return;
  const dir = getDataDir();
  const file = getRevokedSessionsFilePath();
  const tmpPath = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const obj: Record<string, number> = {};
    for (const [jti, exp] of revokedSessionJtis.entries()) {
      obj[jti] = exp;
    }
    fs.writeFileSync(tmpPath, JSON.stringify(obj), { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmpPath, file);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
  }
}

function areDefaultPinsBlocked(): boolean {
  return (
    getEnv("NODE_ENV") === "production" &&
    getEnv("ALLOW_DEFAULT_PINS", "false").toLowerCase() !== "true"
  );
}

export interface ConfiguredMember extends AuthUser {
  pin: string;
}

function getAuthSecret(): string {
  const configured = getEnv("AUTH_SECRET");
  const isWeakOrPlaceholder =
    !configured ||
    configured === DEV_FALLBACK_SECRET ||
    configured === LEGACY_DEV_PLACEHOLDER ||
    configured === LEGACY_DEV_PLACEHOLDER_SHORT ||
    configured.length < MIN_PROD_SECRET_LEN;

  if (isProduction()) {
    if (isWeakOrPlaceholder) {
      if (!ephemeralProdSecret) {
        ephemeralProdSecret = crypto.randomBytes(32).toString("hex");
      }
      if (!warnedAboutProdSecret) {
        warnedAboutProdSecret = true;
        console.warn(
          "[my-calorie/auth] AUTH_SECRET is missing, weak (<32 chars), or uses a dev placeholder in production; using an ephemeral CSPRNG secret."
        );
      }
      return ephemeralProdSecret;
    }
    return configured;
  }

  return configured || DEV_FALLBACK_SECRET;
}

/**
 * Simple 2-person user directory configured via environment variables
 * with sensible defaults for immediate local use.
 */
export function getConfiguredMembers(): ConfiguredMember[] {
  const pin1 = getEnv("USER1_PIN", DEFAULT_USER1_PIN);
  const pin2 = getEnv("USER2_PIN", DEFAULT_USER2_PIN);

  if (
    isProduction() &&
    !warnedAboutDefaultPins &&
    (pin1 === DEFAULT_USER1_PIN || pin2 === DEFAULT_USER2_PIN)
  ) {
    warnedAboutDefaultPins = true;
    console.warn(
      "[my-calorie/auth] Default PINs (1234/5678) are active in production. Set USER1_PIN and USER2_PIN in your environment."
    );
  }

  return [
    {
      id: getEnv("USER1_ID", "user_1"),
      name: getEnv("USER1_NAME", "V"),
      username: getEnv("USER1_USERNAME", "v").toLowerCase(),
      pin: pin1,
      avatar: getEnv("USER1_AVATAR", "V"),
      role: "member",
    },
    {
      id: getEnv("USER2_ID", "user_2"),
      name: getEnv("USER2_NAME", "K"),
      username: getEnv("USER2_USERNAME", "k").toLowerCase(),
      pin: pin2,
      avatar: getEnv("USER2_AVATAR", "K"),
      role: "member",
    },
  ];
}

export function getPublicMembers(): AuthUser[] {
  return getConfiguredMembers().map(({ pin: _pin, ...pub }) => pub);
}

/**
 * Resolves a canonical configured member ID (`user_1` | `user_2`) from a username or ID,
 * or returns `null` when unknown. Used by login rate limiting to prevent map-eviction attacks.
 */
export function resolveConfiguredMemberId(usernameOrId: string): string | null {
  const needle = usernameOrId.trim().toLowerCase();
  const member = getConfiguredMembers().find(
    (m) => m.username.toLowerCase() === needle || m.id.toLowerCase() === needle
  );
  return member ? member.id : null;
}

/**
 * Quick demo one-tap login is disabled by default and strictly unavailable in production.
 * Enable only in local dev with `ALLOW_DEMO_QUICK_LOGIN=true`.
 */
export function isDemoQuickLoginEnabled(): boolean {
  if (isProduction()) return false;
  return getEnv("ALLOW_DEMO_QUICK_LOGIN", "false").toLowerCase() === "true";
}

function safeEqual(a: string, b: string): boolean {
  const digestA = crypto.createHmac("sha256", "my-calorie-safe-equal-v1").update(a, "utf8").digest();
  const digestB = crypto.createHmac("sha256", "my-calorie-safe-equal-v1").update(b, "utf8").digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

/**
 * Keyed HMAC PIN version tag so cookie payloads cannot be reversed offline
 * to recover a 4-digit PIN via SHA-256 dictionary lookup.
 */
function computePinVersion(userId: string, pin: string): string {
  return crypto
    .createHmac("sha256", getAuthSecret())
    .update(`pin-v2:${userId}:${pin}`, "utf8")
    .digest("hex")
    .slice(0, 16);
}

function pruneRevokedSessions(nowSec: number): void {
  for (const [jti, exp] of revokedSessionJtis.entries()) {
    if (exp <= nowSec) {
      revokedSessionJtis.delete(jti);
    }
  }
  while (revokedSessionJtis.size > MAX_REVOKED_JTIS) {
    const oldest = revokedSessionJtis.keys().next().value;
    if (!oldest) break;
    revokedSessionJtis.delete(oldest);
  }
}

export function isMemberUsingBlockedDefaultPin(usernameOrId: string): boolean {
  if (!areDefaultPinsBlocked()) return false;
  const needle = usernameOrId.trim().toLowerCase();
  const member = getConfiguredMembers().find(
    (m) => m.username.toLowerCase() === needle || m.id.toLowerCase() === needle
  );
  if (!member) return false;
  return (
    member.pin === DEFAULT_USER1_PIN ||
    member.pin === DEFAULT_USER2_PIN ||
    member.pin.length < 4
  );
}

export function verifyMemberCredentials(usernameOrId: string, pin: string): AuthUser | null {
  const needle = usernameOrId.trim().toLowerCase();
  const member = getConfiguredMembers().find(
    (m) => m.username.toLowerCase() === needle || m.id.toLowerCase() === needle
  );
  if (
    member &&
    areDefaultPinsBlocked() &&
    (member.pin === DEFAULT_USER1_PIN || member.pin === DEFAULT_USER2_PIN || member.pin.length < 4)
  ) {
    if (!warnedAboutBlockedDefaultPins) {
      warnedAboutBlockedDefaultPins = true;
      console.warn(
        "[my-calorie/auth] Refusing default PIN login in production. Configure strong USER1_PIN and USER2_PIN."
      );
    }
    return null;
  }
  // Constant-time comparison even when username does not exist
  const candidatePin = member ? member.pin : "0000-nonexistent-dummy-pin";
  const matched = safeEqual(pin.trim(), candidatePin);
  if (!member || !matched) return null;
  const { pin: _pin, ...pub } = member;
  return pub;
}

export const authenticateMember = verifyMemberCredentials;

export function createSessionToken(user: AuthUser): string {
  const member = getConfiguredMembers().find((m) => m.id === user.id);
  const pv = computePinVersion(user.id, member?.pin ?? "");
  const payload = {
    sub: user.id,
    username: user.username,
    name: user.name,
    avatar: user.avatar,
    jti: crypto.randomUUID(),
    pv,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SEC,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getAuthSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

function extractSignedRevocationInfo(token: string | undefined): { jti: string; exp: number } | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", getAuthSecret()).update(encoded).digest("base64url");
  if (!safeEqual(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
      jti?: unknown;
      exp?: unknown;
    };
    const now = Math.floor(Date.now() / 1000);
    if (
      typeof parsed.jti === "string" &&
      parsed.jti.length > 0 &&
      typeof parsed.exp === "number" &&
      Number.isFinite(parsed.exp) &&
      parsed.exp > now
    ) {
      return { jti: parsed.jti, exp: parsed.exp };
    }
    return null;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string | undefined): void {
  const info = extractSignedRevocationInfo(token);
  if (!info) return;
  const now = Math.floor(Date.now() / 1000);
  ensureRevokedLoaded();
  pruneRevokedSessions(now);
  revokedSessionJtis.set(info.jti, info.exp);
  persistRevokedJtis();
}

export async function revokeSessionTokenAsync(token: string | undefined): Promise<void> {
  const info = extractSignedRevocationInfo(token);
  if (!info) return;
  const now = Math.floor(Date.now() / 1000);
  ensureRevokedLoaded();
  pruneRevokedSessions(now);
  revokedSessionJtis.set(info.jti, info.exp);
  persistRevokedJtis();

  if (isDatabaseConfigured()) {
    try {
      await ensureDbSchema();
      const pool = getDbPool();
      await pool.query(
        `INSERT INTO revoked_sessions (jti, exp_sec)
         VALUES ($1, $2)
         ON CONFLICT (jti) DO UPDATE SET exp_sec = GREATEST(revoked_sessions.exp_sec, EXCLUDED.exp_sec)`,
        [info.jti, info.exp]
      );
      await pool.query("DELETE FROM revoked_sessions WHERE exp_sec <= $1", [now]).catch(() => {});
    } catch {
      // In-memory denylist still protects this warm instance
    }
  }
}

export function resetRevokedSessionsForTests(): void {
  revokedSessionJtis.clear();
  loadedRevokedDir = null;
}

function parseVerifiedSessionPayload(token: string | undefined): { user: AuthUser; jti: string | null; exp: number } | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", getAuthSecret()).update(encoded).digest("base64url");
  if (!safeEqual(sig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as {
      sub?: unknown;
      jti?: unknown;
      pv?: unknown;
      exp?: unknown;
    };
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.sub !== "string" || typeof parsed.pv !== "string") return null;
    if (typeof parsed.exp !== "number" || !Number.isFinite(parsed.exp)) return null;

    const now = Math.floor(Date.now() / 1000);
    if (parsed.exp <= now) return null;

    ensureRevokedLoaded();
    const jti = typeof parsed.jti === "string" && parsed.jti.length > 0 ? parsed.jti : null;
    if (jti && revokedSessionJtis.has(jti)) {
      return null;
    }

    const member = getConfiguredMembers().find((m) => m.id === parsed.sub);
    if (!member) return null;

    if (!safeEqual(parsed.pv, computePinVersion(member.id, member.pin))) return null;

    const { pin: _pin, ...pub } = member;
    return { user: pub, jti, exp: parsed.exp };
  } catch {
    return null;
  }
}

export function verifySessionToken(token: string | undefined): AuthUser | null {
  return parseVerifiedSessionPayload(token)?.user ?? null;
}

export async function verifySessionTokenAsync(token: string | undefined): Promise<AuthUser | null> {
  const verified = parseVerifiedSessionPayload(token);
  if (!verified) return null;
  if (verified.jti && isDatabaseConfigured()) {
    try {
      await ensureDbSchema();
      const now = Math.floor(Date.now() / 1000);
      const res = await getDbPool().query(
        "SELECT 1 FROM revoked_sessions WHERE jti = $1 AND exp_sec > $2 LIMIT 1",
        [verified.jti, now]
      );
      if (res.rows.length > 0) {
        revokedSessionJtis.set(verified.jti, verified.exp);
        return null;
      }
    } catch {
      // Fail open on transient DB read error only when HMAC + expiry + pv already passed
    }
  }
  return verified.user;
}

export function parseCookieValue(cookieHeader: string | null, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export function getRawSessionTokenFromRequest(
  request: Request,
  cookies?: { get(name: string): { value: string } | undefined }
): string | undefined {
  const cookieHeader = request.headers.get("cookie");
  return (
    cookies?.get(AUTH_COOKIE_NAME)?.value ??
    parseCookieValue(cookieHeader, AUTH_COOKIE_NAME) ??
    cookies?.get(LEGACY_AUTH_COOKIE_NAME)?.value ??
    parseCookieValue(cookieHeader, LEGACY_AUTH_COOKIE_NAME)
  );
}

export function getUserFromRequest(
  request: Request,
  cookies?: { get(name: string): { value: string } | undefined }
): AuthUser | null {
  return verifySessionToken(getRawSessionTokenFromRequest(request, cookies));
}

export async function getUserFromRequestAsync(
  request: Request,
  cookies?: { get(name: string): { value: string } | undefined }
): Promise<AuthUser | null> {
  return verifySessionTokenAsync(getRawSessionTokenFromRequest(request, cookies));
}

export function isHttpsRequest(request: Request): boolean {
  if (isProxyTrusted()) {
    const forwardedProto = request.headers.get("x-forwarded-proto");
    if (forwardedProto) {
      const firstHop = forwardedProto.split(",")[0]?.trim().toLowerCase();
      return firstHop === "https";
    }
  }
  return request.url.toLowerCase().startsWith("https://");
}

export function serializeSessionCookie(token: string, request: Request, clear = false): string {
  const parts = [
    `${AUTH_COOKIE_NAME}=${clear ? "" : encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${clear ? 0 : SESSION_TTL_SEC}`,
  ];
  if (isHttpsRequest(request)) {
    parts.push("Secure");
  }
  return parts.join("; ");
}

export function buildSessionCookieHeader(token: string, request: Request): string {
  return serializeSessionCookie(token, request, false);
}

export function buildLogoutCookieHeader(request: Request): string {
  return serializeSessionCookie("", request, true);
}
