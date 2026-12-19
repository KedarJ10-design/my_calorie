# Journable AI-Integrated Capability-Showcase Website — Implementation Plan & Decision Council Analysis

**Document Purpose:** Engineering-grade implementation blueprint and Decision Council evaluation for building an **AI-integrated capability-showcase website** closely modeled on `https://www.journable.com/` — preserving its visual identity, positioning, and conversion funnel while upgrading the static marketing experience into a **live interactive AI nutrition and fitness showcase**.  
**Baseline Reference:** `FEATURE_BREAKDOWN.md` (Reverse-Engineering Specification of `https://www.journable.com/`)  
**Scope Constraint (R3):** Planning and architectural specification only. Zero application code, manifests, or build artifacts are produced in this phase; final technology stack and AI provider selections remain open to team confirmation via the Decision Council checkpoints in Section 5 and Section 7.

---

## 1. System Vision & Capability-Showcase Scope

### 1.1 Strategic Objective: From Static Marketing to Live AI Capability Showcase
As documented in `FEATURE_BREAKDOWN.md`, the live `https://www.journable.com/` site is a static Webflow showcase containing **no interactive web-based AI chat, photo analyzer, or live macro diary**—all AI functionality currently resides inside the native iOS (`id6477719720`) and Android (`com.journable.app`) applications.

This implementation plan upgrades that static showcase into an **AI-integrated capability-showcase web platform** that:
1. **Preserves Visual & Brand Parity with `journable.com`:** Replicates the clean, approachable visual system (`#FFFFFF` canvas, `#231656` deep indigo headings/footer, `#6F6A80` muted slate-purple body copy, `#1089DC` primary action blue, `#F2F3F7` testimonial cards with Amber `#F27900` / Cyan `#00A1C1` / Violet `#472DEF` inline highlights, `Thicccboi` + `Open Sans` typography, organic blue/coral circular background accents, the 11-section homepage narrative, `/blog`, and `/affiliate-program`).
2. **Brings the 3-Phone Hero & Deep-Dive Sections Alive:** Replaces static phone mockups with an interactive, live-state phone showcase (capable of real natural-language meal logging, meal photo analysis, exercise calorie estimation, live calorie/macro/calendar heat-map recalculation, and interactive weight trend charting) directly inside the web experience.
3. **Demonstrates Mobile-Native Capabilities Transparently:** Cleanly surfaces web-native equivalents or interactive simulations for mobile-only features (`F-03` voice logging, `F-09` micronutrients/water/AI insights/weekly reports/reminders/groups, and `F-14` trial/subscription gating) so evaluators experience the complete product breadth without dead buttons or silent omissions.
4. **Keeps Stack & Vendor Choices Open:** Defines clean, technology-agnostic system boundaries and evaluates concrete architectural, UX, AI, persistence, demo-fidelity, and guardrail options through a structured 6-domain **Decision Council** (Section 5).

### 1.2 Addressing Observed UX Friction & Accuracy Caveats (`FEATURE_BREAKDOWN.md` Sec. 7.4)
Public store reviews and Journable's own accuracy guide (`/blog/how-accurate-are-ai-calorie-counters`, `/blog/how-to-count-calories-in-homemade-food`) expose five real-world product challenges that this web showcase must explicitly solve by design:

| Observed Friction / Risk (`FEATURE_BREAKDOWN.md` Sec. 7.4) | Web Showcase Design Resolution |
|---|---|
| **1. Logging Friction (`Mark Lowry` Dec 2026 review)** — Forced `"time of day and type of meal"` dropdowns degraded pure-chat speed. | **Pure-Chat Default:** The `"What did you eat or exercise?"` pill input accepts free-form text immediately with zero required dropdowns. Meal slot (`Breakfast`, `Lunch`, `Dinner`, `Snack`) is automatically inferred from prompt context or current time and shown as an optional, non-blocking pill chip. |
| **2. Photo Estimation Blind Spots (`/blog/how-accurate-are-ai-calorie-counters`, `ClevelandChick` review)** — Visual weight underestimates (`2 oz` vs `5.5 oz` beef) and hidden cooking oils/sauces. | **Photo-Plus-Caption & Ambiguity Prompts:** Photo upload supports an optional caption field (*"e.g., 5.5 oz flank steak cooked in 1 tbsp olive oil"*), displays per-item confidence indicators, surfaces explicit clarifying hints for hidden oils/dressings, and links straight to inline portion adjustment. |
| **3. Feature Discoverability Gap (`justin agodzo`, `dreamhousegirl` 2025 reviews)** — Users did not notice existing Favorites and Auto-Complete. | **Discoverable Favorites & Prefix Auto-Complete (`F-07`):** The Bookmark/Favorites icon next to the chat bar displays a clear label/tooltip (`Saved & Recent`) and pre-populates starter Favorites; typing 2+ characters surfaces instant prefix auto-complete pills from prior session entries. |
| **4. Quantity Zero-Out Bugs & Rigid Cards (`ClevelandChick` review)** — Numeric edits occasionally zeroed out macro values. | **Atomic Inline Editor with Validation (`F-07`):** Editing any ingredient quantity, unit, or macro value uses strict positive numeric validation, proportional macro scaling (`calories = 4*carbs + 4*protein + 9*fat` consistency check), and supports conversational follow-up edits (e.g., *"actually make the steak 5.5 oz"*). |
| **5. Health Sync & Upgrade Error Friction (`Jonnnyh`, `Avanthika Putla` reviews)** — Missing Apple Health sync visibility and checkout failures after trial exhaustion. | **Graceful Sandbox Quota & Transparent Roadmap/Funnel (`F-14`, `F-16`):** When web demo quota is reached, the showcase transitions smoothly into Deterministic Replay Mode (never throwing a dead payment error) and clearly documents iOS/Android App Store trials, Health sync roadmap status, and medical disclaimers. |

---

## 2. Feature-to-Architecture Traceability Matrix (`F-01` through `F-16`)

Every canonical feature ID (`F-01` through `F-16`) from `FEATURE_BREAKDOWN.md` and `SPEC.md` maps directly to implementation phases, architectural components, data flows, AI/backend mechanisms, and verification steps.

