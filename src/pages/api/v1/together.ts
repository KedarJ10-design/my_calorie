import type { APIRoute } from "astro";
import { getUserFromRequestAsync } from "@/lib/auth";
import { checkIpBurstLimit, extractClientIp } from "@/lib/security/rate-limit";
import { getTwoPersonTogetherFeedAsync } from "@/lib/storage";

export const prerender = false;

export const GET: APIRoute = async ({ request, cookies, clientAddress }) => {
  const ip = extractClientIp(request, clientAddress);
  const burst = checkIpBurstLimit(ip, "together_get", 60);
  if (!burst.allowed) {
    return Response.json(
      { error: "Too many requests. Please slow down." },
      { status: 429, headers: { "Retry-After": String(burst.retryAfterSec) } }
    );
  }
  const user = await getUserFromRequestAsync(request, cookies);
  const partners = await getTwoPersonTogetherFeedAsync({ authenticated: Boolean(user) });
  return Response.json({
    partners,
    challenge_title: "Monthly Ghar-Ka-Khana & Protein Streak",
    updated_at: new Date().toISOString(),
  });
};
