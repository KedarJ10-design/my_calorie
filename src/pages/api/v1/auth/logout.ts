import type { APIRoute } from "astro";
import {
  buildLogoutCookieHeader,
  getRawSessionTokenFromRequest,
  revokeSessionTokenAsync,
} from "@/lib/auth";
import { verifySameOrigin } from "@/lib/security/origin";

export const prerender = false;

export const POST: APIRoute = async ({ request, cookies }) => {
  if (!verifySameOrigin(request)) {
    return Response.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const rawToken = getRawSessionTokenFromRequest(request, cookies);
  await revokeSessionTokenAsync(rawToken);

  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Set-Cookie": buildLogoutCookieHeader(request),
    },
  });
};