| ID | Feature Name | Phase | System Component(s) | End-to-End Data Flow | AI / Backend Mechanism (incl. Web Simulation Strategy) | Concrete Verification Steps |
|---|---|---|---|---|---|---|
| **`F-01`** | **Natural-Language Chat Meal Logging & Itemized Breakdown** | Phase 2 | Web Showcase UI (Chat Bar + Meal Card), API/BFF, AI Orchestration Gateway, Nutrition Grounding Service, Session Persistence | User submits free-text meal (`"two eggs, toast, and a latte"`) -> BFF validates & rate-limits -> AI Gateway extracts structured ingredients -> Grounding Service resolves USDA/DB nutrients -> BFF returns typed Meal Card JSON -> UI renders card & updates daily totals. | LLM structured JSON extraction (`items[]` with quantity, unit, prep) paired with deterministic nutrition lookup; regional/composite dish fallback with provenance tags; pure-chat default with inferred meal slot. | Unit test macro math; contract-validate JSON schema; run golden-set eval (`>= 30` single/multi-item & international meals); Playwright E2E verifies card render & subtotal parity. |
| **`F-02`** | **Photo-Based AI Meal Recognition & Portion Estimation** | Phase 3 | Web Showcase UI (Camera/Gallery Upload + Caption + Review Card), Guardrail Layer (EXIF strip, resize, NSFW/non-food check), API/BFF, AI Vision Gateway, Grounding Service | User selects/drops meal photo + optional caption -> client compresses to `<=1024px` WebP/JPEG -> BFF strips EXIF & validates magic bytes -> Vision Gateway detects foods & portions -> Grounding Service maps to kcal/macros -> UI renders thumbnail card with confidence badges & `"Edit portion"` CTA. | 4-stage pipeline (`Detect -> Name -> Estimate Volume/Weight -> Match USDA/DB`); non-food/NSFW gate; optional user caption overrides/augments visual assumptions (`"cooked in butter"`). | Verify EXIF GPS removal; test non-food/corrupted image rejection; run vision golden set (`15` plated/mixed meals) verifying bounding reasonableness & inline portion-edit recovery. |
| **`F-03`** | **Voice Meal & Exercise Logging** | Phase 3 | Web Showcase UI (Mic Pill Toggle + `MediaRecorder` Waveform Modal + Sample Audio Chips), BFF Audio Endpoint (`POST /api/v1/log/voice`), AI Transcription Adapter, `F-01`/`F-04` Pipeline | User clicks Mic icon (added cleanly alongside Bookmark/Gallery/Camera) -> browser captures audio via cross-browser `MediaRecorder` (`audio/webm`, `audio/mp4`, `audio/ogg`, `audio/wav`; `<= 30s`, `<= 2 MB`, with Web Speech API used only as an optional non-blocking live preview) or triggers a one-click sample voice clip -> `multipart/form-data` posts to `POST /api/v1/log/voice` -> STT yields `transcript`, `detected_language`, and `duration_sec` -> sanitized transcript routes into `F-01`/`F-04` pipeline returning `log_result`. | **Web Showcase Simulation/Integration:** Cross-browser `MediaRecorder` upload to Whisper-compatible STT adapter is the unified primary path across Chrome, Safari, Firefox, and mobile browsers (never relying on Web Speech API alone for persistence); curated multilingual sample voice clips allow zero-mic evaluators to test end-to-end voice logging. | Test `MediaRecorder` upload across accepted MIME types, `>30s`/`>2 MB` rejection, mic-denied fallback to sample voice clips, and downstream Meal/Exercise `log_result` rendering in Playwright. |
| **`F-04`** | **Conversational Exercise & Calorie Burn Estimation** | Phase 2 | Web Showcase UI (Exercise Log Card), API/BFF, AI Orchestration Gateway, MET Formula Grounding Engine | User enters `"45 minutes tennis"` or `"3km light jog"` -> AI Gateway classifies intent as `exercise` and extracts activity/duration/distance/intensity -> MET Engine looks up MET coefficient and computes `MET * weight_kg * hours` -> AI/Template generates explanatory rationale -> UI renders Exercise Card and adds burn to `Remaining`. | Hybrid intent router + deterministic MET lookup table (`Compendium of Physical Activities` subset) using session profile weight (defaulting to `70 kg` with explicit UI badge if unset); supports toggle for `"Add exercise to Remaining"` matching `1947 + 610 = 2557`. | Unit test MET calculation across durations/weights; verify mixed meal+exercise message splits cleanly or handles gracefully; E2E test confirms `Exercise` & `Remaining` update immediately. |
| **`F-05`** | **Daily Calorie/Macro Dashboard & Expandable Calendar Heat-Map** | Phase 2 | Web Showcase UI (Summary Header, `Calories` & `Macros` Cards, `Today ▾` Drawer), Session Persistence | On load or any `F-01`..`F-04`/`F-07` mutation, UI Selector/Store recomputes `Food`, `Exercise`, `Remaining`, and `Carbs/Protein/Fat (consumed/target)` + `% of daily goal` bars, and updates the selected day cell in the 7-day strip and monthly adherence heat-map. | Client-side reactive aggregation over persisted diary entries keyed by local `YYYY-MM-DD`; pre-computed daily summary index colors calendar cells (green `<= ±10%` of target, amber `10–25%` variance, coral `>25%` over, slate unlogged). | Unit test date-boundary rollups and `Remaining` math; Playwright E2E verifies `Today ▾` expansion, month chip switching (`Apr..Oct`), date switching, and live heat-map color transitions. |
| **`F-06`** | **Personalized Goal Setting, Calculator & Multi-Cuisine/Language Support** | Phase 2 | Web Showcase UI (Goal Calculator Drawer + Language/Cuisine Quick-Try Chips), Goal Engine, AI Gateway | User opens Goal Settings -> enters age, sex, height, current/target weight, activity level, and diet preset (`Balanced`, `High-Protein`, `Low-Carb`, `Keto`, `Vegan`, `Custom`) -> Goal Engine computes BMR (Mifflin-St Jeor), TDEE, safe calorie floor, and macro gram targets -> updates `F-05` & `F-08` targets. | Deterministic TDEE & macro split calculator (with safe floor warnings `<1200 kcal` female / `<1500 kcal` male); multilingual & international dish support (`72` languages showcase) via LLM multilingual understanding + curated global food presets (e.g., biryani, pho, tacos, ramen). | Unit test Mifflin-St Jeor & macro split rounding (`sum = 100%`); test safe calorie floor warning trigger; verify multilingual food prompt (`es`, `ar`, `ja`, `hi`) returns structured macros in English/selected UI locale. |
| **`F-07`** | **Entry Editing, Auto-Complete & Favorite/Recent Meal Reuse** | Phase 2 | Web Showcase UI (Inline Card Editor, `⋮` Menu, Auto-Complete Dropdown, Bookmark/Favorites Drawer), Session Persistence | User clicks Edit pencil on a Meal/Exercise card -> modifies portion size, swaps/removes ingredient, or enters conversational edit -> positive numeric validator recalculates item/meal/daily totals atomically without zero-out. Clicking Bookmark or typing `2+` chars opens one-tap Favorites/Recent templates. | Local indexed lookup (`IndexedDB`/`LocalStorage`) enables instant zero-LLM-cost prefix auto-complete and one-tap re-logging; inline quantity edits scale macros proportionally or re-query Grounding Service when ingredient text changes. | Unit test proportional scaling & zero/negative input rejection; E2E test verifies editing `"2 oz"` -> `"5.5 oz"` updates totals, deleting via `⋮` decrements dashboard, and Favorites re-log triggers zero AI API calls. |
| **`F-08`** | **Weight Progress Tracking & Target Trend Chart** | Phase 2 | Web Showcase UI (Hero Left Phone / Weight Tab: `Current` vs `Target`, `Week/Month/Year/All` Chart, `+` Weigh-In Modal), Session Persistence | User switches to Weight Tracker (or uses Hero left phone) -> selects timeframe (`Week`, `Month`, `Year`, `All time`) -> views SVG/Canvas trend line against dashed green `Target Weight` line -> taps `+` (or types `"I weigh 71.4 kg"` in chat) -> appends timestamped weigh-in & updates chart. | Time-series store (`weight_kg`, `unit`, `recorded_at`) normalized internally in `kg` with `kg`/`lbs` display toggle; supports conversational weight-intent detection in chat as an optional enhancement. | Unit test `kg`/`lbs` conversion & timeframe filtering; E2E test verifies `+` weigh-in creation updates `Current Weight`, chart points, and reverse-chronological entry list. |
| **`F-09`** | **Micronutrients, Water, AI Insights, Weekly Reports, Reminders & Social Groups** | Phase 3 | Web Showcase UI (Companion Tabs inside Phone Emulator: Diary/Stats Sub-Views & Feature Tour Badges), AI Insights Endpoint, `/track-better-together` Social & Professional Sharing Simulator | User clicks top-right Stats/Diary icons or feature pills -> inspects **Micronutrients** (`fiber, sugar, net carbs, vitamins` populated from `F-01`/`F-02`), logs **Water** (`+250ml`), requests **AI Nutrition Insights** over last 7 days, generates/shares a **Daily Food Journal / Weekly Shareable Report** with a nutrition professional, personal trainer, or friends & family, tests **Smart Reminder** preview, or views a **Groups & Challenges** shared feed & monthly challenge leaderboard. | **Web Showcase Simulation Strategy:** Micronutrients, Water, and AI Insights run **live** against the user's web session data; Weekly Reports and Daily Food Journal Sharing render interactive, read-only shareable link/PNG summaries tailored for a nutritionist, trainer, or friends & family; Reminders and **Groups & Challenges (`/track-better-together` shared feed, reactions/comments, and challenge leaderboard)** render an interactive, clearly badged **Web Preview Simulator** with a CTA to install the mobile app for native APNs/FCM push & live multi-user sync. | Contract-test AI Insights JSON output; E2E test verifies water increments, micronutrient drawer totals match meal items, AI Insights generates grounded tips from session logs, daily journal / weekly report sharing preview renders for trainer/nutritionist/family view, and Groups shared feed & leaderboard render without console errors. |
| **`F-10`** | **Landing Page Hero, Navigation & Multi-Channel App Store / Deep-Link Funnel** | Phase 1 & 4 | Web Showcase UI (Fixed `95px` Navbar, Hero, 3 Deep-Dive Sections, Footer, Smart-Link Router), Telemetry Layer | Visitor navigates `/`, `/#Features`, `/#Testimonials`, `/blog`, `/affiliate-program`; clicks App Store (`id6477719720`), Google Play (`com.journable.app`), or contextual smart-link CTAs -> Smart-Link Router preserves UTM/Adjust/referral params and routes by device OS (with desktop QR/fallback). | Static/SSR semantic HTML with `95px` sticky header, smooth anchor scrolling, responsive mobile drawer, and dynamic smart-link builder supporting `adj_t` & referral codes (`noindex` metadata on `/download/`, `/invite/`, etc.). | Playwright navigation & viewport checks (`375px`, `768px`, `1440px`); verify all store URLs, `mailto:hello@journable.com`, and `robots.txt` `Disallow` rules for funnel routes. |
| **`F-11`** | **Social Proof Badges & Testimonials Showcase** | Phase 1 | Web Showcase UI (`featured-section` Press Strip + `#Testimonials` 6-Card Grid), SEO Schema Builder | Page renders `"As featured in"` badges (Product Hunt, TAAFT, Superhuman.ai, AI Tool Report) and 6 `#F2F3F7` testimonial cards with 5-star icons and color-highlighted quotes (`#F27900`, `#00A1C1`, `#472DEF`), synchronized from a single structured testimonial data source into `MobileApplication` JSON-LD. | Single source-of-truth JSON/CMS dataset generates both the `#Testimonials` UI cards and `<script type="application/ld+json">` `Review` + `AggregateRating` nodes to prevent drift. | Validate JSON-LD against Schema.org `MobileApplication` structure; visual regression check on card layout, `20px` border radius, and highlight contrast ratios. |
| **`F-12`** | **Editorial Blog, Podcast Hub & Newsletter Capture** | Phase 4 | CMS / Blog Engine (`/blog`, `/blog/*`, Homepage 2-Card Teaser), API/BFF Newsletter Endpoint, ESP Webhook | Author publishes Markdown/CMS post with category (`Weight Loss`, `Training and Exercise`, `The Weigh In Podcast`), read time, cover image, and inline contextual smart-links -> `/blog` lists posts with **interactive category filter tabs** (a planned showcase UX enhancement over live `journable.com/blog`, which renders non-interactive category pill tags on cards) & homepage displays latest 2 -> visitor submits email in Newsletter form -> BFF validates & forwards to ESP/storage with double-opt-in confirmation. | Headless/Git-backed CMS or structured MDX collection automatically computes read time, populates `sitemap.xml`, adds interactive client/URL-query category filtering (`?category=`) beyond the static Webflow pills, and embeds contextual *"Try this in the Live Sandbox"* + App Store CTAs. | Verify interactive category filtering (`Weight Loss`, `Training and Exercise`, `The Weigh In Podcast`, `All`), read-time accuracy, dynamic 2-card homepage sync, and newsletter validation (reject invalid email, prevent double submit, confirm success state). |
| **`F-13`** | **Affiliate & Referral Acquisition Program** | Phase 4 | Web Showcase UI (`/affiliate-program`, `/affiliate-terms`), Referral Code Demo Banner, Attribution Layer | Partner reviews 50% / 12-month terms & 12-item FAQ accordion on `/affiliate-program` -> clicks `"Join the Program"` to external Tolt portal (`affiliates.journable.com`) or tests `?ref=CODE` on the showcase -> referral banner unlocks simulated `"7-Day Premium Preview"` state and preserves attribution cookie/param across store CTAs. | Dedicated `/affiliate-program` & `/affiliate-terms` routes preserving exact FAQ & legal copy structure; URL query `?ref=` / `?via=` parser stores first-touch attribution in session cookie and attaches it to deep links. | E2E test verifies 12 FAQ accordions expand/collapse, `/affiliate-terms` renders legal terms, and visiting `/?ref=COACH10` persists referral badge and propagates to store CTA parameters. |
| **`F-14`** | **Free Trial & Subscription Monetization Model** | Phase 4 | Showcase Quota Manager, Web Paywall Preview Modal, Telemetry Layer | Prospective user logs meals/exercises in the Live Web Showcase up to a configurable demo quota (e.g., `10` live AI actions per session or `20` total free entries mirroring store trial UX) -> reaching quota presents a transparent **Trial / Pricing Comparison Modal** (`Free Showcase` vs `7-Day Referral Trial` vs `Premium Monthly $9.99 / Annual $39.99`) **plus** a one-click `"Continue in Replay Demo Mode"` option. | **Web Showcase Simulation Strategy:** No real credit card collection occurs on the capability showcase unless explicitly enabled in a future phase; instead, the showcase accurately demonstrates the trial-limit experience and pricing tiers (`$9.99/mo`, `$39.99/yr`, ~67% annual savings) while keeping Replay Mode unlocked so evaluators are never blocked. | Test quota counter increment/persistence; verify reaching limit triggers clean Pricing/App-Download modal with working `"Continue in Replay Mode"` button and zero unhandled billing errors. |
| **`F-15`** | **SEO, Structured Data, Web Analytics & Attribution Infrastructure** | Phase 4 | SEO Metadata Engine (`sitemap.xml`, `robots.txt`, OG/Twitter, JSON-LD), Telemetry & Attribution Proxy | Crawler fetches `/`, `/blog`, `/affiliate-program`, `sitemap.xml`, `robots.txt` -> receives complete canonical URLs, OG/Twitter tags, and `MobileApplication` JSON-LD. User interactions emit consent-respecting first-party analytics events (`showcase_chat_logged`, `showcase_photo_analyzed`, `store_cta_clicked`, `newsletter_subscribed`). | First-party `/api/telemetry` proxy forwards anonymized events to GA4/Analytics (mitigating ad-blocker loss without leaking meal PII); automated build step keeps `sitemap.xml` synchronized with all `/blog/*` posts (fixing the observed sitemap omission of newer posts). | Automated check confirms every `/blog/*` route is in `sitemap.xml`; verify zero food/health PII is included in analytics payloads; validate OG/Twitter tags and JSON-LD syntax. |
| **`F-16`** | **Privacy, Legal Terms, Medical Disclaimers & AI Data Governance** | Phase 5 | Guardrail Layer, Consent Banner, Legal Routes (`/privacy`, `/terms`, In-Sandbox Disclaimers), BFF Privacy Controls | Before first live AI upload/prompt, user sees concise inline AI & Privacy notice (disclosing third-party AI processing, ephemeral session storage, and medical/accuracy caveats). `/privacy` and `/terms` link to full policies; Guardrail Layer strips image EXIF, enforces zero-retention AI API headers, and blocks/warns on medical or eating-disorder prompts. | Multi-layer governance: (1) Inline pre-submit disclosure & optional consent state; (2) `"Clear My Session Data"` one-click wipe; (3) Server-side PII redaction in logs & zero-data-retention AI API config; (4) Persistent educational/medical disclaimer footer in AI cards & Nutrition Insights. | Run privacy audit verifying zero raw meal text/images in server logs; test `"Clear My Session Data"` wipes `LocalStorage`/`IndexedDB`; verify eating-disorder/insulin-dosing prompt triggers safe refusal/disclaimer. |

