import { animate, spring, stagger } from "animejs";

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/**
 * Tactile iOS Liquid Glass spring tap bounce.
 */
export function springTap(el: HTMLElement | null) {
  if (!el || prefersReducedMotion()) return;
  animate(el, {
    scale: [0.94, 1.02, 1],
    ease: spring({ stiffness: 360, damping: 18, mass: 0.8 }),
  });
}

/**
 * Staggered Apple card cascade entrance.
 */
export function staggerGlassReveal(
  container: HTMLElement | null,
  selector = "[data-glass-card]",
  delayMs = 60
): (() => void) | undefined {
  if (!container || prefersReducedMotion()) return undefined;
  const targets = container.querySelectorAll<HTMLElement>(selector);
  if (!targets.length) return undefined;

  const anim = animate(targets, {
    opacity: [0, 1],
    translateY: [18, 0],
    scale: [0.98, 1],
    delay: stagger(delayMs),
    ease: spring({ stiffness: 210, damping: 24, mass: 1 }),
  });

  return () => {
    anim.pause();
  };
}

/**
 * Smooth iOS sheet pop-in (backdrop + frosted glass sheet).
 */
export function animateGlassSheet(
  backdrop: HTMLElement | null,
  sheet: HTMLElement | null
): (() => void) | undefined {
  if (prefersReducedMotion()) return undefined;
  const anims: Array<{ pause: () => void }> = [];

  if (backdrop) {
    anims.push(
      animate(backdrop, {
        opacity: [0, 1],
        duration: 200,
        ease: "outQuad",
      })
    );
  }
  if (sheet) {
    anims.push(
      animate(sheet, {
        opacity: [0, 1],
        translateY: [28, 0],
        scale: [0.96, 1],
        ease: spring({ stiffness: 280, damping: 26, mass: 0.95 }),
      })
    );
  }

  return () => {
    anims.forEach((a) => a.pause());
  };
}

/**
 * Smooth Apple sliding glass thumb for segmented controls and floating tab bars.
 */
export function animateGlassThumb(
  thumb: HTMLElement | null,
  index: number,
  count: number
): (() => void) | undefined {
  if (!thumb || count <= 0) return undefined;
  const targetPct = index * 100;

  if (prefersReducedMotion()) {
    thumb.style.transform = `translateX(${targetPct}%)`;
    return undefined;
  }

  const anim = animate(thumb, {
    translateX: `${targetPct}%`,
    ease: spring({ stiffness: 320, damping: 28, mass: 0.9 }),
  });

  return () => {
    anim.pause();
  };
}
