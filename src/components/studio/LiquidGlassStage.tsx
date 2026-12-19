import React, { useCallback, useEffect, useRef, useState } from "react";
import { NeuralNoise } from "@/components/ui/neural-noise";

/**
 * Central ambient stage configuration for Zerowing Liquid Glass + NeuralNoise.
 */
export const LIQUID_GLASS_STAGE_CONFIG = {
  backdrop: undefined as string | undefined,
  dim: "0.24",
  lightDim: "0",
  colors: "#0a0a0d #14080e #120b14 #060608",
  innerLight: false,
  staticLight: true,
  darkBgColor: [0.02, 0.02, 0.03] as [number, number, number],
  lightBgColor: [0.925, 0.914, 0.886] as [number, number, number],
  neuralColor: [0.9, 0.2, 0.4] as [number, number, number],
  lightNeuralColor: [0.88, 0.22, 0.44] as [number, number, number],
  lightNeuralStrength: 0.92,
  neuralOpacity: 0.72,
  neuralSpeed: 0.0008,
};

/**
 * Spread `{...GLASS_ATTR}` onto top-level glass surfaces inside <LiquidGlassStage>
 * (budget capped at <= 15 elements per scene).
 */
export const GLASS_ATTR = { glass: "" } as Record<string, string>;

interface LiquidGlassRendererHandle {
  setSource: (source: TexImageSource | "wait" | null, width?: number, height?: number) => void;
}

interface LiquidGlassHostElement extends HTMLElement {
  renderer?: LiquidGlassRendererHandle | null;
  animatedScene?: boolean;
  sceneDirty?: boolean;
  stylesDirty?: boolean;
  lastSignature?: string;
}

interface LiquidGlassStageProps {
  children: React.ReactNode;
  className?: string;
  backdrop?: string;
  dim?: string | number;
  colors?: string;
  innerLight?: boolean;
  staticLight?: boolean;
  neuralColor?: [number, number, number];
  neuralOpacity?: number;
  neuralSpeed?: number;
  calm?: boolean;
}