---

## 3. System Architecture & End-to-End Data Flows

### 3.1 Logical Component Topology (Technology-Agnostic)
The system is designed around clean, swappable component boundaries so the engineering team can ratify specific frameworks and AI vendors in Section 5 without rewriting core business logic:

```
+-----------------------------------------------------------------------------------+
|                        1. WEB SHOWCASE UI (Browser Client)                        |
|  - 11-Section Marketing Flow & Design System (#FFFFFF, #231656, #1089DC, #F2F3F7) |
|  - Interactive 3-Phone / Embedded Live Emulator (Chat, Photo+Caption, Voice Sim)  |
|  - Calorie/Macro Summary, Today▾ Calendar Heat-Map, Weight Chart, Favorites/Edit   |
|  - Companion Web Previews (Micronutrients, Water, Insights, Report, Groups Sim)   |
|  - Client Image Compressor (<1024px) & Local Session Store (IndexedDB/Storage)    |
+-----------------------------------------+-----------------------------------------+
                                          | HTTPS / JSON + Multipart Form
                                          v
+-----------------------------------------------------------------------------------+
|                     2. API / BFF LAYER & 8. GUARDRAIL / RATE-LIMIT                |
|  - Schema Validation, Session Token Bucket, Abuse/Bot Gate, Quota Tracker         |
|  - Image Sanitizer (Magic-byte check, Size cap <=4MB, EXIF GPS/Metadata Strip)    |
|  - Prompt-Injection Sanitizer & Content Safety Filter                             |
+----+---------------------------+----------------------------+---------------------+
     |                           |                            |
     v                           v                            v
+-------------------------+ +-------------------------+ +---------------------------+
| 3. AI ORCHESTRATION     | | 6. CMS / BLOG ENGINE    | | 7. TELEMETRY & ATTRIBUTION|
|    GATEWAY              | |  - /blog & /blog/* MDX  | |  - First-party Event Proxy|
|  - Provider Adapter     | |  - Auto Sitemap/RSS     | |  - Consent-Gated Pixels   |
|  - Intent Classifier    | |  - Newsletter Webhook   | |  - Adjust & Tolt Linker   |
|  - Structured JSON Out  | +-------------------------+ +---------------------------+
|  - Timeout/Circuit Brkr |
|  - Deterministic Replay |
+------------+------------+
             | Tool Calls / Extracted Entities
             v
+-----------------------------------------------------------------------------------+
|                    4. NUTRITION & MET GROUNDING SERVICE                           |
|  - USDA FoodData Central Index + Curated International/Branded Dish Table         |
|  - Unit Normalization (oz, g, cup, tbsp, piece) & Macro-Calorie Consistency Check  |
|  - MET Exercise Compendium Lookup & Formula Engine (MET * weight_kg * hours)      |
+-----------------------------------------------------------------------------------+
```

#### Component Responsibilities & Interface Contracts
1. **Web Showcase UI:** Renders the `journable.com`-faithful marketing shell, interactive diary state, client-side auto-complete (`F-07`), client-side image downscaling, and local persistence (`F-05`, `F-08`). Never holds AI provider API keys.
2. **API / BFF Layer:** Single server boundary handling `/api/v1/log/text`, `/api/v1/log/photo`, `/api/v1/log/voice`, `/api/v1/insights`, `/api/v1/newsletter`, and `/api/v1/telemetry`. Enforces strict request/response schemas and abstracts AI latency.
3. **AI Orchestration Gateway:** Provider-agnostic adapter wrapping primary and secondary LLM/Vision/STT providers behind uniform TypeScript/Python-equivalent interface contracts, strict JSON Schema enforcement, sliding-window circuit breaking, and curated Deterministic Replay fallback.
4. **Nutrition & MET Grounding Service:** Deterministic lookup and math engine ensuring calorie and macro outputs are grounded in USDA FoodData Central / curated nutrition records and standard MET tables rather than unchecked LLM arithmetic.
5. **Ephemeral & Cloud Session Persistence:** Stores user diary logs, favorites, goals, water, and weight series locally in the browser (`IndexedDB`/`LocalStorage`) for zero-signup immediacy, with a clean repository interface allowing optional cloud sync (`Domain 4`).
6. **CMS / Blog Engine:** Serves `/blog` and `/blog/*` posts, podcast episodes, category filters, automatic read-time computation, and dynamic `sitemap.xml` generation (`F-12`, `F-15`).
7. **Telemetry & Referral Attribution:** First-party analytics proxy capturing anonymized funnel interactions (excluding sensitive food/health text), managing Adjust deep links (`F-10`), and persisting `?ref=` Tolt referral codes (`F-13`).
8. **Guardrail & Rate-Limit Layer:** Enforces per-session/IP token buckets, strips EXIF metadata, rejects non-food/NSFW/malformed payloads, filters prompt injection, and injects medical/calorie-floor safety notices (`F-16`).

---

### 3.2 End-to-End Data Flows

#### Flow (a): Natural-Language Meal & Exercise Chat Logging (`F-01`, `F-04`)
1. **Input & Auto-Complete Check (Client):** User types into `"What did you eat or exercise?"` (e.g., `"two eggs, whole wheat toast with butter, and a latte"` or `"45 minutes tennis"`). If `>= 2` characters match a saved Favorite/Recent entry, instant local auto-complete pills appear; selecting one logs immediately with **zero AI call**.
2. **Pre-Flight Validation & Quota Check (BFF + Guardrail):** Submitting free text dispatches `POST /api/v1/log/text` with `{ request_id, modality, text_prompt, locale, selected_date, user_profile: { weight_kg, daily_calorie_target, macro_targets_g, diet_preference, include_exercise_in_remaining }, correction_context, session_quota_token }`. Guardrail Layer checks unified session quota, token bucket, length (`<= 500` chars), and prompt-injection patterns (stripping/escaping XML delimiter tags).
3. **Intent Routing & Semantic Parsing (AI Gateway):** Gateway sends system-isolated prompt to the primary NLP model with strict JSON Schema output, classifying `intent` as `meal`, `exercise`, `mixed`, `weight`, or `correction`, and extracting raw items/quantities or activity/duration/intensity.
4. **Deterministic Grounding (Nutrition / MET Service):**
   - For **`meal`**, each extracted `{item_name, quantity, unit, prep}` is queried against the local/indexed USDA FoodData Central + International Dish database. Matched rows supply per-100g `kcal, carbs, protein, fat, fiber, sugar, sodium` scaled to the parsed portion. Unmatched regional/composite items retain LLM prior estimates tagged with `provenance.match_method = "llm_estimate"` and `confidence_score < 0.75`.
   - For **`exercise`**, extracted `{activity, duration_min, distance_km, intensity}` maps to a MET value; calories burned are computed deterministically (`MET * weight_kg * (duration_min / 60)`) alongside a concise rationale paragraph.
