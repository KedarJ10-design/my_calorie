import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { APIContext } from "astro";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTH_COOKIE_NAME,
  createSessionToken,
  resetRevokedSessionsForTests,
  revokeSessionToken,
  verifyMemberCredentials,
  verifySessionToken,
} from "@/lib/auth";
import { verifySameOrigin } from "@/lib/security/origin";
import { extractClientIp, resetQuotaStoreForTests } from "@/lib/security/rate-limit";
import { createSeedDiaryState } from "@/lib/storage";
import { GET as healthGet } from "@/pages/api/v1/health";
import { POST as loginPost } from "@/pages/api/v1/auth/login";
import { DiaryStateSchema } from "@/types/nutrition";

function ctx(request: Request, clientAddress?: string): APIContext {
  return { request, clientAddress } as unknown as APIContext;
}

describe("My Calorie Hosting Readiness, Rebrand & Red-Team Controls", () => {
  const tempDirs: string[] = [];

  const makeTempDir = (): string => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "my-calorie-test-"));
    tempDirs.push(dir);
    return dir;
  };

  beforeEach(() => {
    resetQuotaStoreForTests();
    resetRevokedSessionsForTests();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetRevokedSessionsForTests();
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        // ignore cleanup error
      }
    }
  });

  it("blocks default PINs (1234/5678) in NODE_ENV=production unless ALLOW_DEFAULT_PINS=true", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUTH_SECRET", "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4");
    vi.stubEnv("USER1_PIN", "1234");
    vi.stubEnv("USER2_PIN", "849201");

    const blockedRes = await loginPost(
      ctx(
        new Request("https://mycalorie.example.com/api/v1/auth/login", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://mycalorie.example.com",
          },
          body: JSON.stringify({ username: "v", pin: "1234" }),
        }),
        "203.0.113.10"
      )
    );
    expect(blockedRes.status).toBe(401);
    const blockedBody = (await blockedRes.json()) as { error?: string };
    expect(blockedBody.error).toMatch(/Default PINs are disabled in production/i);

    const allowedCustom = await loginPost(
      ctx(
        new Request("https://mycalorie.example.com/api/v1/auth/login", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://mycalorie.example.com",
          },
          body: JSON.stringify({ username: "k", pin: "849201" }),
        }),
        "203.0.113.11"
      )
    );
    expect(allowedCustom.status).toBe(200);
    expect(allowedCustom.headers.get("set-cookie")).toContain(`${AUTH_COOKIE_NAME}=`);

    vi.stubEnv("ALLOW_DEFAULT_PINS", "true");
    expect(verifyMemberCredentials("v", "1234")?.username).toBe("v");
  });

  it("uses rightmost trusted hop in X-Forwarded-For to defeat IP spoofing", () => {
    vi.stubEnv("TRUST_PROXY", "true");
    vi.stubEnv("TRUST_PROXY_HOPS", "1");

    const req1 = new Request("https://mycalorie.example.com/api/v1/auth/me", {
      headers: { "X-Forwarded-For": "198.51.100.77, 203.0.113.55" },
    });
    expect(extractClientIp(req1, "10.0.0.1")).toBe("203.0.113.55");

    vi.stubEnv("TRUST_PROXY_HOPS", "2");
    const req2 = new Request("https://mycalorie.example.com/api/v1/auth/me", {
      headers: { "X-Forwarded-For": "192.0.2.1, 198.51.100.77, 203.0.113.55" },
    });
    expect(extractClientIp(req2, "10.0.0.1")).toBe("198.51.100.77");

    // When XFF is absent, falls back to proxy-provided headers
    vi.stubEnv("TRUST_PROXY_HOPS", "1");
    const reqCf = new Request("https://mycalorie.example.com/api/v1/auth/me", {
      headers: { "CF-Connecting-IP": "198.51.100.99" },
    });
    expect(extractClientIp(reqCf, "10.0.0.1")).toBe("198.51.100.99");
  });

  it("enforces exact ALLOWED_ORIGINS allowlist against Host/X-Forwarded-Host spoofing", () => {
    vi.stubEnv("ALLOWED_ORIGINS", "https://mycalorie.example.com, https://app.mycalorie.example.com");
    vi.stubEnv("TRUST_PROXY", "true");

    const allowed = new Request("https://internal:3000/api/v1/diary", {
      method: "PUT",
      headers: {
        Origin: "https://mycalorie.example.com",
        Host: "evil.attacker.test",
        "X-Forwarded-Host": "evil.attacker.test",
      },
    });
    expect(verifySameOrigin(allowed)).toBe(true);

    const spoofed = new Request("https://evil.attacker.test/api/v1/diary", {
      method: "PUT",
      headers: {
        Origin: "https://evil.attacker.test",
        Host: "evil.attacker.test",
      },
    });
    expect(verifySameOrigin(spoofed)).toBe(false);
  });

  it("persists revoked session JTIs to DATA_DIR across in-memory map resets", () => {
    const dir = makeTempDir();
    vi.stubEnv("DATA_DIR", dir);
    vi.stubEnv("AUTH_SECRET", "persisted-test-secret-0123456789abcdef0123456789");

    const user = verifyMemberCredentials("v", "1234")!;
    const token = createSessionToken(user);
    expect(verifySessionToken(token)?.id).toBe("user_1");

    revokeSessionToken(token);
    expect(verifySessionToken(token)).toBeNull();
    expect(fs.existsSync(path.join(dir, "revoked-sessions.json"))).toBe(true);

    // Simulate process restart by wiping only the in-memory Map & cache flag
    resetRevokedSessionsForTests();
    expect(verifySessionToken(token)).toBeNull();
  });

  it("rejects diaries exceeding 1825 date keys to prevent DoS bloat", () => {
    const seed = createSeedDiaryState("user_1");
    const bloatedWater: Record<string, number> = {};
    for (let i = 0; i < 1826; i++) {
      const d = new Date(Date.UTC(2020, 0, 1 + i));
      const iso = d.toISOString().slice(0, 10);
      bloatedWater[iso] = 1000;
    }
    const parsed = DiaryStateSchema.safeParse({ ...seed, water_ml_by_date: bloatedWater });
    expect(parsed.success).toBe(false);
  });

  it("reports My Calorie health readiness (200 ok vs 503 degraded when DATA_DIR is unwritable)", async () => {
    const dir = makeTempDir();
    vi.stubEnv("DATA_DIR", dir);

    const okRes = await healthGet(ctx(new Request("http://localhost:3000/api/v1/health")));
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as Record<string, unknown>;
    expect(okJson.status).toBe("ok");
    expect(okJson.app).toBe("my-calorie");
    expect(okJson.storage).toBe("ok");
    expect(okJson.ai).toBeUndefined();
    expect(okJson.circuit_breakers).toBeUndefined();

    // Point DATA_DIR at a regular file so mkdir/access fails cleanly without throwing
    const blockingFile = path.join(dir, "not-a-directory");
    fs.writeFileSync(blockingFile, "x", "utf8");
    vi.stubEnv("DATA_DIR", blockingFile);

    const badRes = await healthGet(ctx(new Request("http://localhost:3000/api/v1/health")));
    expect(badRes.status).toBe(503);
    const badJson = (await badRes.json()) as Record<string, unknown>;
    expect(badJson.status).toBe("degraded");
    expect(badJson.storage).toBe("unavailable");
  });

  it("verifies My Calorie rebrand, PWA metadata, Dockerfile hardening, and .dockerignore exclusions", () => {
    const root = process.cwd();
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")) as {
      name: string;
      engines?: { node?: string };
    };
    expect(pkg.name).toBe("my-calorie");
    expect(pkg.engines?.node).toContain("22");

    const manifest = JSON.parse(
      fs.readFileSync(path.join(root, "public/manifest.webmanifest"), "utf8")
    ) as { name: string; short_name: string };
    expect(manifest.name).toBe("My Calorie");
    expect(manifest.short_name).toBe("My Calorie");

    const robots = fs.readFileSync(path.join(root, "public/robots.txt"), "utf8");
    expect(robots).toContain("Disallow: /api/");
    expect(robots).toContain("Disallow: /app");

    const dockerfile = fs.readFileSync(path.join(root, "Dockerfile"), "utf8");
    expect(dockerfile).toContain("USER node");
    expect(dockerfile).toContain("HEALTHCHECK");
    expect(dockerfile).toContain("/api/v1/health");

    const dockerignore = fs.readFileSync(path.join(root, ".dockerignore"), "utf8");
    expect(dockerignore).toMatch(/^\.env$/m);
    expect(dockerignore).toContain(".journable-data");

    for (const rel of [
      "src/layouts/AppLayout.astro",
      "src/pages/index.astro",
      "src/pages/app.astro",
      "src/components/studio/ProfilePickerIsland.tsx",
    ]) {
      const content = fs.readFileSync(path.join(root, rel), "utf8");
      expect(content, `${rel} should be branded My Calorie`).toContain("My Calorie");
    }
  });
});
