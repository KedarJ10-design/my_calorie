import crypto from "crypto";
import { resolveConfiguredMemberId } from "@/lib/auth";
import { getEnv, isProxyTrusted } from "@/lib/env";

const BURST_WINDOW_MS = 60_000;
const MAX_BURST_PER_MINUTE = 12; // Generous for 2 real users while preventing automated flooding
const CACHE_TTL_MS = 15 * 60_000;
const MAX_STORE_ENTRIES = 5000;
const MAX_CACHE_ENTRIES = 300;
const MAX_LOGIN_ATTEMPTS = 8;
const LOGIN_WINDOW_MS = 60_000;
const MAX_MEMBER_GLOBAL_LOGIN_ATTEMPTS = 24;
const MEMBER_GLOBAL_WINDOW_MS = 15 * 60_000;

interface QuotaEntry {
  used: number;
  limit: number;
  burstTimestamps: number[];
  dayKey: string;
}

interface IpGuestEntry {
  used: number;
  burstTimestamps: number[];
  dayKey: string;
}

interface LoginBucket {
  timestamps: number[];
  lockedUntil: number;
  strikes: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

interface CircuitState {
  consecutiveFailures: number;
  recentOutcomes: Array<{ ts: number; ok: boolean }>;
  openUntil: number;
}

const quotaStore = new Map<string, QuotaEntry>();
const memberQuotaStore = new Map<string, QuotaEntry>();
const ipGuestStore = new Map<string, IpGuestEntry>();
const ipBurstStore = new Map<string, number[]>();
/** Per-IP login failure buckets (never keyed by attacker-supplied arbitrary usernames). */
const loginIpAttempts = new Map<string, LoginBucket>();
/** Per-configured-member global failure buckets (bounded strictly to configured accounts, immune to eviction). */
const loginMemberAttempts = new Map<string, LoginBucket>();
const semanticCache = new Map<string, CacheEntry<unknown>>();
const circuitBreakers = new Map<string, CircuitState>();

function getDefaultDemoQuota(): number {
  const raw = Number(getEnv("DEMO_SESSION_AI_QUOTA", "10"));
  return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 10;
}

function getLocalDayKey(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function setBounded<K, V>(map: Map<K, V>, key: K, value: V, maxEntries = MAX_STORE_ENTRIES): void {
  if (!map.has(key)) {
    while (map.size >= maxEntries) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }
  map.set(key, value);
}

export function extractClientIp(request: Request, clientAddress?: string): string {
  if (isProxyTrusted()) {
    const vercelIpHeader = request.headers.get("x-vercel-forwarded-for");
    if (vercelIpHeader) {
      const vercelHops = vercelIpHeader
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0 && part.length <= 64);
      if (vercelHops.length > 0) {
        return vercelHops[vercelHops.length - 1];
      }
    }

    const xff = request.headers.get("x-forwarded-for");
    if (xff) {
      const parsedHops = Number.parseInt(getEnv("TRUST_PROXY_HOPS", "1"), 10);
      const trustedHops = Number.isFinite(parsedHops)
        ? Math.min(5, Math.max(1, parsedHops))
        : 1;
      const hops = xff
        .split(",")
        .map((part) => part.trim())
        .filter((part) => part.length > 0 && part.length <= 64);
      if (hops.length > 0) {
        return hops[Math.max(0, hops.length - trustedHops)];
      }
    }

    const cfIp = request.headers.get("cf-connecting-ip")?.trim();
    if (cfIp && cfIp.length <= 64) {
      return cfIp;
    }

    const flyIp = request.headers.get("fly-client-ip")?.trim();
    if (flyIp && flyIp.length <= 64) {
      return flyIp;
    }
  }
  if (clientAddress && clientAddress.trim()) {
    return clientAddress.trim();
  }
  return "local";
}

export function checkIpBurstLimit(
  ip: string,
  bucket: string,
  maxPerMin = 30
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const key = `${bucket}:${ip || "local"}`;
  const existing = ipBurstStore.get(key) ?? [];
  const recent = existing.filter((ts) => now - ts < BURST_WINDOW_MS);

  if (recent.length >= maxPerMin) {
    setBounded(ipBurstStore, key, recent);
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + BURST_WINDOW_MS - now) / 1000));
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  setBounded(ipBurstStore, key, recent);
  return { allowed: true, retryAfterSec: 0 };
}