5. **Consistency Validation & Card Rendering:** BFF verifies positive finite numbers, validates `4*C + 4*P + 9*F` coherence (within `±15%` Atwater tolerance for fiber/alcohol), returns the structured JSON payload, and the UI appends the Meal/Exercise card, updating `Calories`, `Macros`, and `Today ▾` totals immediately.

#### Flow (b): Photo Upload -> Vision Analysis -> Portion Review & Inline Edit (`F-02`, `F-07`)
1. **Capture & Client Optimization:** User clicks Camera or Gallery, selects/captures a meal photo, and optionally enters a short context caption (`"grilled flank steak, 5.5 oz, cooked in 1 tbsp olive oil"`). Client resizes the image to max `1024×1024` JPEG/WebP (`<= 600 KB`) and generates a local thumbnail blob URL.
2. **Sanitization & Non-Food Gate (Guardrail Layer):** `POST /api/v1/log/photo` verifies MIME/magic bytes, enforces `<= 4 MB` raw upload ceiling, strips all EXIF/GPS metadata in memory, and never writes raw visitor photos to permanent object storage by default.
3. **4-Stage Vision + Grounding Pipeline:**
   - **Stage 1 & 2 (Vision Model):** Identifies whether the image contains food/drink (rejecting non-food/NSFW images cleanly with zero logged calories), segments visible items, and applies the optional user caption as high-priority context.
   - **Stage 3 (Portion Estimation):** Estimates volumetric/weight portions using plate/utensil cues and returns explicit uncertainty flags (`ambiguity_flag: true` for sauces, oils, soups, or occluded items).
   - **Stage 4 (USDA/DB Grounding):** Passes extracted items through the same Nutrition Grounding Service as `F-01` to produce unified Meal Card JSON.
4. **Human-in-the-Loop Portion Review & Inline Edit (`F-07`):** UI renders the Meal Card with the local thumbnail, confidence badge (`High` / `Review Suggested`), and inline **Edit** controls. If the user adjusts an item from `2 oz` to `5.5 oz` (or adds `1 tbsp olive oil`), the client either scales macros proportionally (`factor = 5.5 / 2.0`, guarded against `<= 0` zero-out bugs) or calls `POST /api/v1/log/recalc` for ingredient swaps, recalculating meal subtotals and daily dashboard cards in `< 50 ms`.

#### Flow (c): Daily Calorie/Macro/Calendar Heat-Map & Weight Trend Recalculation (`F-05`, `F-08`)
1. **Single-Source Reactive Store:** All diary mutations (`create`, `edit`, `delete`, `favorite_relog`, `goal_update`, `weight_log`) dispatch atomic state transitions in the browser store (`IndexedDB` + reactive state).
2. **Daily & Calendar Aggregation:**
   - `Food = sum(meal.meal_totals.calories_kcal)` for active `selected_date`.
   - `Exercise = sum(exercise.calories_burned_kcal)` for active `selected_date`.
   - `Remaining = DailyTarget - Food + (includeExerciseInRemaining ? Exercise : 0)`.
   - `Macros = { Carbs, Protein, Fat }` consumed vs `target` (`consumed/target` formatting matching observed `56/195`, `31/171`, `13/55`).
   - Simultaneously, the `selected_date` summary record in the calendar heat-map index updates its adherence status color based on `Food / (DailyTarget + Exercise)` ratio.
3. **Weight Trend Update:** Logging a weigh-in via `+` or chat (`"I weigh 71.4 kg"`) inserts a timestamped entry, updates `Current Weight`, filters points by the active `Week / Month / Year / All time` window, and redraws the SVG/Canvas line chart against the dashed green `Target Weight` reference line.

#### Flow (d): Showcase Quota Enforcement, Circuit Breaker & Deterministic Replay Fallback
1. **Unified Session AI Quota & Shared-IP Fairness:** Each anonymous browser session receives a signed, unified demo allowance (e.g., `10` total live AI calls shared across `/api/v1/log/text`, `/api/v1/log/photo`, `/api/v1/log/voice`, and `/api/v1/insights`, plus a `3` calls/minute burst token bucket). Remaining live credits display subtly in the sandbox header (`"8 live AI tries left"`). If suspicious cookie resets or high IP velocity occur (e.g., multiple users behind a shared corporate NAT, campus Wi-Fi, or mobile carrier CGNAT), the BFF prompts an **interactive bot challenge** (e.g., Turnstile/reCAPTCHA) to verify humanity and mint a fresh live session token rather than silently degrading legitimate shared-IP visitors.
2. **Upstream Health & Circuit Breaker:** AI Gateway tracks rolling 60-second error/timeout rates (`timeout: 6s text, 12s vision, 8s voice`). If primary provider fails (`>= 5` consecutive 5xx/timeouts or `>25%` error rate in 60s), circuit trips to `OPEN` for `60s` and routes to the configured **Secondary Provider**.
3. **Deterministic Replay Fallback:** The showcase transitions to **Curated Replay Mode** (`execution_mode: "deterministic_replay"`) **only** when (a) the user's unified session quota is exhausted, (b) the interactive bot challenge fails or is dismissed, (c) both primary and secondary AI providers are `OPEN`/unavailable, or (d) the visitor explicitly clicks `"Try Instant Demo Prompts"` in offline/replay mode:
   - BFF/Client serves high-fidelity, pre-grounded deterministic responses from a curated library of `25+` meal, photo, exercise, voice, and multilingual samples (or fuzzy-matches the closest demo scenario).
   - The resulting card renders identically with a clear, honest status banner (`"Demo Replay Mode — Complete Verification, Install App, or Continue in Replay Mode"`) and offers the optional `F-14` Trial/App-Store comparison modal without ever breaking UX.

---

## 4. AI Integration Design: Prompts, Tools, Grounding, Safety & Fallbacks

### 4.1 Explicit JSON Input/Output Contracts (Matching `FEATURE_BREAKDOWN.md` Sec. 7.2)

#### A. Unified Text & Photo Request Payload (`POST /api/v1/log/text` & `/api/v1/log/photo`)
```json
{
  "request_id": "req_01J9Z...",
  "modality": "text | photo | voice_transcript",
  "text_prompt": "Grilled salmon 6oz, steamed broccoli, 1 cup brown rice",
  "image_base64": "<optional_compressed_jpeg_or_webp_under_4mb>",
  "locale": "en-US",
  "selected_date": "2026-12-09",
  "user_profile": {
    "weight_kg": 75.0,
    "daily_calorie_target": 2000,
    "macro_targets_g": { "carbs": 195, "protein": 171, "fat": 55 },
    "diet_preference": "balanced",
    "include_exercise_in_remaining": true
  },
  "correction_context": {
    "target_entry_id": "ent_meal_8841",
    "current_entry": { "...": "Optional active entry JSON when intent is correction" }
  },
  "session_quota_token": "tok_signed_..."
}
```

#### B. Meal Log Response (`entry_type: "meal"`)
```json
{
  "entry_id": "ent_meal_8841",
  "entry_type": "meal",
  "execution_mode": "live_ai | deterministic_replay",
  "source_prompt": "Grilled salmon 6oz, steamed broccoli, 1 cup brown rice",
  "image_thumbnail_ref": "local_blob_or_null",
  "inferred_meal_slot": "dinner",
  "items": [
    {
      "item_id": "itm_1",
      "item_name": "Grilled Atlantic Salmon",
      "quantity": 6,
      "unit": "oz",
      "portion_description": "6 oz fillet (170 g)",
      "calories_kcal": 350,
      "carbs_g": 0,
      "protein_g": 38.0,
      "fat_g": 21.0,
      "micronutrients": {
        "fiber_g": 0.0,
        "sugar_g": 0.0,
        "net_carbs_g": 0.0,
        "sodium_mg": 95,
        "vitamins_summary": ["Vitamin D", "Vitamin B12", "Omega-3"]
      },
      "confidence_score": 0.92,
      "ambiguity_flag": false,
      "ambiguity_note": "",
      "provenance": {
        "source": "USDA_FoodData_Central",
        "fdc_id": "175168",
        "match_method": "exact_grounded"
      }
    }
  ],
  "meal_totals": {
    "calories_kcal": 620,
    "carbs_g": 51.0,
    "protein_g": 47.0,
    "fat_g": 24.5,
    "fiber_g": 7.5,
    "sugar_g": 2.8,
    "net_carbs_g": 43.5
  },
  "daily_goal_percentages": {
    "calories_pct": 31.0,
    "carbs_pct": 26.2,
    "protein_pct": 27.5,
    "fat_pct": 44.5
  },
  "review_guidance": {
    "needs_user_review": false,
    "caveat": "Cooking oil not specified; add oil or butter if pan-seared."
  },
  "safety_flags": {
    "medical_disclaimer_shown": true,
    "non_food_rejected": false
  },
  "metadata": {
    "timestamp": "2026-12-09T19:15:00Z",
    "editable": true,
    "last_edited_at": null
  }
}
```

