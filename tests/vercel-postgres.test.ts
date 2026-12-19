import fs from "node:fs";
import path from "node:path";
import type { APIContext } from "astro";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createSessionToken,
  resetRevokedSessionsForTests,
  revokeSessionTokenAsync,
  verifyMemberCredentials,
  verifySessionTokenAsync,
} from "@/lib/auth";
import { setDbPoolFactoryForTests, type DbClientLike, type DbPoolLike, type QueryResultLike } from "@/lib/db";
import { isProxyTrusted } from "@/lib/env";
import { MAX_PHOTO_BYTES } from "@/lib/security/image-sanitizer";
import { extractClientIp, resetQuotaStoreForTests } from "@/lib/security/rate-limit";
import {
  DiaryConflictError,
  getTwoPersonTogetherFeedAsync,
  incrementPartnerCheer,
  readUserDiaryAsync,
  writeUserDiary,
} from "@/lib/storage";
import { GET as healthGet } from "@/pages/api/v1/health";

function ctx(request: Request, clientAddress?: string): APIContext {
  return { request, clientAddress } as unknown as APIContext;
}

function createFakePgPool(options?: { failHealth?: boolean }) {
  const diaries = new Map<string, { diary_json: unknown; updated_at: string }>();
  const cheers = new Map<string, { day_key: string; target_member_id: string; cheer_count: number }>();
  const revoked = new Map<string, number>();

  const runQuery = async <T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = []
  ): Promise<QueryResultLike<T>> => {
    const q = sql.trim().replace(/\s+/g, " ");

    if (q === "BEGIN" || q === "COMMIT" || q === "ROLLBACK") {
      return { rows: [] };
    }
    if (q === "SELECT 1") {
      if (options?.failHealth) throw new Error("connection refused");
      return { rows: [{ "?column?": 1 } as unknown as T] };
    }
    if (q.startsWith("CREATE TABLE") || q.startsWith("CREATE INDEX")) {
      return { rows: [] };
    }

    if (q.startsWith("SELECT diary_json FROM user_diaries WHERE user_id = $1")) {
      const userId = String(params[0]);
      const row = diaries.get(userId);
      return { rows: row ? [{ diary_json: structuredClone(row.diary_json) } as unknown as T] : [] };
    }

    if (q.startsWith("INSERT INTO user_diaries")) {
      const userId = String(params[0]);
      const diaryObj = JSON.parse(String(params[1]));
      const updatedAt = String(params[2]);
      const isDoNothing = q.includes("DO NOTHING");
      if (isDoNothing && diaries.has(userId)) {
        return { rows: [] };
      }
      diaries.set(userId, { diary_json: diaryObj, updated_at: updatedAt });
      return { rows: [] };
    }

    if (q.startsWith("SELECT target_member_id, cheer_count FROM partner_cheers WHERE day_key = $1")) {
      const dayKey = String(params[0]);
      const rows = Array.from(cheers.values())
        .filter((r) => r.day_key === dayKey)
        .map((r) => ({ target_member_id: r.target_member_id, cheer_count: r.cheer_count }) as unknown as T);
      return { rows };
    }

    if (q.startsWith("DELETE FROM partner_cheers WHERE day_key < $1")) {
      const cutoff = String(params[0]);
      for (const [k, v] of cheers.entries()) {
        if (v.day_key < cutoff) cheers.delete(k);
      }
      return { rows: [] };
    }

    if (q.startsWith("INSERT INTO partner_cheers")) {
      const dayKey = String(params[0]);
      const targetId = String(params[1]);
      const key = `${dayKey}::${targetId}`;
      const existing = cheers.get(key);
      const next = Math.min(999, (existing?.cheer_count ?? 0) + 1);
      cheers.set(key, { day_key: dayKey, target_member_id: targetId, cheer_count: next });
      return { rows: [{ cheer_count: next } as unknown as T] };
    }

    if (q.startsWith("INSERT INTO revoked_sessions")) {
      const jti = String(params[0]);
      const exp = Number(params[1]);
      const prev = revoked.get(jti) ?? 0;
      revoked.set(jti, Math.max(prev, exp));
      return { rows: [] };
    }

    if (q.startsWith("DELETE FROM revoked_sessions WHERE exp_sec <= $1")) {
      const now = Number(params[0]);
      for (const [k, exp] of revoked.entries()) {
        if (exp <= now) revoked.delete(k);
      }
      return { rows: [] };
    }

    if (q.startsWith("SELECT 1 FROM revoked_sessions WHERE jti = $1 AND exp_sec > $2")) {
      const jti = String(params[0]);
      const now = Number(params[1]);
      const exp = revoked.get(jti);
      return { rows: exp && exp > now ? [{ "?column?": 1 } as unknown as T] : [] };
    }

    throw new Error(`Unexpected SQL in test mock: ${q}`);
  };

  const client: DbClientLike = {
    query: runQuery,
    release: () => {},
  };

  const pool: DbPoolLike = {
    query: runQuery,
    connect: async () => client,
  };

  return { pool, diaries, cheers, revoked };
}