function checkBucket(
  bucket: LoginBucket | undefined,
  now: number,
  windowMs: number,
  maxAttempts: number
): { allowed: boolean; retryAfterSec: number } {
  if (!bucket) return { allowed: true, retryAfterSec: 0 };
  if (bucket.lockedUntil > now) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((bucket.lockedUntil - now) / 1000)),
    };
  }
  const recent = bucket.timestamps.filter((ts) => now - ts < windowMs);
  bucket.timestamps = recent;
  if (recent.length >= maxAttempts) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function bumpBucket(
  map: Map<string, LoginBucket>,
  key: string,
  now: number,
  windowMs: number,
  maxAttempts: number,
  bounded: boolean
): void {
  const existing = map.get(key) ?? { timestamps: [], lockedUntil: 0, strikes: 0 };
  existing.timestamps = existing.timestamps.filter((ts) => now - ts < windowMs);
  existing.timestamps.push(now);
  if (existing.timestamps.length >= maxAttempts) {
    existing.strikes = Math.min(3, existing.strikes + 1);
    const backoffMs = existing.strikes === 1 ? windowMs : existing.strikes === 2 ? 5 * 60_000 : 15 * 60_000;
    existing.lockedUntil = Math.max(existing.lockedUntil, now + backoffMs);
  }
  if (bounded) {
    setBounded(map, key, existing);
  } else {
    map.set(key, existing);
  }
}