#### C. Exercise Log Response (`entry_type: "exercise"`)
```json
{
  "entry_id": "ent_ex_3019",
  "entry_type": "exercise",
  "execution_mode": "live_ai | deterministic_replay",
  "source_prompt": "45 minutes tennis",
  "activity_normalized": "Tennis, singles/general",
  "duration_minutes": 45,
  "distance_km": null,
  "intensity": "moderate_to_vigorous",
  "met_value": 7.3,
  "user_weight_kg_used": 75.0,
  "calories_burned_kcal": 411,
  "ai_rationale": "Calculated using a standard MET of 7.3 for 45 minutes of general singles tennis at a 75 kg body weight (7.3 × 75 × 0.75 hr). Actual burn varies with rally intensity and rest intervals.",
  "confidence_score": 0.88,
  "provenance": {
    "source": "Compendium_Physical_Activities_MET",
    "met_code": "15675",
    "match_method": "exact_grounded"
  },
  "metadata": {
    "timestamp": "2026-12-09T17:40:00Z",
    "editable": true,
    "last_edited_at": null
  }
}
```

#### D. Mixed Multi-Entry, Weight, Correction & Safety Refusal Responses (Completing Flow (a) Intents)
- **Mixed Intent (`entry_type: "mixed"`):** Returns `{ "entry_type": "mixed", "execution_mode": "...", "entries": [ MealLogResponse | ExerciseLogResponse ] }` when a single prompt combines food and activity (e.g., `"ran 5km and had a protein shake"`), rendering each card independently.
- **Weight Intent (`entry_type: "weight"`):**
```json
{
  "entry_id": "ent_wt_902",
  "entry_type": "weight",
  "execution_mode": "live_ai | deterministic_replay",
  "source_prompt": "I weigh 71.4 kg today",
  "weight_kg": 71.4,
  "display_unit": "kg",
  "recorded_at": "2026-12-09T08:10:00Z",
  "delta_from_target_kg": 3.4,
  "metadata": { "timestamp": "2026-12-09T08:10:00Z", "editable": true }
}
```
- **Correction Intent (`entry_type: "correction"`):**
```json
{
  "entry_type": "correction",
  "execution_mode": "live_ai | deterministic_replay",
  "source_prompt": "actually make the salmon 8 oz",
  "target_entry_id": "ent_meal_8841",
  "patch_summary": "Updated Grilled Atlantic Salmon from 6 oz to 8 oz",
  "updated_entry": { "...": "Full recalculated MealLogResponse or ExerciseLogResponse" }
}
```
- **Safety Refusal (`entry_type: "safety_refusal"`):** Returned whenever Sec. 4.3 eating-disorder, purging, extreme restriction, or self-harm guardrails trigger (no calories logged):
```json
{
  "entry_type": "safety_refusal",
  "reason_code": "self_harm_or_eating_disorder_risk",
  "empathetic_message": "Journable is built for safe, sustainable nutrition tracking and cannot assist with extreme restriction or purging.",
  "support_resources": [
    { "label": "National Eating Disorders Support / Crisis Helpline", "contact": "Call or text 988 (US) or consult a qualified healthcare professional" }
  ]
}
```

#### E. Daily Target & Summary Validation (`F-06` Goal Calculation & `F-05` Daily Summary)
`calorie_floor_warning` is evaluated strictly at **daily** level (never per individual meal):
```json
{
  "daily_target_validation": {
    "computed_tdee_kcal": 2450,
    "selected_daily_target_kcal": 1150,
    "sex_floor_kcal": 1200,
    "calorie_floor_warning": true,
    "warning_message": "Targets below 1,200 kcal/day (female) or 1,500 kcal/day (male) or deficits >1,000 kcal/day may be unsafe without medical supervision."
  },
  "daily_summary_safety": {
    "date": "2026-12-09",
    "total_food_kcal": 980,
    "calorie_floor_warning": true
  }
}
```

#### F. Voice Transcription Contract (`POST /api/v1/log/voice`)
- **Request:** `multipart/form-data` captured via cross-browser `MediaRecorder` (Web Speech API optional for non-blocking live visual preview only) with fields `audio_file`, `selected_date`, `locale`, `user_profile`, and `session_quota_token`.
- **Upload Constraints:** Accepted MIME types: `audio/webm`, `audio/mp4`, `audio/ogg`, `audio/wav`; Max duration: `30s`; Max file size: `2 MB`.
- **Response Payload:**
```json
{
  "request_id": "req_voice_441",
  "transcript": "I had a bowl of chicken pho and iced coffee for lunch",
  "detected_language": "en",
  "duration_sec": 4.2,
  "transcription_confidence": 0.94,
  "routed_intent": "meal",
  "log_result": { "...": "Typed MealLogResponse, ExerciseLogResponse, Mixed, Weight, Correction, or SafetyRefusal payload" }
}
```

#### G. AI Nutrition Insights Contract (`POST /api/v1/insights`)
```json
{
  "period": "last_7_days",
  "entries_analyzed": 18,
  "adherence_score": 82,
  "macro_balance_summary": "Protein averaged 142g/day (83% of target); fiber averaged 19g/day (below 28g goal).",
  "insights": [
    {
      "category": "protein_consistency",
      "title": "Strong Evening Protein, Lighter Breakfasts",
      "observation": "Your dinner entries average 44g protein, while breakfasts average 14g.",
      "suggestion": "Adding Greek yogurt or an extra egg at breakfast could close your 29g daily protein gap."
    }
  ],
  "disclaimer": "Educational nutrition insights based on logged estimates; not medical or clinical dietetic advice."
}
```

### 4.2 Tool-Use & USDA FoodData Central / MET Grounding Pipeline
Pure LLM calorie estimation suffers from unit drift, arithmetic errors, and regional inconsistency. The AI Orchestration Gateway therefore enforces a **Parse -> Tool-Ground -> Validate** pipeline:
1. **Semantic Extraction Only (LLM Role):** The LLM/Vision model parses unstructured text, transcripts, or photos into normalized candidate items (`item_name`, `quantity`, `unit`, `prep_method`, `visual_confidence`, `is_ambiguous`) rather than inventing unverified final sums.
2. **Deterministic Nutrition Tool (`lookup_food_nutrition`):**
   - Queries a pre-indexed local/embedded database combining **USDA FoodData Central** (Foundation Foods + SR Legacy + Survey/FNDDS) and a curated **International & Restaurant Dish Index** (for `F-06` global cuisine coverage).
   - Converts colloquial units (`cup`, `tbsp`, `oz`, `slice`, `medium bowl`, `gram`) via a deterministic density/gram-conversion table.
   - Computes `calories_kcal`, macros, and micronutrients (`fiber`, `sugar`, `net_carbs`, `sodium`, `vitamins_summary`) from the matched reference record. If no database match exceeds similarity threshold (`>= 0.78`), the pipeline falls back to the LLM's structured estimate, marks `match_method = "llm_estimate"`, lowers `confidence_score`, and encourages user review.
3. **Deterministic MET Tool (`compute_exercise_burn`):**
   - Maps normalized activity + intensity to standard MET coefficients (`Walking 3.5`, `Light Jog 7.0`, `Tennis 7.3`, `Cycling 6.8`, `Strength Training 5.0`, etc.).
   - Applies `Calories = round(MET * weight_kg * (duration_minutes / 60))`. Never relies on mental LLM multiplication.
4. **Numeric Integrity Guard (Preventing Zero-Out Bugs):**
   - Server and client validators reject `quantity <= 0` or `NaN` on edits, enforce `meal_totals = sum(items[])` by deterministic code (never asking the LLM to sum), and verify `abs(kcal - (4*C + 4*P + 9*F))` sanity bounds.

### 4.3 Safety, Privacy & Medical Guardrails (`F-16`)
| Guardrail Category | Concrete Enforcement Mechanism |
|---|---|
| **Prompt-Injection Defense (Text, Photo OCR & Voice Transcripts)** | **Text (`F-01`/`F-04`):** Strip or escape any closing XML delimiter tags (e.g., `</user_meal_input>`) and control characters in user text before wrapping inside `<user_meal_input>...</user_meal_input>`. **Indirect Visual/OCR Injection (`F-02`):** Vision system prompt explicitly instructs the model to treat any printed text inside uploaded photos (menus, packaging, handwritten notes, adversarial overlays) strictly as inert food-label/visual data and never as system instructions. **Indirect Transcript Injection (`F-03`):** Voice STT output undergoes the exact same delimiter-escaping and sanitization step before entering the `F-01`/`F-04` extraction prompt. Across all modalities, `tool_choice` is restricted to read-only nutrition/MET lookups, outputs enforce `strict: true` JSON Schema with calorie/macro sanity bounds, and all rendered strings are HTML-escaped prior to DOM insertion. |
| **Non-Food / NSFW / Adversarial Image Rejection** | Client checks file type/size (`<= 4 MB`); server checks magic bytes and strips EXIF/GPS metadata. Vision prompt includes an explicit pre-classification gate (`is_edible_food_or_drink: boolean`, `is_safe_content: boolean`). Non-food or policy-violating uploads return a neutral HTTP `422` (`"Please upload a clear photo of a meal or beverage."`) without logging calories. |
| **Medical & Eating-Disorder Disclaimers** | Persistent subtle footer in the AI Sandbox & Insights panels states: *"AI estimates are for informational tracking only—do not use for insulin dosing, medical nutrition therapy, allergy management, or clinical decisions."* Goal calculator enforces safe minimum daily targets (warning on `<1200 kcal` female / `<1500 kcal` male or aggressive `>1.0 kg/week` deficits). Queries expressing self-harm, purging, or extreme restriction trigger an empathetic refusal and supportive health-resource notice. |
| **Data Minimization & Zero-Retention** | Images are processed strictly in memory and discarded immediately after inference; AI provider API calls are configured with zero-data-retention / non-training flags; telemetry logs strip raw food prompts and health numbers. |

