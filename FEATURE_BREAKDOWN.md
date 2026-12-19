# Journable (`https://www.journable.com/`) — Reverse-Engineering & Feature Breakdown

**Document Purpose:** Comprehensive, evidence-grounded reverse-engineering specification of `https://www.journable.com/`, its reachable web ecosystem, and the showcased **Journable: AI Calorie Counter** native mobile application.  
**Inspection Date:** December 9, 2026  
**Scope Constraint:** Documentation and analysis only; no application code or build artifacts are included in this deliverable.

---

## 1. Executive Summary & Product Positioning

`https://www.journable.com/` is a **Webflow-hosted marketing, content, and acquisition showcase** for **Journable**, a native iOS and Android AI-powered calorie counter, macro tracker, and exercise/weight journal. Crucially, **`journable.com` itself contains no live interactive web-based AI chat, food photo analyzer, or web application dashboard**. Instead, all AI-powered dietary and fitness functionality executes inside the downloadable mobile apps (`id6477719720` on Apple App Store; `com.journable.app` on Google Play Store), while the website focuses on product positioning, visual screen demonstrations, social proof, SEO/editorial content, newsletter capture, and affiliate partner acquisition.

### Core Positioning & Market Footprint
- **Primary Value Proposition:** *"Chat your way to Health & Fitness — Tracking your diet and exercise is as easy as having a conversation."* Journable differentiates against traditional manual search-and-weigh calorie trackers by positioning natural-language chat, meal photography, and voice logging as zero-friction replacements for manual database lookups (*"no databases needed"*).
- **Corporate Entities Observed:**
  - **Journable LLC** (`901 N Market Street, Suite #100, Wilmington, DE 19801, US`): Listed as the Apple App Store Seller, `© 2026 Journable LLC` copyright holder, and contracting entity for the Affiliate Program Terms & Conditions.
  - **Multicoded LLC** (`113 Cherry St PMB 42861, Seattle, WA 98104, US`): Listed as the operating legal entity on the Termly-hosted Privacy Policy (`Last updated August 19, 2025`) and Terms of Use (`Last updated March 11, 2024`).
- **Observed Mobile Scale & Store Signals:**
  - **Apple App Store (`id6477719720`):** Version `2.1.273` (`89.1 MB`, iOS `15.6+`, iPhone & iPad, `72` languages, Age Rating `9+`), `4.8 / 5` across `525` ratings, Free with In-App Purchases (`Monthly $9.99`, `Annual $39.99`).
  - **Google Play Store (`com.journable.app`):** `1M+` downloads, `4.7 / 5` across `127K` reviews (`126K` shown in review breakdown histogram), updated `Dec 9, 2026`, Rated `3+`, Free with In-App Purchases.

---

## 2. Observation Methodology & Observation Boundaries

### 2.1 Directly Inspected Sources (Verified on 2026-12-09)
All observations in this document were gathered directly via live Chromium inspection (`chrome-devtools-mcp`) against the following URLs:

| Surface | Inspected URL | Purpose / Content Verified |
|---|---|---|
| Homepage | `https://www.journable.com/` | DOM structure, CSS tokens, typography, Webflow IX2 markers, JSON-LD `MobileApplication` schema, analytics/pixels, 7 embedded Webflow CDN app screenshots |
| Blog Hub | `https://www.journable.com/blog` | Webflow CMS listing (`13` posts across `3` categories) & `wf-form-Newsletter-Signup` form |
| Blog Articles | `https://www.journable.com/blog/how-accurate-are-ai-calorie-counters`, `/blog/how-to-track-macros`, `/blog/how-to-count-calories-in-homemade-food`, `/blog/serah-barakat-nader-diab-yoga-adventure-community`, `/blog/georges-fayad-training-to-feel-good` | AI accuracy pipeline, USDA FoodData Central citations, medical disclaimers, Adjust attribution deep links, `BlogPosting` JSON-LD, and Riverside/Spotify/YouTube podcast embeds |
| Growth & Funnel Routes (`robots.txt` Disallowed) | `https://www.journable.com/download`, `/track-better-together`, `/pro-download/`, `/invite/`, `/invite-pro/` | Verified live behavior: `/download` & `/track-better-together` return HTTP 200 static Webflow pages with `WebPage` JSON-LD; `/pro-download/`, `/invite/`, `/invite-pro/` HTTP-redirect to `/` |
| Affiliate Landing | `https://www.journable.com/affiliate-program` | Value proposition, 3-step workflow, `12`-item FAQ accordion, Tolt portal links |
| Affiliate Terms | `https://www.journable.com/affiliate-terms` | Legal terms (`Effective Date: 01 August 2025`, `Last Updated: 07 May 2026`), payout & attribution rules |
| Affiliate Portal | `https://affiliates.journable.com/` -> `https://affiliates.journable.com/login` | Tolt-hosted login/signup portal (`"Powered by Tolt."`, `https://journable.tolt.io/`) |
| Privacy Policy | `https://www.journable.com/privacy` -> Termly `policyUUID=b256e222-60d2-42e0-b7ea-379548211541` | Data collection, payment processors (Apple, Google, RevenueCat, Stripe), Section 6 OpenAI disclosure |
| Terms of Use | `https://www.journable.com/terms` -> Termly `policyUUID=e43e44c8-1b48-456f-94a5-b278a7e531ec` | Payment terms, auto-renewal, Section 20 AS-IS disclaimer |
| Crawl Metadata | `https://www.journable.com/robots.txt`, `https://www.journable.com/sitemap.xml` | Disallowed deep-link routes and indexed URLs |
| Store Listings | `https://apps.apple.com/us/app/journable-ai-calorie-counter/id6477719720`, `https://play.google.com/store/apps/details?id=com.journable.app` | Feature descriptions, IAP pricing (`$9.99`/`$39.99` iOS), user reviews, and official developer responses |

