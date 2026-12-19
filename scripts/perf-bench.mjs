import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";

function findFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "localhost", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("Could not determine free port")));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/v1/health`);
      if (res.ok) return res;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server did not become healthy within ${timeoutMs}ms`);
}

async function benchEndpoint({ name, url, init, requests = 50, concurrency = 10, warmup = 3 }) {
  for (let i = 0; i < warmup; i++) {
    const r = await fetch(url, init);
    await r.arrayBuffer();
  }

  const latencies = [];
  let status5xx = 0;
  let status4xx = 0;
  let statusOther = 0;
  let netErrors = 0;
  let status2xx = 0;
  let cursor = 0;
  const startedAt = performance.now();

  const worker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= requests) break;
      const t0 = performance.now();
      try {
        const res = await fetch(url, init);
        await res.arrayBuffer();
        const elapsed = performance.now() - t0;
        latencies.push(elapsed);
        if (res.status >= 500) status5xx++;
        else if (res.status >= 400) status4xx++;
        else if (res.status >= 200 && res.status < 300) status2xx++;
        else statusOther++;
      } catch {
        netErrors++;
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const totalSec = Math.max(0.001, (performance.now() - startedAt) / 1000);
  latencies.sort((a, b) => a - b);

  return {
    name,
    requests,
    ok: status2xx,
    status4xx,
    status5xx,
    statusOther,
    netErrors,
    p50_ms: percentile(latencies, 50),
    p95_ms: percentile(latencies, 95),
    p99_ms: percentile(latencies, 99),
    rps: Number((requests / totalSec).toFixed(1)),
  };
}

function assertHeader(res, name, expectedSubstring, label) {
  const actual = res.headers.get(name) ?? "";
  if (!actual.toLowerCase().includes(expectedSubstring.toLowerCase())) {
    throw new Error(`[${label}] Expected header ${name} to include "${expectedSubstring}", got "${actual}"`);
  }
}

