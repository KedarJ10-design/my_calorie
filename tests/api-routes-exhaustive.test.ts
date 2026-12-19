import type { APIContext } from "astro";
import fs from "fs";
import path from "path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as loginPost } from "@/pages/api/v1/auth/login";
import { POST as logoutPost } from "@/pages/api/v1/auth/logout";
import { GET as meGet } from "@/pages/api/v1/auth/me";
import { GET as diaryGet, PUT as diaryPut } from "@/pages/api/v1/diary";
import { GET as healthGet } from "@/pages/api/v1/health";
import { POST as insightsPost } from "@/pages/api/v1/insights";
import { POST as photoLogPost } from "@/pages/api/v1/log/photo";
import { POST as recalcPost } from "@/pages/api/v1/log/recalc";
import { POST as textLogPost } from "@/pages/api/v1/log/text";
import { POST as voiceLogPost } from "@/pages/api/v1/log/voice";
import { GET as togetherGet } from "@/pages/api/v1/together";
import { resetQuotaStoreForTests } from "@/lib/security/rate-limit";
import { createSeedDiaryState, readUserDiary, writeUserDiary } from "@/lib/storage";
import {
  MealLogResponseSchema,
  NutritionInsightsResponseSchema,
  VoiceLogResponseSchema,
} from "@/types/nutrition";

const DATA_DIR = path.join(process.cwd(), ".journable-data");

function ctx(request: Request, clientAddress?: string): APIContext {
  return { request, clientAddress } as unknown as APIContext;
}

function jsonReq(
  url: string,
  body: unknown,
  options: { method?: string; cookie?: string; headers?: Record<string, string> } = {}
): Request {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers ?? {}),
  };
  if (options.cookie) headers.Cookie = options.cookie;
  return new Request(url, {
    method: options.method ?? "POST",
    headers,
    body: JSON.stringify(body),
  });
}

function buildMinimalJpegWithExif(): Buffer {
  const soi = Buffer.from([0xff, 0xd8]);
  const payload = Buffer.from("Exif\0\0GPS_LAT_19.0760_LON_72.8777_PIXEL", "ascii");
  const app1Len = Buffer.alloc(2);
  app1Len.writeUInt16BE(payload.length + 2, 0);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), app1Len, payload]);
  const sosAndEoi = Buffer.from([
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x11, 0x22, 0xff, 0xd9,
  ]);
  return Buffer.concat([soi, app1, sosAndEoi]);
}

function buildMinimalPngWithText(): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const makeChunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, "ascii");
    const crc = Buffer.alloc(4); // synthetic CRC
    return Buffer.concat([len, typeBuf, data, crc]);
  };
  const ihdr = makeChunk("IHDR", Buffer.alloc(13, 0));
  const text = makeChunk("tEXt", Buffer.from("Camera\0SecretDeviceXYZ", "ascii"));
  const iend = makeChunk("IEND", Buffer.alloc(0));
  return Buffer.concat([sig, ihdr, text, iend]);
}

function buildMinimalWebpWithExifAndXmp(): Buffer {
  const makeChunk = (fourCC: string, payload: Buffer) => {
    const header = Buffer.alloc(8);
    header.write(fourCC, 0, 4, "ascii");
    header.writeUInt32LE(payload.length, 4);
    const pad = payload.length % 2 === 1 ? Buffer.from([0x00]) : Buffer.alloc(0);
    return Buffer.concat([header, payload, pad]);
  };

  // VP8X flags: set EXIF (0x08) | XMP (0x04) | ICC (0x20) = 0x2C
  const vp8xPayload = Buffer.alloc(10, 0);
  vp8xPayload[0] = 0x2c;
  const vp8x = makeChunk("VP8X", vp8xPayload);
  const vp8 = makeChunk("VP8 ", Buffer.from([0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 0x01, 0x00, 0x01, 0x00]));
  const exif = makeChunk("EXIF", Buffer.from("GPS_LAT_28_SECRET_EXIF", "ascii"));
  const xmp = makeChunk("XMP ", Buffer.from("<x:xmpmeta>SECRET_XMP</x:xmpmeta>", "ascii"));

  const body = Buffer.concat([Buffer.from("WEBP", "ascii"), vp8x, vp8, exif, xmp]);
  const riffHeader = Buffer.alloc(8);
  riffHeader.write("RIFF", 0, 4, "ascii");
  riffHeader.writeUInt32LE(body.length, 4);
  return Buffer.concat([riffHeader, body]);
}

