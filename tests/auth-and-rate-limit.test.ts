import { beforeEach, describe, expect, it } from "vitest";
import {
  createSessionToken,
  getPublicMembers,
  verifyMemberCredentials,
  verifySessionToken,
} from "@/lib/auth";
import {
  consumeSessionQuota,
  getCachedResult,
  isCircuitOpen,
  makeCacheKey,
  recordProviderFailure,
  recordProviderSuccess,
  resetQuotaStoreForTests,
  setCachedResult,
} from "@/lib/security/rate-limit";

describe("Simple 2-Person Auth, Quota, Cache & Circuit Breaker", () => {
  beforeEach(() => {
    resetQuotaStoreForTests();
  });

  it("exposes exactly 2 configured members without leaking PINs", () => {
    const members = getPublicMembers();
    expect(members).toHaveLength(2);
    expect(members[0]).not.toHaveProperty("pin");
    expect(members[1]).not.toHaveProperty("pin");
  });

  it("verifies valid 2-person credentials and rejects wrong PINs", () => {
    const u1 = verifyMemberCredentials("v", "1234");
    expect(u1?.id).toBe("user_1");

    const u2 = verifyMemberCredentials("k", "5678");
    expect(u2?.id).toBe("user_2");

    expect(verifyMemberCredentials("v", "9999")).toBeNull();
    expect(verifyMemberCredentials("unknown", "1234")).toBeNull();
  });

  it("creates and verifies HMAC-SHA256 session tokens and rejects tampered tokens", () => {
    const u1 = verifyMemberCredentials("v", "1234")!;
    const token = createSessionToken(u1);
    const verified = verifySessionToken(token);
    expect(verified?.id).toBe("user_1");

    // Tamper signature
    const tampered = `${token.slice(0, -3)}xxx`;
    expect(verifySessionToken(tampered)).toBeNull();
  });

  it("enforces unified guest quota (10 tries) and higher signed-in member quota (100)", () => {
    for (let i = 0; i < 10; i++) {
      const res = consumeSessionQuota("guest:test", false);
      expect(res.allowed).toBe(true);
    }
    const exhausted = consumeSessionQuota("guest:test", false);
    expect(exhausted.allowed).toBe(false);
    expect(exhausted.reason).toBe("quota_exhausted");

    const memberAttempt = consumeSessionQuota("member:user_1", true);
    expect(memberAttempt.allowed).toBe(true);
    expect(memberAttempt.limit).toBe(100);
  });

  it("caches normalized prompts and trips circuit breaker after 5 consecutive failures", () => {
    const key = makeCacheKey(["text", "2 roti and dal tadka"]);
    setCachedResult(key, { kcal: 346 });
    expect(getCachedResult<{ kcal: number }>(key)).toEqual({ kcal: 346 });

    expect(isCircuitOpen("gemini")).toBe(false);
    for (let i = 0; i < 5; i++) {
      recordProviderFailure("gemini");
    }
    expect(isCircuitOpen("gemini")).toBe(true);

    recordProviderSuccess("gemini");
    expect(isCircuitOpen("gemini")).toBe(false);
  });
});
