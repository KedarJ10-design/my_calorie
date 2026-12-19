import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

const openDialogStack: Array<symbol> = [];
let savedBodyOverflow = "";
let savedScrollOverflow = "";

/**
 * Accessible dialog behavior:
 * - Saves previously focused element on open and restores focus on close.
 * - Keeps onClose in a ref so inline callbacks never steal focus on re-renders.
 * - Ref-counts scroll lock on .liquid-glass-scroll and document.body across overlapping dialogs.
 * - Traps Tab / Shift+Tab cycling inside the modal container.
 * - Handles Escape key dismissal for the topmost open dialog only.
 */
export function useDialogA11y(
  isOpen: boolean,
  containerRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  options?: { dismissOnEscape?: boolean }
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const dismissOnEscapeRef = useRef(options?.dismissOnEscape !== false);
  dismissOnEscapeRef.current = options?.dismissOnEscape !== false;

  useEffect(() => {
    if (!isOpen || typeof document === "undefined") return;

    const token = Symbol("dialog");
    const previouslyFocused = document.activeElement as HTMLElement | null;
    const container = containerRef.current;

    const scrollContainer = document.querySelector<HTMLElement>(".liquid-glass-scroll");
    if (openDialogStack.length === 0) {
      savedScrollOverflow = scrollContainer?.style.overflow ?? "";
      savedBodyOverflow = document.body.style.overflow;
      if (scrollContainer) scrollContainer.style.overflow = "hidden";
      document.body.style.overflow = "hidden";
    }
    openDialogStack.push(token);

    if (container && !container.contains(previouslyFocused)) {
      const focusables = container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR);
      const firstTarget = focusables[0] ?? container;
      firstTarget.focus?.();
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (openDialogStack[openDialogStack.length - 1] !== token) return;

      if (e.key === "Escape") {
        if (!dismissOnEscapeRef.current) return;
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      if (e.key !== "Tab" || !container) return;
      const focusables = Array.from(
        container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      ).filter((el) => el.offsetParent !== null);

      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === first || !container.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !container.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      const idx = openDialogStack.lastIndexOf(token);
      if (idx !== -1) openDialogStack.splice(idx, 1);
      if (openDialogStack.length === 0) {
        const activeScroll = document.querySelector<HTMLElement>(".liquid-glass-scroll");
        if (activeScroll) activeScroll.style.overflow = savedScrollOverflow;
        document.body.style.overflow = savedBodyOverflow;
      }
      if (previouslyFocused && typeof previouslyFocused.focus === "function") {
        previouslyFocused.focus();
      }
    };
  }, [isOpen, containerRef]);
}
