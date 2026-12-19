import fs from "fs";
import path from "path";
import vm from "vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { APIContext } from "astro";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { LiquidGlassStage } from "@/components/studio/LiquidGlassStage";
import { buildDiaryCsv, buildDiaryJson, escapeCsvCell } from "@/lib/client/export-diary";
import { resetQuotaStoreForTests } from "@/lib/security/rate-limit";
import { createSeedDiaryState, writeUserDiary } from "@/lib/storage";
import { POST as loginPost } from "@/pages/api/v1/auth/login";
import { PUT as diaryPut } from "@/pages/api/v1/diary";
import { GET as togetherGet } from "@/pages/api/v1/together";
import { POST as cheerPost } from "@/pages/api/v1/together/cheer";

const DATA_DIR = path.join(process.cwd(), ".journable-data");

function ctx(request: Request, clientAddress?: string): APIContext {
  return { request, clientAddress } as unknown as APIContext;
}

function jsonReq(
  url: string,
  body: unknown,
  options: { method?: string; cookie?: string; headers?: Record<string, string> } = {}
): Request {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers ?? {}),
  };
  if (options.cookie) headers.Cookie = options.cookie;
  return new Request(url, {
    method: options.method ?? "POST",
    headers,
    body: JSON.stringify(body),
  });
}