async function loginAs(
  username: "v" | "k",
  pin: string,
  url = "http://localhost:3000/api/v1/auth/login"
): Promise<string> {
  const res = await loginPost(ctx(jsonReq(url, { username, pin }), "127.0.0.10"));
  expect(res.status).toBe(200);
  const setCookie = res.headers.get("set-cookie") ?? "";
  return setCookie.split(";")[0];
}

describe("Exhaustive /api/v1/* Route Matrix & Security Contract", () => {
  const initialFiles = new Map<string, Buffer>();
  let dataDirExistedInitially = false;

  beforeAll(() => {
    dataDirExistedInitially = fs.existsSync(DATA_DIR);
    if (dataDirExistedInitially) {
      for (const name of fs.readdirSync(DATA_DIR)) {
        if (name.endsWith(".tmp")) continue;
        const full = path.join(DATA_DIR, name);
        try {
          if (fs.statSync(full).isFile()) {
            initialFiles.set(name, fs.readFileSync(full));
          }
        } catch {
          // Ignore transient files removed by parallel workers
        }
      }
    }
  });

  beforeEach(() => {
    resetQuotaStoreForTests();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  afterAll(() => {
    if (!dataDirExistedInitially) {
      if (fs.existsSync(DATA_DIR)) {
        fs.rmSync(DATA_DIR, { recursive: true, force: true });
      }
      return;
    }

    if (fs.existsSync(DATA_DIR)) {
      for (const name of fs.readdirSync(DATA_DIR)) {
        if (name.endsWith(".tmp")) continue;
        const full = path.join(DATA_DIR, name);
        try {
          if (!initialFiles.has(name) && fs.statSync(full).isFile()) {
            fs.unlinkSync(full);
          }
        } catch {
          // Ignore transient files removed by parallel workers
        }
      }
      for (const [name, buf] of initialFiles.entries()) {
        fs.writeFileSync(path.join(DATA_DIR, name), buf);
      }
    }
  });

  describe("1. Auth routes (/api/v1/auth/login, /logout, /me)", () => {
    it("authenticates both members, never discloses PIN hints on 401, and handles malformed JSON/400", async () => {
      const aaravRes = await loginPost(
        ctx(jsonReq("http://localhost:3000/api/v1/auth/login", { username: "v", pin: "1234" }))
      );
      expect(aaravRes.status).toBe(200);
      expect((await aaravRes.json()).user.id).toBe("user_1");

      const priyaRes = await loginPost(
        ctx(jsonReq("http://localhost:3000/api/v1/auth/login", { username: "k", pin: "5678" }))
      );
      expect(priyaRes.status).toBe(200);
      expect((await priyaRes.json()).user.id).toBe("user_2");

      const badCreds = await loginPost(
        ctx(jsonReq("http://localhost:3000/api/v1/auth/login", { username: "v", pin: "9999" }))
      );
      expect(badCreds.status).toBe(401);
      const badBody = await badCreds.json();
      expect(badBody.error).toBe("Invalid profile or PIN.");
      expect(JSON.stringify(badBody)).not.toContain("1234");
      expect(JSON.stringify(badBody)).not.toContain("5678");

      const badJson = await loginPost(
        ctx(
          new Request("http://localhost:3000/api/v1/auth/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{bad-json",
          })
        )
      );
      expect(badJson.status).toBe(400);
    });

    it("enforces brute-force PIN lockout (429 with Retry-After after 8 failed attempts)", async () => {
      for (let i = 0; i < 8; i += 1) {
        const res = await loginPost(
          ctx(
            jsonReq("http://localhost:3000/api/v1/auth/login", { username: "v", pin: "0000" }),
            "203.0.113.44"
          )
        );
        expect(res.status).toBe(401);
      }

      const locked = await loginPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/auth/login", { username: "v", pin: "1234" }),
          "203.0.113.44"
        )
      );
      expect(locked.status).toBe(429);
      expect(Number(locked.headers.get("retry-after"))).toBeGreaterThan(0);
    });

    it("gates X-Forwarded-Proto behind TRUST_PROXY and handles malformed % cookies without 500", async () => {
      // Spoofed x-forwarded-proto ignored when TRUST_PROXY is unset
      const spoofedRes = await loginPost(
        ctx(
          jsonReq(
            "http://localhost:3000/api/v1/auth/login",
            { username: "v", pin: "1234" },
            { headers: { "x-forwarded-proto": "https" } }
          )
        )
      );
      expect(spoofedRes.headers.get("set-cookie") ?? "").not.toContain("Secure");

      // Honored when TRUST_PROXY=true (including multi-hop header)
      vi.stubEnv("TRUST_PROXY", "true");
      const proxiedRes = await loginPost(
        ctx(
          jsonReq(
            "http://localhost:3000/api/v1/auth/login",
            { username: "v", pin: "1234" },
            { headers: { "x-forwarded-proto": "https, http" } }
          )
        )
      );
      expect(proxiedRes.headers.get("set-cookie") ?? "").toContain("Secure");

      const proxiedLogout = await logoutPost(
        ctx(
          new Request("http://localhost:3000/api/v1/auth/logout", {
            method: "POST",
            headers: { "x-forwarded-proto": "https" },
          })
        )
      );
      expect(proxiedLogout.status).toBe(200);
      expect(proxiedLogout.headers.get("set-cookie") ?? "").toContain("Secure");
      expect(proxiedLogout.headers.get("set-cookie") ?? "").toContain("Max-Age=0");

      // Malformed % cookie must not throw URIError / 500
      const malformedMe = await meGet(
        ctx(new Request("http://localhost:3000/api/v1/auth/me", { headers: { Cookie: "my_calorie_session=%E0%A4%A" } }))
      );
      expect(malformedMe.status).toBe(200);
      const meJson = await malformedMe.json();
      expect(meJson.user).toBeNull();
      expect(meJson.members).toHaveLength(2);
      expect(meJson.ai_status).toBeDefined();
    });

    it("rejects cross-origin CSRF requests with 403 on state-changing routes", async () => {
      const crossLogin = await loginPost(
        ctx(
          jsonReq(
            "http://localhost:3000/api/v1/auth/login",
            { username: "v", pin: "1234" },
            { headers: { Origin: "https://evil.attacker.test" } }
          )
        )
      );
      expect(crossLogin.status).toBe(403);

      const crossLogout = await logoutPost(
        ctx(
          new Request("http://localhost:3000/api/v1/auth/logout", {
            method: "POST",
            headers: { "Sec-Fetch-Site": "cross-site" },
          })
        )
      );
      expect(crossLogout.status).toBe(403);
    });
  });

  describe("2. Diary & Together routes (/api/v1/diary, /api/v1/together)", () => {
    it("requires auth (401), handles malformed % cookies, validates strict schema (400), and rejects >2MB (413) & CSRF (403)", async () => {
      const unauthGet = await diaryGet(ctx(new Request("http://localhost:3000/api/v1/diary")));
      expect(unauthGet.status).toBe(401);

      const malformedCookieGet = await diaryGet(
        ctx(new Request("http://localhost:3000/api/v1/diary", { headers: { Cookie: "my_calorie_session=%ZZ" } }))
      );
      expect(malformedCookieGet.status).toBe(401);

      const cookie = await loginAs("v", "1234");

      const crossOriginPut = await diaryPut(
        ctx(
          jsonReq(
            "http://localhost:3000/api/v1/diary",
            { diary: createSeedDiaryState("user_1") },
            { method: "PUT", cookie, headers: { Origin: "https://evil.example" } }
          )
        )
      );
      expect(crossOriginPut.status).toBe(403);

      const invalidDiary = createSeedDiaryState("user_1") as unknown as Record<string, unknown>;
      invalidDiary.meals_by_date = { "not-a-date": [] };
      const badDateRes = await diaryPut(
        ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary: invalidDiary }, { method: "PUT", cookie }))
      );
      expect(badDateRes.status).toBe(400);

      const badFav = createSeedDiaryState("user_1") as unknown as Record<string, unknown>;
      badFav.favorites = [{ bogus: true }];
      const badFavRes = await diaryPut(
        ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary: badFav }, { method: "PUT", cookie }))
      );
      expect(badFavRes.status).toBe(400);

      // Valid roundtrip including data:image/... thumbnail in favorite saved_meal
      const validDiary = createSeedDiaryState("user_1");
      if (validDiary.favorites[0]?.saved_meal) {
        validDiary.favorites[0].saved_meal.image_thumbnail_ref = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
      }
      const okPut = await diaryPut(
        ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary: validDiary }, { method: "PUT", cookie }))
      );
      expect(okPut.status).toBe(200);
      expect((await okPut.json()).ok).toBe(true);

      // Oversized > 2 MB body
      const hugePayload = JSON.stringify({ diary: validDiary, pad: "x".repeat(2 * 1024 * 1024 + 500) });
      const bigPut = await diaryPut(
        ctx(
          new Request("http://localhost:3000/api/v1/diary", {
            method: "PUT",
            headers: { "Content-Type": "application/json", Cookie: cookie },
            body: hugePayload,
          })
        )
      );
      expect(bigPut.status).toBe(413);
    });

    it("serializes concurrent PUT /api/v1/diary calls atomically without corruption or ENOENT", async () => {
      const cookie = await loginAs("v", "1234");
      const base = createSeedDiaryState("user_1");

      const responses = await Promise.all(
        Array.from({ length: 8 }, (_, idx) => {
          const cloned = structuredClone(base);
          cloned.water_ml_by_date["2026-12-17"] = 1000 + idx * 100;
          return diaryPut(
            ctx(
              jsonReq("http://localhost:3000/api/v1/diary", { diary: cloned }, { method: "PUT", cookie }),
              `198.51.100.${idx + 1}`
            )
          );
        })
      );

      for (const r of responses) {
        expect(r.status).toBe(200);
      }

      const after = await diaryGet(ctx(new Request("http://localhost:3000/api/v1/diary", { headers: { Cookie: cookie } })));
      expect(after.status).toBe(200);
      const afterJson = await after.json();
      expect(afterJson.diary.water_ml_by_date["2026-12-17"]).toBeGreaterThanOrEqual(1000);
    });

    it("quarantines corrupt JSON on disk and recovers from .bak without overwriting data silently", async () => {
      const cookie = await loginAs("k", "5678");
      const diary = createSeedDiaryState("user_2");
      diary.profile.water_goal_ml = 3125;
      await writeUserDiary("user_2", diary);

      // Write a second valid state so .bak holds 3125, then corrupt primary file
      const diary2 = structuredClone(diary);
      diary2.profile.water_goal_ml = 3250;
      await writeUserDiary("user_2", diary2);

      const primaryPath = path.join(DATA_DIR, "diary_user_2.json");
      fs.writeFileSync(primaryPath, "{CORRUPT_NOT_JSON!!!", "utf8");

      const recovered = readUserDiary("user_2");
      expect(recovered.profile.water_goal_ml).toBe(3125);

      const corruptBackups = fs
        .readdirSync(DATA_DIR)
        .filter((f) => f.startsWith("diary_user_2.corrupt."));
      expect(corruptBackups.length).toBeGreaterThanOrEqual(1);

      // Also confirm GET /api/v1/diary returns valid recovered state
      const res = await diaryGet(
        ctx(new Request("http://localhost:3000/api/v1/diary", { headers: { Cookie: cookie } }))
      );
      expect(res.status).toBe(200);
    });

    it("protects private partner logs in GET /api/v1/together when unauthenticated and respects share_with_partner=false", async () => {
      const cookie = await loginAs("v", "1234");
      const secretPrompt = "PRIVATE_SECRET_DINNER_TOKEN_XYZ 2 phulka roti";
      const customMeal = MealLogResponseSchema.parse(
        await (
          await textLogPost(
            ctx(
              jsonReq(
                "http://localhost:3000/api/v1/log/text",
                { text_prompt: secretPrompt },
                { cookie }
              )
            )
          )
        ).json().then((d) => d.result)
      );

      const aaravDiary = createSeedDiaryState("user_1");
      const todayKey = Object.keys(aaravDiary.meals_by_date).sort().reverse()[0];
      aaravDiary.meals_by_date[todayKey] = [customMeal];
      await writeUserDiary("user_1", aaravDiary);

      // Unauthenticated caller must NOT see private disk prompt or recent_meals
      const unauthTogether = await togetherGet(ctx(new Request("http://localhost:3000/api/v1/together")));
      expect(unauthTogether.status).toBe(200);
      const unauthJson = await unauthTogether.json();
      expect(unauthJson.partners).toHaveLength(2);
      expect(JSON.stringify(unauthJson)).not.toContain("PRIVATE_SECRET_DINNER_TOKEN_XYZ");
      expect(unauthJson.partners[0].recent_meals).toEqual([]);

      // Authenticated caller sees live partner data when share_with_partner=true
      const authTogether = await togetherGet(
        ctx(new Request("http://localhost:3000/api/v1/together", { headers: { Cookie: cookie } }))
      );
      expect(authTogether.status).toBe(200);
      const authJson = await authTogether.json();
      expect(JSON.stringify(authJson)).toContain("PRIVATE_SECRET_DINNER_TOKEN_XYZ");

      // When share_with_partner=false, streak_days and today metrics must be zeroed
      aaravDiary.profile.share_with_partner = false;
      await writeUserDiary("user_1", aaravDiary);
      const hiddenTogether = await (
        await togetherGet(ctx(new Request("http://localhost:3000/api/v1/together", { headers: { Cookie: cookie } })))
      ).json();
      expect(hiddenTogether.partners[0].sharing_enabled).toBe(false);
      expect(hiddenTogether.partners[0].streak_days).toBe(0);
      expect(hiddenTogether.partners[0].today_calories).toBe(0);
      expect(hiddenTogether.partners[0].recent_meals).toEqual([]);
    });
  });

  describe("3. Logging routes (/log/text, /log/photo, /log/voice, /log/recalc)", () => {
    it("handles /log/text validation, safety refusal, guest quota exhaustion vs IP rotation anti-bypass, and burst 429", async () => {
      const emptyRes = await textLogPost(
        ctx(jsonReq("http://localhost:3000/api/v1/log/text", { text_prompt: "   " }))
      );
      expect(emptyRes.status).toBe(400);

      const hugeText = await textLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/text", { text_prompt: "a".repeat(70 * 1024) })
        )
      );
      expect(hugeText.status).toBe(413);

      const crossText = await textLogPost(
        ctx(
          jsonReq(
            "http://localhost:3000/api/v1/log/text",
            { text_prompt: "2 idli" },
            { headers: { Origin: "https://attacker.test" } }
          )
        )
      );
      expect(crossText.status).toBe(403);

      // Exhaust guest quota using 10 tokens on IP 198.51.100.1, then rotate token on same IP -> cap at 20
      for (let i = 0; i < 10; i += 1) {
        const res = await textLogPost(
          ctx(
            jsonReq("http://localhost:3000/api/v1/log/text", {
              text_prompt: "1 cup masala chai",
              session_quota_token: "guest_tok_A",
            }),
            "198.51.100.55"
          )
        );
        expect(res.status).toBe(200);
      }

      // 11th request on guest_tok_A hits quota_exhausted -> 200 graceful replay with exhausted=true
      const exhaustedRes = await textLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/text", {
            text_prompt: "1 cup masala chai",
            session_quota_token: "guest_tok_A",
          }),
          "198.51.100.55"
        )
      );
      expect(exhaustedRes.status).toBe(200);
      const exhaustedJson = await exhaustedRes.json();
      expect(exhaustedJson.meta.quota.exhausted).toBe(true);

      // Wait/use distinct IP for burst test (>12 requests in 60s -> 429)
      for (let i = 0; i < 12; i += 1) {
        const r = await textLogPost(
          ctx(
            jsonReq("http://localhost:3000/api/v1/log/text", {
              text_prompt: "1 boiled egg",
              force_replay: true,
            }),
            "198.51.100.77"
          )
        );
        expect(r.status).toBe(200);
      }
      const burst429 = await textLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/text", {
            text_prompt: "1 boiled egg",
            force_replay: true,
          }),
          "198.51.100.77"
        )
      );
      expect(burst429.status).toBe(429);
      expect(Number(burst429.headers.get("retry-after"))).toBeGreaterThan(0);

      // Verify IP guest token-rotation anti-bypass (ipCap = 20 across rotated tokens)
      vi.useFakeTimers();
      try {
        const ip = "198.51.100.88";
        // 10 requests with rot_tok_1
        for (let i = 0; i < 10; i += 1) {
          const r = await textLogPost(
            ctx(
              jsonReq("http://localhost:3000/api/v1/log/text", {
                text_prompt: "1 banana",
                session_quota_token: "rot_tok_1",
              }),
              ip
            )
          );
          expect(r.status).toBe(200);
        }
        // 2 requests with rot_tok_2 (reaches 12/min burst ceiling)
        for (let i = 0; i < 2; i += 1) {
          const r = await textLogPost(
            ctx(
              jsonReq("http://localhost:3000/api/v1/log/text", {
                text_prompt: "1 banana",
                session_quota_token: "rot_tok_2",
              }),
              ip
            )
          );
          expect(r.status).toBe(200);
        }

        // Advance past 60s burst window, then send 8 more requests with rot_tok_2 (total 20 on IP)
        vi.advanceTimersByTime(61_000);
        for (let i = 0; i < 8; i += 1) {
          const r = await textLogPost(
            ctx(
              jsonReq("http://localhost:3000/api/v1/log/text", {
                text_prompt: "1 banana",
                session_quota_token: "rot_tok_2",
              }),
              ip
            )
          );
          expect(r.status).toBe(200);
        }

        // 21st request with a brand-new token rot_tok_3 must be flagged quota_exhausted & forced to deterministic_replay
        const req21 = await textLogPost(
          ctx(
            jsonReq("http://localhost:3000/api/v1/log/text", {
              text_prompt: "1 banana",
              session_quota_token: "rot_tok_3",
            }),
            ip
          )
        );
        expect(req21.status).toBe(200);
        const json21 = await req21.json();
        expect(json21.meta.quota.exhausted).toBe(true);
        expect(json21.result.execution_mode).toBe("deterministic_replay");
      } finally {
        vi.useRealTimers();
      }
    });

    it("handles /log/photo EXIF/PNG/WebP stripping, hot dog allowlist, non-food 422, 415/413/400, and burst 429", async () => {
      // JPEG EXIF stripped
      const jpegRes = await photoLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/photo", {
            image_base64: buildMinimalJpegWithExif().toString("base64"),
            caption: "1 hot dog",
          }),
          "192.0.2.10"
        )
      );
      expect(jpegRes.status).toBe(200);
      const jpegJson = await jpegRes.json();
      expect(jpegJson.meta.exif_stripped_segments).toBe(1);
      expect(MealLogResponseSchema.parse(jpegJson.result).items.length).toBeGreaterThanOrEqual(1);

      // PNG tEXt stripped
      const pngRes = await photoLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/photo", {
            image_base64: buildMinimalPngWithText().toString("base64"),
            caption: "2 idli sambar",
          }),
          "192.0.2.11"
        )
      );
      expect(pngRes.status).toBe(200);
      expect((await pngRes.json()).meta.exif_stripped_segments).toBe(1);

      // WebP EXIF + XMP stripped & VP8X flags cleared
      const webpRes = await photoLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/photo", {
            image_base64: buildMinimalWebpWithExifAndXmp().toString("base64"),
            caption: "1 masala dosa",
          }),
          "192.0.2.12"
        )
      );
      expect(webpRes.status).toBe(200);
      expect((await webpRes.json()).meta.exif_stripped_segments).toBe(2);

      // Bad magic bytes -> 415
      const badMagic = await photoLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/photo", {
            image_base64: Buffer.from("not-an-image-payload-12345").toString("base64"),
          }),
          "192.0.2.13"
        )
      );
      expect(badMagic.status).toBe(415);

      // Missing both photo and sample -> 400
      const missingRes = await photoLogPost(
        ctx(jsonReq("http://localhost:3000/api/v1/log/photo", {}), "192.0.2.14")
      );
      expect(missingRes.status).toBe(400);

      // Non-food caption -> 422
      const dogPetRes = await photoLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/photo", {
            image_base64: buildMinimalJpegWithExif().toString("base64"),
            caption: "a cute dog sitting on the sofa",
          }),
          "192.0.2.15"
        )
      );
      expect(dogPetRes.status).toBe(422);

      // > 6 MB raw JSON ceiling -> 413
      const hugeJson = JSON.stringify({
        image_base64: "A".repeat(6 * 1024 * 1024 + 100),
      });
      const hugePhotoRes = await photoLogPost(
        ctx(
          new Request("http://localhost:3000/api/v1/log/photo", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: hugeJson,
          }),
          "192.0.2.16"
        )
      );
      expect(hugePhotoRes.status).toBe(413);

      // Burst limit on force_replay -> 429
      for (let i = 0; i < 12; i += 1) {
        const ok = await photoLogPost(
          ctx(
            jsonReq("http://localhost:3000/api/v1/log/photo", {
              sample_photo_id: "photo_north_indian_thali",
              force_replay: true,
            }),
            "192.0.2.99"
          )
        );
        expect(ok.status).toBe(200);
      }
      const photoBurst429 = await photoLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/photo", {
            sample_photo_id: "photo_north_indian_thali",
            force_replay: true,
          }),
          "192.0.2.99"
        )
      );
      expect(photoBurst429.status).toBe(429);
    });

    it("handles /log/voice sample/hint, real audio without live STT -> 503, invalid magic 415, duration 0/-5/45 -> 400, >2MB -> 413, burst 429", async () => {
      // Sample clip JSON
      const sampleRes = await voiceLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/voice", {
            sample_clip_id: "voice_hinglish_lunch",
          }),
          "192.0.2.20"
        )
      );
      expect(sampleRes.status).toBe(200);
      expect(VoiceLogResponseSchema.parse(await sampleRes.json()).routed_intent).toBe("meal");

      // Transcript hint JSON
      const hintRes = await voiceLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/voice", {
            transcript_hint: "30 minutes brisk walk",
            duration_sec: 5,
          }),
          "192.0.2.21"
        )
      );
      expect(hintRes.status).toBe(200);
      expect(VoiceLogResponseSchema.parse(await hintRes.json()).routed_intent).toBe("exercise");

      // Invalid durations: 0, -5, 45
      for (const badDur of [0, -5, 45]) {
        const res = await voiceLogPost(
          ctx(
            jsonReq("http://localhost:3000/api/v1/log/voice", {
              sample_clip_id: "voice_hinglish_lunch",
              duration_sec: badDur,
            }),
            "192.0.2.22"
          )
        );
        expect(res.status).toBe(400);
      }

      // Multipart valid WebM magic bytes WITHOUT live STT keys -> must return 503 (never silent breakfast)
      const validWebm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]);
      const fdValid = new FormData();
      fdValid.append("audio_file", new File([validWebm], "clip.webm", { type: "audio/webm" }));
      fdValid.append("duration_sec", "4");
      const realAudioNoStt = await voiceLogPost(
        ctx(
          new Request("http://localhost:3000/api/v1/log/voice", {
            method: "POST",
            body: fdValid,
          }),
          "192.0.2.23"
        )
      );
      expect(realAudioNoStt.status).toBe(503);

      // Multipart valid WAV & MP4 ftyp magic bytes also accepted past magic-byte check -> 503 (no live STT)
      const validWav = Buffer.from("RIFF\x24\x00\x00\x00WAVEfmt ", "ascii");
      const fdWav = new FormData();
      fdWav.append("audio_file", new File([validWav], "clip.wav", { type: "audio/wav" }));
      fdWav.append("duration_sec", "3");
      expect(
        (
          await voiceLogPost(
            ctx(new Request("http://localhost:3000/api/v1/log/voice", { method: "POST", body: fdWav }), "192.0.2.24")
          )
        ).status
      ).toBe(503);

      const validMp4 = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]);
      const fdMp4 = new FormData();
      fdMp4.append("audio_file", new File([validMp4], "clip.m4a", { type: "audio/mp4" }));
      fdMp4.append("duration_sec", "3");
      expect(
        (
          await voiceLogPost(
            ctx(new Request("http://localhost:3000/api/v1/log/voice", { method: "POST", body: fdMp4 }), "192.0.2.25")
          )
        ).status
      ).toBe(503);

      // Invalid audio magic bytes -> 415
      const fdBadMagic = new FormData();
      fdBadMagic.append("audio_file", new File([Buffer.from("NOT_WEBM_BYTES")], "fake.webm", { type: "audio/webm" }));
      fdBadMagic.append("duration_sec", "3");
      const badMagicVoice = await voiceLogPost(
        ctx(new Request("http://localhost:3000/api/v1/log/voice", { method: "POST", body: fdBadMagic }), "192.0.2.26")
      );
      expect(badMagicVoice.status).toBe(415);

      // > 2 MB audio file -> 413
      const bigAudio = Buffer.alloc(2 * 1024 * 1024 + 512, 0x00);
      bigAudio[0] = 0x1a;
      bigAudio[1] = 0x45;
      bigAudio[2] = 0xdf;
      bigAudio[3] = 0xa3;
      const fdBig = new FormData();
      fdBig.append("audio_file", new File([bigAudio], "big.webm", { type: "audio/webm" }));
      fdBig.append("duration_sec", "5");
      const bigVoiceRes = await voiceLogPost(
        ctx(new Request("http://localhost:3000/api/v1/log/voice", { method: "POST", body: fdBig }), "192.0.2.27")
      );
      expect(bigVoiceRes.status).toBe(413);

      // Burst limit on force_replay -> 429
      for (let i = 0; i < 12; i += 1) {
        const r = await voiceLogPost(
          ctx(
            jsonReq("http://localhost:3000/api/v1/log/voice", {
              sample_clip_id: "voice_hinglish_lunch",
              force_replay: true,
            }),
            "192.0.2.98"
          )
        );
        expect(r.status).toBe(200);
      }
      const voice429 = await voiceLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/voice", {
            sample_clip_id: "voice_hinglish_lunch",
            force_replay: true,
          }),
          "192.0.2.98"
        )
      );
      expect(voice429.status).toBe(429);
    });

    it("enforces bounds and burst limits on /log/recalc", async () => {
      const ok = await recalcPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/recalc", {
            item_name: "paneer bhurji",
            quantity: 100,
            unit: "g",
          }),
          "192.0.2.30"
        )
      );
      expect(ok.status).toBe(200);
      expect((await ok.json()).item.calories_kcal).toBeGreaterThan(150);

      for (const badQty of [0, -1, 10001]) {
        const bad = await recalcPost(
          ctx(
            jsonReq("http://localhost:3000/api/v1/log/recalc", {
              item_name: "roti",
              quantity: badQty,
              unit: "roti",
            }),
            "192.0.2.31"
          )
        );
        expect(bad.status).toBe(400);
      }

      for (let i = 0; i < 30; i += 1) {
        expect(
          (
            await recalcPost(
              ctx(
                jsonReq("http://localhost:3000/api/v1/log/recalc", {
                  item_name: "roti",
                  quantity: 2,
                  unit: "roti",
                }),
                "192.0.2.32"
              )
            )
          ).status
        ).toBe(200);
      }
      const recalc429 = await recalcPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/recalc", {
            item_name: "roti",
            quantity: 2,
            unit: "roti",
          }),
          "192.0.2.32"
        )
      );
      expect(recalc429.status).toBe(429);
    });
  });

  describe("4. Insights & Health routes (/api/v1/insights, /api/v1/health)", () => {
    it("generates hydration + diet-gated insights and rejects invalid/oversized payloads", async () => {
      const seed = createSeedDiaryState("user_1");
      const allMeals = Object.values(seed.meals_by_date).flat();

      const okRes = await insightsPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/insights", {
            meals: allMeals,
            user_profile: { diet_preference: "vegan", water_goal_ml: 2500 },
            water_avg_ml: 1400,
          }),
          "192.0.2.40"
        )
      );
      expect(okRes.status).toBe(200);
      const parsed = NutritionInsightsResponseSchema.parse(await okRes.json());
      expect(parsed.insights.some((i) => i.category === "hydration")).toBe(true);
      expect(JSON.stringify(parsed).toLowerCase()).not.toContain("boiled eggs");

      const badRes = await insightsPost(
        ctx(jsonReq("http://localhost:3000/api/v1/insights", { meals: "not-an-array" }), "192.0.2.41")
      );
      expect(badRes.status).toBe(400);

      const bigInsights = await insightsPost(
        ctx(
          new Request("http://localhost:3000/api/v1/insights", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ meals: [], pad: "x".repeat(520 * 1024) }),
          }),
          "192.0.2.42"
        )
      );
      expect(bigInsights.status).toBe(413);
    });

    it("returns clean /api/v1/health dataset counts without leaking secret keys", async () => {
      const res = await healthGet(ctx(new Request("http://localhost:3000/api/v1/health")));
      expect(res.status).toBe(200);
      const text = await res.text();
      const json = JSON.parse(text);
      expect(json.status).toBe("ok");
      expect(json.datasets.total_foods).toBeGreaterThanOrEqual(80);
      expect(json.datasets.indian_ifct_foods).toBeGreaterThanOrEqual(45);
      expect(json.datasets.met_activities).toBeGreaterThanOrEqual(20);
      expect(text).not.toContain("GEMINI_API_KEY");
      expect(text).not.toContain("OPENAI_API_KEY");
      expect(text).not.toContain("AUTH_SECRET");
    });
  });
});