### 2.2 Unobservable Boundaries
The following areas lie behind the compiled iOS/Android app binaries, authentication wall, paywall, or proprietary server infrastructure and **cannot be directly observed from public web or store surfaces**:
1. **Mobile Client Stack:** Native Swift/Kotlin vs cross-platform framework (React Native, Flutter, etc.) and local state persistence engine.
2. **AI Prompts & Model Configuration:** Exact OpenAI model IDs, system prompts, temperature/seed parameters, token limits, or secondary fallback LLM providers.
3. **Production Nutrition & Exercise Databases:** Exact commercial/open nutrition APIs or internal food tables queried in production (the blog discusses USDA FoodData Central conceptually as an industry reference, without confirming Journable's production vendor).
4. **Un-Screenshotted Mobile UI Flows:** Onboarding goal calculator UI, voice recording waveform/STT UI, micronutrient breakdown screen, water tracker, AI-powered nutrition insights screen, weekly shareable report layout, Groups & Challenges feed, smart reminder scheduler, and Apple Health / Google Health Connect sync settings.
5. **Exact Free-Trial Mechanics & Regional Pricing:** Exact numeric free-entry cap (a Google Play user review mentions `"20 sumthing entries"` while the affiliate FAQ cites a `"7-day free trial of Journable Premium"`), Google Play localized regional pricing tiers, and Stripe web-checkout flows vs in-app paywalls.
6. **Backend Architecture & Operational Guardrails:** Server hosting, API rate limiting, image compression/storage lifecycle, semantic caching, and abuse/prompt-injection filtering.

### 2.3 Evidence & Inference Labeling Convention
Throughout Section 4 and subsequent analyses, direct observations are strictly isolated from architectural reasoning:
- **Verified Observation:** Statements backed by exact inspected URLs, DOM classes/copy, embedded screenshots, store metadata, or policy clauses.
- **Unobservable Boundaries:** Explicit statement of what cannot be verified without mobile binary, authenticated session, or backend access.
- **Inferred Architecture & Mechanics:** Every inference is explicitly prefixed with `[INFERRED]` to prevent conjecture from being conflated with observed fact.

---

## 3. Site Information Architecture & UI/UX Inventory

### 3.1 Full Site Map & External Ecosystem

| Route / URL | Host / Platform | Title / Purpose |
|---|---|---|
| `/` | Webflow (`www.journable.com`) | Primary product marketing landing page (`Journable — AI Calorie Counter`) |
| `/blog` | Webflow CMS | Editorial hub (`Journable Blog`) with 13 articles across 3 categories + newsletter form |
| `/blog/*` | Webflow CMS | Individual SEO articles & *The Weigh In* podcast episode write-ups (13 discovered on `/blog`; 9 listed in `sitemap.xml`) |
| `/affiliate-program` | Webflow | Partner acquisition page (`Journable Affiliate Program – Earn 50% Recurring Commissions`) |
| `/affiliate-terms` | Webflow | Legal terms for affiliates (`Journable Affiliate Program - Terms & Conditions`) |
| `/download` | Webflow (`www.journable.com`) | Static store-badge page (`HTTP 200`, `"Download Journable Today and Chat Your Way to Health & Fitness"`, zero JS/QR device-detection redirect logic; `WebPage` JSON-LD) |
| `/track-better-together` | Webflow (`www.journable.com`) | Static social-accountability landing page (`HTTP 200`, `"Track Better Together"`, shared feed/leaderboard & food journal sharing copy + store badges; `WebPage` JSON-LD) |
| `/pro-download/`, `/invite/`, `/invite-pro/` | Webflow (`www.journable.com`) | Active HTTP redirects resolving to `https://www.journable.com/` |
| `/robots.txt` | Webflow | Disallows `/download/`, `/pro-download/`, `/invite/`, `/invite-pro/`, `/track-better-together/`; links `sitemap.xml` |
| `/sitemap.xml` | Webflow | XML sitemap covering `/`, `/affiliate-program`, `/blog`, and 9 `/blog/*` URLs |
| `/privacy` -> `app.termly.io/...b256e222...` | Termly | `/privacy` redirects to `https://app.termly.io/policy-viewer/policy.html?policyUUID=b256e222-60d2-42e0-b7ea-379548211541`; `/` footer `Privacy` link points directly to `https://app.termly.io/document/privacy-policy/b256e222-60d2-42e0-b7ea-379548211541` |
| `/terms` -> `app.termly.io/...e43e44c8...` | Termly | Redirects to hosted Terms of Use (Multicoded LLC) |
| `https://affiliates.journable.com/` | Tolt (`journable.tolt.io`) | Redirects to `/login`; passwordless email-code affiliate dashboard & referral code portal |
| `https://app.journable.com/?adj_t=...` | Adjust | Deferred deep links embedded in blog CTAs with fallback to `https://www.journable.com/` |
| `apps.apple.com/.../id6477719720` | Apple App Store | Official iOS/iPadOS listing & IAP disclosure |
| `play.google.com/.../com.journable.app` | Google Play Store | Official Android listing & user review/reply feed |

**Observed `robots.txt` Disallowed Growth Routes (Verified Live Behavior):**
- `/download` (`HTTP 200`): Static Webflow store-badge page (`"Download Journable Today and Chat Your Way to Health & Fitness"`) with Apple App Store and Google Play badges and zero client-side JS/QR device-detection redirect logic.
- `/track-better-together` (`HTTP 200`): Static Webflow landing page (`"Track Better Together"`) promoting shared feed, leaderboard, and daily food journal sharing with friends, family, or nutrition professionals.
- `/pro-download/`, `/invite/`, `/invite-pro/`: HTTP redirects resolving directly to `https://www.journable.com/`.

### 3.2 Homepage (`/`) 11-Section UI & DOM Breakdown
At `1440px` desktop viewport, **pre-lazy-load measurements** yield an initial `scrollHeight` of `5804px` because below-the-fold `loading="lazy"` WebP screenshots (`naturalWidth: 0` before scroll decode) have not yet expanded; once scrolled so all below-fold screenshots load and decode, sections expand substantially (e.g., `.feature-3-section` expands from `564px` to `1079px`, `.feature-2-section` from `509px` to `986px`, `.feature-4-section` from `542px` to `1079px`, and `.footer` from `497px` to `759px`), bringing total `scrollHeight` to `7597px` at `1440px` (`6582px+` across desktop viewport widths). The homepage comprises 11 logical visual bands (with the fixed navbar DOM-nested inside `.hero-section`; vertical positions/heights in the table below reflect initial pre-lazy-load layout):

| # | Logical Section | Root Selector / ID | Vertical Pos (`1440px`) | Key Copy, Visual Elements & Links |
|---|---|---|---|---|
| 1 | **Fixed Top Navbar** | `.navbar.w-nav` (inside `.hero-section`) | Fixed top (`95px` height, transparent bg) | Left: App icon (`673322884c7a12ad200b9f72_Journable%20App%20Icon.avif`, `80×68` rendered) linking `/`. Links (`16px` `#231656`): `Features` (`/#Features`, `500`), `Testimonials` (`/#Testimonials`, `500`), `Contact Us` (`mailto:hello@journable.com`, `500`), `Blog` (`/blog`, `600`), `Affiliate Program` (`/affiliate-program`, `600`). |
| 2 | **Hero Section** | `.hero-section` -> `.wrapper.hero-wrapper` | `top: 128px`, `h: 302px` | H1 (`68px`, `800`, `lh: 74.8px`, `#231656`): `"Chat your way to Health & Fitness"`. Subtitle: `"Tracking your diet and exercise is as easy as having a conversation."` Dual store badges (Apple App Store SVG `185×55`, Google Play SVG `185×55`). |
| 3 | **Hero 3-Phone Showcase** | `.main-image-section` | `top: 462px`, `h: 668px` | 3 angled/layered mobile screenshots (`1440×2967` WebP originals) backed by 2 organic circular shapes (`.main-image-circle-1` `483×483`, `.main-image-circle-2` `290×290`): Left `.middle-image._1` (Weight Tracker), Center `.middle-image._2` (Photo-logged Breakfast Card), Right `.middle-image._3` (Exercise Logs). |
| 4 | **Press / Directory Strip** | `.featured-section` | `top: 1130px`, `h: 161px` | Label `"As featured in"` + 4 external badges: Product Hunt (`post_id=454768`, weekly top badge), There's An AI For That (`v=1203849`), Superhuman.ai Newsletter (`66474510...Badge_Superhuman.avif`), AI Tool Report (`6659d9af...avif`). |
| 5 | **Value Proposition Grid** | `.track-section` (`#Features`) | `top: 1313px`, `h: 649px` | H2 (`48px`, `800`, `#231656`): `"Effortless Calorie Tracking with AI Chat"`. Subtitle: `"Whether you're looking to lose weight, gain muscle, or simply maintain a healthy lifestyle, Journable provides the tools and insight you need to succeed."` 3 icon cards (`.track-item`, `90×90` icons): `Personalized Goal Setting`, `AI-Powered Meal & Exercise Analysis`, `Track Local & International Foods`. |
| 6 | **Deep-Dive 1: Chat Logging** | `.feature-3-section` | `top: 1961px`, `h: 564px` (pre-lazy-load; `1079px` post-load) | H2 (`48px`, `800`): `"Chat-Based Calorie Tracker"`. Copy: `"Log meals and exercise with a user-friendly AI chat, no databases needed. See your calorie intake and burn throughout the day, keeping you on track for your goals. Download Journable today and take control of your health journey."` + Dual store badges + Phone screenshot (`6787a42dc047...`, `Grilled Salmon, Steamed Broccoli, Brown Rice`) + organic circles (`370×370`, `215×215`). |
| 7 | **Deep-Dive 2: Photo Logging** | `.feature-2-section` | `top: 2525px`, `h: 509px` (pre-lazy-load; `986px` post-load) | H2 (`48px`, `800`): `"Photo-Based Calorie Tracking"`. Copy: `"Enjoying a meal out? Too many ingredients? Prefer not to type? No problem. With Journable, just snap a photo of your meal and our advanced AI will instantly and accurately estimate your portion size, macros, and calorie count."` + Camera-frame screenshot (`6787a42d6857...`) + organic circles (`360×360`, `185×185`). |
| 8 | **Deep-Dive 3: Macro Management** | `.feature-4-section` | `top: 3034px`, `h: 542px` (pre-lazy-load; `1079px` post-load) | H2 (`48px`, `800`): `"Track & Manage your Macros"`. Copy: `"Stay on top your protein, carb, and fat intake with the automatic macro tracker. Make sure you reach your daily macro goals with the Journable macro tracker, which makes it easy for you to view and monitor your intake. Set your macro goals and let Journable's AI diet tracker do the heavy lifting for you."` + Screenshot (`6787a42de484...`, expanded calendar heat-map) + organic circles. |
| 9 | **Social Proof Testimonials** | `.testimonial-section` (`#Testimonials`) | `top: 3575px` (pre-lazy-load), `h: 766px` | H2 (`48px`, `800`): `"Reach your health goals with real-time AI calorie tracking, chat-style!"` 6 cards (`.combine-clients4_item-2`, bg `#F2F3F7`, `20px` radius), each with 5-star emojis, inline color-highlighted quote spans, and author (`Tatakae`, `Joseph E.`, `Grace`, `Hasan K.`, `Garima J.`, `Pauline T.`). |
| 10 | **Latest Blog Posts** | `.latest-blog-posts-section` | `top: 4364px` (pre-lazy-load), `h: 944px` | H2 (`36px`, `700`): `"Latest Blog Posts"`. 2 CMS cards (`.uui-blog02_item`): cover image (`423×279`), blue category pill (`#1089DC` on `#FFFFFF`), read time (`8 min read` / `7 min read`), H2 title (`24px`, `600`), summary, `"Read post"` link. |
| 11 | **Pre-Footer CTA & Dark Indigo Footer** | `.footer` | `top: 5308px`, `h: 497px` (pre-lazy-load; `759px` post-load), bg `#231656` | H2 (`52px`, `800`, `#FFFFFF`): `"Download Journable today and take control of your health journey"`. Dual store badges + angled phone mockup (`6787a42d9ab5...`). Sub-footer: `"Journable © 2026 - All rights reserved."`, `Privacy` (`https://app.termly.io/document/privacy-policy/b256e222-60d2-42e0-b7ea-379548211541`), `Contact` (`mailto:hello@journable.com`), 4 social SVG icons (Instagram, Facebook, X/Twitter, LinkedIn `@journablehq`). |

### 3.3 Visual Design Tokens, Typography & Technical Stack
- **Platform & Libraries:** Webflow (`journable-site.webflow.shared.327227e57.min.css`), jQuery `3.5.1`, Webflow runtime (`webflow.c326eace.94209d11332d308e.js`), `webfont.js` `1.6.26`.
- **Typography:**
  - Primary Display & Body: `Thicccboi, sans-serif` (loaded via `@font-face` across weights `100` through `900`).
  - Secondary Webfont: `Open Sans` (`300`–`800` normal/italic via Google Fonts).
  - Type Scale: H1 `68px` (`800`, `74.8px` lh), Footer H2 `52px` (`800`, `57.2px` lh), Section H2 `48px` (`800`, `52.8px` lh), Blog Section H2 `36px` (`700`, `46.8px` lh), Card H2/H3 `24px` (`600`/`700`), Body `20px`, Navbar links `16px`.
- **Color Palette (Computed Values):**
  - Page Canvas: `#FFFFFF` (`rgb(255, 255, 255)`)
  - Primary Indigo (Headings, Nav Text, Footer Bg): `#231656` (`rgb(35, 22, 86)`)
  - Body Muted Slate-Purple: `#6F6A80` (`rgb(111, 106, 128)`)
  - Primary Action Blue (Buttons, Blog Category Labels): `#1089DC` (`rgb(16, 137, 220)`)
  - Testimonial Card Surface: `#F2F3F7` (`rgb(242, 243, 247)`), `20px` radius, borderless
  - Testimonial Inline Highlight Tokens:
    - Amber: text `#F27900` (`rgb(242, 121, 0)`), bg `rgba(248, 179, 75, 0.18)`
    - Cyan: text `#00A1C1` (`rgb(0, 161, 193)`), bg `rgba(0, 161, 193, 0.18)`
    - Violet: text `#472DEF` (`rgb(71, 45, 239)`), bg `rgba(97, 87, 248, 0.18)`
  - Organic Accents: Soft blue and coral-red circular contour graphics (`Website_Background_Element_Recoloured.avif`, `Group%2062-min.avif`) layered behind phone frames.
- **Webflow IX2 Interaction Model:** `19` DOM elements carry `data-w-id` attributes (`w-mod-ix` root class). Below-the-fold headings, feature wrappers, and all 6 testimonial cards initialize at `opacity: 0` and reveal on scroll intersection.

### 3.4 `/blog`, `/affiliate-program`, `/affiliate-terms` & Legal Surfaces
- **`/blog` (`Journable Blog`):** Displays `13` Webflow CMS articles (`.w-dyn-item`) spanning 3 category tags (`Weight Loss` [6], `The Weigh In Podcast` [4], `Training and Exercise` [3]) and includes the Webflow newsletter form (`#wf-form-Newsletter-Signup`, email input `#email-2`, placeholder `"Enter your email"`, blue `#1089DC` `"Subscribe"` button with `8px` radius). Individual articles also embed this newsletter capture block, privacy policy link, and Adjust deep-link CTAs.
- **`/affiliate-program`:** Features H1 `"Earn 50% Recurring Revenue from Referrals"`, 3-step guide (`1. Sign Up`, `2. Share Your Code`, `3. Earn Commission`), 5 value bullets (`High Commissions`, `Global Reach`, `Fast Payments`, `Affiliate Dashboard`, `No Limits`), `#1089DC` `"Join the Program"` buttons (`14px` radius) linking to `https://affiliates.journable.com/`, and a `12`-question `.combine-faq1_accordion` FAQ covering eligibility, 7-day trial codes, 50% commission for up to 12 months, USD PayPal payouts on the 15th of the following month, `$25` minimum rollover threshold, and `support@journable.com` contact.
- **`/affiliate-terms`:** Formalizes terms under **Journable LLC** (Delaware), restricting brand-keyword bidding (`"Journable"`), impersonation, unapproved cash incentives, and spam; grants first-code-per-account attribution with a strict 1-year commission window and refund/chargeback clawbacks.
- **Termly Legal Pages (`/privacy`, `/terms`):** Hosted on `app.termly.io` under **Multicoded LLC**, detailing mobile permissions (camera, device ID, IP, push notifications), third-party payment processors, AI sub-processing via OpenAI, auto-renewal cancellation, and broad `AS-IS` disclaimers.

### 3.5 Embedded Mobile App Screen Anatomy (Observed Across `/` Screenshots)
Inspecting the 7 high-resolution Webflow CDN mobile screenshots reveals the native app's core UI architecture:
1. **Top Navigation Bar:** Left hamburger drawer (`≡`), centered expandable date selector (`Today ▾`), right-side Stats chart icon and Diary/Summary icon.
2. **Expandable Monthly Adherence Calendar (`6787a42de484...`):** Expanding `Today ▾` reveals month selector chips (`Apr..Oct`), a 7-day active strip (`Thu 16..Wed 22`), and a full monthly color-coded adherence heat-map grid.
3. **Calorie & Macro Summary Cards:**
   - **Calories Card:** `Food`, `Exercise`, and `Remaining` counters (where logged exercise adds to `Remaining`, e.g., `1947 + 610 = 2557`).
   - **Macros Card:** `Carbs (g)`, `Protein (g)`, `Fat (g)` shown as `consumed/target` ratios (e.g., `56/195`, `31/171`, `13/55`).
4. **Conversational Input Bar:** Bottom pill input labeled `"What did you eat or exercise?"` flanked on the right by **3 action icons**: Bookmark/Favorites, Photo Gallery, and Camera. *(Note: No microphone icon is shown in the website's 3-icon screenshot bar, even though Voice Logging is advertised in both App Store and Google Play descriptions.)*
5. **Structured Meal Log Card (`6787a42dc047...`, `6787a42d8a2a...`):** Echoes the user's natural-language prompt or displays the uploaded meal photo thumbnail, lists each parsed ingredient with serving size and inline chips (`Calories`, `Carbs`, `Protein`, `Fat`), renders meal subtotals with `% of daily goal` progress bars per metric, and provides timestamp, Edit (pencil) icon, and Overflow (`⋮`) menu.
6. **Structured Exercise Log Card (`6787a42d82c7...`):** Echoes user input (e.g., `"45 minutes tennis"`, `"3km light jog"`), displays estimated `Calories` burned alongside an AI-generated explanatory rationale paragraph, timestamp, Edit icon, and Overflow (`⋮`) menu.
7. **Weight Tracker Screen (`6787a42ddf72...`):** Displays `Current Weight` vs `Target Weight` summary cards, `Week / Month / Year / All time` segmented time-range tabs, a weight trend line chart with a dashed green horizontal target line, a reverse-chronological list of timestamped weight entries, and a `+` add-entry button.

---

## 4. Canonical Feature Breakdown (`F-01` through `F-16`)

| ID | Feature Name | Domain |
|---|---|---|
| `F-01` | Natural-Language Chat Meal Logging & Itemized Breakdown | Core AI Product |
| `F-02` | Photo-Based AI Meal Recognition & Portion Estimation | Core AI Product |
| `F-03` | Voice Meal & Exercise Logging | Core AI Product |
| `F-04` | Conversational Exercise & Calorie Burn Estimation | Core AI Product |
| `F-05` | Daily Calorie/Macro Dashboard & Expandable Calendar Heat-Map | Core AI Product |
| `F-06` | Personalized Goal Setting, Calculator & Multi-Cuisine/Language Support | Core AI Product |
| `F-07` | Entry Editing, Auto-Complete & Favorite/Recent Meal Reuse | Core AI Product |
| `F-08` | Weight Progress Tracking & Target Trend Chart | Core AI Product |
| `F-09` | Micronutrients, Water, AI Insights, Weekly Reports, Reminders & Social Groups | Core AI Product |
| `F-10` | Landing Page Hero, Navigation & Multi-Channel App Store / Deep-Link Funnel | Web Showcase & Growth |
| `F-11` | Social Proof Badges & Testimonials Showcase | Web Showcase & Growth |
| `F-12` | Editorial Blog, Podcast Hub & Newsletter Capture | Web Showcase & Content |
| `F-13` | Affiliate & Referral Acquisition Program | Web Showcase & Growth |
| `F-14` | Free Trial & Subscription Monetization Model | Monetization & Billing |
| `F-15` | SEO, Structured Data, Web Analytics & Attribution Infrastructure | Web Platform & Telemetry |
| `F-16` | Privacy, Legal Terms, Medical Disclaimers & AI Data Governance | Governance & Compliance |

---

### `F-01` — Natural-Language Chat Meal Logging & Itemized Breakdown
- **Verified Observation:**
  - Homepage `.feature-3-section` (`"Chat-Based Calorie Tracker"`) states: *"Log meals and exercise with a user-friendly AI chat, no databases needed."*
  - Screenshot `6787a42dc047bb654419df1c...` depicts the `"What did you eat or exercise?"` chat input and a structured meal log card (e.g., `Grilled Salmon, Steamed Broccoli, Brown Rice`) showing echoed text, per-ingredient rows with portion units, inline nutrient chips (`Calories`, `Carbs`, `Protein`, `Fat`), meal totals, `% of daily goal` progress bars, timestamp, Edit pencil icon, and `⋮` menu.
  - App Store and Google Play descriptions give the canonical prompt example: `"two eggs, toast, and a latte"`.
  - Privacy Policy Section 6 explicitly discloses `Natural language processing` via third-party AI providers including **OpenAI**.
- **Unobservable Boundaries:**
  - Exact prompt engineering, OpenAI model version, latency SLA, ambiguity-clarification multi-turn chat behavior (e.g., whether the AI asks follow-up questions vs immediately committing an estimate), and exact handling of malformed or multi-meal messages.
  - Exact production nutrition reference lookup vs pure LLM estimation.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` A backend NLP extraction service calls OpenAI structured-output / tool-calling APIs to parse free-text meal descriptions into a normalized array of `{ingredient, quantity, unit, preparation}` tokens.
  - `[INFERRED]` Extracted food tokens are either matched against a reference nutrition database (e.g., USDA FoodData Central / branded label index) or supplemented by model priors for regional/composite dishes, then summed and returned as a typed JSON payload rendered into the chat log card.

### `F-02` — Photo-Based AI Meal Recognition & Portion Estimation
- **Verified Observation:**
  - Homepage `.feature-2-section` (`"Photo-Based Calorie Tracking"`) states: *"just snap a photo of your meal and our advanced AI will instantly and accurately estimate your portion size, macros, and calorie count."*
  - Screenshot `6787a42d685750114314cd99...` shows a camera-frame food plate visual; hero center screenshot `6787a42d8a2a917de74c5049...` shows a photo-logged breakfast card displaying the uploaded meal thumbnail above itemized nutrition chips.
  - Chat bar includes dedicated Photo Gallery and Camera trigger icons.
  - Blog post `/blog/how-accurate-are-ai-calorie-counters` documents the 4-stage conceptual pipeline (`Find the food`, `Name each item`, `Estimate the portion`, `Match nutrition data`) and cites a 2023 systematic review (52 papers, 0.10%–38.3% error range) while noting blind spots (hidden oils, depth, recipes, brands, off-camera items).
  - Privacy Policy Section 1 discloses device `camera` permission; Section 6 discloses `Image analysis` via OpenAI.
  - App Store review (`ClevelandChick`, Sep 23) reports a real-world discrepancy where AI photo estimation logged `2 ounces` of beef vs `5 1/2 ounces` on a kitchen scale.
- **Unobservable Boundaries:**
  - Image upload resolution/compression settings, whether users can attach an optional text caption alongside a photo during capture (recommended in `/blog/how-to-count-calories-in-homemade-food` as `"photo-plus-description"`), and whether raw meal images are retained in object storage or discarded post-inference.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` The mobile client captures or selects a photo, compresses/downscales it client-side, and uploads it (with optional user context) to an API gateway that forwards it to a multimodal vision model (OpenAI Vision).
  - `[INFERRED]` The vision model segments visible food items, estimates relative 2D/volumetric portions against plate/utensil cues, and returns structured ingredient records identical in schema to `F-01` so the same card component and edit workflow apply uniformly.

### `F-03` — Voice Meal & Exercise Logging
- **Verified Observation:**
  - Apple App Store listing (`id6477719720`) explicitly lists: *"• Voice Logging: Hands full? Say what you ate and let Journable log it for you."* and *"Type what you ate, say it out loud, or snap a photo of your plate."*
  - Google Play listing (`com.journable.app`) repeats: *"🎙️ Voice Logging: Hands full? Say what you ate and the AI logs the calories and macros for you."*
  - Contrast observation: The 7 screenshots embedded on `https://www.journable.com/` show only 3 right-hand icons next to `"What did you eat or exercise?"` (Bookmark/Favorites, Photo Gallery, Camera) with no microphone icon visible in those static website captures.
- **Unobservable Boundaries:**
  - Exact in-app UI placement of the microphone trigger (e.g., whether it appears when the input is empty, inside an updated v2.1.273 layout, or via OS keyboard dictation vs native audio capture).
  - Audio transcription engine (device OS speech recognition vs OpenAI Whisper / Realtime API) and language auto-detection behavior across the 72 supported languages.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` Voice input records short audio clips (requiring microphone permission) and transcribes speech to text via a speech-to-text service (such as Whisper or native iOS/Android STT), then routes the resulting transcript directly into the same `F-01` / `F-04` NLP extraction pipeline.

### `F-04` — Conversational Exercise & Calorie Burn Estimation
- **Verified Observation:**
  - Hero right screenshot `6787a42d82c7ad334f833775...` depicts the Exercise Logs view, showing echoed natural-language entries (e.g., `"45 minutes tennis"`, `"3km light jog"`), estimated `Calories` burned, an AI-generated explanatory rationale paragraph explaining how the burn was calculated, timestamp, Edit icon, and `⋮` menu.
  - Calories summary card (`F-05`) explicitly adds `Exercise` calories back into `Remaining` budget (observed example: `1947 + 610 = 2557`).
  - App Store / Google Play listings state: *"Tell Journable you went for a 30-minute walk. It logs the workout and estimates the calories you burned."*
  - App Store review (`Jonnnyh`, `03/03/2025`) notes inability to sync progress with Apple Health; developer replied that Apple Health integration *"is on the roadmap and coming soon"*.
- **Unobservable Boundaries:**
  - Whether user biometrics (weight, age, sex, height from onboarding) are dynamically injected into MET-based burn calculations, whether users can toggle off "eat back exercise calories" in settings, and whether Apple Health / Google Health Connect sync shipped in `v2.1.273`.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` The backend intent classifier distinguishes food vs exercise (or handles mixed messages) and extracts `{activity_type, duration_minutes, distance, intensity}`.
  - `[INFERRED]` Burn estimation combines user body weight (from profile) with standard Metabolic Equivalent of Task (MET) lookup tables or LLM-estimated MET values (`Calories = MET × weight_kg × duration_hr`), generating a human-readable rationale string alongside the numeric kcal output.

### `F-05` — Daily Calorie/Macro Dashboard & Expandable Calendar Heat-Map
- **Verified Observation:**
  - Screenshots `6787a42d8a2a...`, `6787a42dc047...`, and `6787a42de484...` reveal a persistent top summary header with hamburger drawer (`≡`), expandable `Today ▾` date selector, Stats icon, and Diary/Summary icon.
  - `Calories` card displays `Food`, `Exercise`, and `Remaining` (`1947 + 610 = 2557` observed).
  - `Macros` card displays `Carbs (g)`, `Protein (g)`, `Fat (g)` as `consumed/target` (`56/195`, `31/171`, `13/55` observed).
  - Screenshot `6787a42de484...` shows the expanded `Today ▾` panel: month chips (`Apr..Oct`), a 7-day strip (`Thu 16..Wed 22`), and a color-coded monthly calendar adherence heat-map.
  - Google Play review (`Mark Lowry`, `Dec 8, 2026`) mentions recent UI updates adding `"time of day and type of meal"`, indicating iterative changes to the diary card layout after the website screenshots were captured.
- **Unobservable Boundaries:**
  - Exact color-coding thresholds for the calendar heat-map (e.g., green within target tolerance vs amber/red over/under budget), exact contents of the Stats and Diary/Summary top-right tabs, and the exact post-Dec-2026 meal-type grouping UI.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` Daily aggregates are computed client-side or synced from backend entry queries grouped by user local timezone date, dynamically recalculating `Remaining = DailyTarget - FoodCalories + ExerciseCalories` and macro percentages whenever an entry is added, edited, or deleted.
  - `[INFERRED]` The monthly calendar heat-map queries pre-aggregated daily summary records (`date, total_kcal, target_kcal, status`) to color each day cell without loading full chat histories for all 30 days.

### `F-06` — Personalized Goal Setting, Calculator & Multi-Cuisine/Language Support
- **Verified Observation:**
  - Homepage `#Features` (`track-section`) highlights two dedicated pillars: `Personalized Goal Setting` (*"Set your own health goals and track your progress within the app"*) and `Track Local & International Foods` (*"Journable's AI understands a wide variety of foods, from homemade meals to restaurant dishes"*).
  - App Store & Google Play listings state: *"Use the built-in calorie and macro calculator to set a daily calorie target and plan for a calorie deficit"*, plus support for `"keto, low-carb, high-protein, vegetarian, vegan"` or custom plans, and `"home-cooked meals, restaurant dishes, and local and international foods"`.
  - Apple App Store `Information` block confirms `72` supported languages (`English and 71 more`).
- **Unobservable Boundaries:**
  - Exact BMR/TDEE formula used by the built-in calculator (e.g., Mifflin-St Jeor vs Katch-McArdle), activity-level multipliers, pace-of-loss guardrails (e.g., minimum safe calorie floors), and how localized UI translations vs localized food knowledge are handled across all 72 languages.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` Onboarding collects age, sex, height, weight, target weight, activity level, and goal pace to compute TDEE and macro gram splits (supporting diet presets like keto or high-protein), while allowing manual target overrides.
  - `[INFERRED]` Multilingual and international-cuisine understanding leverages OpenAI's multilingual LLM pretraining rather than rigid localized keyword dictionaries, enabling colloquial dish names (e.g., regional homemade recipes) to resolve into calorie/macro estimates.

### `F-07` — Entry Editing, Auto-Complete & Favorite/Recent Meal Reuse
- **Verified Observation:**
  - Homepage screenshots depict an Edit (pencil) icon and Overflow (`⋮`) menu on every meal and exercise card, plus a Bookmark/Favorites icon directly inside the chat input bar.
  - Google Play review (`justin agodzo`, `July 23, 2025`) praises that *"you can edit it if it's not quite right"*; Journable's official reply (`August 5, 2025`) confirms: *"tap the button next to the chatbox to open the Favorites and Recent Entries tab"*.
  - App Store review reply (`09/01/2025` to `dreamhousegirl`) confirms: *"When you start typing a meal or ingredient, auto-complete suggests items you’ve logged before so you can select them without re-entering ingredients. You can also save meals and reuse them anytime."*
  - Store listings describe `Favorite Foods`: *"Find a recent entry or log your go-to meals and workouts again with a single tap."*
- **Unobservable Boundaries:**
  - Exact editing granularity (inline numeric override vs quantity scaling vs re-prompting AI like `"actually it was half a cup"`), delete/copy actions inside `⋮`, and whether auto-complete queries local SQLite/index or a remote user-history endpoint.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` Each logged entry is persisted as an editable structured record (not immutable chat text), allowing users to adjust ingredient weights, swap items, or modify calorie/macro values directly and trigger immediate daily dashboard recalculation.
  - `[INFERRED]` Auto-complete indexes the user's prior food/meal templates locally (with cloud backup) for instant prefix matching and one-tap re-logging without invoking a paid LLM inference call.

### `F-08` — Weight Progress Tracking & Target Trend Chart
- **Verified Observation:**
  - Hero left screenshot (`6787a42ddf72cdddcae6c8d3...`) displays the Weight Tracker interface: `Current Weight` vs `Target Weight` header cards, `Week / Month / Year / All time` segmented time-range filter tabs, a line graph with a dashed green horizontal target-weight reference line, a reverse-chronological list of timestamped weight entries, and a `+` add-entry button.
  - App Store & Google Play listings describe: *"Set a target weight and see the trend on a graph instead of judging your progress by a single weigh-in."*
- **Unobservable Boundaries:**
  - Supported weight units (`kg`, `lbs`, `st`), whether the chart computes a moving-average trendline or connects raw weigh-in points, decimal precision, and whether weight logs can also be entered conversationally in chat (e.g., `"I weigh 72kg today"`).
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` Weight logs are stored in a time-series table (`user_id, weight_value, unit, recorded_at`), queried by date window (`7d`, `30d`, `365d`, `all`), and rendered using a native charting component against the user's target weight threshold.

### `F-09` — Micronutrients, Water, AI Insights, Weekly Reports, Reminders & Social Groups
- **Verified Observation:**
  - Listed explicitly in both Apple App Store and Google Play Store descriptions (though **not depicted** in the 7 screenshots on `https://www.journable.com/`):
    1. **Complete Nutrition Tracker:** Tracks `fiber, sugar, net carbs, and micronutrients such as vitamins`.
    2. **AI-Powered Insights:** *"Get nutrition tips based on your own entries so you understand what you're eating, not just how much."*
    3. **Water Tracker:** *"Set a daily water goal, log each glass, and see how much you've had."*
    4. **Weekly Reports:** *"Review your weight, calories, and macros every week, and share your progress with your personal trainer, nutritionist, dietitian, friends, or family."*
    5. **Groups & Challenges:** *"Join groups with friends and family, react and comment on each other's progress, and take on monthly challenges to stay motivated."* Directly corroborated on `https://www.journable.com/track-better-together` (`HTTP 200`, `"Track Better Together"`), which explicitly states: *"Stay accountable with a shared feed & leaderboard. Share your daily food journal with the people who support your goals: friends, family, or a nutrition professional."*
    6. **Smart Reminders:** *"Choose when you'd like a nudge to log a meal or workout."* (Privacy Policy Sec. 1 confirms `Push Notifications` permission.)
- **Unobservable Boundaries:**
  - Exact visual layouts inside the app, specific vitamin/mineral list tracked, data-sharing privacy controls within Groups & Challenges (e.g., whether calories/weights are masked or public to group members), weekly report export format (PDF/image/deep link), and whether AI Insights run asynchronously or on-demand.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` Micronutrients (`fiber, sugar, net carbs, vitamins`) are populated from the same ingredient-breakdown payload (`F-01`/`F-02`) and surfaced in a secondary detail view (likely behind the top-right Diary/Summary or Stats icons).
  - `[INFERRED]` Groups & Challenges operate via in-app/shared invite links (using `/track-better-together` as the web fallback/landing page while `/invite/` currently redirects to `/`), cloud-synced activity feeds/leaderboards with reactions and comments, and scheduled push-notification triggers via APNs/FCM for Smart Reminders.

### `F-10` — Landing Page Hero, Navigation & Multi-Channel App Store / Deep-Link Funnel
- **Verified Observation:**
  - Fixed `95px` navbar with anchor navigation (`/#Features`, `/#Testimonials`), email contact (`mailto:hello@journable.com`), and subpages (`/blog`, `/affiliate-program`).
  - Dual iOS App Store (`id6477719720`) and Google Play (`com.journable.app`) SVG download badges appear in 3 homepage locations: Hero, `feature-3-section`, and Footer.
  - Blog articles embed **Adjust** attribution links (`https://app.journable.com/?adj_t=221lxf5i_22gp2q5i&adj_campaign=Blog&adj_fallback=https%3A%2F%2Fwww.journable.com%2F&adj_redirect_macos=https%3A%2F%2Fwww.journable.com%2F`).
  - All 5 `robots.txt`-disallowed funnel routes were verified live:
    - `/download` (`HTTP 200`): Static Webflow store-badge page (`"Download Journable Today and Chat Your Way to Health & Fitness"`) containing direct App Store & Google Play links with zero client-side JS or QR device-detection redirect logic.
    - `/track-better-together` (`HTTP 200`): Static Webflow social-accountability landing page (`"Track Better Together"`) with store badges.
    - `/pro-download/`, `/invite/`, `/invite-pro/`: HTTP redirects resolving directly to `https://www.journable.com/`.
- **Unobservable Boundaries:**
  - Adjust SDK deferred deep-link parameters post-install and whether external marketing campaigns pass parameters through `/pro-download/`, `/invite/`, or `/invite-pro/` prior to fallback redirection to `/`.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` `app.journable.com` acts as an Adjust-backed smart link router that inspects `User-Agent` to route iOS visitors to the App Store, Android visitors to Google Play, and desktop/macOS visitors back to `www.journable.com`, while preserving campaign/referral attribution across app installation.

### `F-11` — Social Proof Badges & Testimonials Showcase
- **Verified Observation:**
  - `.featured-section` displays `"As featured in"` with 4 external badges linking to Product Hunt (`post_id=454768`, live embed badge SVG), There's An AI For That (`v=1203849`), `superhuman.ai`, and `aitoolreport.com`.
  - `#Testimonials` renders 6 static cards (`.combine-clients4_item-2`) with 5-star emojis, inline color-highlighted phrase spans (Amber `#F27900`, Cyan `#00A1C1`, Violet `#472DEF`), and first-name/initial attributions (`Tatakae`, `Joseph E.`, `Grace`, `Hasan K.`, `Garima J.`, `Pauline T.`).
  - The exact same 6 reviews are embedded in `<script type="application/ld+json">` as `MobileApplication` `review` objects with `AggregateRating` (`ratingValue: "5"`, `reviewCount: "6"`).
- **Unobservable Boundaries:**
  - Whether the 6 testimonials were manually curated from App Store / Google Play reviews or pulled once at Webflow build time (there is no live store review sync widget).
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` Testimonials and press badges are statically authored in the Webflow designer and manually mirrored into the page's JSON-LD block for search-engine rich-snippet eligibility.

### `F-12` — Editorial Blog, Podcast Hub & Newsletter Capture
- **Verified Observation:**
  - `/blog` hosts `13` Webflow CMS items across 3 categories (`Weight Loss`, `Training and Exercise`, `The Weigh In Podcast`) with category pill, integer read-time estimate, cover thumbnail, excerpt, and `"Read post"` link.
  - Homepage `.latest-blog-posts-section` dynamically surfaces the 2 most recent CMS posts (`How to Track Macros...` published `July 30, 2026`; `Yoga Beyond the Mat...`).
  - `/blog` and individual posts include `#wf-form-Newsletter-Signup` (`email-2` field + `"Subscribe"` button) promising *"the latest blog posts, podcast episodes, and Journable features straight to your inbox."*
  - Podcast distribution & video embeds verified on `/blog/serah-barakat-nader-diab-yoga-adventure-community` and `/blog/georges-fayad-training-to-feel-good`: episodes for *The Weigh In Podcast* are hosted/distributed on **Riverside** (`https://theweighin.riverside.com/e/...`), **Spotify** (`https://open.spotify.com/episode/...`), and **YouTube** (`https://youtu.be/...`), with YouTube video players embedded directly in article bodies via **Embedly** (`cdn.embedly.com/widgets/media.html` `iframe.embedly-embed`).
- **Unobservable Boundaries:**
  - Backend email marketing provider (ESP) connected to Webflow form submissions (e.g., Mailchimp, ConvertKit, Customer.io) and double opt-in behavior.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` Webflow CMS collections drive both `/blog` and the homepage 2-card teaser, while `#wf-form-Newsletter-Signup` submits to Webflow's native form handler or an external webhook/ESP integration for drip/newsletter campaigns.

### `F-13` — Affiliate & Referral Acquisition Program
- **Verified Observation:**
  - `/affiliate-program` promotes `50%` recurring commission for up to `12 months` (`first annual subscription payment, or first 12 monthly subscription payments`) and directs applicants to `https://affiliates.journable.com/`.
  - `https://affiliates.journable.com/` redirects to `https://affiliates.journable.com/login`, rendered by **Tolt** (`"Powered by Tolt."`, `https://journable.tolt.io/`), using passwordless email verification code login/signup.
  - Affiliates receive a **custom referral code** that grants referred users a **7-day free trial of Journable Premium**.
  - `/affiliate-terms` specifies: USD payouts via **PayPal** on the **15th of the following month**; `$25 USD` minimum payout threshold with rollover; first redeemed code per user account wins; refund/chargeback clawbacks; strict bans on brand-keyword bidding (`"Journable"`), impersonation, unapproved incentives, and spam.
- **Unobservable Boundaries:**
  - How Tolt/affiliate referral codes are redeemed inside the native iOS/Android apps (e.g., onboarding code input vs App Store Offer Codes / Google Play Promo Codes vs RevenueCat attribute tagging) and exact approval/auto-approval rules inside Tolt.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` Upon code entry in the mobile app (or via deferred deep link), the client attaches the affiliate code to the user's RevenueCat/Stripe customer profile; subscription conversion and renewal webhooks notify Tolt to credit 50% commission for up to 12 billing months.

### `F-14` — Free Trial & Subscription Monetization Model
- **Verified Observation:**
  - Apple App Store (`id6477719720`) discloses `Free · In-App Purchases` with `Monthly $9.99` and `Annual $39.99`.
  - Both stores state: *"Journable includes a free trial. After the trial, you'll need a subscription to keep logging food and exercise. Your subscription includes unlimited entries, all features, and no ads."*
  - Google Play review (`Avanthika Putla`, `November 27, 2026`) notes: *"The free trail only includes 20 sumthing entries"* and reports encountering an error attempting to purchase Premium.
  - Affiliate FAQ states referred users redeeming a partner code receive *"a 7-day free trial of Journable Premium."*
  - Privacy Policy Sec. 1 & Terms of Use Sec. 5–6 list 4 billing entities: **Apple App Store**, **Google Play Store**, **RevenueCat**, and **Stripe**, with automatic renewal and local-currency billing.
- **Unobservable Boundaries:**
  - Exact free-tier entry quota vs time-based trial rules, whether AI photo logging consumes quota faster than text, Android/international localized price tiers, and whether Stripe is used for web paywalls (`pro-download`, `invite-pro`) or direct checkout.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` **RevenueCat** acts as the cross-platform subscription entitlement hub unifying Apple StoreKit, Google Play Billing, and Stripe checkout receipts, gating unlimited AI logging calls server-side once a user's free-entry allowance or 7-day referral trial expires.

### `F-15` — SEO, Structured Data, Web Analytics & Attribution Infrastructure
- **Verified Observation:**
  - `<head>` metadata includes OpenGraph (`og:title`, `og:description`, `og:image`, `og:type`), Twitter Card (`summary_large_image`), and `google-site-verification`.
  - Embedded `<script type="application/ld+json">` structured data across the site:
    - On `/`: `@type: "MobileApplication"` with `operatingSystem: ["iOS", "Android"]`, `Offers` (`price: "0"`, `USD`), `AggregateRating`, `6` `Review` objects, `6` `featureList` strings, and `7` CDN `screenshot` URLs.
    - On `/blog/*` posts (verified on `/blog/serah-barakat-nader-diab-yoga-adventure-community` and `/blog/georges-fayad-training-to-feel-good`): `@type: "BlogPosting"` JSON-LD containing `headline`, `description`, `url`, `datePublished`, `dateModified`, `author`, `publisher` (`Organization: "Journable"`), `articleBody`, `keywords`, `inLanguage`, and `thumbnailUrl`.
    - On `/download` and `/track-better-together`: `@type: "WebPage"` JSON-LD wrapping an `about: { "@type": "MobileApplication" }` entity (note: `/track-better-together` duplicates the `/download` JSON-LD `name`/`url` metadata).
  - Analytics scripts verified in `/` DOM:
    - **Google Tag / GA4 (`G-KSECWX85YD`)** loaded via Webflow first-party proxy path (`/v2645sy3qzdjNjYxOTU0ZWY5ZDg4MDM4ZGFkNDdhZTE0/2W4nCOe24oa8fq0qFGqpIGjthGY`) into `google_tags_first_party` / `dataLayer`.
    - **Meta Pixel (`317326651261097`)** (`fbevents.js`, `n.agent='plwebflow'`).
    - **Adjust** mobile attribution links (`adj_t=221lxf5i_22gp2q5i`) in blog articles.
  - `sitemap.xml` lists `12` URLs (omitting 4 newer `/blog/*` posts such as `how-to-track-macros`, `how-accurate-are-ai-calorie-counters`, `how-to-count-calories-in-homemade-food`, and `serah-barakat-nader-diab-yoga-adventure-community`).
- **Unobservable Boundaries:**
  - Custom GTM/GA4 conversion events, Meta CAPI server-side events, and Adjust post-install event mapping.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` First-party GTM/GA4 proxying is enabled via Webflow/Google Tag Gateway to reduce ad-blocker signal loss, while Adjust links bridge web-to-app store attribution for content marketing.

### `F-16` — Privacy, Legal Terms, Medical Disclaimers & AI Data Governance
- **Verified Observation:**
  - Legal document routing: `/privacy` redirects to `https://app.termly.io/policy-viewer/policy.html?policyUUID=b256e222-60d2-42e0-b7ea-379548211541` and `/terms` redirects to `https://app.termly.io/policy-viewer/policy.html?policyUUID=e43e44c8-1b48-456f-94a5-b278a7e531ec`, whereas the `/` footer `Privacy` link points directly to `https://app.termly.io/document/privacy-policy/b256e222-60d2-42e0-b7ea-379548211541` (all hosted by Termly under **Multicoded LLC**, `privacy@journable.com`, `support@journable.com`).
  - Privacy Policy Sec. 1 explicitly classifies `health data` as `Sensitive Information`, lists payment processors (`Apple, Google, RevenueCat, Stripe`), and confirms Google API Limited Use adherence.
  - Privacy Policy Sec. 6 (`DO WE OFFER ARTIFICIAL INTELLIGENCE-BASED PRODUCTS?`) explicitly discloses sharing user input, output, and personal information with third-party `"AI Service Providers", including OpenAI` for `Image analysis`, `Natural language processing`, and `AI automation`.
  - Terms of Use Sec. 20 provides a broad `AS-IS AND AS-AVAILABLE` disclaimer of accuracy warranties.
  - Blog post `/blog/how-accurate-are-ai-calorie-counters` includes an explicit educational/medical disclaimer advising users with medical nutrition therapy, insulin dosing, allergies, pregnancy, or eating-disorder recovery not to rely on photo estimates alone and to consult a qualified healthcare professional.
  - Minor discrepancy observed: Google Play Data Safety badge declares *"No data shared with third parties"* while Privacy Policy Sec. 6 states inputs/outputs are shared with OpenAI for AI processing (likely reflecting Google Play's distinction between "service providers/processors" vs third-party sharing, though noteworthy for compliance).
- **Unobservable Boundaries:**
  - Data Processing Agreements (DPAs) with OpenAI (e.g., zero-data-retention / non-training API terms), encryption-at-rest implementation, and automated GDPR/CCPA data-deletion workflows behind `privacy@journable.com`.
- **Inferred Architecture & Mechanics:**
  - `[INFERRED]` Mobile app onboarding obtains user consent to Termly Terms/Privacy and camera/notification permissions before transmitting meal text or images over TLS (`Data is encrypted in transit`) to Journable's API and OpenAI endpoints.

---

## 5. End-to-End User Journey Flows

### Flow 1: Visitor-to-App-Install Funnel
1. User arrives at `https://www.journable.com/` (or a `/blog/*` article via search/social).
2. Evaluates hero positioning (`"Chat your way to Health & Fitness"`), inspects the 3-phone hero visual and 3 deep-dive feature bands, and scans social proof (`As featured in` + 6 testimonials).
3. Clicks either an iOS App Store badge (`id6477719720`), Google Play badge (`com.journable.app`), or an Adjust smart link (`app.journable.com/?adj_t=...` on blog posts).
4. `[INFERRED]` Adjust or device OS opens the corresponding native store listing (or falls back to `journable.com` on desktop/macOS), preserving campaign attribution through first app launch.

### Flow 2: Chat / Photo / Voice / Exercise Logging Flow (Mobile App)
1. User opens the daily dashboard (`Today ▾`), taps the `"What did you eat or exercise?"` pill bar (or taps Camera / Gallery / Voice trigger).
2. Submits natural-language text (e.g., `"two eggs, toast, and a latte"` or `"45 minutes tennis"`), spoken audio, or a meal photo.
3. `[INFERRED]` Client sends payload (compressed image, transcript, or text) to backend AI gateway -> OpenAI processes NLP/Vision -> `[INFERRED]` nutrition/MET grounding computes itemized breakdown.
4. App renders a structured Meal Log Card (ingredient breakdown, serving sizes, macro chips, `% of daily goal` bars) or Exercise Log Card (`Calories` burned + rationale paragraph) and updates the top `Calories` (`Food`, `Exercise`, `Remaining`) and `Macros` (`Carbs`, `Protein`, `Fat`) summary cards.

### Flow 3: Post-Log Review, Edit & Reuse Flow
1. User inspects the AI-generated log card for obvious errors (e.g., portion weight, hidden cooking oil, or swapped ingredient — matching `/blog/how-accurate-are-ai-calorie-counters` `"under a minute"` review checklist).
2. Taps the **Edit (pencil)** icon or **Overflow (`⋮`)** menu to adjust items/quantities or remove entries.
3. For recurring meals/workouts, user either types in the chat bar to trigger **auto-complete** from prior entries, or taps the **Bookmark/Favorites** icon next to the input bar to select from saved **Favorites & Recent Entries** in one tap.

### Flow 4: Weight & Goal Monitoring Flow
1. User navigates to the **Weight Tracker** view (depicted in hero left screenshot `6787a42ddf72...`), checking `Current Weight` vs `Target Weight`.
2. Toggles time horizons (`Week / Month / Year / All time`) to inspect trend trajectory relative to the dashed green target line, or taps `+` to log a new timestamped weigh-in.
3. Switches back to the main diary and taps `Today ▾` to inspect the **monthly adherence calendar heat-map** and 7-day strip (`Thu 16..Wed 22`) for multi-day consistency.

### Flow 5: Blog-to-Newsletter / App Flow
1. User discovers an educational article on `/blog` (e.g., `Weight Loss`, `Training and Exercise`, or `The Weigh In Podcast`).
2. Reads the guide (e.g., macro basics, homemade recipe counting, or AI photo accuracy limits) and encounters inline contextual Adjust deep links (`"use Journable to log a meal..."`) plus store badges.
3. Optionally submits email via `#wf-form-Newsletter-Signup` (`#email-2`) at the bottom of `/blog` or any article page to receive new posts, podcast episodes, and product updates.

### Flow 6: Affiliate Onboarding & Referral Attribution Flow
1. Creator/coach visits `/affiliate-program`, reviews the 50% / 12-month terms and 12-item FAQ, and clicks `"Join the Program"` -> `https://affiliates.journable.com/login` (`Tolt`).
2. Signs up via email verification code and receives a unique **referral code**.
3. Shares the code with their audience; referred users redeem the code to unlock a **7-day free trial of Journable Premium**.
4. When a referred user converts to a paid Monthly or Annual subscription within their first account code redemption, `[INFERRED]` RevenueCat/Stripe notifies Tolt, crediting `50%` of eligible revenue for the first annual payment or first 12 monthly payments.
5. On the 15th of the following month (next business day on weekends/holidays), Tolt/Journable issues USD **PayPal** payouts once accrued commissions reach `$25 USD` (rolling over smaller balances and deducting refunds/chargebacks).

---

## 6. Pricing, Trial & Monetization Tier Matrix

| Tier / Offer | Verified Price & Terms | Entitlements & Access | Verification Source & Notes |
|---|---|---|---|
| **Free Download / Standard Free Trial** | `$0` download; trial entry cap reported by user review as `"20 sumthing entries"` (exact cap unverified) | Core onboarding, chat/photo logging up to trial limit; afterward *"a subscription is required... to keep logging food and exercise"* | App Store, Google Play (`Avanthika Putla` review, Nov 27, 2026) |
| **Affiliate Referral Trial** | `$0` for `7 days` via affiliate referral code | `7-day free trial of Journable Premium` | `/affiliate-program` FAQ (`"What do referred users get?"`) |
| **Journable Premium — Monthly** | **`$9.99 / month`** (US Apple App Store IAP) | Unlimited food & exercise entries, all features (voice, photo, insights, reports, groups), ad-free experience; auto-renews monthly | Apple App Store `id6477719720` IAP metadata; Terms Sec. 6 |
| **Journable Premium — Annual** | **`$39.99 / year`** (US Apple App Store IAP; ~`$3.33/mo`, ~67% savings vs 12×`$9.99`) | Identical unlimited Premium entitlements; auto-renews annually | Apple App Store `id6477719720` IAP metadata; Terms Sec. 6 |

### Payment Infrastructure & Monetization Boundaries
- **Verified Billing Stack (Privacy Policy Sec. 1 & Terms Sec. 5):** Apple App Store (Apple Inc.), Google Play Store (Google LLC), **RevenueCat**, and **Stripe**. Journable does not store raw payment card numbers, receiving only confirmation, subscription status, and purchase value.
- **Unobservable Monetization Boundaries:**
  - Exact Google Play USD and localized international regional pricing (e.g., INR, EUR, GBP, BRL — Terms Sec. 5 notes *"Local currency of the customer's App Store/Play Store account"*).
  - Exact differentiation between entry-count-based free trial vs 7-day time-boxed referral trial, and whether non-logging tabs (e.g., viewing historical Weight Tracker or Diary) remain accessible after trial exhaustion.
  - Exact role of Stripe in production (likely web checkout or unlinked checkout flows, as `/pro-download/` and `/invite-pro/` currently HTTP-redirect to `/`, vs RevenueCat cross-platform syncing).

---

## 7. AI Capability, Grounding & Limitation Analysis

### 7.1 Input Modalities & Web vs Mobile Split
- **Web (`journable.com`):** Zero live AI endpoints exposed in browser; all AI capabilities are demonstrated via static copy, 7 mobile screenshots, and educational blog guides.
- **Mobile App Modalities:**
  1. **Natural-Language Text Chat (`F-01`, `F-04`):** Meals and workouts in free-form prose across 72 languages.
  2. **Meal Photography (`F-02`):** Camera capture or photo library upload for multi-item plate estimation.
  3. **Voice Input (`F-03`):** Advertised across both App Store and Google Play (*"hands full... say what you ate"*), absent from the 3-icon input bar shown in the older website screenshots.

### 7.2 Observed Structured Output Schema (From App Screenshots)
From the rendered Meal and Exercise cards (`6787a42dc047...`, `6787a42d8a2a...`, `6787a42d82c7...`), the AI pipeline produces a deterministic UI-bound schema:
- **Meal Log Output:**
  - `source_prompt` (echoed text) or `image_thumbnail`
  - `items[]`: `{ item_name, portion_description, calories_kcal, carbs_g, protein_g, fat_g }` (plus micronutrients such as fiber, sugar, net carbs, and vitamins per store listings)
  - `meal_totals`: `{ calories_kcal, carbs_g, protein_g, fat_g }` + `% of daily goal` progress indicators
  - `metadata`: `{ timestamp, editable: true }`
- **Exercise Log Output:**
  - `source_prompt` (e.g., `"45 minutes tennis"`)
  - `calories_burned_kcal`
  - `ai_rationale` (natural-language explanation paragraph justifying the calorie burn estimate)
  - `metadata`: `{ timestamp, editable: true }`

### 7.3 Grounding, Accuracy Constraints & AI Disclosure
- **Third-Party AI Sub-Processing (Privacy Policy Sec. 6):** Explicitly identifies **OpenAI** among third-party `"AI Service Providers"` performing `Image analysis`, `Natural language processing`, and `AI automation`.
- **Grounding & Error Propagation (`/blog/how-accurate-are-ai-calorie-counters`):**
  - Journable's own editorial team transparently documents that AI photo tracking is a **4-step chained inference** (`Find food -> Name item -> Estimate portion -> Match nutrition data`) where errors compound across steps.
  - Cites **USDA FoodData Central** (`fdc.nal.usda.gov`) to explain that different database data types (reference analysis vs calculated recipes vs branded labels) yield different calorie outputs even for identical food recognition.
  - Explicitly enumerates **5 inherent photo blind spots**: (1) hidden cooking oils, butter, and dressings; (2) exact weight and 2D-to-3D depth/thickness distortion; (3) invisible recipe proportions in mixed dishes (curries, soups, smoothies, lasagnas); (4) brand/formulation variance; (5) off-camera snacks, drinks, and leftovers.
  - Advocates a **"human-in-the-loop quick confirmation"** workflow rather than blind acceptance (*"Treat the photo as evidence, not a verdict"*).
- **Safety & Medical Governance:** Terms of Use Sec. 20 disclaims all warranties on content accuracy (`AS-IS`), and the accuracy guide explicitly warns against relying on photo estimates for **medical nutrition therapy, insulin dosing, allergy management, pregnancy nutrition, or eating-disorder recovery**.

### 7.4 Real-World UX Friction & Edge Cases (Observed in Store Reviews & Replies)
1. **Portion Weight & Quantity Edge Cases:** App Store review (`ClevelandChick`, Sep 23) documents severe underestimation on photo analysis (`2 oz` estimated vs `5.5 oz` weighed) and occasional `"zeroed out value"` bugs when inputting quantities—illustrating the gap between visual estimation and kitchen-scale precision.
2. **Logging Friction vs Structured Metadata:** Google Play review (`Mark Lowry`, Dec 8, 2026) criticizes a late-2026 UI update requiring `"time of day and type of meal"`, arguing it adds clutter and friction compared to Journable's original pure-chat simplicity.
3. **Feature Discoverability:** Multiple 2025 store reviews (`justin agodzo`, `dreamhousegirl`) requested saved/reusable meals; official developer replies confirmed **auto-complete** and the **Favorites and Recent Entries** bookmark button already exist, revealing a UI discoverability gap.
4. **Ecosystem Integrations & Billing Errors:** An App Store user (`Jonnnyh`, `03/03/2025`) flagged missing **Apple Health** sync (confirmed as *"on the roadmap"*), and a Google Play user (`Avanthika Putla`, `Nov 27, 2026`) reported an error attempting to upgrade to Premium after exhausting the ~20-entry free trial.
