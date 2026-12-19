import React, { useEffect, useRef, useState } from "react";

const DEFAULT_COLOR: [number, number, number] = [0.9, 0.2, 0.4];
const DEFAULT_BG_COLOR: [number, number, number] = [0.02, 0.02, 0.03];

export interface NeuralNoiseProps {
  /** RGB color triplet (0..1 each), defaults to [0.9, 0.2, 0.4] */
  color?: [number, number, number];
  /** RGB background color triplet (0..1 each), defaults to deep obsidian */
  bgColor?: [number, number, number];
  /** Light-theme pigment blending (false = dark additive glow, true = light alabaster mix) */
  lightMode?: boolean;
  /** Wave intensity multiplier, defaults to 1 */
  strength?: number;
  /** Canvas opacity when rendered standalone (0..1) */
  opacity?: number;
  /** Shader animation speed multiplier */
  speed?: number;
  /** Render solid background pixels (alpha = 1) when sampling into a WebGL texture */
  opaque?: boolean;
  /** Keep canvas visually hidden when its frames are piped directly into <liquid-glass> */
  hiddenCanvas?: boolean;
  /** Optional frame hook called synchronously after each WebGL draw */
  onFrame?: (canvas: HTMLCanvasElement) => void;
  /** Optional callback fired if the NeuralNoise WebGL context is lost */
  onContextLost?: () => void;
  /** Delay WebGL initialization/drawing until client theme preferences have synced */
  active?: boolean;
  /** Increment to request an immediate synchronous redraw + onFrame emission */
  redrawSeq?: number;
  className?: string;
}

const VERTEX_SHADER = `
  precision mediump float;
  varying vec2 vUv;
  attribute vec2 a_position;
  void main() {
    vUv = 0.5 * (a_position + 1.0);
    gl_Position = vec4(a_position, 0.0, 1.0);
  }
`;

function buildFragmentShader(opaque: boolean): string {
  const lightColExpr = opaque ? "mix(u_bg_color, pigment, blend)" : "pigment";
  const lightAlphaExpr = opaque ? "1.0" : "blend * 0.85";
  const darkColExpr = opaque
    ? "u_bg_color + u_color * darkWeighted"
    : "u_color * darkWeighted";
  const darkAlphaExpr = opaque ? "1.0" : "clamp(darkWeighted, 0.0, 1.0)";
  return `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif
    varying vec2 vUv;
    uniform float u_time;
    uniform float u_ratio;
    uniform vec2 u_pointer_position;
    uniform float u_pointer_active;
    uniform vec3 u_color;
    uniform vec3 u_bg_color;
    uniform float u_light_mode;
    uniform float u_strength;
    uniform float u_speed;

    vec2 rotate(vec2 uv, float th) {
      return mat2(cos(th), sin(th), -sin(th), cos(th)) * uv;
    }

    float neuro_shape(vec2 uv, float t, float p) {
      vec2 sine_acc = vec2(0.0);
      vec2 res = vec2(0.0);
      float scale = 8.0;
      for (int j = 0; j < 15; j++) {
        uv = rotate(uv, 1.0);
        sine_acc = rotate(sine_acc, 1.0);
        vec2 layer = uv * scale + float(j) + sine_acc - t;
        sine_acc += sin(layer) + 1.8 * p;
        res += (0.5 + 0.5 * cos(layer)) / scale;
        scale *= 1.2;
      }
      return res.x + res.y;
    }

    void main() {
      vec2 pointer = vUv - u_pointer_position;
      pointer.x *= u_ratio;
      float pDist = length(pointer);
      float p = clamp(pDist, 0.0, 1.0);
      p = 0.5 * pow(1.0 - p, 2.0) * u_pointer_active;
      vec2 rippleDir = pDist > 0.001 ? (pointer / pDist) : vec2(0.0);
      vec2 uv = 0.5 * vUv + rippleDir * (0.018 * p * sin(pDist * 14.0 - u_speed * u_time * 2.2));
      uv.x *= u_ratio;
      float t = u_speed * u_time;
      float noise = neuro_shape(uv, t, p);
      noise = 1.2 * pow(noise, 3.0);
      noise += pow(noise, 10.0);
      noise = max(0.0, noise - 0.5);
      float vignette = mix(
        1.0 - length(vUv - 0.5),
        1.0 - 0.35 * length(vUv - 0.5),
        u_light_mode
      );
      noise *= max(0.0, vignette);

      float weighted = noise * u_strength;
      if (u_light_mode > 0.5) {
        float blend = clamp(weighted, 0.0, 0.84);
        float core = clamp((weighted - 0.85) * 0.35, 0.0, 0.35);
        vec3 pigment = mix(u_color, u_color * 0.78, core);
        gl_FragColor = vec4(${lightColExpr}, ${lightAlphaExpr});
      } else {
        float darkWeighted = min(weighted, 1.35);
        gl_FragColor = vec4(${darkColExpr}, ${darkAlphaExpr});
      }
    }
  `;
}

