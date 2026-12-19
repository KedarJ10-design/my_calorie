import { getEnv, isProxyTrusted } from "@/lib/env";

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function getAllowedOrigins(): Set<string> | null {
  const raw = getEnv("ALLOWED_ORIGINS");
  if (!raw) return null;
  const origins = new Set<string>();
  for (const part of raw.split(",")) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    try {
      origins.add(new URL(trimmed).origin.toLowerCase());
    } catch {
      // Ignore malformed configured origin entries
    }
  }
  return origins.size > 0 ? origins : null;
}

/**
 * Enforces same-origin validation on mutating HTTP requests.
 * - If `ALLOWED_ORIGINS` is configured and `Origin` is present, requires exact match in the allowlist.
 * - Otherwise if `Origin` header is present, verifies protocol and host match the expected origin
 *   (only trusting `X-Forwarded-Host` / `X-Forwarded-Proto` when `TRUST_PROXY=true`).
 * - If `Origin` header is absent (e.g., server-to-server or Vitest Request), allows unless
 *   `Sec-Fetch-Site` is explicitly `"cross-site"`.
 */
export function verifySameOrigin(request: Request): boolean {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
    return true;
  }

  const originHeader = request.headers.get("origin");
  if (originHeader !== null) {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(originHeader);
    } catch {
      return false;
    }

    const allowedOrigins = getAllowedOrigins();
    if (allowedOrigins) {
      return allowedOrigins.has(parsedOrigin.origin.toLowerCase());
    }

    let reqUrl: URL;
    try {
      reqUrl = new URL(request.url);
    } catch {
      return false;
    }

    let expectedProtocol = reqUrl.protocol;
    let expectedHost = request.headers.get("host")?.trim() || reqUrl.host;

    if (isProxyTrusted()) {
      const xfp = request.headers.get("x-forwarded-proto");
      if (xfp) {
        const firstProto = xfp.split(",")[0]?.trim().toLowerCase();
        if (firstProto === "http" || firstProto === "https") {
          expectedProtocol = `${firstProto}:`;
        }
      }
      const xfh = request.headers.get("x-forwarded-host");
      if (xfh) {
        const firstHost = xfh.split(",")[0]?.trim();
        if (firstHost) {
          expectedHost = firstHost;
        }
      }
    }

    // Reject malformed Host / X-Forwarded-Host containing whitespace or control characters
    // eslint-disable-next-line no-control-regex
    if (!expectedHost || /[\s\u0000-\u001F\u007F]/.test(expectedHost)) {
      return false;
    }

    try {
      const expectedUrl = new URL(`${expectedProtocol}//${expectedHost}`);
      return (
        parsedOrigin.protocol.toLowerCase() === expectedUrl.protocol.toLowerCase() &&
        parsedOrigin.host.toLowerCase() === expectedUrl.host.toLowerCase()
      );
    } catch {
      return false;
    }
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  return true;
}

/**
 * Streams a request body incrementally and aborts immediately once cumulative bytes
 * exceed `maxBytes`, preventing chunked-encoding memory exhaustion DoS.
 */
export async function readBodyWithByteLimit(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; buffer: ArrayBuffer; text: string } | { ok: false; status: 413 }> {
  const clHeader = request.headers.get("content-length");
  if (clHeader !== null) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > maxBytes) {
      return { ok: false, status: 413 };
    }
  }

  if (request.body && typeof request.body.getReader === "function") {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, status: 413 };
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const combined = Buffer.concat(chunks, totalBytes);
    const arrayBuffer = combined.buffer.slice(
      combined.byteOffset,
      combined.byteOffset + combined.byteLength
    );
    return {
      ok: true,
      buffer: arrayBuffer,
      text: combined.toString("utf8"),
    };
  }

  const buffer = await request.arrayBuffer();
  if (buffer.byteLength > maxBytes) {
    return { ok: false, status: 413 };
  }

  return {
    ok: true,
    buffer,
    text: Buffer.from(buffer).toString("utf8"),
  };
}
