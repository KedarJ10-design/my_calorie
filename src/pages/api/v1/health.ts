import type { APIRoute } from "astro";
import { getUserFromRequestAsync } from "@/lib/auth";
import { getConfiguredAiSummary } from "@/lib/ai/gateway";
import { getEnv } from "@/lib/env";
import { USDA_FOOD_DB } from "@/lib/nutrition/usda-db";
import { INDIAN_FOOD_DB } from "@/lib/nutrition/indian-food-db";
import { MET_ACTIVITY_DB } from "@/lib/nutrition/met-db";
import { getCircuitBreakerSnapshot } from "@/lib/security/rate-limit";
import { checkStorageReadyAsync } from "@/lib/storage";

export const prerender = false;

const SERVER_START_MS = Date.now();

export const GET: APIRoute = async ({ request, cookies }) => {
  const user = await getUserFromRequestAsync(request, cookies);
  const storage = await checkStorageReadyAsync();

  const basePayload = {
    status: storage.ok ? "ok" : "degraded",
    app: "my-calorie",
    version: getEnv("APP_VERSION", "2.0.0"),
    uptime_sec: Math.floor((Date.now() - SERVER_START_MS) / 1000),
    storage: storage.ok ? "ok" : "unavailable",
    storage_backend: storage.backend,
    datasets: {
      total_foods: USDA_FOOD_DB.length,
      indian_ifct_foods: INDIAN_FOOD_DB.length,
      met_activities: MET_ACTIVITY_DB.length,
    },
    timestamp: new Date().toISOString(),
  };

  const statusCode = storage.ok ? 200 : 503;

  // Detailed AI model & circuit-breaker diagnostics are returned only to authenticated members
  if (!user) {
    return Response.json(basePayload, { status: statusCode });
  }

  return Response.json(
    {
      ...basePayload,
      ai: getConfiguredAiSummary(),
      circuit_breakers: getCircuitBreakerSnapshot(),
    },
    { status: statusCode }
  );
};
