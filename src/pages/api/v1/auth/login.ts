import type { APIRoute } from "astro";
import { z } from "zod";
import {
  authenticateMember,
  buildSessionCookieHeader,
  createSessionToken,
  getPublicMembers,
  getRawSessionTokenFromRequest,
  isMemberUsingBlockedDefaultPin,
  revokeSessionTokenAsync,
} from "@/lib/auth";
import { readBodyWithByteLimit, verifySameOrigin } from "@/lib/security/origin";
import {
  checkLoginRateLimit,
  clearLoginFailures,
  extractClientIp,
  recordLoginFailure,
} from "@/lib/security/rate-limit";

export const prerender = false;

const MAX_LOGIN_BODY_BYTES = 16 * 1024;

const LoginBodySchema = z.object({
  username: z.string().trim().min(1).max(60),
  pin: z.string().min(1).max(32),
});

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  if (!verifySameOrigin(request)) {
    return Response.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  try {
    const raw = await readBodyWithByteLimit(request, MAX_LOGIN_BODY_BYTES);
    if (!raw.ok) {
      return Response.json({ error: "Request payload too large." }, { status: 413 });
    }

    const body = JSON.parse(raw.text);
    const parsed = LoginBodySchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: "Please select a profile and enter your PIN." },
        { status: 400 }
      );
    }

    const ip = extractClientIp(request, clientAddress);
    const rateCheck = checkLoginRateLimit(ip, parsed.data.username);
    if (!rateCheck.allowed) {
      return Response.json(
        { error: "Too many login attempts. Please wait a minute and try again." },
        {
          status: 429,
          headers: { "Retry-After": String(rateCheck.retryAfterSec) },
        }
      );
    }

    if (isMemberUsingBlockedDefaultPin(parsed.data.username)) {
      return Response.json(
        {
          error:
            "Default PINs are disabled in production. Set custom USER1_PIN and USER2_PIN (4+ chars) in Vercel Environment Variables and redeploy.",
        },
        { status: 401 }
      );
    }

    const user = authenticateMember(parsed.data.username, parsed.data.pin);
    if (!user) {
      recordLoginFailure(ip, parsed.data.username);
      return Response.json(
        { error: "Invalid profile or PIN." },
        { status: 401 }
      );
    }

    clearLoginFailures(ip, parsed.data.username);
    await revokeSessionTokenAsync(getRawSessionTokenFromRequest(request, cookies));
    const token = createSessionToken(user);
    return new Response(
      JSON.stringify({
        user,
        members: getPublicMembers(),
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          "Set-Cookie": buildSessionCookieHeader(token, request),
        },
      }
    );
  } catch {
    return Response.json({ error: "Invalid request payload." }, { status: 400 });
  }
};
