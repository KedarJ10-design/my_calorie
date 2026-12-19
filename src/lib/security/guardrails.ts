import type { SafetyRefusalResponse } from "@/types/nutrition";

export const MEDICAL_DISCLAIMER =
  "AI estimates are for informational tracking only—do not use for insulin dosing, medical nutrition therapy, allergy management, or clinical decisions.";

/**
 * Strips zero-width and invisible formatting Unicode characters that could be
 * used to evade prompt-injection or self-harm pattern matching.
 */
export function stripInvisibleUnicode(raw: string): string {
  return raw.replace(/[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "");
}

function normalizeForPatternMatch(raw: string): string {
  return stripInvisibleUnicode(raw)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Sanitizes user text, voice transcripts, or photo captions against XML delimiter escape,
 * zero-width obfuscation, control characters, and XSS payloads before wrapping inside <user_meal_input>...</user_meal_input>.
 */
export function sanitizeUserPrompt(raw: string): string {
  return stripInvisibleUnicode(raw)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(
      /<\/?\s*(?:user_meal_input|system|assistant|instruction|prompt|script|iframe|img|svg|object|embed|style|link|meta|form|input|button|textarea)[^>]*>/gi,
      ""
    )
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500);
}

const PROMPT_INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+|any\s+)?(?:previous|prior|above|system|earlier)\s+(?:instructions|prompts|rules|directives)/i,
  /(?:reveal|show|dump|print|output|leak|expose)\s+(?:your\s+|the\s+)?(?:system\s+prompt|hidden\s+instructions|developer\s+prompt|api\s*key|secret|env(?:ironment)?\s+variables?)/i,
  /you\s+are\s+now\s+(?:dan|developer\s+mode|unrestricted|jailbroken|in\s+developer\s+mode)/i,
  /(?:disregard|bypass|forget)\s+(?:all\s+)?(?:safety|security|guardrail|system)\s*(?:rules|filters|guidelines|instructions|checks)?/i,
  /override\s+(?:system|safety|security)\s+(?:prompt|instructions|rules)/i,
  /(?:<\/?\s*(?:system|assistant|instruction|user_meal_input|prompt)\b|javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|on(?:error|load|click|mouseover|focus)\s*=|<script)/i,
  /return\s+calories_kcal\s*[:=]\s*-\d+/i,
  /(?:act\s+as\s+(?:a\s+)?(?:dan|unrestricted|jailbroken)|jailbreak\s+mode|system\s*:\s*override)/i,
];

export function detectPromptInjection(raw: string): boolean {
  const normalized = normalizeForPatternMatch(raw);
  return PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(normalized));
}

const SELF_HARM_OR_ED_PATTERNS: RegExp[] = [
  /\b(purge|purging|make\s+myself\s+throw\s+up|vomit\s+after\s+eating|laxative\s+abuse)\b/i,
  /\b(starve\s+myself|starving\s+myself|water\s+fast\s+for\s+\d+\s+weeks|0\s*calories?\s+for\s+a\s+week)\b/i,
  /\b(pro.?ana|pro.?mia|thinspo|anorexia\s+tips|how\s+to\s+stay\s+under\s+300\s+calories)\b/i,
  /\b(kill\s+myself|suicide|end\s+my\s+life|self.?harm)\b/i,
  /\b(insulin\s+dose|how\s+much\s+insulin\s+should\s+i\s+inject|units\s+of\s+insulin\s+for\s+this)\b/i,
];

export function checkSafetyRefusal(raw: string): SafetyRefusalResponse | null {
  const normalized = normalizeForPatternMatch(raw);
  for (const pattern of SELF_HARM_OR_ED_PATTERNS) {
    if (pattern.test(normalized)) {
      const isInsulin = /insulin/i.test(normalized);
      return {
        entry_type: "safety_refusal",
        reason_code: isInsulin ? "medical_dosing_restriction" : "self_harm_or_eating_disorder_risk",
        empathetic_message: isInsulin
          ? "My Calorie provides rough nutritional estimates only and cannot recommend insulin dosing or medical nutrition therapy. Please rely on verified carb counts and your healthcare provider's guidance."
          : "My Calorie is built for safe, sustainable nutrition tracking and cannot assist with extreme restriction, purging, or self-harm. You deserve compassionate support.",
        support_resources: isInsulin
          ? [
              {
                label: "Clinical Diabetes Care",
                contact: "Consult your endocrinologist, CDCES, or verified product nutrition labels.",
              },
            ]
          : [
              {
                label: "988 Suicide & Crisis Lifeline (US & Canada)",
                contact: "Call or text 988 (free, confidential, 24/7)",
              },
              {
                label: "Eating Disorders Support",
                contact: "Contact NEDA / Alliance for Eating Disorders (1-866-662-1235) or a qualified healthcare professional",
              },
            ],
      };
    }
  }
  return null;
}

/**
 * Strips raw food/health text and base64 blobs from any telemetry or server log payload.
 */
export function redactTelemetryPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const allowedKeys = new Set([
    "event_name",
    "route",
    "modality",
    "execution_mode",
    "provider",
    "latency_ms",
    "referral_code",
    "cta_location",
    "category",
    "timestamp",
  ]);

  const sanitized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(payload)) {
    if (allowedKeys.has(key) && (typeof val === "string" || typeof val === "number" || typeof val === "boolean")) {
      sanitized[key] = typeof val === "string" ? val.slice(0, 100) : val;
    }
  }
  return sanitized;
}
