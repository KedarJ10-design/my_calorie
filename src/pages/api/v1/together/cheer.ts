import type { APIRoute } from "astro";
import { z } from "zod";
import { getPublicMembers, getUserFromRequestAsync } from "@/lib/auth";
import { readBodyWithByteLimit, verifySameOrigin } from "@/lib/security/origin";
import { checkIpBurstLimit, extractClientIp } from "@/lib/security/rate-limit";
import { incrementPartnerCheer, readUserDiaryAsync } from "@/lib/storage";

export const prerender = false;

const MAX_CHEER_BODY_BYTES = 4 * 1024;
const CheerBodySchema = z.object({
  target_id: z.string().trim().min(1).max(64),
});

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  if (!verifySameOrigin(request)) {
    return Response.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const user = await getUserFromRequestAsync(request, cookies);
  if (!user) {
    return Response.json({ error: "Sign in to send cheers." }, { status: 401 });
  }

  const ip = extractClientIp(request, clientAddress);
  const burst = checkIpBurstLimit(ip, "together_cheer", 30);
  if (!burst.allowed) {
    return Response.json(
      { error: "Too many cheers right now. Please pause a moment." },
      { status: 429, headers: { "Retry-After": String(burst.retryAfterSec) } }
    );
  }

  try {
    const raw = await readBodyWithByteLimit(request, MAX_CHEER_BODY_BYTES);
    if (!raw.ok) {
      return Response.json({ error: "Request payload too large." }, { status: 413 });
    }

    const parsed = CheerBodySchema.safeParse(JSON.parse(raw.text));
    if (!parsed.success) {
      return Response.json({ error: "Invalid cheer target." }, { status: 400 });
    }

    const members = getPublicMembers();
    if (!members.some((m) => m.id === parsed.data.target_id)) {
      return Response.json({ error: "Unknown member." }, { status: 404 });
    }

    const targetDiary = await readUserDiaryAsync(parsed.data.target_id);
    if (targetDiary.profile.share_with_partner === false) {
      return Response.json({ error: "Partner has paused sharing." }, { status: 403 });
    }

    const cheers = await incrementPartnerCheer(parsed.data.target_id);
    return Response.json({ ok: true, target_id: parsed.data.target_id, today_cheers: cheers });
  } catch {
    return Response.json({ error: "Could not record cheer." }, { status: 400 });
  }
};