export function checkLoginRateLimit(
  ip: string,
  username: string
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const normalizedIp = ip || "local";
  const ipStatus = checkBucket(loginIpAttempts.get(normalizedIp), now, LOGIN_WINDOW_MS, MAX_LOGIN_ATTEMPTS);
  if (!ipStatus.allowed) return ipStatus;

  const memberId = resolveConfiguredMemberId(username);
  if (memberId) {
    const memberStatus = checkBucket(
      loginMemberAttempts.get(memberId),
      now,
      MEMBER_GLOBAL_WINDOW_MS,
      MAX_MEMBER_GLOBAL_LOGIN_ATTEMPTS
    );
    if (!memberStatus.allowed) return memberStatus;
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(ip: string, username: string): void {
  const now = Date.now();
  const normalizedIp = ip || "local";
  bumpBucket(loginIpAttempts, normalizedIp, now, LOGIN_WINDOW_MS, MAX_LOGIN_ATTEMPTS, true);

  const memberId = resolveConfiguredMemberId(username);
  if (memberId) {
    bumpBucket(
      loginMemberAttempts,
      memberId,
      now,
      MEMBER_GLOBAL_WINDOW_MS,
      MAX_MEMBER_GLOBAL_LOGIN_ATTEMPTS,
      false
    );
  }
}

export function clearLoginFailures(ip: string, username: string): void {
  loginIpAttempts.delete(ip || "local");
  const memberId = resolveConfiguredMemberId(username);
  if (memberId) {
    loginMemberAttempts.delete(memberId);
  }
}

export function getSessionQuotaStatus(
  sessionKey: string,
  isAuthenticatedUser: boolean,
  ip?: string
): {
  used: number;
  limit: number;
  remaining: number;
  exhausted: boolean;
} {
  const todayKey = getLocalDayKey();
  // Signed-in 2-person members get generous daily allowance (100/day), guests get configured demo quota (10)
  const limit = isAuthenticatedUser ? 100 : getDefaultDemoQuota();
  const store = isAuthenticatedUser ? memberQuotaStore : quotaStore;
  const current = store.get(sessionKey);

  // Strictly read-only: never insert absent keys into quotaStore from GET /api/v1/auth/me
  let used = 0;
  if (current) {
    used = isAuthenticatedUser && current.dayKey !== todayKey ? 0 : current.used;
  }

  let remaining = Math.max(0, limit - used);
  let effectiveUsed = used;

  if (!isAuthenticatedUser && Boolean(ip)) {
    const ipKey = `ipGuest:${ip}`;
    const ipEntry = ipGuestStore.get(ipKey);
    if (ipEntry && ipEntry.dayKey === todayKey) {
      const ipCap = limit * 2;
      const ipRemaining = Math.max(0, ipCap - ipEntry.used);
      if (ipRemaining < remaining) {
        remaining = ipRemaining;
        effectiveUsed = Math.max(effectiveUsed, limit - ipRemaining);
      }
    }
  }

  return {
    used: effectiveUsed,
    limit,
    remaining,
    exhausted: remaining <= 0,
  };
}

export function consumeSessionQuota(
  sessionKey: string,
  isAuthenticatedUser: boolean,
  ip?: string
): {
  allowed: boolean;
  reason?: "quota_exhausted" | "rate_limited";
  remaining: number;
  limit: number;
} {
  const now = Date.now();
  const todayKey = getLocalDayKey(now);
  const limit = isAuthenticatedUser ? 100 : getDefaultDemoQuota();
  const store = isAuthenticatedUser ? memberQuotaStore : quotaStore;
  const entry = store.get(sessionKey) ?? {
    used: 0,
    limit,
    burstTimestamps: [],
    dayKey: todayKey,
  };

  if (isAuthenticatedUser && entry.dayKey !== todayKey) {
    entry.used = 0;
    entry.dayKey = todayKey;
  }
  entry.limit = limit;

  // Prune old burst timestamps
  entry.burstTimestamps = entry.burstTimestamps.filter((ts) => now - ts < BURST_WINDOW_MS);

  if (entry.burstTimestamps.length >= MAX_BURST_PER_MINUTE) {
    setBounded(store, sessionKey, entry);
    return {
      allowed: false,
      reason: "rate_limited",
      remaining: Math.max(0, limit - entry.used),
      limit,
    };
  }

  const trackIpGuest = !isAuthenticatedUser && Boolean(ip);
  let ipKey = "";
  let ipEntry: IpGuestEntry | undefined;
  const ipCap = limit * 2;

  if (trackIpGuest && ip) {
    ipKey = `ipGuest:${ip}`;
    ipEntry = ipGuestStore.get(ipKey) ?? {
      used: 0,
      burstTimestamps: [],
      dayKey: todayKey,
    };
    if (ipEntry.dayKey !== todayKey) {
      ipEntry.used = 0;
      ipEntry.dayKey = todayKey;
    }
    ipEntry.burstTimestamps = ipEntry.burstTimestamps.filter((ts) => now - ts < BURST_WINDOW_MS);

    if (ipEntry.burstTimestamps.length >= MAX_BURST_PER_MINUTE * 2) {
      setBounded(ipGuestStore, ipKey, ipEntry);
      setBounded(store, sessionKey, entry);
      return {
        allowed: false,
        reason: "rate_limited",
        remaining: Math.max(0, Math.min(limit - entry.used, ipCap - ipEntry.used)),
        limit,
      };
    }

    if (ipEntry.used >= ipCap) {
      setBounded(ipGuestStore, ipKey, ipEntry);
      setBounded(store, sessionKey, entry);
      return {
        allowed: false,
        reason: "quota_exhausted",
        remaining: 0,
        limit,
      };
    }
  }

  if (entry.used >= limit) {
    setBounded(store, sessionKey, entry);
    return {
      allowed: false,
      reason: "quota_exhausted",
      remaining: 0,
      limit,
    };
  }

  entry.used += 1;
  entry.burstTimestamps.push(now);
  setBounded(store, sessionKey, entry);

  let remaining = Math.max(0, limit - entry.used);
  if (trackIpGuest && ipEntry) {
    ipEntry.used += 1;
    ipEntry.burstTimestamps.push(now);
    setBounded(ipGuestStore, ipKey, ipEntry);
    remaining = Math.min(remaining, Math.max(0, ipCap - ipEntry.used));
  }

  return {
    allowed: true,
    remaining,
    limit,
  };
}

export function resetQuotaStoreForTests(): void {
  quotaStore.clear();
  memberQuotaStore.clear();
  ipGuestStore.clear();
  ipBurstStore.clear();
  loginIpAttempts.clear();
  loginMemberAttempts.clear();
  semanticCache.clear();
  circuitBreakers.clear();
}

export function makeCacheKey(parts: string[]): string {
  return crypto.createHash("sha256").update(parts.join("|").toLowerCase().trim()).digest("hex");
}

export function getCachedResult<T>(key: string): T | null {
  const entry = semanticCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    semanticCache.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setCachedResult<T>(key: string, value: T, ttlMs = CACHE_TTL_MS): void {
  setBounded(semanticCache, key, { value, expiresAt: Date.now() + ttlMs }, MAX_CACHE_ENTRIES);
}

// === Circuit Breaker (opens on 5 consecutive errors or >25% failure rate in 60s) ===

function getCircuit(provider: string): CircuitState {
  const existing = circuitBreakers.get(provider);
  if (existing) return existing;
  const fresh: CircuitState = { consecutiveFailures: 0, recentOutcomes: [], openUntil: 0 };
  circuitBreakers.set(provider, fresh);
  return fresh;
}

export function isCircuitOpen(provider: string): boolean {
  const c = getCircuit(provider);
  return Date.now() < c.openUntil;
}

export function recordProviderSuccess(provider: string): void {
  const c = getCircuit(provider);
  const now = Date.now();
  c.consecutiveFailures = 0;
  c.openUntil = 0;
  // Prune pre-recovery failures so a recovered provider does not flap open on one subsequent error
  c.recentOutcomes = [
    ...c.recentOutcomes.filter((o) => o.ok && now - o.ts < 60_000),
    { ts: now, ok: true },
  ];
}

export function recordProviderFailure(provider: string): void {
  const c = getCircuit(provider);
  const now = Date.now();
  c.consecutiveFailures += 1;
  c.recentOutcomes = [...c.recentOutcomes.filter((o) => now - o.ts < 60_000), { ts: now, ok: false }];

  const total = c.recentOutcomes.length;
  const failures = c.recentOutcomes.filter((o) => !o.ok).length;
  const failureRate = total >= 4 ? failures / total : 0;

  if (c.consecutiveFailures >= 5 || failureRate > 0.25) {
    c.openUntil = now + 60_000;
  }
}

export function getCircuitBreakerSnapshot(): Record<string, { open: boolean; consecutiveFailures: number }> {
  const result: Record<string, { open: boolean; consecutiveFailures: number }> = {};
  for (const [provider, state] of circuitBreakers.entries()) {
    result[provider] = {
      open: Date.now() < state.openUntil,
      consecutiveFailures: state.consecutiveFailures,
    };
  }
  return result;
}
