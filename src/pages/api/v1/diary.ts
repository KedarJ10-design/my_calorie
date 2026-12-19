import type { APIRoute } from "astro";
import { getUserFromRequestAsync } from "@/lib/auth";
import { readBodyWithByteLimit, verifySameOrigin } from "@/lib/security/origin";
import { checkIpBurstLimit, extractClientIp } from "@/lib/security/rate-limit";
import {
  DiaryConflictError,
  DiaryPersistenceError,
  readUserDiaryAsync,
  writeUserDiary,
} from "@/lib/storage";
import { DiaryStateSchema, type DiaryState } from "@/types/nutrition";

export const prerender = false;

const MAX_DIARY_BYTES = 2 * 1024 * 1024; // 2 MB

export const GET: APIRoute = async ({ request, cookies, clientAddress }) => {
  const ip = extractClientIp(request, clientAddress);
  const burst = checkIpBurstLimit(ip, "diary_get", 60);
  if (!burst.allowed) {
    return Response.json(
      { error: "Too many requests. Please slow down." },
      { status: 429, headers: { "Retry-After": String(burst.retryAfterSec) } }
    );
  }
  const user = await getUserFromRequestAsync(request, cookies);
  if (!user) {
    return Response.json({ error: "Not signed in" }, { status: 401 });
  }
  const diary = await readUserDiaryAsync(user.id);
  return Response.json({ user, diary });
};

export const PUT: APIRoute = async ({ request, cookies, clientAddress }) => {
  if (!verifySameOrigin(request)) {
    return Response.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const user = await getUserFromRequestAsync(request, cookies);
  if (!user) {
    return Response.json({ error: "Not signed in" }, { status: 401 });
  }

  const ip = extractClientIp(request, clientAddress);
  const burst = checkIpBurstLimit(ip, "diary_put", 60);
  if (!burst.allowed) {
    return Response.json(
      { error: "Too many diary save requests. Please slow down." },
      { status: 429, headers: { "Retry-After": String(burst.retryAfterSec) } }
    );
  }

  let body: { diary?: unknown; expected_updated_at?: unknown };
  try {
    const raw = await readBodyWithByteLimit(request, MAX_DIARY_BYTES);
    if (!raw.ok) {
      return Response.json({ error: "Diary payload too large" }, { status: 413 });
    }
    body = JSON.parse(raw.text) as { diary?: unknown; expected_updated_at?: unknown };
  } catch {
    return Response.json({ error: "Invalid diary payload" }, { status: 400 });
  }

  const parsed = DiaryStateSchema.safeParse(body?.diary);
  if (!parsed.success) {
    return Response.json({ error: "Invalid diary payload" }, { status: 400 });
  }

  const expectedUpdatedAt =
    typeof body?.expected_updated_at === "string" && body.expected_updated_at.length <= 64
      ? body.expected_updated_at
      : undefined;

  try {
    const saved = await writeUserDiary(user.id, parsed.data as DiaryState, {
      expectedUpdatedAt,
    });
    return Response.json({ ok: true, updated_at: saved.updated_at });
  } catch (err) {
    if (err instanceof DiaryConflictError) {
      return Response.json(
        {
          error: "Diary was updated on another tab or device.",
          code: "diary_conflict",
          latest_diary: err.latestDiary,
        },
        { status: 409 }
      );
    }
    if (err instanceof DiaryPersistenceError) {
      return Response.json({ error: "Failed to persist diary" }, { status: 500 });
    }
    return Response.json({ error: "Failed to persist diary" }, { status: 500 });
  }
};
