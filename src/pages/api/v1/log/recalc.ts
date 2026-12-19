import type { APIRoute } from "astro";
import { z } from "zod";
import { groundMealItem } from "@/lib/nutrition/grounding";
import { readBodyWithByteLimit, verifySameOrigin } from "@/lib/security/origin";
import { checkIpBurstLimit, extractClientIp } from "@/lib/security/rate-limit";

export const prerender = false;

const MAX_RECALC_BODY_BYTES = 16 * 1024; // 16 KB

const RecalcSchema = z.object({
  item_name: z.string().trim().min(1).max(160),
  quantity: z.number().finite().positive().max(10_000),
  unit: z.string().trim().min(1).max(32),
  prep_method: z.string().max(40).optional(),
});

export const POST: APIRoute = async ({ request, clientAddress }) => {
  if (!verifySameOrigin(request)) {
    return Response.json({ error: "Cross-origin request rejected." }, { status: 403 });
  }

  const ip = extractClientIp(request, clientAddress);
  const burst = checkIpBurstLimit(ip, "recalc", 30);
  if (!burst.allowed) {
    return Response.json(
      { error: "Too many recalculation requests. Please slow down." },
      {
        status: 429,
        headers: { "Retry-After": String(burst.retryAfterSec) },
      }
    );
  }

  try {
    const raw = await readBodyWithByteLimit(request, MAX_RECALC_BODY_BYTES);
    if (!raw.ok) {
      return Response.json({ error: "Request payload too large." }, { status: 413 });
    }

    const body = JSON.parse(raw.text);
    const parsed = RecalcSchema.safeParse(body);
    if (!parsed.success) {
      return Response.json(
        { error: "Quantity must be a positive number (<= 10000) and item name is required." },
        { status: 400 }
      );
    }

    const grounded = groundMealItem(
      {
        item_name: parsed.data.item_name,
        quantity: parsed.data.quantity,
        unit: parsed.data.unit,
        prep_method: parsed.data.prep_method,
      },
      0
    );

    return Response.json({ item: grounded });
  } catch {
    return Response.json({ error: "Unable to recalculate item." }, { status: 400 });
  }
};
