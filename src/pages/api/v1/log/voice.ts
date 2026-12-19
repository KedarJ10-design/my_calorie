import type { APIRoute } from "astro";
import { getUserFromRequestAsync } from "@/lib/auth";
import { orchestrateTextLog, orchestrateVoiceTranscribe } from "@/lib/ai/gateway";
import { SAMPLE_VOICE_CLIPS } from "@/lib/ai/replay-library";
import {
  ACCEPTED_VOICE_MIMES,
  MAX_VOICE_BYTES,
  validateVoiceMagicBytes,
} from "@/lib/security/image-sanitizer";
import { readBodyWithByteLimit, verifySameOrigin } from "@/lib/security/origin";
import {
  checkIpBurstLimit,
  consumeSessionQuota,
  extractClientIp,
  getSessionQuotaStatus,
} from "@/lib/security/rate-limit";
import { IsoDateKeySchema, SafeLocaleSchema, UserProfileSchema, type VoiceLogResponse } from "@/types/nutrition";

export const prerender = false;

const MAX_VOICE_MULTIPART_BYTES = 3 * 1024 * 1024; // 3 MB
const MAX_VOICE_JSON_BYTES = 128 * 1024; // 128 KB
const MAX_TRANSCRIPT_HINT_CHARS = 1500;
const MAX_QUOTA_TOKEN_CHARS = 120;

function canonicalVoiceFilename(mime: string): string {
  switch (mime) {
    case "audio/wav":
    case "audio/wave":
      return "voice.wav";
    case "audio/ogg":
      return "voice.ogg";
    case "audio/mp4":
    case "audio/m4a":
    case "audio/x-m4a":
      return "voice.m4a";
    default:
      return "voice.webm";
  }
}

