import type { APIRoute } from "astro";
import { getUserFromRequestAsync } from "@/lib/auth";
import { orchestrateTextLog, UserInputError } from "@/lib/ai/gateway";
import { readBodyWithByteLimit, verifySameOrigin } from "@/lib/security/origin";
import {
  checkIpBurstLimit,
  consumeSessionQuota,
  extractClientIp,
  getSessionQuotaStatus,
} from "@/lib/security/rate-limit";
import { LogTextRequestSchema, UserProfileSchema } from "@/types/nutrition";

export const prerender = false;

const MAX_TEXT_BODY_BYTES = 64 * 1024; // 64 KB

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  if (!verifySameOrigin(request)) {
    return Response.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const ip = extractClientIp(request, clientAddress);
  const ipBurst = checkIpBurstLimit(ip, "log_text", 12);
  if (!ipBurst.allowed) {
    return Response.json(
      { error: "Too many log requests. Please slow down and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(ipBurst.retryAfterSec) },
      }
    );
  }

  try {
    const raw = await readBodyWithByteLimit(request, MAX_TEXT_BODY_BYTES);
    if (!raw.ok) {
      return Response.json({ error: "Request payload too large." }, { status: 413 });
    }

    const body = JSON.parse(raw.text);
    const parsed = LogTextRequestSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: "Please enter a valid meal or exercise description (1-1500 characters)." },
        { status: 400 }
      );
    }

    const user = await getUserFromRequestAsync(request, cookies);

    const sessionKey = user
      ? `member:${user.id}`
      : `guest:${parsed.data.session_quota_token || ip}`;

    const profile = UserProfileSchema.parse(parsed.data.user_profile ?? {});
    const forceReplay = Boolean(parsed.data.force_replay);

    let quotaInfo = getSessionQuotaStatus(sessionKey, Boolean(user), ip);
    let effectiveForceReplay = forceReplay;

    if (!forceReplay) {
      const consumed = consumeSessionQuota(sessionKey, Boolean(user), ip);
      quotaInfo = {
        used: consumed.limit - consumed.remaining,
        limit: consumed.limit,
        remaining: consumed.remaining,
        exhausted: consumed.remaining <= 0,
      };
      if (!consumed.allowed) {
        if (consumed.reason === "rate_limited") {
          return Response.json(
            { error: "Too many log requests. Please slow down and try again." },
            {
              status: 429,
              headers: { "Retry-After": "60" },
            }
          );
        }
        effectiveForceReplay = true;
      }
    }

    const { result, cacheHit, providerUsed } = await orchestrateTextLog({
      rawPrompt: parsed.data.text_prompt,
      locale: parsed.data.locale,
      profile,
      selectedDate: parsed.data.selected_date,
      correctionContext: parsed.data.correction_context,
      forceReplay: effectiveForceReplay,
    });

    return Response.json({
      result,
      meta: {
        provider_used: providerUsed,
        cache_hit: cacheHit,
        quota: quotaInfo,
      },
    });
  } catch (err) {
    const message = err instanceof UserInputError ? err.message : "Failed to process log request.";
    return Response.json({ error: message }, { status: 400 });
  }
};
