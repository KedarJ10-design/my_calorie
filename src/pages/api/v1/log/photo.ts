import type { APIRoute } from "astro";
import { z } from "zod";
import { getUserFromRequestAsync } from "@/lib/auth";
import { orchestratePhotoLog } from "@/lib/ai/gateway";
import { sanitizeBase64Image } from "@/lib/security/image-sanitizer";
import { readBodyWithByteLimit, verifySameOrigin } from "@/lib/security/origin";
import {
  checkIpBurstLimit,
  consumeSessionQuota,
  extractClientIp,
  getSessionQuotaStatus,
} from "@/lib/security/rate-limit";
import { IsoDateKeySchema, SafeLocaleSchema, UserProfileSchema } from "@/types/nutrition";

export const prerender = false;

const MAX_PHOTO_BODY_BYTES = 4 * 1024 * 1024; // 4 MB raw JSON ceiling (under Vercel's 4.5 MB cap)

const PhotoBodySchema = z.object({
  image_base64: z.string().optional(),
  caption: z.string().max(400).optional(),
  sample_photo_id: z.string().max(80).optional(),
  locale: SafeLocaleSchema.default("en-IN"),
  selected_date: IsoDateKeySchema.optional(),
  user_profile: UserProfileSchema.partial().optional(),
  session_quota_token: z.string().max(120).optional(),
  force_replay: z.boolean().optional(),
});

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  if (!verifySameOrigin(request)) {
    return Response.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const ip = extractClientIp(request, clientAddress);
  const ipBurst = checkIpBurstLimit(ip, "log_photo", 12);
  if (!ipBurst.allowed) {
    return Response.json(
      { error: "Too many photo log requests. Please slow down and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(ipBurst.retryAfterSec) },
      }
    );
  }

  try {
    const raw = await readBodyWithByteLimit(request, MAX_PHOTO_BODY_BYTES);
    if (!raw.ok) {
      return Response.json(
        { error: "Photo request exceeds the 4 MB upload limit." },
        { status: 413 }
      );
    }

    const body = JSON.parse(raw.text);
    const parsed = PhotoBodySchema.safeParse(body);
    if (!parsed.success) {
      return Response.json({ error: "Invalid photo upload request." }, { status: 400 });
    }

    if (!parsed.data.image_base64 && !parsed.data.sample_photo_id) {
      return Response.json(
        { error: "Please upload a meal photo or choose a sample Indian meal photo." },
        { status: 400 }
      );
    }

    const user = await getUserFromRequestAsync(request, cookies);

    let cleanedBase64: string | undefined;
    let mimeType: string | undefined;
    let strippedSegments = 0;

    if (parsed.data.image_base64) {
      const sanitized = sanitizeBase64Image(parsed.data.image_base64);
      if (!sanitized.ok) {
        return Response.json({ error: sanitized.error }, { status: sanitized.status });
      }
      cleanedBase64 = sanitized.cleanedBase64;
      mimeType = sanitized.mimeType;
      strippedSegments = sanitized.strippedSegments;
    }

    const sessionKey = user
      ? `member:${user.id}`
      : `guest:${parsed.data.session_quota_token || ip}`;
    const profile = UserProfileSchema.parse(parsed.data.user_profile ?? {});

    let quotaInfo = getSessionQuotaStatus(sessionKey, Boolean(user), ip);
    let forceReplay = Boolean(parsed.data.force_replay);

    if (!forceReplay && !parsed.data.sample_photo_id) {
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
            { error: "Too many photo log requests. Please slow down and try again." },
            {
              status: 429,
              headers: { "Retry-After": "60" },
            }
          );
        }
        forceReplay = true;
      }
    }

    const outcome = await orchestratePhotoLog({
      cleanedBase64,
      mimeType,
      caption: parsed.data.caption,
      samplePhotoId: parsed.data.sample_photo_id,
      locale: parsed.data.locale,
      profile,
      selectedDate: parsed.data.selected_date,
      forceReplay,
    });

    if (!outcome.ok) {
      return Response.json({ error: outcome.error }, { status: outcome.status });
    }

    return Response.json({
      result: outcome.result,
      meta: {
        provider_used: outcome.providerUsed,
        exif_stripped_segments: strippedSegments,
        quota: quotaInfo,
      },
    });
  } catch {
    return Response.json({ error: "Unable to analyze meal photo." }, { status: 400 });
  }
};
