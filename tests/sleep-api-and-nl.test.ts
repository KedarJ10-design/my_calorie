import type { APIContext } from "astro";
import fs from "fs";
import path from "path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { orchestrateTextLog } from "@/lib/ai/gateway";
import { generateGroundedNutritionInsights } from "@/lib/ai/insights";
import { parseExtractedAiIntent } from "@/lib/ai/schema";
import {
  detectCorrectionIntent,
  detectSleepIntent,
  parseNaturalLanguageDeterministic,
} from "@/lib/nutrition/nl-parser";
import { resetQuotaStoreForTests } from "@/lib/security/rate-limit";
import { createSeedDiaryState, readUserDiary } from "@/lib/storage";
import { POST as loginPost } from "@/pages/api/v1/auth/login";
import { GET as diaryGet, PUT as diaryPut } from "@/pages/api/v1/diary";
import { POST as insightsPost } from "@/pages/api/v1/insights";
import { POST as textLogPost } from "@/pages/api/v1/log/text";
import { POST as voiceLogPost } from "@/pages/api/v1/log/voice";
import {
  MealLogResponseSchema,
  NutritionInsightsResponseSchema,
  SleepEntrySchema,
  SleepLogResponseSchema,
  UserProfileSchema,
  VoiceLogResponseSchema,
  type ExerciseLogResponse,
} from "@/types/nutrition";

const DATA_DIR = path.join(process.cwd(), ".journable-data");
const profile = UserProfileSchema.parse({});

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

async function loginAs(username: "v" | "k", pin: string): Promise<string> {
  const res = await loginPost(
    ctx(jsonReq("http://localhost:3000/api/v1/auth/login", { username, pin }), "127.0.0.10")
  );
  expect(res.status).toBe(200);
  const setCookie = res.headers.get("set-cookie") ?? "";
  return setCookie.split(";")[0];
}

