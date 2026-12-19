# Project Rules & Security Baselines

## 2026-12-19
- Zero third-party runtime CDN scripts (removed unpinned jsDelivr `liquid-glass@1`); enforce strict `Content-Security-Policy` and security headers via `src/middleware.ts`.
- Never hardcode or display default PINs (`1234`, `5678`) in client bundles; local dev quick-login is strictly opt-in via `ALLOW_DEMO_QUICK_LOGIN=true` and disabled in production.
- Session cookies use keyed HMAC PIN versions (`pin-v2`) and server-side JTI revocation on logout.
- All live AI endpoints (`/api/v1/log/*` and `/api/v1/insights`) must enforce session quota, circuit breakers, prompt-injection sanitization, and header-based API keys (`x-goog-api-key`, never query params).
- Enforce streaming byte limits on mutating requests and optimistic concurrency (`expected_updated_at` -> `409 Conflict`) on `PUT /api/v1/diary`.
- Keep all CSV exports protected against spreadsheet formula injection.