describe("Vercel + Postgres Serverless Migration", () => {
  beforeEach(() => {
    resetQuotaStoreForTests();
    resetRevokedSessionsForTests();
    setDbPoolFactoryForTests(null);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetRevokedSessionsForTests();
    setDbPoolFactoryForTests(null);
  });

  it("seeds, reads, writes, and enforces optimistic conflict checks in Postgres", async () => {
    const fake = createFakePgPool();
    setDbPoolFactoryForTests(() => fake.pool);
    vi.stubEnv("DATABASE_URL", "postgres://user:pass@neon.example.com/mycalorie?sslmode=require");

    const seeded = await readUserDiaryAsync("user_1");
    expect(seeded.profile.weight_kg).toBeGreaterThan(0);
    expect(fake.diaries.has("user_1")).toBe(true);

    const updated = {
      ...seeded,
      water_ml_by_date: { ...seeded.water_ml_by_date, "2026-12-20": 2100 },
    };
    const saved = await writeUserDiary("user_1", updated, {
      expectedUpdatedAt: seeded.updated_at,
    });
    expect(saved.updated_at).not.toBe(seeded.updated_at);

    const reloaded = await readUserDiaryAsync("user_1");
    expect(reloaded.water_ml_by_date["2026-12-20"]).toBe(2100);

    await expect(
      writeUserDiary("user_1", updated, { expectedUpdatedAt: seeded.updated_at })
    ).rejects.toBeInstanceOf(DiaryConflictError);
  });

  it("persists partner cheers and feeds getTwoPersonTogetherFeedAsync from Postgres", async () => {
    const fake = createFakePgPool();
    setDbPoolFactoryForTests(() => fake.pool);
    vi.stubEnv("POSTGRES_URL", "postgresql://user:pass@supabase.example.com/mycalorie");

    const c1 = await incrementPartnerCheer("user_2");
    const c2 = await incrementPartnerCheer("user_2");
    expect(c1).toBe(1);
    expect(c2).toBe(2);

    const feed = await getTwoPersonTogetherFeedAsync({ authenticated: true });
    expect(feed).toHaveLength(2);
    const priya = feed.find((p) => p.id === "user_2");
    expect(priya?.today_cheers).toBe(2);
  });

  it("persists revoked session JTIs in Postgres across cold starts", async () => {
    const fake = createFakePgPool();
    setDbPoolFactoryForTests(() => fake.pool);
    vi.stubEnv("DATABASE_URL", "postgres://user:pass@neon.example.com/mycalorie");
    vi.stubEnv("AUTH_SECRET", "vercel-pg-test-secret-0123456789abcdef0123456789");

    const user = verifyMemberCredentials("v", "1234")!;
    const token = createSessionToken(user);
    expect((await verifySessionTokenAsync(token))?.id).toBe("user_1");

    await revokeSessionTokenAsync(token);
    expect(fake.revoked.size).toBe(1);

    // Simulate serverless cold start by wiping only in-memory Map
    resetRevokedSessionsForTests();
    expect(await verifySessionTokenAsync(token)).toBeNull();
  });

  it("reports postgres readiness, DB failure 503, and Vercel ephemeral_unconfigured 503 on /api/v1/health", async () => {
    const okPool = createFakePgPool();
    setDbPoolFactoryForTests(() => okPool.pool);
    vi.stubEnv("DATABASE_URL", "postgres://user:pass@neon.example.com/mycalorie");
    vi.stubEnv("VERCEL", "1");

    const okRes = await healthGet(ctx(new Request("https://my-calorie.vercel.app/api/v1/health")));
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as Record<string, unknown>;
    expect(okJson.status).toBe("ok");
    expect(okJson.storage_backend).toBe("postgres");

    const failPool = createFakePgPool({ failHealth: true });
    setDbPoolFactoryForTests(() => failPool.pool);
    const failRes = await healthGet(ctx(new Request("https://my-calorie.vercel.app/api/v1/health")));
    expect(failRes.status).toBe(503);
    const failJson = (await failRes.json()) as Record<string, unknown>;
    expect(failJson.status).toBe("degraded");
    expect(failJson.storage_backend).toBe("postgres");

    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("POSTGRES_URL", "");
    const unconfRes = await healthGet(ctx(new Request("https://my-calorie.vercel.app/api/v1/health")));
    expect(unconfRes.status).toBe(503);
    const unconfJson = (await unconfRes.json()) as Record<string, unknown>;
    expect(unconfJson.storage_backend).toBe("ephemeral_unconfigured");
  });

  it("auto-trusts Vercel proxy, honors x-vercel-forwarded-for, and respects Vercel body & config limits", () => {
    vi.stubEnv("VERCEL", "1");
    expect(isProxyTrusted()).toBe(true);

    const req = new Request("https://my-calorie.vercel.app/api/v1/auth/me", {
      headers: {
        "x-vercel-forwarded-for": "198.51.100.42",
        "x-forwarded-for": "203.0.113.99",
      },
    });
    expect(extractClientIp(req, "10.0.0.1")).toBe("198.51.100.42");

    vi.stubEnv("TRUST_PROXY", "false");
    expect(isProxyTrusted()).toBe(false);

    // Decoded photo cap stays safely under Vercel's 4.5 MB serverless body limit once base64-encoded
    expect(MAX_PHOTO_BYTES).toBeLessThanOrEqual(3 * 1024 * 1024);

    const root = process.cwd();
    const vercelConfig = JSON.parse(
      fs.readFileSync(path.join(root, "vercel.json"), "utf8")
    ) as { regions: string[]; headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }> };
    expect(vercelConfig.regions).toContain("bom1");
    expect(
      vercelConfig.headers.some((h) =>
        h.headers.some((kv) => kv.key === "X-Content-Type-Options" && kv.value === "nosniff")
      )
    ).toBe(true);

    const photoRoute = fs.readFileSync(path.join(root, "src/pages/api/v1/log/photo.ts"), "utf8");
    expect(photoRoute).toContain("MAX_PHOTO_BODY_BYTES = 4 * 1024 * 1024");
  });
});