export function LiquidGlassStage({
  children,
  className = "",
  backdrop = LIQUID_GLASS_STAGE_CONFIG.backdrop,
  dim = LIQUID_GLASS_STAGE_CONFIG.dim,
  colors = LIQUID_GLASS_STAGE_CONFIG.colors,
  innerLight = LIQUID_GLASS_STAGE_CONFIG.innerLight,
  staticLight = LIQUID_GLASS_STAGE_CONFIG.staticLight,
  neuralColor = LIQUID_GLASS_STAGE_CONFIG.neuralColor,
  neuralOpacity = LIQUID_GLASS_STAGE_CONFIG.neuralOpacity,
  neuralSpeed = LIQUID_GLASS_STAGE_CONFIG.neuralSpeed,
  calm,
}: LiquidGlassStageProps) {
  const [calmAttr, setCalmAttr] = useState(false);
  const [isLight, setIsLight] = useState(false);
  const [prefsSynced, setPrefsSynced] = useState(false);
  const [pipedToGlass, setPipedToGlass] = useState(false);
  const [redrawSeq, setRedrawSeq] = useState(0);

  const glassRef = useRef<LiquidGlassHostElement | null>(null);
  const pipedRef = useRef(false);
  const revealRafRef = useRef<number>(0);

  // Sync theme (Dark vs Warm Alabaster Light) and explicit Calm Mode from <html>.
  // Light Theme keeps the live NeuralNoise + Zerowing Liquid Glass pipeline active;
  // only explicit Calm Mode (or OS prefers-reduced-motion inside the shader/glass engine) pauses motion.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const syncPrefs = () => {
      const root = document.documentElement;
      setCalmAttr(root.dataset.calm === "true");
      setIsLight(root.classList.contains("light"));
      setPrefsSynced(true);
    };
    syncPrefs();
    const observer = new MutationObserver(syncPrefs);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-calm"],
    });
    return () => observer.disconnect();
  }, []);

  const isCalm = Boolean(calm) || calmAttr;
  const showAmbientNoise = !backdrop && !isCalm;

  const scheduleRevealPipedCanvas = useCallback((el: LiquidGlassHostElement) => {
    if (el.dataset.piped === "true" || revealRafRef.current) return;
    revealRafRef.current = window.requestAnimationFrame(() => {
      revealRafRef.current = window.requestAnimationFrame(() => {
        revealRafRef.current = 0;
        if (glassRef.current === el && el.dataset.renderer === "webgl" && pipedRef.current) {
          el.dataset.piped = "true";
        }
      });
    });
  }, []);

  const handleNeuralFrame = useCallback(
    (canvas: HTMLCanvasElement) => {
      const el = glassRef.current;
      if (
        el &&
        el.dataset.renderer === "webgl" &&
        el.renderer &&
        canvas.width > 0 &&
        canvas.height > 0
      ) {
        el.renderer.setSource(canvas, canvas.width, canvas.height);
        el.animatedScene = false;
        el.sceneDirty = true;
        el.dataset.ready = "";
        if (!pipedRef.current) {
          pipedRef.current = true;
          setPipedToGlass(true);
        }
        scheduleRevealPipedCanvas(el);
        return;
      }

      if (el?.dataset.piped) {
        delete el.dataset.piped;
      }
      if (pipedRef.current) {
        pipedRef.current = false;
        setPipedToGlass(false);
      }
    },
    [scheduleRevealPipedCanvas]
  );

  const handleNeuralContextLost = useCallback(() => {
    if (revealRafRef.current) {
      window.cancelAnimationFrame(revealRafRef.current);
      revealRafRef.current = 0;
    }
    const el = glassRef.current;
    if (el?.dataset.piped) {
      delete el.dataset.piped;
    }
    if (pipedRef.current) {
      pipedRef.current = false;
      setPipedToGlass(false);
    }
  }, []);

  // Track <liquid-glass> upgrade and WebGL fallback transitions so NeuralNoise always
  // pipes into WebGL when ready (including under prefers-reduced-motion) and stays
  // visibly rendered if WebGL context is unavailable or lost.
  useEffect(() => {
    if (isCalm || backdrop || typeof window === "undefined") {
      pipedRef.current = false;
      setPipedToGlass(false);
      return;
    }

    const el = glassRef.current;
    let rendererObserver: MutationObserver | null = null;
    if (el) {
      rendererObserver = new MutationObserver(() => {
        if (el.dataset.renderer !== "webgl") {
          if (el.dataset.piped) delete el.dataset.piped;
          if (pipedRef.current) {
            pipedRef.current = false;
            setPipedToGlass(false);
          }
        } else {
          setRedrawSeq((n) => n + 1);
        }
      });
      rendererObserver.observe(el, {
        attributes: true,
        attributeFilter: ["data-renderer"],
      });
    }

    let cancelled = false;
    let rafId = 0;
    if ("customElements" in window && typeof customElements.whenDefined === "function") {
      void customElements.whenDefined("liquid-glass").then(() => {
        if (cancelled) return;
        rafId = window.requestAnimationFrame(() => {
          if (!cancelled) setRedrawSeq((n) => n + 1);
        });
      });
    }

    return () => {
      cancelled = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (revealRafRef.current) {
        window.cancelAnimationFrame(revealRafRef.current);
        revealRafRef.current = 0;
      }
      rendererObserver?.disconnect();
    };
  }, [isCalm, backdrop]);

  // Immediately invalidate cached glass pane styles (--glass-tint, --glass-frost)
  // when toggling Dark <-> Light so panes never lag behind theme transitions.
  useEffect(() => {
    if (isCalm || !prefsSynced) return;
    const el = glassRef.current;
    if (el) {
      el.stylesDirty = true;
      el.lastSignature = "";
      el.sceneDirty = true;
    }
    setRedrawSeq((n) => n + 1);
  }, [isLight, isCalm, prefsSynced]);

  const effectiveDim = isLight ? LIQUID_GLASS_STAGE_CONFIG.lightDim : String(dim);

  return (
    <div
      className="relative min-h-screen w-full"
      style={{ backgroundColor: "var(--apple-bg)" }}
    >
      {showAmbientNoise && (
        <NeuralNoise
          color={isLight ? LIQUID_GLASS_STAGE_CONFIG.lightNeuralColor : neuralColor}
          bgColor={
            isLight
              ? LIQUID_GLASS_STAGE_CONFIG.lightBgColor
              : LIQUID_GLASS_STAGE_CONFIG.darkBgColor
          }
          lightMode={isLight}
          strength={isLight ? LIQUID_GLASS_STAGE_CONFIG.lightNeuralStrength : 1}
          opacity={isLight ? 1 : neuralOpacity}
          speed={neuralSpeed}
          opaque={true}
          active={prefsSynced}
          hiddenCanvas={pipedToGlass}
          onFrame={handleNeuralFrame}
          onContextLost={handleNeuralContextLost}
          redrawSeq={redrawSeq}
        />
      )}
      {isCalm ? (
        <div className={`block min-h-screen w-full overflow-x-clip ${className}`}>{children}</div>
      ) : (
        React.createElement(
          "liquid-glass",
          {
            ref: glassRef,
            backdrop,
            dim: effectiveDim,
            colors: backdrop ? undefined : colors,
            "inner-light": innerLight ? "" : undefined,
            "static-light": staticLight ? "" : undefined,
            "data-source": showAmbientNoise ? "neural" : undefined,
            className: `liquid-glass-viewport block w-full ${className}`,
          },
          React.createElement(
            "div",
            {
              className:
                "liquid-glass-scroll relative z-10 h-full w-full overflow-y-auto overflow-x-clip",
            },
            children
          )
        )
      )}
    </div>
  );
}