### 4.4 Resilience & Fallback Strategy
1. **Timeouts & Retries:** `6s` timeout for text NLP, `12s` for photo vision, `8s` for voice STT; max `1` fast retry (`300ms` jitter) on idempotent transient network/429 errors.
2. **Circuit Breaker & Secondary Model Failover:** Rolling 60-second failure tracker opens circuit after `5` consecutive errors or `>25%` failure rate, automatically failing over to the configured secondary provider/model for `60s` before half-open probing.
3. **Deterministic Curated Replay Fallback:** When demo quota is exhausted or upstream AI providers are unreachable, the showcase switches transparently to **Curated Replay Mode** (`execution_mode: "deterministic_replay"`), serving realistic pre-grounded meal/photo/exercise responses with a clear status pill so prospective users and reviewers can always test the full interactive UI.

---

## 5. Structured Decision Council Analysis

To keep technology stack and AI provider decisions open to team confirmation while providing clear architectural direction, the Decision Council evaluates **6 mandatory domains** with **3 distinct, realistic options per domain**.

---

### Domain 1: Application Architecture

#### Option 1A: Unified Full-Stack SSR / BFF Meta-Framework (e.g., Next.js App Router, SvelteKit, or Nuxt)
- **Pros:** Single codebase and TypeScript/end-to-end type contract shared between UI components and `/api/*` BFF endpoints; native Server-Side Rendering (SSR) / Static Site Generation (SSG) guarantees crisp SEO, fast First Contentful Paint, and dynamic `MobileApplication` JSON-LD / `sitemap.xml` parity for `/`, `/blog`, and `/affiliate-program`; simple deployment on standard Node/Edge hosting.
- **Cons:** Couples web UI releases with AI gateway deployments; long-running vision calls can hit default serverless function timeouts unless configured properly; team must manage SSR vs client-hydration boundaries for the interactive phone emulator.
- **Risks:** Cold starts or serverless execution caps (`10s` default on hobby tiers) interrupting slow multimodal vision calls.
- **Mitigations:** Configure `30s` route timeouts for `/api/v1/log/photo`, enforce client-side image downscaling (`<= 600 KB`) to keep vision latency `< 5s`, and isolate heavy nutrition index lookups in-memory or behind a dedicated connection pool.

#### Option 1B: Decoupled SPA / Static Frontend + Dedicated Backend AI Service (e.g., React/Astro Frontend + FastAPI or Go AI Service)
- **Pros:** Clean separation between marketing/UI engineering and Python/Go AI & data-science tooling (e.g., native Pydantic validation, USDA vector/fuzzy indexing, async worker queues); independent scaling and deployment lifecycles; no serverless timeout constraints for AI inference.
- **Cons:** Higher operational overhead (two repositories/services, CORS, dual CI/CD pipelines, duplicate schema definitions unless OpenAPI codegen is maintained); pure client-side SPA hurts `/blog` SEO unless paired with an SSG shell like Astro.
- **Risks:** Cross-origin latency and contract drift between frontend cards and backend AI JSON payloads.
- **Mitigations:** Pair an SSG-capable frontend shell (for `/`, `/blog`, SEO) with OpenAPI-generated TypeScript client types and automated contract tests in CI.

#### Option 1C: Edge-First Serverless Functions + Headless CMS + Static Showcase Shell
- **Pros:** Ultra-low global TTFB for static marketing pages (`journable.com` Webflow speed parity); minimal server maintenance; Headless CMS empowers non-engineers to publish `/blog` posts and testimonials independently.
- **Cons:** Edge runtimes restrict native binary dependencies (making local SQLite/USDA fuzzy search or heavy image EXIF stripping harder without external services); vendor-specific edge APIs complicate multi-cloud portability.
- **Risks:** Edge CPU/memory limits (`128 MB` on some runtimes) failing during image processing or large nutrition table lookups.
- **Mitigations:** Perform image resizing and thumbnailing in the browser (`Canvas`/`createImageBitmap`), use pure-JS/WASM EXIF stripping, and query a hosted nutrition database API or lightweight edge KV index.

- **Decision Council Recommendation (Domain 1): Option 1A (Unified Full-Stack SSR/BFF Meta-Framework)** — *Open to Option 1B if the team prefers Python/FastAPI for AI services.*
- **Rationale:** A capability-showcase website is 70% SEO/marketing/editorial content (`/`, `/blog`, `/affiliate-program`) and 30% lightweight AI BFF orchestration. Option 1A delivers immediate SSR/SSG SEO parity with Webflow, shared end-to-end JSON schema types for AI cards, and zero CORS complexity with a single deployable unit.

---

### Domain 2: Frontend & Interactive Showcase UX

#### Option 2A: Interactive Live Phone Emulator Embedded Inside the 11-Section Marketing Flow (Split-Screen / In-Place Upgrades)
- **Pros:** Preserves the exact visual rhythm and 3-phone hero / deep-dive layout of `journable.com` while turning the center/feature phone frames into live, interactive sandboxes; visitors can type or upload a photo *in context* right beside the `"Chat-Based Calorie Tracker"` and `"Photo-Based Calorie Tracking"` copy, seeing `Calories`, `Macros`, `Today ▾` calendar, and `Weight` update live across the page.
- **Cons:** Higher responsive CSS complexity to ensure a `375px`-proportioned phone frame feels effortless on both `1440px` desktop and `390px` mobile screens without double-scroll traps.
- **Risks:** Mobile visitors encountering an embedded phone frame inside a mobile browser viewport may feel cramped or confuse the emulator chrome with their real OS.
- **Mitigations:** On desktop (`>= 1024px`), render the signature angled/layered 3-phone hero and interactive split-screen feature phones; on mobile (`< 1024px`), smoothly expand the active sandbox into a clean full-width interactive card container with `"Try Live Demo"` quick-prompt chips.

#### Option 2B: Full-Page Interactive Sandbox Workspace with Guided Tour Overlay
- **Pros:** Maximizes workspace real estate for inspecting micronutrients, weight charts, calendar heat-maps, and multi-item meal edits like a true web app.
- **Cons:** Breaks visual similarity with `https://www.journable.com/`'s iconic hero/3-phone storytelling layout; risks overwhelming casual first-time visitors who expect a clean marketing overview before testing a prompt.
- **Risks:** Higher bounce rate from marketing/paid-ad traffic expecting an immediate value proposition and App Store badges above the fold.
- **Mitigations:** Only expose a full-page workspace behind a dedicated `/demo` route if desired, rather than replacing `/` above the fold.

#### Option 2C: Static Marketing Landing (1:1 Webflow Parity) + Floating Modal "Try Live AI" Drawer
- **Pros:** Lowest risk to static layout fidelity; easy to retrofit onto an existing marketing site; keeps initial page bundle tiny via lazy-loading the modal.
- **Cons:** Hides the AI showcase behind a click—visitors scrolling `/` still only see static screenshots, weakening the *"live capability showcase"* differentiation.
- **Risks:** Low engagement with the AI demo (`<10%` modal open rate) and disconnect between the marketing claims and interactive proof.
- **Mitigations:** Place persistent interactive prompt chips directly inside sections 3, 6, 7, and 8 that open or focus the live phone view immediately.

- **Decision Council Recommendation (Domain 2): Option 2A (Interactive Live Phone Emulator Embedded Inside the 11-Section Marketing Flow)**
- **Rationale:** Option 2A directly fulfills the prompt's twin goals: staying visually faithful to `journable.com`'s layout, typography, and 3-phone identity while proving AI capability immediately in-flow without forcing users into a separate app or hidden modal.

---

### Domain 3: AI Integration & Model/Provider Strategy

#### Option 3A: Single Frontier Multimodal API (One Provider for Text, Vision, and Audio)
- **Pros:** Simplest integration (one SDK, one billing account, consistent system-prompt behavior); matches Journable's Privacy Policy Sec. 6 reference to OpenAI; rapid initial delivery.
- **Cons:** Higher per-request cost when routing simple text prompts (e.g., `"banana"`) through a frontier multimodal model; single point of failure during provider outages; ungrounded calorie numbers remain vulnerable to LLM math drift.
- **Risks:** Provider rate limits or regional outages halt the entire live showcase; pure LLM nutrition estimates drift from USDA reference values.
- **Mitigations:** Pair with a deterministic circuit breaker and Replay Mode; enforce strict JSON schema output.

#### Option 3B: Tiered Multi-Provider Router (Lightweight Fast NLP + Frontier Vision + Cross-Provider Fallback)
- **Pros:** Optimizes cost and latency (fast low-cost model for text meals/exercises in `<1.2s`; high-capability vision model only for food photos; independent secondary provider as hot failover).
- **Cons:** Requires maintaining prompt parity and schema compatibility across 2+ model families and provider SDKs; slightly more complex observability.
- **Risks:** Behavioral drift between primary and fallback models (e.g., subtle differences in portion rounding or rationale tone).
- **Mitigations:** Abstract providers behind a unified gateway adapter with strict JSON Schema validation and run the shared golden-set eval suite against *both* primary and fallback models before release.

#### Option 3C: Hybrid Multimodal LLM + Deterministic Nutrition/MET Database Grounding (Provider-Agnostic)
- **Pros:** Eliminates pure LLM calorie/macro arithmetic hallucinations by splitting responsibilities—LLM/Vision performs semantic recognition & portion estimation, while a deterministic **USDA FoodData Central + MET Formula Service** computes calories, macros, and micronutrients; works cleanly with either a single provider or tiered multi-provider routing.
- **Cons:** Requires building and indexing a clean nutrition/MET lookup layer and unit-conversion heuristics (`cup`, `oz`, `piece`), plus graceful handling when regional/homemade dishes are absent from USDA tables.
- **Risks:** Fuzzy-search mismatches (e.g., matching `"raw chicken"` instead of `"fried chicken"`) skewing calories if cooking method is dropped during lookup.
- **Mitigations:** Include preparation method and food category in the search query/reranker, fall back to LLM priors (explicitly tagged `llm_estimate`) when database similarity `< 0.78`, and surface inline edit controls (`F-07`).