async function main() {
  const port = await findFreePort();
  const baseUrl = `http://localhost:${port}`;
  const entryPath = path.resolve(process.cwd(), "dist/server/entry.mjs");

  const child = spawn(process.execPath, [entryPath], {
    env: {
      ...process.env,
      HOST: "localhost",
      PORT: String(port),
      ASTRO_TELEMETRY_DISABLED: "1",
      ASTRO_NODE_LOGGING: "disabled",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stderrBuf = "";
  child.stderr.on("data", (chunk) => {
    stderrBuf += chunk.toString("utf8");
  });

  try {
    const healthRes = await waitForHealth(baseUrl);
    const healthJson = await healthRes.json();
    console.log("Health check:", JSON.stringify(healthJson));
    if (healthJson.app !== "my-calorie" || healthJson.storage !== "ok") {
      throw new Error(`Unexpected health payload: ${JSON.stringify(healthJson)}`);
    }

    // Verify unauthenticated GET /app redirects to "/" (only V & K signed-in accounts allowed)
    const unauthAppRes = await fetch(`${baseUrl}/app`, { redirect: "manual" });
    if (unauthAppRes.status !== 302 && unauthAppRes.status !== 303 && unauthAppRes.status !== 307) {
      throw new Error(`Expected unauthenticated /app to redirect to /, got HTTP ${unauthAppRes.status}`);
    }
    const location = unauthAppRes.headers.get("location") ?? "";
    if (!location.endsWith("/") && location !== "/") {
      throw new Error(`Expected unauthenticated /app redirect to /, got Location: ${location}`);
    }

    // Sign in as V to benchmark the real authenticated /app SSR page
    const loginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: baseUrl,
      },
      body: JSON.stringify({ username: "v", pin: "1234" }),
    });
    if (!loginRes.ok) {
      throw new Error(`Failed to sign in as V for /app benchmark: HTTP ${loginRes.status}`);
    }
    const sessionCookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0];
    if (!sessionCookie.includes("my_calorie_session=")) {
      throw new Error("Expected my_calorie_session cookie on V login");
    }
    const authHeaders = { Cookie: sessionCookie };

    // Security header verification
    for (const [route, init] of [
      ["/", undefined],
      ["/app", { headers: authHeaders }],
    ]) {
      const res = await fetch(`${baseUrl}${route}`, init);
      if (!res.ok) throw new Error(`${route} returned HTTP ${res.status}`);
      assertHeader(res, "content-security-policy", "default-src 'self'", route);
      assertHeader(res, "x-frame-options", "DENY", route);
      assertHeader(res, "x-content-type-options", "nosniff", route);
      assertHeader(res, "cross-origin-opener-policy", "same-origin", route);
      assertHeader(res, "cross-origin-resource-policy", "same-origin", route);
      assertHeader(res, "cache-control", "no-store", route);
      assertHeader(res, "vary", "cookie", route);
      const html = await res.text();
      if (!html.includes("My Calorie")) {
        throw new Error(`${route} HTML does not contain "My Calorie"`);
      }
    }

    assertHeader(healthRes, "cache-control", "no-store", "/api/v1/health");
    assertHeader(healthRes, "x-content-type-options", "nosniff", "/api/v1/health");

    const robotsRes = await fetch(`${baseUrl}/robots.txt`);
    if (!robotsRes.ok) throw new Error(`/robots.txt returned HTTP ${robotsRes.status}`);
    const manifestRes = await fetch(`${baseUrl}/manifest.webmanifest`);
    if (!manifestRes.ok) throw new Error(`/manifest.webmanifest returned HTTP ${manifestRes.status}`);
    const manifestJson = await manifestRes.json();
    if (manifestJson.name !== "My Calorie") {
      throw new Error(`Unexpected manifest name: ${manifestJson.name}`);
    }
    console.log("Security headers, /app auth gate & static metadata checks: PASS");

    // Performance benchmarks
    const results = [];
    for (const spec of [
      { name: "GET /", url: `${baseUrl}/` },
      { name: "GET /app (auth V)", url: `${baseUrl}/app`, init: { headers: authHeaders } },
      { name: "GET /api/v1/health", url: `${baseUrl}/api/v1/health` },
      { name: "GET /api/v1/auth/me", url: `${baseUrl}/api/v1/auth/me` },
      { name: "GET /api/v1/together", url: `${baseUrl}/api/v1/together` },
    ]) {
      results.push(await benchEndpoint(spec));
    }

    // Rate-limit flood verification on POST /api/v1/log/text (limit 12/min per IP)
    const logBench = await benchEndpoint({
      name: "POST /api/v1/log/text (replay+flood)",
      url: `${baseUrl}/api/v1/log/text`,
      requests: 20,
      concurrency: 5,
      warmup: 1,
      init: {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: baseUrl,
        },
        body: JSON.stringify({
          text_prompt: "2 phulka roti and 1 katori dal tadka",
          force_replay: true,
        }),
      },
    });
    results.push(logBench);

    console.log("\nBenchmark Results:");
    console.table(results);

    const any5xx = results.some((r) => r.status5xx > 0 || r.netErrors > 0);
    if (any5xx) {
      throw new Error("One or more benchmark endpoints returned 5xx or network errors");
    }
    if (logBench.status4xx < 1) {
      throw new Error("Expected >= 1 HTTP 429 rate-limit response on rapid POST /api/v1/log/text flood");
    }

    console.log("\nAll security header, rate-limit, and performance checks PASSED.");
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try {
          child.kill("SIGKILL");
        } catch {
          // already exited
        }
        resolve();
      }, 2000);
      child.once("exit", () => {
        clearTimeout(t);
        resolve();
      });
    });
    if (stderrBuf.trim()) {
      console.error("Server stderr:", stderrBuf.trim());
    }
  }
}

main().catch((err) => {
  console.error("perf-bench failed:", err);
  process.exit(1);
});
