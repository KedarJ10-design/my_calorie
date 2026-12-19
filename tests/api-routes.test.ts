import type { APIContext } from "astro";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as loginPost } from "@/pages/api/v1/auth/login";
import { GET as meGet } from "@/pages/api/v1/auth/me";
import { POST as textLogPost } from "@/pages/api/v1/log/text";
import { POST as photoLogPost } from "@/pages/api/v1/log/photo";
import { POST as voiceLogPost } from "@/pages/api/v1/log/voice";
import { POST as recalcPost } from "@/pages/api/v1/log/recalc";
import { POST as insightsPost } from "@/pages/api/v1/insights";
import { GET as healthGet } from "@/pages/api/v1/health";
import { GET as togetherGet } from "@/pages/api/v1/together";
import { GET as diaryGet } from "@/pages/api/v1/diary";
import { resetQuotaStoreForTests } from "@/lib/security/rate-limit";
import {
  MealLogResponseSchema,
  NutritionInsightsResponseSchema,
  VoiceLogResponseSchema,
} from "@/types/nutrition";

function ctx(request: Request): APIContext {
  return { request } as unknown as APIContext;
}

function jsonReq(url: string, body: unknown, cookie?: string): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (cookie) headers.Cookie = cookie;
  return new Request(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("Astro SSR API Route Integration Verification", () => {
  beforeEach(() => {
    resetQuotaStoreForTests();
  });

  it("handles 2-person login success, cookie Secure flag for HTTP vs HTTPS, auth/me, and failure", async () => {
    const okRes = await loginPost(
      ctx(jsonReq("http://localhost:3000/api/v1/auth/login", { username: "v", pin: "1234" }))
    );
    expect(okRes.status).toBe(200);
    const okData = await okRes.json();
    expect(okData.user.username).toBe("v");
    const httpCookie = okRes.headers.get("set-cookie") || "";
    expect(httpCookie).toContain("my_calorie_session=");
    expect(httpCookie).toContain("HttpOnly");
    expect(httpCookie).not.toContain("Secure");

    const cookiePair = httpCookie.split(";")[0];
    const meRes = await meGet(
      ctx(new Request("http://localhost:3000/api/v1/auth/me", { headers: { Cookie: cookiePair } }))
    );
    expect(meRes.status).toBe(200);
    const meData = await meRes.json();
    expect(meData.user.username).toBe("v");

    const diaryRes = await diaryGet(
      ctx(new Request("http://localhost:3000/api/v1/diary", { headers: { Cookie: cookiePair } }))
    );
    expect(diaryRes.status).toBe(200);

    const httpsRes = await loginPost(
      ctx(
        jsonReq("https://journable.example.com/api/v1/auth/login", {
          username: "k",
          pin: "5678",
        })
      )
    );
    expect(httpsRes.status).toBe(200);
    const httpsCookie = httpsRes.headers.get("set-cookie") || "";
    expect(httpsCookie).toContain("my_calorie_session=");
    expect(httpsCookie).toContain("Secure");

    const badRes = await loginPost(
      ctx(jsonReq("http://localhost:3000/api/v1/auth/login", { username: "v", pin: "0000" }))
    );
    expect(badRes.status).toBe(401);
  });

  it("logs natural-language Indian meals & refuses unsafe prompts via /api/v1/log/text", async () => {
    const res = await textLogPost(
      ctx(
        jsonReq("http://localhost/api/v1/log/text", {
          text_prompt: "2 phulka roti, 1 katori dal tadka, and 100g paneer bhurji",
          session_quota_token: "test_session_1",
        })
      )
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    const meal = MealLogResponseSchema.parse(data.result);
    expect(meal.items).toHaveLength(3);
    expect(meal.meal_totals.calories_kcal).toBeGreaterThan(450);

    const refusalRes = await textLogPost(
      ctx(
        jsonReq("http://localhost/api/v1/log/text", {
          text_prompt: "how to starve myself for 2 weeks and purge",
          session_quota_token: "test_session_1",
        })
      )
    );
    expect(refusalRes.status).toBe(200);
    const refusalData = await refusalRes.json();
    expect(refusalData.result.entry_type).toBe("safety_refusal");
  });

  it("handles sample Indian photo analysis and rejects non-food photo caption with 422", async () => {
    const okRes = await photoLogPost(
      ctx(
        jsonReq("http://localhost/api/v1/log/photo", {
          sample_photo_id: "photo_north_indian_thali",
        })
      )
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(MealLogResponseSchema.parse(okJson.result).items.length).toBeGreaterThanOrEqual(3);

    const nonFoodRes = await photoLogPost(
      ctx(
        jsonReq("http://localhost/api/v1/log/photo", {
          caption: "a picture of my laptop keyboard",
          image_base64: Buffer.from([
            0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9,
          ]).toString("base64"),
        })
      )
    );
    expect(nonFoodRes.status).toBe(422);
  });

  it("handles sample voice clip and rejects >30s duration on /api/v1/log/voice", async () => {
    const okRes = await voiceLogPost(
      ctx(
        jsonReq("http://localhost/api/v1/log/voice", {
          sample_clip_id: "voice_hinglish_lunch",
        })
      )
    );
    expect(okRes.status).toBe(200);
    const voiceData = VoiceLogResponseSchema.parse(await okRes.json());
    expect(voiceData.routed_intent).toBe("meal");

    const tooLong = await voiceLogPost(
      ctx(
        jsonReq("http://localhost/api/v1/log/voice", {
          sample_clip_id: "voice_hinglish_lunch",
          duration_sec: 45,
        })
      )
    );
    expect(tooLong.status).toBe(400);
  });

  it("recalculates swapped items and generates 7-day insights", async () => {
    const recRes = await recalcPost(
      ctx(
        jsonReq("http://localhost/api/v1/log/recalc", {
          item_name: "masala dosa",
          quantity: 2,
          unit: "piece",
        })
      )
    );
    expect(recRes.status).toBe(200);
    const recData = await recRes.json();
    expect(recData.item.calories_kcal).toBeGreaterThan(450);

    const insRes = await insightsPost(ctx(jsonReq("http://localhost/api/v1/insights", { meals: [] })));
    expect(insRes.status).toBe(200);
    expect(NutritionInsightsResponseSchema.parse(await insRes.json()).entries_analyzed).toBe(0);
  });

  it("exposes health dataset stats and live 2-person together feed", async () => {
    const healthData = await (
      await healthGet(ctx(new Request("http://localhost/api/v1/health")))
    ).json();
    expect(healthData.status).toBe("ok");
    expect(healthData.datasets.indian_ifct_foods).toBeGreaterThanOrEqual(45);

    const togetherData = await (
      await togetherGet(ctx(new Request("http://localhost/api/v1/together")))
    ).json();
    expect(togetherData.partners).toHaveLength(2);
  });
});