export function NeuralNoise({
  color = DEFAULT_COLOR,
  bgColor = DEFAULT_BG_COLOR,
  lightMode = false,
  strength = 1,
  opacity = 0.95,
  speed = 0.001,
  opaque = false,
  hiddenCanvas = false,
  onFrame,
  onContextLost,
  active = true,
  redrawSeq = 0,
  className = "",
}: NeuralNoiseProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onFrameRef = useRef(onFrame);
  onFrameRef.current = onFrame;
  const onContextLostRef = useRef(onContextLost);
  onContextLostRef.current = onContextLost;
  const [contextEpoch, setContextEpoch] = useState(0);

  const r = color[0];
  const g = color[1];
  const b = color[2];
  const bgR = bgColor[0];
  const bgG = bgColor[1];
  const bgB = bgColor[2];

  const visualRef = useRef({ r, g, b, bgR, bgG, bgB, lightMode, strength, speed });
  visualRef.current = { r, g, b, bgR, bgG, bgB, lightMode, strength, speed };

  const glStateRef = useRef<{
    syncUniforms: () => void;
    redrawNow: () => void;
  } | null>(null);

  useEffect(() => {
    const canvasEl = canvasRef.current;
    if (!active || !canvasEl || typeof window === "undefined") return;

    const gl = (canvasEl.getContext("webgl", {
      alpha: !opaque,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
    }) ||
      canvasEl.getContext("experimental-webgl")) as WebGLRenderingContext | null;

    if (!gl || gl.isContextLost()) {
      onContextLostRef.current?.();
      return;
    }

    const compileShader = (source: string, type: number): WebGLShader | null => {
      const shader = gl.createShader(type);
      if (!shader) return null;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
      }
      return shader;
    };

    const vertexShader = compileShader(VERTEX_SHADER, gl.VERTEX_SHADER);
    const fragmentShader = compileShader(buildFragmentShader(opaque), gl.FRAGMENT_SHADER);
    if (!vertexShader || !fragmentShader) return;

    const shaderProgram = gl.createProgram();
    if (!shaderProgram) return;
    gl.attachShader(shaderProgram, vertexShader);
    gl.attachShader(shaderProgram, fragmentShader);
    gl.linkProgram(shaderProgram);

    if (!gl.getProgramParameter(shaderProgram, gl.LINK_STATUS)) {
      gl.deleteProgram(shaderProgram);
      return;
    }

    const uniforms: Record<string, WebGLUniformLocation | null> = {};
    const uniformCount = gl.getProgramParameter(shaderProgram, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < uniformCount; i++) {
      const activeUniform = gl.getActiveUniform(shaderProgram, i);
      if (activeUniform) {
        uniforms[activeUniform.name] = gl.getUniformLocation(shaderProgram, activeUniform.name);
      }
    }

    const vertices = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const vertexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.useProgram(shaderProgram);

    const positionLocation = gl.getAttribLocation(shaderProgram, "a_position");
    gl.enableVertexAttribArray(positionLocation);
    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

    const syncUniforms = () => {
      if (gl.isContextLost()) return;
      const v = visualRef.current;
      gl.useProgram(shaderProgram);
      if (uniforms.u_color) gl.uniform3f(uniforms.u_color, v.r, v.g, v.b);
      if (uniforms.u_bg_color) gl.uniform3f(uniforms.u_bg_color, v.bgR, v.bgG, v.bgB);
      if (uniforms.u_light_mode) gl.uniform1f(uniforms.u_light_mode, v.lightMode ? 1 : 0);
      if (uniforms.u_strength) gl.uniform1f(uniforms.u_strength, v.strength);
      if (uniforms.u_speed) gl.uniform1f(uniforms.u_speed, v.speed);
    };
    syncUniforms();

    const resizeCanvas = () => {
      if (gl.isContextLost()) return;
      // Cap resolution cleanly so 60fps texImage2D uploads into <liquid-glass> stay fast
      const dpr = Math.min(window.devicePixelRatio || 1, opaque ? 1.25 : 2);
      const maxDim = opaque ? 1280 : 2560;
      const rawW = Math.round(window.innerWidth * dpr);
      const rawH = Math.round(window.innerHeight * dpr);
      const scale = Math.min(1, maxDim / Math.max(1, rawW, rawH));
      canvasEl.width = Math.max(1, Math.round(rawW * scale));
      canvasEl.height = Math.max(1, Math.round(rawH * scale));
      gl.useProgram(shaderProgram);
      if (uniforms.u_ratio) {
        gl.uniform1f(uniforms.u_ratio, canvasEl.width / Math.max(1, canvasEl.height));
      }
      gl.viewport(0, 0, canvasEl.width, canvasEl.height);
    };

    resizeCanvas();

    const motionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)") ?? null;
    let reducedMotion = Boolean(motionQuery?.matches);

    let rafId = 0;
    let alive = true;
    let contextLost = false;
    let lastTimeMs = performance.now();
    let targetX = 0.5;
    let targetY = 0.5;
    let curX = 0.5;
    let curY = 0.5;
    let targetActive = 0;
    let curActive = 0;

    const updatePointer = (clientX: number, clientY: number) => {
      targetX = Math.max(0, Math.min(1, clientX / Math.max(window.innerWidth, 1)));
      // Flip Y so clientY=0 (top of viewport) matches vUv.y=1 after UNPACK_FLIP_Y_WEBGL in liquid-glass.js
      targetY = Math.max(0, Math.min(1, 1 - clientY / Math.max(window.innerHeight, 1)));
      targetActive = 1;
    };

    const onPointerMove = (e: PointerEvent) => {
      updatePointer(e.clientX, e.clientY);
    };

    const onTouchMove = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      updatePointer(touch.clientX, touch.clientY);
    };

    const onPointerLeave = () => {
      targetActive = 0;
    };

    const renderOnce = (timeMs: number) => {
      if (!alive || contextLost || document.hidden || gl.isContextLost()) return;
      const dtSec = Math.max(0, Math.min(0.1, (timeMs - lastTimeMs) / 1000));
      lastTimeMs = timeMs;
      if (reducedMotion) {
        curActive = 0;
      } else {
        const posLerp = 1 - Math.exp(-dtSec * 8);
        const activeLerp = 1 - Math.exp(-dtSec * 4);
        curX += (targetX - curX) * posLerp;
        curY += (targetY - curY) * posLerp;
        curActive += (targetActive - curActive) * activeLerp;
      }
      gl.useProgram(shaderProgram);
      if (uniforms.u_time) gl.uniform1f(uniforms.u_time, timeMs);
      if (uniforms.u_pointer_position) gl.uniform2f(uniforms.u_pointer_position, curX, curY);
      if (uniforms.u_pointer_active) gl.uniform1f(uniforms.u_pointer_active, curActive);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      onFrameRef.current?.(canvasEl);
    };

    const drawFrame = (timeMs: number) => {
      if (!alive || contextLost) return;
      rafId = 0;
      renderOnce(timeMs);
      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const onResize = () => {
      resizeCanvas();
      if (reducedMotion) {
        renderOnce(lastTimeMs);
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        return;
      }
      if (alive && !contextLost) {
        lastTimeMs = performance.now();
        renderOnce(lastTimeMs);
        if (!reducedMotion && !rafId) {
          rafId = window.requestAnimationFrame(drawFrame);
        }
      }
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      reducedMotion = e.matches;
      if (reducedMotion) {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
        renderOnce(lastTimeMs);
      } else if (!rafId && alive && !contextLost) {
        rafId = window.requestAnimationFrame(drawFrame);
      }
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      onContextLostRef.current?.();
    };

    const handleContextRestored = () => {
      contextLost = false;
      setContextEpoch((n) => n + 1);
    };

    window.addEventListener("resize", onResize);
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("blur", onPointerLeave);
    document.addEventListener("visibilitychange", onVisibilityChange);
    motionQuery?.addEventListener?.("change", onMotionChange);
    canvasEl.addEventListener("webglcontextlost", handleContextLost);
    canvasEl.addEventListener("webglcontextrestored", handleContextRestored);

    glStateRef.current = {
      syncUniforms,
      redrawNow: () => renderOnce(lastTimeMs),
    };

    // Draw first theme-accurate frame immediately, then continue rAF loop unless reduced motion
    renderOnce(lastTimeMs);
    if (!reducedMotion) {
      rafId = window.requestAnimationFrame(drawFrame);
    }

    return () => {
      alive = false;
      glStateRef.current = null;
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("touchmove", onTouchMove);
      document.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("blur", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      motionQuery?.removeEventListener?.("change", onMotionChange);
      canvasEl.removeEventListener("webglcontextlost", handleContextLost);
      canvasEl.removeEventListener("webglcontextrestored", handleContextRestored);
      if (!gl.isContextLost()) {
        gl.deleteBuffer(vertexBuffer);
        gl.deleteProgram(shaderProgram);
        gl.deleteShader(vertexShader);
        gl.deleteShader(fragmentShader);
      }
    };
  }, [active, opaque, contextEpoch]);

  useEffect(() => {
    const state = glStateRef.current;
    if (!state) return;
    state.syncUniforms();
    state.redrawNow();
  }, [r, g, b, bgR, bgG, bgB, lightMode, strength, speed, redrawSeq]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className}
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 0,
        opacity: !active || hiddenCanvas ? 0 : opacity,
      }}
    />
  );
}