describe("M2: Sleep Diary API, NL/Voice Sleep Intent, Gateway & Insights", () => {
  const originalFetch = globalThis.fetch;
  const M2_USER1 = "m2_sleep_user_1";
  const M2_USER2 = "m2_sleep_user_2";

  const cleanupM2DiaryFiles = () => {
    if (!fs.existsSync(DATA_DIR)) return;
    for (const name of fs.readdirSync(DATA_DIR)) {
      if (name.startsWith(`diary_${M2_USER1}`) || name.startsWith(`diary_${M2_USER2}`)) {
        fs.rmSync(path.join(DATA_DIR, name), { force: true });
      }
    }
  };

  beforeAll(() => {
    cleanupM2DiaryFiles();
  });

  beforeEach(() => {
    resetQuotaStoreForTests();
    vi.stubEnv("USER1_ID", M2_USER1);
    vi.stubEnv("USER2_ID", M2_USER2);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  afterAll(() => {
    cleanupM2DiaryFiles();
  });

  describe("1. Diary API sleep_by_date persistence, validation, and legacy compatibility", () => {
    it("persists and reloads sleep_by_date across PUT and GET /api/v1/diary", async () => {
      const cookie = await loginAs("v", "1234");
      const diary = createSeedDiaryState(M2_USER1);
      const targetDate = "2026-12-17";
      diary.sleep_by_date = {
        ...(diary.sleep_by_date ?? {}),
        [targetDate]: SleepEntrySchema.parse({
          entry_id: "slp_persist_1",
          date: targetDate,
          duration_hours: 7.75,
          bedtime_hhmm: "23:15",
          wake_time_hhmm: "07:00",
          quality: 4,
          note: "Restful sleep after early dinner",
          source: "bed_wake",
          logged_at: "2026-12-18T07:05:00.000Z",
          last_edited_at: null,
        }),
      };

      const putRes = await diaryPut(
        ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary }, { method: "PUT", cookie }))
      );
      expect(putRes.status).toBe(200);

      const getRes = await diaryGet(
        ctx(new Request("http://localhost:3000/api/v1/diary", { headers: { Cookie: cookie } }))
      );
      expect(getRes.status).toBe(200);
      const loaded = await getRes.json();
      expect(loaded.diary.sleep_by_date[targetDate]).toMatchObject({
        entry_id: "slp_persist_1",
        date: targetDate,
        duration_hours: 7.75,
        bedtime_hhmm: "23:15",
        wake_time_hhmm: "07:00",
        quality: 4,
        source: "bed_wake",
      });
    });

    it("rejects out-of-range sleep durations and invalid date keys with HTTP 400", async () => {
      const cookie = await loginAs("v", "1234");

      for (const badDuration of [0, -1, 20]) {
        const diary = createSeedDiaryState(M2_USER1) as unknown as Record<string, unknown>;
        diary.sleep_by_date = {
          "2026-12-17": {
            entry_id: "slp_bad",
            date: "2026-12-17",
            duration_hours: badDuration,
            source: "manual",
            logged_at: "2026-12-18T07:00:00.000Z",
          },
        };
        const res = await diaryPut(
          ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary }, { method: "PUT", cookie }))
        );
        expect(res.status, `Expected 400 for duration_hours=${badDuration}`).toBe(400);
      }

      for (const badDate of ["not-a-date", "2026-02-30"]) {
        const diary = createSeedDiaryState(M2_USER1) as unknown as Record<string, unknown>;
        diary.sleep_by_date = {
          [badDate]: {
            entry_id: "slp_bad_date",
            date: badDate,
            duration_hours: 7.5,
            source: "manual",
            logged_at: "2026-12-18T07:00:00.000Z",
          },
        };
        const res = await diaryPut(
          ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary }, { method: "PUT", cookie }))
        );
        expect(res.status, `Expected 400 for date=${badDate}`).toBe(400);
      }
    });

    it("reads legacy disk JSON and PUT payloads missing sleep_by_date without corruption", async () => {
      const cookie = await loginAs("k", "5678");
      const base = createSeedDiaryState(M2_USER2) as unknown as Record<string, unknown>;
      delete base.sleep_by_date;
      const legacyProfile = { ...(base.profile as Record<string, unknown>) };
      delete legacyProfile.target_wake_time;
      base.profile = legacyProfile;

      // Legacy PUT payload succeeds with 200
      const putRes = await diaryPut(
        ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary: base }, { method: "PUT", cookie }))
      );
      expect(putRes.status).toBe(200);

      // Write legacy JSON directly on disk (without sleep_by_date or target_wake_time) and verify no .corrupt. quarantine
      const user2File = path.join(DATA_DIR, `diary_${M2_USER2}.json`);
      fs.writeFileSync(user2File, JSON.stringify(base, null, 2), "utf8");
      const beforeCorrupt = fs.readdirSync(DATA_DIR).filter((f) => f.startsWith(`diary_${M2_USER2}.corrupt.`));

      const readBack = readUserDiary(M2_USER2);
      const afterCorrupt = fs.readdirSync(DATA_DIR).filter((f) => f.startsWith(`diary_${M2_USER2}.corrupt.`));
      expect(afterCorrupt.length).toBe(beforeCorrupt.length);
      expect(readBack.sleep_by_date).toEqual({});
      expect(readBack.profile.target_wake_time).toBe("07:00");

      const getRes = await diaryGet(
        ctx(new Request("http://localhost:3000/api/v1/diary", { headers: { Cookie: cookie } }))
      );
      expect(getRes.status).toBe(200);
    });
  });

  describe("2. Natural-language & voice sleep logging, ordering, and validation", () => {
    it("parses duration phrases and 12h/24h bedtime-to-wake spans accurately with selectedDate", async () => {
      const targetDate = "2026-12-16";

      const durationRes = await textLogPost(
        ctx(
          jsonReq(
            "http://localhost:3000/api/v1/log/text",
            {
              text_prompt: "slept 7.5 hours",
              selected_date: targetDate,
              session_quota_token: "sleep_tok_1",
            },
            {}
          ),
          "198.51.100.11"
        )
      );
      expect(durationRes.status).toBe(200);
      const durationJson = await durationRes.json();
      const parsedDuration = SleepLogResponseSchema.parse(durationJson.result);
      expect(parsedDuration.sleep_entry.duration_hours).toBe(7.5);
      expect(parsedDuration.sleep_entry.date).toBe(targetDate);
      expect(parsedDuration.metadata.date).toBe(targetDate);

      const spanRes = await textLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/text", {
            text_prompt: "slept from 11:30 pm to 7 am",
            selected_date: targetDate,
            session_quota_token: "sleep_tok_2",
          }),
          "198.51.100.12"
        )
      );
      expect(spanRes.status).toBe(200);
      const spanJson = await spanRes.json();
      const parsedSpan = SleepLogResponseSchema.parse(spanJson.result);
      expect(parsedSpan.sleep_entry.duration_hours).toBe(7.5);
      expect(parsedSpan.sleep_entry.bedtime_hhmm).toBe("23:30");
      expect(parsedSpan.sleep_entry.wake_time_hhmm).toBe("07:00");
      expect(parsedSpan.sleep_entry.date).toBe(targetDate);

      const nap = detectSleepIntent("nap 30 min", "deterministic_replay", targetDate);
      expect(nap?.sleep_entry.duration_hours).toBe(0.5);

      const napCompact = detectSleepIntent("nap 30m", "deterministic_replay", targetDate);
      expect(napCompact?.sleep_entry.duration_hours).toBe(0.5);

      const qualitySleep = detectSleepIntent("sleep 8h quality 4", "deterministic_replay", targetDate);
      expect(qualitySleep?.sleep_entry.duration_hours).toBe(8);
      expect(qualitySleep?.sleep_entry.quality).toBe(4);

      const combinedSleep = detectSleepIntent("7 hours 30 minutes of sleep", "deterministic_replay", targetDate);
      expect(combinedSleep?.sleep_entry.duration_hours).toBe(7.5);

      // Voice route routing for sleep transcript
      const voiceRes = await voiceLogPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/log/voice", {
            transcript_hint: "slept from 11:30 pm to 7 am",
            selected_date: targetDate,
            duration_sec: 3.5,
          }),
          "198.51.100.13"
        )
      );
      expect(voiceRes.status).toBe(200);
      const voiceJson = VoiceLogResponseSchema.parse(await voiceRes.json());
      expect(voiceJson.routed_intent).toBe("sleep");
      expect(voiceJson.log_result.entry_type).toBe("sleep");
      if (voiceJson.log_result.entry_type === "sleep") {
        expect(voiceJson.log_result.sleep_entry.duration_hours).toBe(7.5);
        expect(voiceJson.log_result.sleep_entry.date).toBe(targetDate);
      }
    });

    it("does NOT hijack an active meal correction context on 'actually slept 8 hours'", () => {
      const mealEntry = MealLogResponseSchema.parse(
        parseNaturalLanguageDeterministic({
          prompt: "2 phulka roti and 1 katori dal tadka",
          profile,
          executionMode: "deterministic_replay",
          selectedDate: "2026-12-17",
        })
      );

      expect(
        detectCorrectionIntent(
          "actually slept 8 hours",
          { target_entry_id: mealEntry.entry_id, current_entry: mealEntry },
          profile,
          "deterministic_replay"
        )
      ).toBeNull();

      const routed = parseNaturalLanguageDeterministic({
        prompt: "actually slept 8 hours",
        profile,
        executionMode: "deterministic_replay",
        selectedDate: "2026-12-17",
        correctionContext: { target_entry_id: mealEntry.entry_id, current_entry: mealEntry },
      });
      expect(routed.entry_type).toBe("sleep");
      if (routed.entry_type === "sleep") {
        expect(routed.sleep_entry.duration_hours).toBe(8);
        expect(routed.sleep_entry.date).toBe("2026-12-17");
      }
    });

    it("returns HTTP 400 for explicit out-of-range sleep prompts instead of falling through to food parsing", async () => {
      const invalidPrompts = [
        "slept 20 hours",
        "slept 0 hours",
        "slept -2 hours",
        "slept from 7 am to 7 am",
        "slept from 6 am to 12 am",
      ];

      for (let i = 0; i < invalidPrompts.length; i += 1) {
        const prompt = invalidPrompts[i];
        const textRes = await textLogPost(
          ctx(
            jsonReq("http://localhost:3000/api/v1/log/text", {
              text_prompt: prompt,
              session_quota_token: `bad_sleep_${i}`,
            }),
            `198.51.101.${10 + i}`
          )
        );
        expect(textRes.status, `Expected 400 on /log/text for "${prompt}"`).toBe(400);

        const voiceRes = await voiceLogPost(
          ctx(
            jsonReq("http://localhost:3000/api/v1/log/voice", {
              transcript_hint: prompt,
              duration_sec: 3,
              session_quota_token: `bad_sleep_v_${i}`,
            }),
            `198.51.102.${10 + i}`
          )
        );
        expect(voiceRes.status, `Expected 400 on /log/voice for "${prompt}"`).toBe(400);
      }
    });

    it("never intercepts food or exercise prompts and preserves semantic cache freshness for sleep", async () => {
      for (const nonSleep of [
        "1 bowl poha",
        "250 ml milk",
        "45 minutes tennis",
        "1 hr walk",
        "bedtime chamomile tea",
        "45 min walk before sleep",
        "30 min yoga before bedtime",
        "200 m warm milk before sleep",
        "30 min yoga at bedtime",
        "200 m warm milk at bedtime",
      ]) {
        expect(detectSleepIntent(nonSleep, "deterministic_replay"), nonSleep).toBeNull();
      }

      const food = parseNaturalLanguageDeterministic({
        prompt: "1 bowl poha",
        profile,
        executionMode: "deterministic_replay",
      });
      expect(food.entry_type).toBe("meal");

      const exercise = parseNaturalLanguageDeterministic({
        prompt: "45 minutes tennis",
        profile,
        executionMode: "deterministic_replay",
      });
      expect(exercise.entry_type).toBe("exercise");

      const first = await orchestrateTextLog({
        rawPrompt: "slept 7.5 hours",
        locale: "en-US",
        profile,
        selectedDate: "2026-12-10",
      });
      const second = await orchestrateTextLog({
        rawPrompt: "slept 7.5 hours",
        locale: "en-US",
        profile,
        selectedDate: "2026-12-11",
      });
      expect(second.cacheHit).toBe(true);
      expect(first.result.entry_type).toBe("sleep");
      expect(second.result.entry_type).toBe("sleep");
      if (first.result.entry_type === "sleep" && second.result.entry_type === "sleep") {
        expect(second.result.entry_id).not.toBe(first.result.entry_id);
        expect(second.result.sleep_entry.entry_id).not.toBe(first.result.sleep_entry.entry_id);
        expect(first.result.sleep_entry.date).toBe("2026-12-10");
        expect(second.result.sleep_entry.date).toBe("2026-12-11");
        expect(second.result.metadata.date).toBe("2026-12-11");
      }
    });

    it("supports live AI sleep intent parsing and materialization via Gemini and OpenAI", async () => {
      const extracted = parseExtractedAiIntent({
        intent: "sleep",
        sleep: {
          duration_hours: 7.5,
          bedtime_hhmm: "23:30",
          wake_time_hhmm: "07:00",
          quality: 4,
          note: "Slept deeply",
        },
      });
      expect(extracted.intent).toBe("sleep");
      expect(extracted.sleep?.duration_hours).toBe(7.5);

      vi.stubEnv("GEMINI_API_KEY", "test-gemini-key-123456");
      globalThis.fetch = vi.fn(async () => {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        intent: "sleep",
                        sleep: {
                          bedtime_hhmm: "23:15",
                          wake_time_hhmm: "07:00",
                          quality: 5,
                        },
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch;

      const liveRes = await orchestrateTextLog({
        rawPrompt: "slept from 11:15 pm to 7 am quality 5",
        locale: "en-US",
        profile,
        selectedDate: "2026-12-17",
      });
      expect(liveRes.providerUsed).toBe("gemini:gemini-3.5-flash-lite");
      expect(liveRes.result.entry_type).toBe("sleep");
      if (liveRes.result.entry_type === "sleep") {
        expect(liveRes.result.execution_mode).toBe("live_ai");
        expect(liveRes.result.sleep_entry.duration_hours).toBe(7.75);
        expect(liveRes.result.sleep_entry.bedtime_hhmm).toBe("23:15");
        expect(liveRes.result.sleep_entry.wake_time_hhmm).toBe("07:00");
        expect(liveRes.result.sleep_entry.quality).toBe(5);
        expect(liveRes.result.sleep_entry.date).toBe("2026-12-17");
      }

      // OpenAI failover for sleep intent
      vi.stubEnv("OPENAI_API_KEY", "test-openai-key-123456");
      globalThis.fetch = vi.fn(async (input) => {
        const url = String(input);
        if (url.includes("generativelanguage.googleapis.com")) {
          return new Response("upstream error", { status: 500 });
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    intent: "sleep",
                    sleep: {
                      duration_hours: 8,
                      quality: 4,
                      note: "Solid recovery night",
                    },
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }) as typeof fetch;

      const openAiRes = await orchestrateTextLog({
        rawPrompt: "sleep 8h quality 4 solid recovery night",
        locale: "en-US",
        profile,
        selectedDate: "2026-12-17",
      });
      expect(openAiRes.providerUsed).toBe("openai:gpt-4o-mini");
      expect(openAiRes.result.entry_type).toBe("sleep");
      if (openAiRes.result.entry_type === "sleep") {
        expect(openAiRes.result.execution_mode).toBe("live_ai");
        expect(openAiRes.result.sleep_entry.duration_hours).toBe(8);
        expect(openAiRes.result.sleep_entry.quality).toBe(4);
        expect(openAiRes.result.sleep_entry.note).toBe("Solid recovery night");
      }
    });
  });

  describe("3. Insights API & sleep_recovery integration", () => {
    it("preserves { meals: [] } backward compatibility and emits sleep_recovery when sleep_entries are provided", async () => {
      const legacyRes = await insightsPost(
        ctx(jsonReq("http://localhost:3000/api/v1/insights", { meals: [] }), "192.0.2.50")
      );
      expect(legacyRes.status).toBe(200);
      const legacyData = NutritionInsightsResponseSchema.parse(await legacyRes.json());
      expect(legacyData.entries_analyzed).toBe(0);
      expect(legacyData.insights.some((i) => i.category === "sleep_recovery")).toBe(false);

      const sampleMeal = MealLogResponseSchema.parse(
        parseNaturalLanguageDeterministic({
          prompt: "2 phulka roti and 1 katori dal tadka",
          profile,
          executionMode: "deterministic_replay",
          selectedDate: "2026-12-17",
        })
      );
      const heavyExercise = parseNaturalLanguageDeterministic({
        prompt: "65 minutes running",
        profile,
        executionMode: "deterministic_replay",
        selectedDate: "2026-12-17",
      }) as ExerciseLogResponse;

      const sleepEntries = [
        SleepEntrySchema.parse({
          entry_id: "slp_ins_1",
          date: "2026-12-16",
          duration_hours: 6.0,
          bedtime_hhmm: "01:00",
          wake_time_hhmm: "07:00",
          source: "manual",
          logged_at: "2026-12-17T07:05:00.000Z",
        }),
        SleepEntrySchema.parse({
          entry_id: "slp_ins_2",
          date: "2026-12-17",
          duration_hours: 6.5,
          bedtime_hhmm: "00:30",
          wake_time_hhmm: "07:00",
          source: "manual",
          logged_at: "2026-12-18T07:05:00.000Z",
        }),
      ];

      const sleepInsightsRes = await insightsPost(
        ctx(
          jsonReq("http://localhost:3000/api/v1/insights", {
            meals: [sampleMeal],
            user_profile: profile,
            sleep_entries: sleepEntries,
            exercises: [heavyExercise],
          }),
          "192.0.2.51"
        )
      );
      expect(sleepInsightsRes.status).toBe(200);
      const sleepInsights = NutritionInsightsResponseSchema.parse(await sleepInsightsRes.json());
      const recovery = sleepInsights.insights.find((i) => i.category === "sleep_recovery");
      expect(recovery).toBeDefined();
      expect(recovery?.observation).toContain("6.25h");
      // Heavy exercise raises recommended target from 7.75h to 8.5h
      expect(recovery?.observation).toContain("8.5h");

      // Also verify sleep_entries works when meals is empty
      const sleepOnlyGrounded = generateGroundedNutritionInsights({
        meals: [],
        profile,
        sleepEntries,
      });
      expect(sleepOnlyGrounded.insights.some((i) => i.category === "sleep_recovery")).toBe(true);
    });
  });
});