describe("Power-User Workflows, Multi-Tab Sync & Export Integrity", () => {
  const initialFiles = new Map<string, Buffer>();
  let dataDirExisted = false;

  beforeAll(() => {
    dataDirExisted = fs.existsSync(DATA_DIR);
    if (dataDirExisted) {
      for (const name of fs.readdirSync(DATA_DIR)) {
        if (name.endsWith(".tmp")) continue;
        const full = path.join(DATA_DIR, name);
        try {
          if (fs.statSync(full).isFile()) {
            initialFiles.set(name, fs.readFileSync(full));
          }
        } catch {
          // Ignore transient files removed by parallel workers
        }
      }
    }
  });

  beforeEach(() => {
    resetQuotaStoreForTests();
  });

  afterAll(() => {
    if (!dataDirExisted) {
      if (fs.existsSync(DATA_DIR)) fs.rmSync(DATA_DIR, { recursive: true, force: true });
      return;
    }
    if (fs.existsSync(DATA_DIR)) {
      for (const name of fs.readdirSync(DATA_DIR)) {
        if (name.endsWith(".tmp")) continue;
        const full = path.join(DATA_DIR, name);
        try {
          if (!initialFiles.has(name) && fs.statSync(full).isFile()) {
            fs.unlinkSync(full);
          }
        } catch {
          // Ignore transient files removed by parallel workers
        }
      }
      for (const [name, buf] of initialFiles.entries()) {
        fs.writeFileSync(path.join(DATA_DIR, name), buf);
      }
    }
  });

  it("detects stale multi-tab PUT /api/v1/diary overwrites with 409 Conflict and returns latest_diary", async () => {
    const loginRes = await loginPost(
      ctx(jsonReq("http://localhost:3000/api/v1/auth/login", { username: "v", pin: "1234" }), "198.51.100.30")
    );
    const cookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0];

    const seed = createSeedDiaryState("user_1");
    const firstPut = await diaryPut(
      ctx(jsonReq("http://localhost:3000/api/v1/diary", { diary: seed }, { method: "PUT", cookie }), "198.51.100.31")
    );
    expect(firstPut.status).toBe(200);
    const firstJson = (await firstPut.json()) as { updated_at: string };

    // Simulate stale second tab sending an older expected_updated_at
    const stalePut = await diaryPut(
      ctx(
        jsonReq(
          "http://localhost:3000/api/v1/diary",
          { diary: seed, expected_updated_at: "2020-01-01T00:00:00.000Z" },
          { method: "PUT", cookie }
        ),
        "198.51.100.32"
      )
    );
    expect(stalePut.status).toBe(409);
    const conflictJson = (await stalePut.json()) as { code: string; latest_diary: { updated_at: string } };
    expect(conflictJson.code).toBe("diary_conflict");
    expect(conflictJson.latest_diary.updated_at).toBe(firstJson.updated_at);

    // Matching expected_updated_at succeeds cleanly
    const freshPut = await diaryPut(
      ctx(
        jsonReq(
          "http://localhost:3000/api/v1/diary",
          { diary: seed, expected_updated_at: firstJson.updated_at },
          { method: "PUT", cookie }
        ),
        "198.51.100.33"
      )
    );
    expect(freshPut.status).toBe(200);
  });

  it("persists partner cheers via POST /api/v1/together/cheer and masks targets when share_with_partner=false", async () => {
    const unauthCheer = await cheerPost(
      ctx(jsonReq("http://localhost:3000/api/v1/together/cheer", { target_id: "user_2" }), "198.51.100.40")
    );
    expect(unauthCheer.status).toBe(401);

    const loginRes = await loginPost(
      ctx(jsonReq("http://localhost:3000/api/v1/auth/login", { username: "v", pin: "1234" }), "198.51.100.41")
    );
    const cookie = (loginRes.headers.get("set-cookie") ?? "").split(";")[0];

    const csrfCheer = await cheerPost(
      ctx(
        jsonReq(
          "http://localhost:3000/api/v1/together/cheer",
          { target_id: "user_2" },
          { cookie, headers: { Origin: "https://evil.example" } }
        ),
        "198.51.100.42"
      )
    );
    expect(csrfCheer.status).toBe(403);

    const priyaDiary = createSeedDiaryState("user_2");
    priyaDiary.profile.share_with_partner = true;
    await writeUserDiary("user_2", priyaDiary);

    const cheer1 = await cheerPost(
      ctx(jsonReq("http://localhost:3000/api/v1/together/cheer", { target_id: "user_2" }, { cookie }), "198.51.100.43")
    );
    expect(cheer1.status).toBe(200);
    const c1Json = (await cheer1.json()) as { today_cheers: number };
    expect(c1Json.today_cheers).toBeGreaterThanOrEqual(1);

    const feedRes = await togetherGet(
      ctx(new Request("http://localhost:3000/api/v1/together", { headers: { Cookie: cookie } }))
    );
    const feedJson = (await feedRes.json()) as { partners: Array<{ id: string; today_cheers: number }> };
    const priya = feedJson.partners.find((p) => p.id === "user_2");
    expect(priya?.today_cheers).toBe(c1Json.today_cheers);

    // Mask daily_calorie_target, protein_target_g, water_goal_ml when sharing is disabled
    priyaDiary.profile.share_with_partner = false;
    await writeUserDiary("user_2", priyaDiary);
    const maskedFeed = await (
      await togetherGet(ctx(new Request("http://localhost:3000/api/v1/together", { headers: { Cookie: cookie } })))
    ).json();
    const hiddenPriya = maskedFeed.partners.find((p: { id: string }) => p.id === "user_2");
    expect(hiddenPriya.daily_calorie_target).toBe(0);
    expect(hiddenPriya.protein_target_g).toBe(0);
    expect(hiddenPriya.water_goal_ml).toBe(0);
    expect(hiddenPriya.today_cheers).toBe(0);

    // Cheer POST must return 403 when target partner has paused sharing
    const pausedCheer = await cheerPost(
      ctx(
        new Request("http://localhost:3000/api/v1/together/cheer", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Origin: "http://localhost:3000",
            Cookie: cookie,
          },
          body: JSON.stringify({ target_id: "user_2" }),
        })
      )
    );
    expect(pausedCheer.status).toBe(403);
  });

  it("exports valid JSON backups and formula-injection-safe CSV spreadsheets", () => {
    expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(escapeCsvCell("+1+1")).toBe("'+1+1");
    expect(escapeCsvCell("-2+3")).toBe("'-2+3");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvCell('2 roti, "homemade"')).toBe('"2 roti, ""homemade"""');

    const seed = createSeedDiaryState("user_1");
    const csv = buildDiaryCsv(seed);
    expect(csv.split("\n")[0]).toContain("date,entry_type,slot_or_activity");
    expect(csv).toContain("meal");
    expect(csv).toContain("exercise");
    expect(csv).toContain("daily_recovery");

    const jsonStr = buildDiaryJson(seed);
    const parsed = JSON.parse(jsonStr) as { app: string; diary: { profile: { weight_kg: number } } };
    expect(parsed.app).toBe("My Calorie");
    expect(parsed.diary.profile.weight_kg).toBe(seed.profile.weight_kg);
  });

  it("removes CommandPaletteModal / ⌘K completely, restores self-hosted Zerowing Liquid Glass with live NeuralNoise in Light Theme, and keeps zero color gradients", () => {
    const root = process.cwd();

    // 1. CommandPaletteModal & ⌘K are completely removed
    expect(
      fs.existsSync(path.join(root, "src/components/studio/modals/CommandPaletteModal.tsx"))
    ).toBe(false);

    const trackerSrc = fs.readFileSync(
      path.join(root, "src/components/studio/TrackerAppIsland.tsx"),
      "utf8"
    );
    const diaryCtxSrc = fs.readFileSync(
      path.join(root, "src/context/DiaryContext.tsx"),
      "utf8"
    );
    expect(trackerSrc).not.toContain("CommandPaletteModal");
    expect(trackerSrc).not.toContain("⌘K");
    expect(trackerSrc).not.toContain("setCommandPaletteOpen");
    expect(diaryCtxSrc).not.toContain("commandPaletteOpen");

    // 2. Self-hosted Zerowing Liquid Glass vendor copy (no external jsDelivr CDN)
    const vendorPath = path.join(root, "public/vendor/liquid-glass.js");
    expect(fs.existsSync(vendorPath)).toBe(true);
    const vendorSrc = fs.readFileSync(vendorPath, "utf8");
    expect(vendorSrc).toContain('customElements.define("liquid-glass"');

    const layoutSrc = fs.readFileSync(path.join(root, "src/layouts/AppLayout.astro"), "utf8");
    expect(layoutSrc).toContain('src="/vendor/liquid-glass.js"');
    expect(layoutSrc).not.toContain("cdn.jsdelivr.net");

    // 3. LiquidGlassStage keeps NeuralNoise active in Light Theme (pauses only on Calm Mode) and pipes frames
    const stageSrc = fs.readFileSync(
      path.join(root, "src/components/studio/LiquidGlassStage.tsx"),
      "utf8"
    );
    const neuralSrc = fs.readFileSync(
      path.join(root, "src/components/ui/neural-noise.tsx"),
      "utf8"
    );
    const globalCssSrc = fs.readFileSync(path.join(root, "src/styles/global.css"), "utf8");
    expect(stageSrc).not.toContain("isCalm || isLight");
    expect(stageSrc).toContain("el.renderer.setSource(canvas, canvas.width, canvas.height)");
    expect(stageSrc).toContain("el.sceneDirty = true");
    expect(stageSrc).toContain("liquid-glass-viewport");
    expect(stageSrc).toContain("liquid-glass-scroll");
    expect(stageSrc).toContain('el.dataset.piped = "true"');
    expect(neuralSrc).toContain("u_light_mode");
    expect(neuralSrc).toContain("u_bg_color");
    expect(neuralSrc).toContain("webglcontextlost");
    expect(neuralSrc).toContain("webglcontextrestored");
    // Transparent host lets standalone NeuralNoise stay visible on CSS fallback / context loss,
    // and CSS fallback rules override liquid-glass.js's injected stylesheet cleanly.
    expect(globalCssSrc).toMatch(/liquid-glass\s*\{[^}]*background-color:\s*transparent/);
    expect(globalCssSrc).toContain('liquid-glass[data-source="neural"]:not([data-piped="true"])::part(canvas)');
    expect(globalCssSrc).toContain('liquid-glass:not([data-renderer="webgl"]) [glass].ios-glass-card');
    expect(globalCssSrc).toContain('liquid-glass[data-renderer="webgl"] [glass].ios-glass-bar');

    // SSR smoke check: default renders <liquid-glass> + <canvas>; calm={true} pauses WebGL
    const normalHtml = renderToStaticMarkup(
      React.createElement(LiquidGlassStage, {
        children: React.createElement("div", null, "content"),
      })
    );
    expect(normalHtml).toContain("<liquid-glass");
    expect(normalHtml).toContain("<canvas");
    expect(normalHtml).toContain("liquid-glass-scroll");

    const calmHtml = renderToStaticMarkup(
      React.createElement(LiquidGlassStage, {
        calm: true,
        children: React.createElement("div", null, "content"),
      })
    );
    expect(calmHtml).not.toContain("<liquid-glass");
    expect(calmHtml).not.toContain("<canvas");

    // 4. Strictly zero CSS color gradients across UI source & stylesheets
    const gradientRegex = /linear-gradient|radial-gradient|conic-gradient|bg-gradient-/i;
    for (const rel of [
      "src/styles/tokens.css",
      "src/styles/global.css",
      "src/components/studio/LiquidGlassStage.tsx",
      "src/components/ui/neural-noise.tsx",
      "src/components/studio/TrackerAppIsland.tsx",
      "src/components/studio/HeroRingsCard.tsx",
    ]) {
      const content = fs.readFileSync(path.join(root, rel), "utf8");
      expect(content, `Forbidden gradient found in ${rel}`).not.toMatch(gradientRegex);
    }
  });

  it("restores mouse-interactive NeuralNoise waves while suppressing Zerowing <liquid-glass> cursor spotlight via static-light, and keeps Light glass + dialog a11y fixes", () => {
    const root = process.cwd();
    const neuralSrc = fs.readFileSync(
      path.join(root, "src/components/ui/neural-noise.tsx"),
      "utf8"
    );
    expect(neuralSrc).toContain("u_pointer_position");
    expect(neuralSrc).toContain("u_pointer_active");
    expect(neuralSrc).toContain("pointermove");
    expect(neuralSrc).toContain("touchmove");
    expect(neuralSrc).toContain("GL_FRAGMENT_PRECISION_HIGH");

    const globalCssSrc = fs.readFileSync(path.join(root, "src/styles/global.css"), "utf8");
    expect(globalCssSrc).toContain("--glass-tint: rgba(255, 255, 255, 0.22)");
    expect(globalCssSrc).toContain(
      'liquid-glass[data-renderer="webgl"][data-source="neural"][data-piped="true"] [glass]:not(.ios-glass-bar)'
    );

    const dialogA11ySrc = fs.readFileSync(
      path.join(root, "src/lib/client/use-dialog-a11y.ts"),
      "utf8"
    );
    expect(dialogA11ySrc).toContain("onCloseRef");
    expect(dialogA11ySrc).toContain("}, [isOpen, containerRef]);");

    // SSR smoke check: LiquidGlassStage enables static-light on <liquid-glass> by default
    const normalHtml = renderToStaticMarkup(
      React.createElement(LiquidGlassStage, {
        children: React.createElement("div", null, "content"),
      })
    );
    expect(normalHtml).toContain("static-light");

    const dynamicLightHtml = renderToStaticMarkup(
      React.createElement(LiquidGlassStage, {
        staticLight: false,
        children: React.createElement("div", null, "content"),
      })
    );
    expect(dynamicLightHtml).not.toContain("static-light");

    // Runtime behavioral verification of public/vendor/liquid-glass.js
    const vendorSrc = fs.readFileSync(path.join(root, "public/vendor/liquid-glass.js"), "utf8");
    const executableSrc = vendorSrc.replace(
      /export\s*\{\s*se\s+as\s+LiquidGlassElement\s*\}\s*;?\s*$/,
      "globalThis.__LiquidGlassElement = se;"
    );

    let panePressScale = "1.015";
    const makeFakeStyle = () => ({
      borderTopLeftRadius: "24px",
      color: "rgba(18, 20, 26, 0.24)",
      getPropertyValue: (prop: string) => {
        const map: Record<string, string> = {
          "--glass-tint": "rgba(18, 20, 26, 0.24)",
          "--glass-frost": "0.1",
          "--glass-chroma": "0.008",
          "--glass-pull": "0",
          "--glass-depth": "1.15",
          "--glass-dome": "0.9",
          "--glass-ior": "1.42",
          "--glass-lens": "",
          "--glass-glow": "1",
          "--glass-shadow": "0.5",
          "--glass-press": panePressScale,
        };
        return map[prop] ?? "";
      },
    });

    const fakePane = {
      getBoundingClientRect: () => ({
        left: 100,
        top: 100,
        right: 500,
        bottom: 300,
        width: 400,
        height: 200,
      }),
      style: { translate: "" },
      hasAttribute: () => false,
    };

    class FakeHTMLElement {
      attrs = new Map<string, string>();
      dataset: Record<string, string> = {};
      isConnected = true;
      attachShadow() {
        return {
          adoptedStyleSheets: [],
          append: () => {},
          prepend: () => {},
          querySelector: (sel: string) =>
            sel === "canvas" ? {} : { style: { removeProperty: () => {}, setProperty: () => {} } },
        };
      }
      hasAttribute(name: string) {
        return this.attrs.has(name);
      }
      getAttribute(name: string) {
        return this.attrs.get(name) ?? null;
      }
      setAttribute(name: string, value: string) {
        const prev = this.attrs.get(name) ?? null;
        this.attrs.set(name, value);
        const cb = (this as unknown as { attributeChangedCallback?: (a: string, b: string | null, c: string | null) => void }).attributeChangedCallback;
        cb?.call(this, name, prev, value);
      }
      removeAttribute(name: string) {
        const prev = this.attrs.get(name) ?? null;
        this.attrs.delete(name);
        const cb = (this as unknown as { attributeChangedCallback?: (a: string, b: string | null, c: string | null) => void }).attributeChangedCallback;
        cb?.call(this, name, prev, null);
      }
      getBoundingClientRect() {
        return { left: 0, top: 0, right: 1000, bottom: 800, width: 1000, height: 800 };
      }
      querySelectorAll() {
        return [fakePane];
      }
      contains() {
        return true;
      }
    }

    const sandbox: Record<string, unknown> = {
      HTMLElement: FakeHTMLElement,
      Document: { prototype: {} },
      CSSStyleSheet: { prototype: {} },
      document: {
        createElement: () => ({
          innerHTML: "",
          content: { cloneNode: () => ({}) },
          style: {},
          hidden: false,
        }),
        getElementById: () => ({}),
        head: { append: () => {} },
        hidden: false,
      },
      window: {
        matchMedia: () => ({ matches: false }),
        devicePixelRatio: 1,
      },
      customElements: {
        get: () => undefined,
        define: () => {},
      },
      getComputedStyle: () => makeFakeStyle(),
      requestAnimationFrame: () => 1,
      cancelAnimationFrame: () => {},
      performance: { now: () => 0 },
      Float32Array,
      Uint8Array,
      WeakMap,
      Map,
      Math,
      Number,
      Object,
      Array,
      console,
    };
    sandbox.globalThis = sandbox;

    vm.runInNewContext(executableSrc, sandbox);
    const LiquidGlassElement = sandbox.__LiquidGlassElement as (new () => Record<string, any>) & {
      observedAttributes: string[];
    };
    expect(LiquidGlassElement.observedAttributes).toContain("static-light");

    const drawCalls: Array<{
      panes: Array<{ press: number }>;
      light: { x: number; y: number };
      bulge: { x: number; y: number };
    }> = [];
    let drawSceneCalls = 0;
    const el = new LiquidGlassElement();
    el.width = 1000;
    el.height = 800;
    el.animatedScene = false;
    el.sceneDirty = true;
    el.renderer = {
      maxPanes: 16,
      destroy: () => {},
      drawScene: () => {
        drawSceneCalls += 1;
      },
      drawGlass: (
        panes: Array<{ press: number }>,
        light: { x: number; y: number },
        bulge: { x: number; y: number }
      ) => {
        drawCalls.push({ panes, light, bulge });
      },
    };

    // 1. With static-light enabled: cursor movement & real press/release produce zero moving light, bulge, or glow
    el.setAttribute("static-light", "");
    el.movePointer({ clientX: 300, clientY: 200 });
    expect(el.pointer.inside).toBe(false);

    el.press({ target: { closest: () => fakePane }, clientX: 300, clientY: 200, pointerId: 1 });
    expect(el.pointer.inside).toBe(false);
    expect(el.pointer.down).toBe(true);
    el.lastFrame = 0;
    el.frame(16);

    expect(drawCalls.length).toBe(1);
    expect(drawSceneCalls).toBe(1);
    expect(drawCalls[0].light).toEqual({ x: 180, y: -200 });
    expect(drawCalls[0].bulge).toEqual({ x: -10000, y: -10000 });
    expect(drawCalls[0].panes[0].press).toBe(0);

    // Also confirm reduce-motion + static-light + press keeps glow strictly 0
    el.setAttribute("reduce-motion", "");
    el.frame(32);
    expect(drawCalls.at(-1)?.panes[0].press).toBe(0);
    el.release({ pointerId: 1 });
    el.removeAttribute("reduce-motion");

    // 2. Without static-light: upstream cursor tracking remains functional
    el.removeAttribute("static-light");
    el.movePointer({ clientX: 350, clientY: 220 });
    expect(el.pointer.inside).toBe(true);
    el.frame(48);

    const dynamicDraw = drawCalls.at(-1)!;
    expect(dynamicDraw.light.x).not.toBe(180);
    expect(dynamicDraw.light.y).not.toBe(-200);
    expect(dynamicDraw.bulge.x).toBe(350);
    expect(dynamicDraw.panes[0].press).toBeGreaterThan(0);

    // 3. Re-enabling static-light immediately clears pointer.inside, snaps light/bulge/press back,
    //    and triggers drawGlass WITHOUT unnecessarily redrawing the backdrop scene FBO
    const sceneCallsBeforeToggle = drawSceneCalls;
    const glassCallsBeforeToggle = drawCalls.length;
    el.setAttribute("static-light", "");
    expect(el.pointer.inside).toBe(false);
    el.frame(64);

    expect(drawSceneCalls).toBe(sceneCallsBeforeToggle);
    expect(drawCalls.length).toBe(glassCallsBeforeToggle + 1);
    expect(drawCalls.at(-1)?.light).toEqual({ x: 180, y: -200 });
    expect(drawCalls.at(-1)?.bulge).toEqual({ x: -10000, y: -10000 });
    expect(drawCalls.at(-1)?.panes[0].press).toBe(0);

    // 4. Signature tracks press/light/bulge under reduce-motion even on a --glass-press: 1 pane
    panePressScale = "1";
    el.stylesDirty = true;
    el.removeAttribute("static-light");
    el.setAttribute("reduce-motion", "");
    el.frame(80);
    const glassCallsBeforePress = drawCalls.length;
    el.press({ target: { closest: () => fakePane }, clientX: 300, clientY: 200, pointerId: 2 });
    el.frame(96);
    expect(drawCalls.length).toBeGreaterThan(glassCallsBeforePress);
    expect(drawCalls.at(-1)?.panes[0].press).toBe(1);

    // 5. disconnectedCallback & disconnected static-light attribute clear stale pointer state
    el.disconnectedCallback();
    expect(el.pointer.inside).toBe(false);
    expect(el.pointer.down).toBe(false);
    expect(el.pointer.target).toBeNull();

    el.isConnected = false;
    el.pointer.inside = true;
    el.setAttribute("static-light", "");
    expect(el.pointer.inside).toBe(false);
  });
});
