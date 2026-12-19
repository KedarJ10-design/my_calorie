import type { APIRoute } from "astro";
import { getPublicMembers, getUserFromRequestAsync, isDemoQuickLoginEnabled } from "@/lib/auth";
import { getConfiguredAiSummary } from "@/lib/ai/gateway";
import { checkIpBurstLimit, extractClientIp, getSessionQuotaStatus } from "@/lib/security/rate-limit";

export const prerender = false;

export const GET: APIRoute = async ({ request, url, cookies, clientAddress }) => {
  const ip = extractClientIp(request, clientAddress);
  const burst = checkIpBurstLimit(ip, "auth_me", 60);
  if (!burst.allowed) {
    return Response.json(
      { error: "Too many requests. Please wait a moment." },
      { status: 429, headers: { "Retry-After": String(burst.retryAfterSec) } }
    );
  }
  const user = await getUserFromRequestAsync(request, cookies);
  const parsedUrl = url ?? new URL(request.url);
  const rawToken = parsedUrl.searchParams.get("session_quota_token") ?? "";
  const cleanToken = /^[a-zA-Z0-9_-]{3,64}$/.test(rawToken) ? rawToken : "";
  const sessionKey = user ? `member:${user.id}` : `guest:${cleanToken || ip}`;
  const quota = getSessionQuotaStatus(sessionKey, Boolean(user), ip);

  return Response.json({
    user,
    members: getPublicMembers(),
    ai_status: getConfiguredAiSummary(),
    quota,
    allow_demo_quick_login: isDemoQuickLoginEnabled(),
  });
};
