import type { APIRoute } from "astro";
import { z } from "zod";
import {
  buildSessionCookieHeader,
  createSessionToken,
  getPublicMembers,
  getRawSessionTokenFromRequest,
  isDemoQuickLoginEnabled,
  revokeSessionTokenAsync,
} from "@/lib/auth";
import { readBodyWithByteLimit, verifySameOrigin } from "@/lib/security/origin";
import { checkIpBurstLimit, extractClientIp } from "@/lib/security/rate-limit";

export const prerender = false;

const DemoLoginSchema = z.object({
  username: z.string().trim().min(1).max(60),
});

/**
 * Optional local-dev-only one-tap demo sign-in endpoint.
 * Strictly disabled in production and disabled by default unless `ALLOW_DEMO_QUICK_LOGIN=true`.
 */
export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  if (!verifySameOrigin(request)) {
    return Response.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  if (!isDemoQuickLoginEnabled()) {
    return Response.json(
      { error: "Quick demo login is disabled. Enter your PIN to sign in." },
      { status: 403 }
    );
  }

  const ip = extractClientIp(request, clientAddress);
  const burst = checkIpBurstLimit(ip, "demo_login", 12);
  if (!burst.allowed) {
    return Response.json(
      { error: "Too many sign-in requests. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(burst.retryAfterSec) } }
    );
  }

  try {
    const raw = await readBodyWithByteLimit(request, 4 * 1024);
    if (!raw.ok) {
      return Response.json({ error: "Request payload too large." }, { status: 413 });
    }
    const parsed = DemoLoginSchema.safeParse(JSON.parse(raw.text));
    if (!parsed.success) {
      return Response.json({ error: "Please choose a valid profile." }, { status: 400 });
    }

    const needle = parsed.data.username.toLowerCase();
    const members = getPublicMembers();
    const member = members.find(
      (m) => m.username.toLowerCase() === needle || m.id.toLowerCase() === needle
    );
    if (!member) {
      return Response.json({ error: "Profile not found." }, { status: 404 });
    }

    await revokeSessionTokenAsync(getRawSessionTokenFromRequest(request, cookies));
    const token = createSessionToken(member);
    return new Response(JSON.stringify({ user: member, members }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Set-Cookie": buildSessionCookieHeader(token, request),
      },
    });
  } catch {
    return Response.json({ error: "Invalid request payload." }, { status: 400 });
  }
};