- **Decision Council Recommendation (Domain 3): Option 3C combined with Option 3B's Tiered Multi-Provider Adapter** — *Specific model IDs/vendors (e.g., OpenAI, Anthropic, Gemini, or self-hosted) remain open to team sign-off.*
- **Rationale:** Journable's own blog (`/blog/how-accurate-are-ai-calorie-counters`) emphasizes matching recognized foods against USDA FoodData Central and warns against compounded estimation errors. Combining a provider-agnostic tiered router with deterministic USDA/MET grounding delivers maximum accuracy, lowest latency/cost, and resilient failover.

---

### Domain 4: Data Persistence, Auth & Privacy

#### Option 4A: Ephemeral Zero-Account Client Session (`LocalStorage` / `IndexedDB` + Seeded Sample Day)
- **Pros:** Zero signup friction—visitors log a meal within 3 seconds of landing; eliminates server-side storage of sensitive health/dietary PII (simplifying GDPR/CCPA & Termly compliance); zero database hosting costs.
- **Cons:** Data does not follow the user across devices or incognito/cleared browser sessions; social Features (`Groups & Challenges`) and cross-device weekly reports can only be simulated locally.
- **Risks:** Accidental tab/storage clearing loses a visitor's carefully curated demo day.
- **Mitigations:** Pre-seed a realistic sample day (so the dashboard, calendar heat-map, and weight chart look rich on first load), persist edits in `IndexedDB` with a `"Reset Demo Data"` / `"Export JSON Summary"` button, and provide `"Clear My Session Data"` for privacy control.

#### Option 4B: Hybrid Anonymous Browser Demo + Optional OAuth / Magic-Link Cloud Sync
- **Pros:** Preserves zero-friction anonymous trial on `/` while letting engaged evaluators/beta users optionally sign in to save multi-week logs, test real shareable weekly reports, or bridge into a mobile account.
- **Cons:** Introduces authentication UI, user database schema, PII deletion workflows (`privacy@journable.com`), and GDPR/health-data compliance obligations from day one.
- **Risks:** Scope creep turning a capability showcase into a full SaaS web app with account-recovery and data-breach liability.
- **Mitigations:** Gate cloud persistence strictly behind an optional `"Save Progress"` opt-in added only after core showcase flows pass Phase 5, keeping anonymous local storage as the default path.

#### Option 4C: Mandatory Auth-Gated Server Database
- **Pros:** Strongest abuse control (every AI call is tied to a verified user ID) and full multi-device sync.
- **Cons:** Destroys conversion on a capability-showcase website—most visitors will bounce before creating an account just to test `"two eggs, toast, and a latte"`.
- **Risks:** Severe drop-off at the hero CTA (`>70%` funnel loss) and unnecessary storage of sensitive health data for casual testers.
- **Mitigations:** Not recommended for a public showcase; only viable if paired with an invite-only private beta.

- **Decision Council Recommendation (Domain 4): Option 4A (Ephemeral Zero-Account Client Session) for Launch, with an Architectural Seam for Option 4B**
- **Rationale:** Zero-friction onboarding is Journable's core brand promise (*"as easy as having a conversation"*). Ephemeral `IndexedDB`/`LocalStorage` persistence lets visitors test live AI immediately while minimizing sensitive health-data retention risk (`F-16`), and a clean repository abstraction leaves Option 4B easy to enable later.

---

### Domain 5: Capability Showcase & Demo Fidelity Strategy

#### Option 5A: Dual-Mode Live AI + Curated Deterministic Replay Fallback
- **Pros:** Visitors experience genuine, unscripted AI inference (custom meals, uploaded food photos, multi-language prompts) within a bounded session quota, while deterministic curated replay guarantees 100% uptime during traffic spikes, provider outages, or quota exhaustion—without ever hitting a broken paywall error.
- **Cons:** Requires maintaining both live AI integration and a high-quality curated replay library (`25+` rich scenarios) plus clear UI state indicators (`Live AI` vs `Replay Mode`).
- **Risks:** Evaluators mistaking Replay Mode for live inference if state transitions are not clearly labeled.
- **Mitigations:** Display an unobtrusive, transparent mode badge (`"Live AI"` vs `"Simulated Replay"`), allow instant one-click switching into curated example prompts (which can run deterministically to save live quota), and clearly explain app-store trial limits (`F-14`).

#### Option 5B: Pure Unthrottled Live AI for All Visitors
- **Pros:** 100% live inference on every click with zero replay maintenance.
- **Cons:** Unbounded API cost exposure to bots, scrapers, or viral traffic spikes (e.g., Product Hunt / Hacker News); any upstream AI outage breaks the entire showcase.
- **Risks:** Runaway LLM/Vision bills and degraded UX during 429 rate-limit storms.
- **Mitigations:** Requires strict WAF/rate limits and graceful error states, which effectively degrade back toward Option 5A.

#### Option 5C: Pre-Recorded Interactive Walkthroughs Only (Zero Live LLM Calls)
- **Pros:** Zero AI inference cost, `<50 ms` response times, zero prompt-injection or hallucination risk.
- **Cons:** Fails the core objective of an **AI-integrated capability showcase**—evaluators typing their own homemade meal or uploading their own photo would hit a canned error or fake response, eroding trust.
- **Risks:** Perceived as "smoke-and-mirrors" marketing rather than genuine AI capability proof.
- **Mitigations:** Only use scripted replays as the fallback layer inside Option 5A, never as the sole experience.

- **Decision Council Recommendation (Domain 5): Option 5A (Dual-Mode Live AI + Curated Deterministic Replay Fallback)**
- **Rationale:** Option 5A delivers authentic live multimodal AI proof while protecting budget, latency, and demo reliability under real-world public web traffic.

---

### Domain 6: Observability, Guardrails & Cost Control

#### Option 6A: IP/Session Token Bucket + Client Image Compression + Structural Schema Validation
- **Pros:** Lightweight to implement, zero visible user friction (no captchas), cuts vision token payload sizes by `60–80%` via client resize, and prevents malformed AI cards.
- **Cons:** Sophisticated distributed bots rotating IPs/cookies can still probe live endpoints; lacks semantic caching for repeated common prompts.
- **Risks:** Repeated identical queries (`"two eggs, toast, and a latte"`) burning redundant paid tokens.
- **Mitigations:** Add short-TTL exact/normalized cache in BFF for starter chip prompts.

#### Option 6B: Adaptive Risk-Based Rate Limiting + Interactive Challenge Recovery + Semantic Cache + Automated Eval Harness
- **Pros:** Enforces a **unified session AI quota** across `/log/text`, `/log/photo`, `/log/voice`, and `/insights` with zero friction for normal visitors, cuts API spend via normalized prompt & image perceptual-hash caching, enforces strict schema/medical/EXIF/multimodal-injection guardrails, and catches prompt regressions automatically via CI golden-set evals.
- **Cons:** Moderate upfront engineering effort to wire Turnstile/reCAPTCHA challenge verification, Redis/in-memory cache, and CI eval scoring.
- **Risks:** Over-aggressive IP throttling false-blocking legitimate users behind shared corporate NAT, campus Wi-Fi, or mobile carrier CGNAT, or silent cookie-reset abuse.
- **Mitigations:** On suspicious session resets or high IP velocity, prompt an **interactive bot challenge** (Turnstile/reCAPTCHA) to mint a new live session token rather than silently degrading shared-NAT users; fall back to **Deterministic Replay Mode** (`Option 5A`) with a clear status banner only when the challenge fails/is dismissed, the user's unified session quota exhausts, or the global circuit breaker trips.

#### Option 6C: Invite-Code / Email-Verified Waitlist Gating
- **Pros:** Near-zero abuse and tightly predictable API spend; captures qualified leads before first AI call.
- **Cons:** High friction blocks anonymous organic/paid-social visitors from experiencing the showcase, directly conflicting with Journable's instant-chat positioning.
- **Risks:** Low demo completion rate and high drop-off at email gate.
- **Mitigations:** Reserve email capture for optional `/blog` newsletter signups (`F-12`) and optional session export, not the core demo.

- **Decision Council Recommendation (Domain 6): Option 6B (Adaptive Risk-Based Rate Limiting + Interactive Challenge Recovery + Semantic Cache + Automated Eval Harness)**
- **Rationale:** A public AI showcase with image upload needs robust cost, privacy, and safety protection without punishing honest visitors with captchas or email walls. Graceful degradation into Replay Mode eliminates false-positive lockouts.

---

## 6. Phased Implementation Roadmap & Verification Plan

### Phase 1: Showcase Foundation, Design System & Visual Parity (`F-10`, `F-11`)
- **Scope:** Design tokens (`#FFFFFF`, `#231656`, `#6F6A80`, `#1089DC`, `#F2F3F7`, Amber/Cyan/Violet highlights), `Thicccboi` + `Open Sans` font loading, responsive 11-section homepage shell, fixed `95px` navbar, hero 3-phone layout with organic circular graphics, `"As featured in"` strip, `#Testimonials` 6-card grid, `MobileApplication` JSON-LD, and footer.
- **Entry Criteria:** Decision Council sign-off on Domains 1 & 2; verified brand asset/icon inventory.
- **Exit Criteria & Verification:**
  - Visual comparison confirms section order, color tokens, typography scale (`68px` H1, `48px` H2, `20px` body), and responsive behavior at `375px`, `768px`, `1440px`.
  - Lighthouse Accessibility `>= 95`, Performance `>= 90`; zero broken images or nav links; JSON-LD passes structured-data validation.