function isVoiceTranscriptionError(err: unknown): err is Error & { status: number } {
  return (
    err instanceof Error &&
    err.name === "VoiceTranscriptionError" &&
    typeof (err as { status?: unknown }).status === "number"
  );
}

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  if (!verifySameOrigin(request)) {
    return Response.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const user = await getUserFromRequestAsync(request, cookies);
  const ip = extractClientIp(request, clientAddress);
  const ipBurst = checkIpBurstLimit(ip, "log_voice", 12);
  if (!ipBurst.allowed) {
    return Response.json(
      { error: "Too many voice log requests. Please slow down and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(ipBurst.retryAfterSec) },
      }
    );
  }

  try {
    const contentType = request.headers.get("content-type") || "";
    let audioBuffer: Buffer | undefined;
    let audioMime: string | undefined;
    let audioFilename = "voice.webm";
    let durationSec = 4.0;
    let sampleClipId: string | undefined;
    let transcriptHint: string | undefined;
    let locale = "en-IN";
    let selectedDate: string | undefined;
    let sessionQuotaToken: string | undefined;
    let rawProfile: unknown = {};
    let forceReplayRequested = false;

    if (contentType.includes("multipart/form-data")) {
      const rawBody = await readBodyWithByteLimit(request, MAX_VOICE_MULTIPART_BYTES);
      if (!rawBody.ok) {
        return Response.json(
          { error: "Voice upload exceeds the 3 MB request limit." },
          { status: 413 }
        );
      }

      const formData = await new Response(rawBody.buffer, { headers: request.headers }).formData();
      const audioFile = formData.get("audio_file");
      sampleClipId = formData.get("sample_clip_id")?.toString() || undefined;
      transcriptHint = formData.get("transcript_hint")?.toString() || undefined;
      locale = formData.get("locale")?.toString() || "en-IN";
      selectedDate = formData.get("selected_date")?.toString() || undefined;
      sessionQuotaToken = formData.get("session_quota_token")?.toString() || undefined;
      forceReplayRequested = formData.get("force_replay")?.toString() === "true";

      if (formData.has("duration_sec")) {
        const durStr = formData.get("duration_sec")?.toString().trim() ?? "";
        const parsedDur = durStr === "" ? NaN : Number(durStr);
        if (!Number.isFinite(parsedDur) || parsedDur <= 0 || parsedDur > 30) {
          return Response.json(
            {
              error:
                "Voice recording duration must be between 0 and 30 seconds. Please keep voice logs under 30s.",
            },
            { status: 400 }
          );
        }
        durationSec = parsedDur;
      }

      const profStr = formData.get("user_profile")?.toString();
      if (profStr) {
        try {
          rawProfile = JSON.parse(profStr);
        } catch {
          return Response.json({ error: "Invalid user_profile JSON." }, { status: 400 });
        }
      }

      if (audioFile && audioFile instanceof File && audioFile.size > 0) {
        if (audioFile.size > MAX_VOICE_BYTES) {
          return Response.json(
            { error: "Audio file exceeds the 2 MB upload ceiling." },
            { status: 413 }
          );
        }
        const baseMime = (audioFile.type || "audio/webm").split(";")[0].trim().toLowerCase();
        if (!ACCEPTED_VOICE_MIMES.has(baseMime)) {
          return Response.json(
            {
              error: `Unsupported audio format (${baseMime}). Accepted: audio/webm, audio/mp4, audio/ogg, audio/wav.`,
            },
            { status: 415 }
          );
        }
        const arrBuf = await audioFile.arrayBuffer();
        const candidateBuf = Buffer.from(arrBuf);
        if (!validateVoiceMagicBytes(candidateBuf, baseMime)) {
          return Response.json(
            {
              error: "Unsupported or corrupted audio file. Magic bytes do not match declared audio MIME type.",
            },
            { status: 415 }
          );
        }
        audioBuffer = candidateBuf;
        audioMime = baseMime;
        audioFilename = canonicalVoiceFilename(baseMime);
      }
    } else {
      const rawBody = await readBodyWithByteLimit(request, MAX_VOICE_JSON_BYTES);
      if (!rawBody.ok) {
        return Response.json(
          { error: "Voice request payload too large." },
          { status: 413 }
        );
      }

      const parsedJson = JSON.parse(rawBody.text) as unknown;
      if (!parsedJson || typeof parsedJson !== "object" || Array.isArray(parsedJson)) {
        return Response.json({ error: "Invalid voice request payload." }, { status: 400 });
      }
      const json = parsedJson as Record<string, unknown>;
      sampleClipId = typeof json.sample_clip_id === "string" ? json.sample_clip_id : undefined;
      transcriptHint = typeof json.transcript_hint === "string" ? json.transcript_hint : undefined;
      locale = typeof json.locale === "string" ? json.locale : "en-IN";
      selectedDate = typeof json.selected_date === "string" ? json.selected_date : undefined;
      sessionQuotaToken =
        typeof json.session_quota_token === "string" ? json.session_quota_token : undefined;
      rawProfile = json.user_profile ?? {};
      forceReplayRequested = Boolean(json.force_replay);

      if (json.duration_sec !== undefined) {
        if (
          typeof json.duration_sec !== "number" ||
          !Number.isFinite(json.duration_sec) ||
          json.duration_sec <= 0 ||
          json.duration_sec > 30
        ) {
          return Response.json(
            { error: "Voice recording duration must be between 0 and 30 seconds." },
            { status: 400 }
          );
        }
        durationSec = json.duration_sec;
      }
    }

    if (selectedDate !== undefined && !IsoDateKeySchema.safeParse(selectedDate).success) {
      return Response.json({ error: "Invalid selected_date format (expected YYYY-MM-DD)." }, { status: 400 });
    }

    const localeParsed = SafeLocaleSchema.safeParse(locale);
    if (!localeParsed.success) {
      return Response.json({ error: "Invalid locale format." }, { status: 400 });
    }
    locale = localeParsed.data;

    if (transcriptHint !== undefined && transcriptHint.length > MAX_TRANSCRIPT_HINT_CHARS) {
      return Response.json(
        { error: "Transcript hint exceeds the 1500 character limit." },
        { status: 400 }
      );
    }

    if (sessionQuotaToken !== undefined && sessionQuotaToken.length > MAX_QUOTA_TOKEN_CHARS) {
      sessionQuotaToken = sessionQuotaToken.slice(0, MAX_QUOTA_TOKEN_CHARS);
    }

    const sampleClip = sampleClipId
      ? SAMPLE_VOICE_CLIPS.find((c) => c.id === sampleClipId)
      : undefined;

    if (sampleClipId && !sampleClip) {
      return Response.json({ error: "Unknown sample voice clip." }, { status: 400 });
    }

    if (!audioBuffer && !sampleClip && !transcriptHint?.trim()) {
      return Response.json(
        { error: "Provide an audio recording or select a sample voice clip." },
        { status: 400 }
      );
    }

    const profileParsed = UserProfileSchema.partial().safeParse(rawProfile);
    if (!profileParsed.success) {
      return Response.json({ error: "Invalid user_profile payload." }, { status: 400 });
    }
    const profile = UserProfileSchema.parse(profileParsed.data);

    const sessionKey = user ? `member:${user.id}` : `guest:${sessionQuotaToken || ip}`;
    let quotaInfo = getSessionQuotaStatus(sessionKey, Boolean(user), ip);
    let forceReplay = forceReplayRequested || Boolean(sampleClip);

    if (!sampleClip && !forceReplay) {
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
            { error: "Too many voice log requests. Please slow down and try again." },
            {
              status: 429,
              headers: { "Retry-After": "60" },
            }
          );
        }
        forceReplay = true;
      }
    }

    let stt: {
      transcript: string;
      detected_language: string;
      confidence: number;
      providerUsed: string;
    };

    try {
      stt = sampleClip
        ? {
            transcript: sampleClip.transcript,
            detected_language: sampleClip.language,
            confidence: 0.96,
            providerUsed: "curated-sample-voice",
          }
        : await orchestrateVoiceTranscribe({
            audioBuffer,
            mimeType: audioMime,
            filename: audioFilename,
            locale,
            fallbackTranscript: transcriptHint,
            forceReplay,
          });
    } catch (err) {
      if (isVoiceTranscriptionError(err)) {
        return Response.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }

    const { result, providerUsed } = await orchestrateTextLog({
      rawPrompt: stt.transcript,
      locale: stt.detected_language,
      profile,
      selectedDate,
      forceReplay,
    });

    const finalResult =
      result.entry_type === "sleep"
        ? {
            ...result,
            sleep_entry: {
              ...result.sleep_entry,
              source: "voice" as const,
            },
          }
        : result;

    const payload: VoiceLogResponse = {
      request_id: `req_voice_${Date.now().toString(36)}`,
      transcript: stt.transcript,
      detected_language: stt.detected_language,
      duration_sec: sampleClip ? sampleClip.durationSec : Number(durationSec.toFixed(1)),
      transcription_confidence: stt.confidence,
      routed_intent: finalResult.entry_type,
      log_result: finalResult,
    };

    return Response.json({
      ...payload,
      meta: {
        stt_provider: stt.providerUsed,
        parser_provider: providerUsed,
        quota: quotaInfo,
      },
    });
  } catch (err) {
    const message = err instanceof Error && err.name === "UserInputError" ? err.message : "Voice logging failed.";
    return Response.json({ error: message }, { status: 400 });
  }
};