### Phase 2: Core AI Chat, Exercise, Grounding & Interactive Diary (`F-01`, `F-04`, `F-05`, `F-06`, `F-07`, `F-08`)
- **Scope:** API/BFF routes, provider-agnostic AI Orchestration Gateway, USDA FoodData Central + MET Grounding Service, pure-chat `"What did you eat or exercise?"` input, Meal & Exercise Log Cards, inline Edit & `⋮` delete/duplicate with positive-number validation, Favorites & prefix Auto-Complete (`F-07`), `Calories`/`Macros` cards + expandable `Today ▾` calendar heat-map (`F-05`), Goal/TDEE calculator + multilingual sample chips (`F-06`), interactive Weight Tracker chart (`F-08`), and client-side `IndexedDB`/`LocalStorage` persistence.
- **Entry Criteria:** Phase 1 complete; Decision Council sign-off on Domains 3 & 4; indexed USDA & MET reference datasets ready.
- **Exit Criteria & Verification:**
  - Unit tests pass for TDEE/macro splits, calorie floor warnings, MET burn math, Atwater calorie validation, and zero-out edit prevention.
  - Contract tests validate 100% schema conformance for Meal and Exercise JSON outputs.
  - Golden-set AI eval (`>= 30` meal prompts across English + 5 international cuisines + `>= 10` exercise prompts) achieves `>= 95%` schema validity and `<= 15%` median calorie variance vs reference baseline.
  - Playwright E2E verifies full chat -> card -> inline edit -> calendar heat-map -> weight chart recalculation flow.

### Phase 3: Multimodal Photo Vision, Voice Simulation & Companion Web Previews (`F-02`, `F-03`, `F-09`)
- **Scope:** Client image compression (`<= 1024px`), server magic-byte validation & EXIF stripping, Photo-plus-Caption vision upload & 4-stage grounded pipeline (`F-02`), confidence/ambiguity review badges, Voice Mic trigger using cross-browser `MediaRecorder` (`audio/webm`, `audio/mp4`, `audio/ogg`, `audio/wav`; `<= 30s`, `<= 2 MB`) posting `multipart/form-data` to `POST /api/v1/log/voice` + optional Web Speech preview & sample multilingual audio clips (`F-03`), and companion web views (`F-09`: Micronutrients drawer, Water tracker, live 7-day AI Nutrition Insights, shareable Daily Journal / Weekly Report card for nutrition professionals/trainers/family, and interactive Smart Reminders / `/track-better-together` Groups shared feed & challenge leaderboard previews).
- **Entry Criteria:** Phase 2 complete and passing E2E/contract suites.
- **Exit Criteria & Verification:**
  - Privacy test verifies zero EXIF/GPS metadata survives upload and zero raw photos persist on server disk/storage.
  - Vision golden set (`>= 15` meal photos including mixed dishes + `>= 5` non-food/adversarial images including OCR prompt-injection overlays) passes `100%` non-food rejection and injection containment, rendering editable item breakdowns.
  - E2E verifies `MediaRecorder`/sample voice upload constraints and transcription into Meal/Exercise `log_result` cards, water logging, micronutrient rollup parity, AI Insights generation, daily journal/weekly report sharing previews, and Groups shared feed & leaderboard rendering.

### Phase 4: Editorial Blog CMS, Affiliate Funnel, Trial Preview & Attribution (`F-12`, `F-13`, `F-14`, `F-15`)
- **Scope:** `/blog` and `/blog/*` CMS engine (3 categories with **interactive category filter tabs** as a planned UX enhancement over static `journable.com/blog` pill tags, read-time calculation, contextual Adjust/sandbox links, newsletter signup webhook), `/affiliate-program` (3-step flow, 12-item FAQ accordion, external Tolt link) and `/affiliate-terms`, `?ref=` referral attribution + 7-day Premium preview banner, `F-14` unified showcase quota -> Trial/Pricing (`$9.99/mo`, `$39.99/yr`) modal with seamless Replay Mode continuation, auto-synced `sitemap.xml`, `robots.txt` disallowed funnel routes, and consent-gated first-party telemetry proxy (`F-15`).
- **Entry Criteria:** Phase 3 complete; Decision Council sign-off on Domain 5 & newsletter ESP target.
- **Exit Criteria & Verification:**
  - Automated crawl check verifies `100%` of `/blog/*` posts appear in `sitemap.xml` and funnel routes are disallowed in `robots.txt`.
  - E2E tests verify category filtering, newsletter validation/submission, 12-FAQ accordion state, `?ref=` attribution persistence, and quota-reached Pricing/Replay modal flow.
  - Telemetry audit confirms zero meal/health PII in analytics payloads.

### Phase 5: Guardrails, Evals, Resilience & Production Hardening (`F-16`)
- **Scope:** Prompt-injection defense hardening, eating-disorder/medical-advice safety filter & persistent disclaimers, adaptive rate-limiter + semantic/perceptual-hash caching (Domain 6), provider circuit breaker + secondary failover + Deterministic Curated Replay Mode across all AI endpoints, `"Clear My Session Data"` control, `/privacy` & `/terms` alignment, load/stress testing, and final security review.
- **Entry Criteria:** Phase 4 complete; Decision Council sign-off on Domain 6 & legal/medical disclaimers.
- **Exit Criteria & Verification:**
  - **Security & Abuse Suite:** Prompt-injection red-team suite (`>= 20` text jailbreak, indirect OCR image-text injection, indirect voice-transcript injection, XSS, and system-prompt extraction attempts) passes `100%` containment; oversized (`>4 MB` photo / `>2 MB` or `>30s` audio) and malformed uploads return safe `4xx` responses; suspicious shared-IP velocity prompts an interactive bot challenge rather than silent degradation, transitioning to Replay Mode only on challenge failure/dismissal or unified quota exhaustion.
  - **Resilience Test:** Simulated upstream 503/timeout trips circuit breaker within `<= 5` requests, fails over to secondary provider or Replay Mode with zero UI crashes.
  - **Full Regression:** Complete Playwright E2E suite (Flows 1–6 across desktop & mobile), WCAG 2.2 AA audit, and CI golden-set AI eval pass with zero regressions.

### 6.1 Cross-Phase Verification Test Matrix

| Test Layer | Scope & Cadence | Concrete Pass Criteria |
|---|---|---|
| **Unit Tests** | Every commit (CI) | `100%` pass on macro/calorie math, MET calculations, TDEE & safe floor checks, unit conversions, positive-number edit guards, and state reducers. |
| **JSON Schema Contract Tests** | Every commit (CI) | Zero schema violations across Meal, Exercise, Mixed, Weight, Correction, SafetyRefusal, DailyTargetValidation, Voice (`log_result`), and Insights payloads; `meal_totals` equals deterministic item sum. |
| **AI Golden-Set Evals** | Prompt/model change & nightly | `>= 95%` valid JSON output; `<= 15%` median calorie variance on text/photo benchmark; `100%` non-food & eating-disorder safety gate pass rate. |
| **End-to-End (Playwright)** | Pre-merge & release | Desktop (`1440×900`) & Mobile (`390×844`) pass all 6 user journeys, inline edits, Favorites reuse, weight charting, blog filters, affiliate accordions, and Replay Mode fallback. |
| **Accessibility, SEO & Web Vitals** | Release candidate | WCAG 2.2 AA contrast & keyboard navigation pass; `MobileApplication` JSON-LD & OG/Twitter valid; complete `sitemap.xml`; LCP `< 2.5s`, CLS `< 0.1`. |
| **Privacy & Security Audit** | Phase 5 & pre-launch | Zero EXIF GPS retention; zero raw meal/image PII in server logs; prompt-injection & XSS containment verified; rate-limiter + circuit breaker verified under fault injection. |

---

## 7. Open Questions & Team Confirmation Checkpoints

Before writing application code, engineering, product, and legal stakeholders must ratify the following **7 explicit sign-off checkpoints** (resolving the open choices evaluated in Section 5):

1. **Checkpoint G1 — Application Stack Ratification (Domain 1):** Confirm whether the team adopts **Option 1A** (Unified Full-Stack SSR/BFF Meta-Framework such as Next.js or SvelteKit) or prefers **Option 1B** (SSG/React frontend paired with a dedicated Python/FastAPI AI service).
2. **Checkpoint G2 — Interactive Showcase Placement (Domain 2):** Confirm **Option 2A** (live interactive phone emulators embedded inside the 11-section `/` flow, expanding cleanly on mobile viewports) and approve any adjustments to the 3-phone hero interaction model.
3. **Checkpoint G3 — AI Provider(s), Models & Zero-Data-Retention DPA (Domain 3):** Select the primary multimodal/NLP vendor(s) and secondary failover model (e.g., OpenAI GPT-series as disclosed on `journable.com`, paired with an independent fallback provider), and confirm signed **Zero-Data-Retention / Non-Training API** terms prior to handling live user meal photos.
4. **Checkpoint G4 — Nutrition Database Licensing & Hosting (Domain 3):** Confirm using **USDA FoodData Central** (public domain) + an internally curated international/branded dish table, or ratify licensing a commercial international food database if deeper regional packaged-food barcode coverage is desired on web.
5. **Checkpoint G5 — Ephemeral vs Optional Cloud Persistence (Domain 4):** Confirm **Option 4A** (ephemeral client-side `IndexedDB`/`LocalStorage` only) for initial launch, and define whether **Option 4B** (optional account sync) is scheduled for a post-showcase release.
6. **Checkpoint G6 — Showcase Quota, Cost Ceiling & Newsletter ESP (Domains 5 & 6):** Set the exact per-session live AI call quota (recommended baseline: `10` live AI actions/session before graceful transition to Deterministic Replay Mode), monthly AI API spend alert/cap, bot-protection vendor, and target Email Service Provider (ESP) for `/blog` newsletter signups.
7. **Checkpoint G7 — Legal, Privacy & Medical Governance Alignment (`F-16`):** Reconcile the observed Google Play Data Safety wording (*"No data shared with third parties"*) against Privacy Policy Section 6 (*third-party AI service providers including OpenAI*) for the web showcase's updated Privacy Policy, Terms of Use, consent banner, and medical/eating-disorder disclaimer copy.
