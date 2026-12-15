// Mobile Composer — on a phone, bb's row of project, workspace, branch, agent
// mode and permission pickers under the composer is replaced by a folder button
// in the composer's action row. Tapping the folder opens the same host pickers
// in a native-bottom-sheet style panel with one large row each — working on the
// very first tap even while the iPhone software keyboard is active. Nothing
// changes at 48rem and wider.
//
// The pickers stay bb's own: the sheet body is bb's footer element, restyled
// while it carries `data-mc-open`. A content script owns the stylesheet so it
// goes away when the plugin is disabled. A blurred backdrop and an integrated
// header (drag handle, title, close button) are portaled to document.body.
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { definePluginApp, useSettings } from "@get-bb/plugin-sdk/app";
import { usePortalScopeProps } from "@/lib/portal-scope";

const MOBILE = "(max-width: 47.99rem)";
const OPEN = "data-mc-open";
const CLOSING = "data-mc-closing";
const CLOSE_MS = 220;
const SHEET_HEADER_H = 58;
const FOOTER = "[data-new-thread-footer], [data-follow-up-composer-footer]";
const STYLE_ID = "mobile-composer-css";

// `:is(:root[data-mc-on], #mc)` lifts specificity above bb's and Beautiful Chat's footer
// rules. bb hides some labels with `!important` inside its `components`
// layer, which no unlayered rule can beat, so those overrides sit in the same
// layer.
const CSS = `
@media ${MOBILE} {
  :is(:root[data-mc-on], #mc) :is(${FOOTER}):not([${OPEN}]) { display: none !important; }
  /* Clear every stacking-context & containing-block property on ancestors of the
     open sheet — including container-type: size/inline-size on thread/split wrappers
     and sticky positioning on [data-scroll-footer] (which creates a stacking context
     on iOS Safari/WebKit) — so [${OPEN}] (z-index: 45) paints cleanly above the
     portaled backdrop (z-index: 44) and fixed bottom tab bar (z-index: 41). */
  :is(:root[data-mc-on], #mc) *:has([${OPEN}]) {
    transform: none !important;
    translate: none !important;
    scale: none !important;
    rotate: none !important;
    will-change: auto !important;
    contain: none !important;
    container-type: normal !important;
    filter: none !important;
    backdrop-filter: none !important;
    -webkit-backdrop-filter: none !important;
    clip-path: none !important;
    mask-image: none !important;
    -webkit-mask-image: none !important;
    perspective: none !important;
    z-index: auto !important;
    isolation: auto !important;
  }
  :is(:root[data-mc-on], #mc) [data-scroll-footer]:has([${OPEN}]) {
    position: relative !important;
  }

  :is(:root[data-mc-on], #mc) [data-mc-backdrop] {
    position: fixed !important; inset: 0 !important; z-index: 44 !important;
    background: rgba(0, 0, 0, 0.5) !important;
    -webkit-backdrop-filter: blur(4px) !important; backdrop-filter: blur(4px) !important;
    opacity: calc(1 - var(--mc-drag-progress, 0));
  }
  :is(:root[data-mc-on], #mc) [data-mc-backdrop][${CLOSING}] { pointer-events: none !important; }

  :is(:root[data-mc-on], #mc) [data-mc-header] {
    position: fixed !important; left: 0 !important; right: 0 !important;
    bottom: calc(var(--mc-sheet-h, 360px) - ${SHEET_HEADER_H}px) !important;
    z-index: 46 !important; height: ${SHEET_HEADER_H}px !important;
    display: flex !important; align-items: center !important; justify-content: space-between !important;
    margin: 0 !important; padding: 12px 16px 0 !important; box-sizing: border-box !important;
    background: var(--background) !important;
    border-top: 1px solid var(--border) !important;
    border-radius: 22px 22px 0 0 !important;
    touch-action: none; user-select: none; -webkit-user-select: none;
  }
  :is(:root[data-mc-on], #mc) [data-mc-header][${CLOSING}] { pointer-events: none !important; }
  :is(:root[data-mc-on], #mc) [data-mc-handle] {
    position: absolute !important; top: 7px !important; left: 50% !important;
    width: 36px !important; height: 5px !important; margin-left: -18px !important;
    border-radius: 9999px !important; background: var(--muted-foreground) !important;
    opacity: 0.35 !important; pointer-events: none !important;
  }
  :is(:root[data-mc-on], #mc) [data-mc-title] {
    font-size: 17px !important; font-weight: 600 !important; line-height: 1.2 !important;
    color: var(--foreground) !important;
  }
  :is(:root[data-mc-on], #mc) [data-mc-close] {
    display: inline-flex !important; align-items: center !important; justify-content: center !important;
    flex: 0 0 auto !important; width: 32px !important; height: 32px !important;
    margin: 0 !important; padding: 0 !important; border: 0 !important; border-radius: 9999px !important;
    background: var(--muted) !important; color: var(--muted-foreground) !important;
  }

  :is(:root[data-mc-on], #mc) [${OPEN}] {
    position: fixed !important; left: 0 !important; right: 0 !important; bottom: 0 !important; top: auto !important; z-index: 45 !important;
    display: flex !important; flex-direction: column !important; flex-wrap: nowrap !important;
    align-items: stretch !important; justify-content: flex-start !important; gap: 8px !important;
    margin: 0 !important; max-height: 76dvh !important; height: auto !important;
    overflow-y: auto !important; overscroll-behavior: contain !important;
    padding: 68px 16px calc(env(safe-area-inset-bottom, 0px) + 18px) !important;
    background: var(--background) !important; border: 0 !important; border-top: 1px solid var(--border) !important;
    border-radius: 22px 22px 0 0 !important;
    box-shadow: 0 -12px 42px rgba(0, 0, 0, 0.28) !important;
    opacity: 1 !important; pointer-events: auto !important; will-change: transform;
  }
  :is(:root[data-mc-on], #mc) [${OPEN}] > div { display: contents !important; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button {
    display: flex !important; align-items: center !important; justify-content: flex-start !important; gap: 10px !important;
    flex: 0 0 auto !important; width: 100% !important; max-width: none !important; height: 52px !important;
    min-height: 52px !important; margin: 0 !important; padding: 0 14px !important; border-radius: 14px !important;
    font-size: 15px !important; overflow: hidden !important;
    background: var(--muted) !important; color: var(--foreground) !important;
  }
  :is(:root[data-mc-on], #mc) [${OPEN}] button::before {
    flex: 0 0 6.5rem; color: var(--muted-foreground); font-size: 13px; text-align: left;
  }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label^="Project"]::before { content: "Project"; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label="Environment"]::before { content: "Workspace"; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label="Branch"]::before { content: "Branch"; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label="Agent options"]::before { content: "Agent mode"; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label="Permission mode"]::before { content: "Permissions"; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label^="Context window"]::before { content: "Context"; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label^="Context window"]::after { content: attr(aria-label); font-size: 15px; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button > span { flex: 1 1 auto !important; min-width: 0 !important; overflow: hidden !important; justify-content: flex-start !important; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button > svg:last-child { margin-left: auto !important; flex: 0 0 auto !important; }
  :is(:root[data-mc-on], #mc) [${OPEN}] [data-promptbox-compact-label] { display: none !important; }
  :is(:root[data-mc-on], #mc) [${OPEN}] [data-promptbox-full-label] { display: block !important; overflow: hidden !important; text-overflow: ellipsis !important; white-space: nowrap !important; }
  :is(:root[data-mc-on], #mc) [${OPEN}] [data-promptbox-hide-compact] { display: inline !important; }

  :root[data-mc-on][data-mc-dragging] [${OPEN}],
  :root[data-mc-on][data-mc-dragging] [data-mc-header] {
    animation: none !important;
    transition: none !important;
    transform: translateY(var(--mc-drag-y, 0px)) !important;
  }
  :root[data-mc-on][data-mc-settling] [${OPEN}],
  :root[data-mc-on][data-mc-settling] [data-mc-header] {
    animation: none !important;
    transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1) !important;
    transform: translateY(var(--mc-drag-y, 0px)) !important;
  }
  :root[data-mc-on][data-mc-settling] [data-mc-backdrop] {
    transition: opacity 260ms cubic-bezier(0.22, 1, 0.36, 1) !important;
  }
}
@media ${MOBILE} and (prefers-reduced-motion: no-preference) {
  @keyframes mc-sheet-in { from { transform: translateY(100%); } to { transform: none; } }
  @keyframes mc-sheet-out { from { transform: translateY(var(--mc-drag-y, 0px)); } to { transform: translateY(100%); } }
  @keyframes mc-row-in { from { opacity: 0; transform: translateY(10px) scale(0.98); } to { opacity: 1; transform: none; } }
  @keyframes mc-header-in { from { transform: translateY(100dvh); } to { transform: none; } }
  @keyframes mc-header-out { from { transform: translateY(var(--mc-drag-y, 0px)); } to { transform: translateY(100dvh); } }
  @keyframes mc-backdrop-in { from { opacity: 0; } to { opacity: 1; } }
  @keyframes mc-backdrop-out { from { opacity: calc(1 - var(--mc-drag-progress, 0)); } to { opacity: 0; } }
  :root[data-mc-on]:not([data-mc-entered]) [${OPEN}] { animation: mc-sheet-in 340ms cubic-bezier(0.32, 0.72, 0, 1) both; }
  :root[data-mc-on]:not([data-mc-entered]) [data-mc-header] { animation: mc-header-in 340ms cubic-bezier(0.32, 0.72, 0, 1) both; }
  :root[data-mc-on]:not([data-mc-entered]) [data-mc-backdrop] { animation: mc-backdrop-in 240ms ease both; }
  :is(:root[data-mc-on], #mc) [${OPEN}][${CLOSING}] { animation: mc-sheet-out 220ms cubic-bezier(0.4, 0, 1, 1) forwards; pointer-events: none !important; }
  :is(:root[data-mc-on], #mc) [data-mc-header][${CLOSING}] { animation: mc-header-out 220ms cubic-bezier(0.4, 0, 1, 1) forwards; }
  :is(:root[data-mc-on], #mc) [data-mc-backdrop][${CLOSING}] { animation: mc-backdrop-out 220ms ease forwards; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button {
    animation: mc-row-in 360ms cubic-bezier(0.22, 1, 0.36, 1) 120ms backwards;
    transition: transform 160ms ease, background-color 160ms ease !important;
  }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label="Environment"] { animation-delay: 160ms; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label="Branch"], :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label^="Context window"] { animation-delay: 200ms; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label="Agent options"] { animation-delay: 240ms; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label="Permission mode"] { animation-delay: 280ms; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button:active { transform: scale(0.97); }
  [data-mc-header] button, button[data-mc-gear] {
    transition: background-color 160ms ease, color 160ms ease, opacity 140ms ease;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
  }
  [data-mc-header] button:active { opacity: 0.78; }
  button[data-mc-gear][aria-expanded="true"] {
    color: var(--foreground);
    background: var(--muted);
  }
  button[data-mc-gear]:active { opacity: 0.72; }
}
@layer components {
  @media ${MOBILE} {
    :is(:root[data-mc-on], #mc) [${OPEN}] [data-promptbox-full-label] { display: block !important; }
    :is(:root[data-mc-on], #mc) [${OPEN}] [data-promptbox-hide-compact] { display: inline !important; }
    :is(:root[data-mc-on], #mc) [${OPEN}] button { min-inline-size: 0 !important; max-inline-size: none !important; flex-shrink: 0 !important; }
  }
}
`;

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** The picker row that belongs to the composer holding `from`. */
function footerFor(from: Element | null): HTMLElement | null {
  for (let node = from?.parentElement ?? null; node; node = node.parentElement) {
    const footer = node.querySelector<HTMLElement>(FOOTER);
    if (footer) return footer;
  }
  return null;
}

function FolderIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
    </svg>
  );
}

function SettingsSheetHeader({
  closing,
  onClose,
  headerRef,
  backdropRef,
}: {
  closing: boolean;
  onClose: () => void;
  headerRef: RefObject<HTMLDivElement | null>;
  backdropRef: RefObject<HTMLDivElement | null>;
}) {
  const scope = usePortalScopeProps();
  return createPortal(
    <>
      <div
        {...scope}
        ref={backdropRef}
        data-mc-backdrop=""
        {...(closing ? { [CLOSING]: "" } : {})}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-hidden="true"
      />
      <div
        {...scope}
        ref={headerRef}
        data-mc-header=""
        {...(closing ? { [CLOSING]: "" } : {})}
      >
        <div data-mc-handle="" aria-hidden="true" />
        <span data-mc-title="">Settings</span>
        <button data-mc-close="" type="button" aria-label="Close composer settings" onClick={onClose}>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
    </>,
    document.body,
  );
}

type Phase = "closed" | "open" | "closing";

/** The "Gear menu on phones" setting. */
function useEnabled(): boolean {
  const { values } = useSettings();
  return values?.gearMenu === true;
}

/** Marks the document so the stylesheet applies only while the setting is on. */
function EnabledFlag() {
  const enabled = useEnabled();
  useEffect(() => {
    document.documentElement.toggleAttribute("data-mc-on", enabled);
    return () => document.documentElement.removeAttribute("data-mc-on");
  }, [enabled]);
  return null;
}

/** The gear in the composer's action row; phone widths only. */
function SettingsAction() {
  const narrow = useMedia(MOBILE);
  const enabled = useEnabled();
  const mobile = narrow && enabled;
  const ref = useRef<HTMLButtonElement>(null);
  const footerRef = useRef<HTMLElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<Phase>("closed");
  const shown = phase !== "closed";
  const closing = phase === "closing";
  const closingRef = useRef(closing);
  closingRef.current = closing;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const settleTimerRef = useRef(0);
  const settleRafRef = useRef(0);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const lastTouchToggleRef = useRef(0);

  const clearSettle = useCallback(() => {
    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = 0;
    }
    if (settleRafRef.current) {
      window.cancelAnimationFrame(settleRafRef.current);
      settleRafRef.current = 0;
    }
  }, []);

  const requestClose = useCallback(
    (keepDrag = false) => {
      if (phaseRef.current !== "open") return;
      clearSettle();
      ref.current?.setAttribute("aria-expanded", "false");
      const root = document.documentElement;
      const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!instant) {
        footerRef.current?.setAttribute(CLOSING, "");
        headerRef.current?.setAttribute(CLOSING, "");
        backdropRef.current?.setAttribute(CLOSING, "");
      }
      root.removeAttribute("data-mc-settling");
      root.removeAttribute("data-mc-dragging");
      if (!keepDrag) {
        root.style.removeProperty("--mc-drag-y");
        root.style.removeProperty("--mc-drag-progress");
      }
      setPhase(instant ? "closed" : "closing");
    },
    [clearSettle],
  );

  const close = useCallback(() => requestClose(false), [requestClose]);

  const triggerSheet = useCallback(() => {
    if (phaseRef.current === "open") {
      close();
      return;
    }
    // Set aria-expanded synchronously BEFORE blur so BB's follow-up composer
    // onBlurCapture sees `[aria-haspopup][aria-expanded="true"]` and does not
    // auto-collapse and unmount the sheet after 750ms / keyboard dismissal.
    ref.current?.setAttribute("aria-expanded", "true");
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) {
      active.blur();
    }
    setPhase("open");
  }, [close]);

  useEffect(() => {
    if (phase !== "closing") return;
    const timer = window.setTimeout(() => setPhase("closed"), CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  // Keep the attributes on the live footer while shown: bb may re-render it,
  // for example after the project changes. Track its height so the portaled
  // header can sit exactly on the top edge of the bottom sheet.
  useEffect(() => {
    if (!shown || !mobile) return;
    const root = document.documentElement;
    let footer: HTMLElement | null = null;
    let ro: ResizeObserver | null = null;
    const syncHeight = () => {
      if (!footer) return;
      root.style.setProperty("--mc-sheet-h", `${Math.round(footer.offsetHeight)}px`);
    };
    const apply = () => {
      const next = footerFor(ref.current);
      if (next !== footer) {
        footer?.removeAttribute(OPEN);
        footer?.removeAttribute(CLOSING);
        ro?.disconnect();
        footer = next;
        footerRef.current = footer;
        if (footer) {
          footer.setAttribute(OPEN, "");
          if (closingRef.current) footer.setAttribute(CLOSING, "");
          ro = new ResizeObserver(syncHeight);
          ro.observe(footer);
          syncHeight();
        }
      } else if (footer) {
        if (!footer.hasAttribute(OPEN)) footer.setAttribute(OPEN, "");
        if (footer.hasAttribute(CLOSING) !== closingRef.current) {
          footer.toggleAttribute(CLOSING, closingRef.current);
        }
      }
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true });
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", syncHeight);
    window.addEventListener("resize", syncHeight);
    return () => {
      observer.disconnect();
      ro?.disconnect();
      viewport?.removeEventListener("resize", syncHeight);
      window.removeEventListener("resize", syncHeight);
      footer?.removeAttribute(OPEN);
      footer?.removeAttribute(CLOSING);
      if (footerRef.current === footer) footerRef.current = null;
      clearSettle();
      root.style.removeProperty("--mc-sheet-h");
      root.style.removeProperty("--mc-drag-y");
      root.style.removeProperty("--mc-drag-progress");
      root.removeAttribute("data-mc-dragging");
      root.removeAttribute("data-mc-settling");
      root.removeAttribute("data-mc-entered");
    };
  }, [shown, mobile, clearSettle]);

  useEffect(() => {
    const footer = footerRef.current;
    if (footer) footer.toggleAttribute(CLOSING, closing);
  }, [closing]);

  // The entrance animation stops being re-applied once it has played, so a
  // drag settle cannot accidentally restart the slide-in from the bottom.
  useEffect(() => {
    const root = document.documentElement;
    if (phase !== "open" || !mobile) return;
    root.removeAttribute("data-mc-entered");
    const timer = window.setTimeout(() => root.setAttribute("data-mc-entered", ""), 400);
    return () => window.clearTimeout(timer);
  }, [phase, mobile]);

  useEffect(() => {
    if (!mobile) setPhase("closed");
  }, [mobile]);

  // Touch drag-to-dismiss. Header drags freely; the sheet body can only start a
  // drag when scrolled to the top and pulling downward.
  useEffect(() => {
    if (!shown || !mobile) return;
    const root = document.documentElement;
    let pending: "header" | "footer" | null = null;
    let pendingFooter: HTMLElement | null = null;
    let active = false;
    let startY = 0;
    let lastY = 0;
    let lastTime = 0;
    let dy = 0;
    let velocity = 0;

    const settleBack = () => {
      clearSettle();
      root.setAttribute("data-mc-settling", "");
      void root.offsetHeight;
      settleRafRef.current = window.requestAnimationFrame(() => {
        settleRafRef.current = 0;
        root.removeAttribute("data-mc-dragging");
        root.style.setProperty("--mc-drag-y", "0px");
        root.style.setProperty("--mc-drag-progress", "0");
        settleTimerRef.current = window.setTimeout(() => {
          settleTimerRef.current = 0;
          root.removeAttribute("data-mc-settling");
          root.style.removeProperty("--mc-drag-y");
          root.style.removeProperty("--mc-drag-progress");
        }, 300);
      });
    };

    const beginDrag = () => {
      clearSettle();
      root.setAttribute("data-mc-entered", "");
      root.setAttribute("data-mc-dragging", "");
      root.removeAttribute("data-mc-settling");
      root.style.setProperty("--mc-drag-y", "0px");
      root.style.setProperty("--mc-drag-progress", "0");
      active = true;
    };

    const updateDrag = (clientY: number) => {
      const rawDy = clientY - startY;
      dy = rawDy > 0 ? rawDy : rawDy * 0.15;
      const now = performance.now();
      const dt = now - lastTime;
      if (dt > 0) {
        const sample = (clientY - lastY) / dt;
        velocity = velocity === 0 ? sample : velocity * 0.4 + sample * 0.6;
      }
      lastY = clientY;
      lastTime = now;
      root.style.setProperty("--mc-drag-y", `${dy}px`);
      root.style.setProperty("--mc-drag-progress", `${Math.min(1, Math.max(0, dy / 320))}`);
    };

    const onStart = (e: TouchEvent) => {
      if (phaseRef.current !== "open") return;
      if (root.hasAttribute("data-mc-settling")) return;
      if (e.touches.length !== 1) return;
      const target = e.target instanceof Element ? e.target : null;
      if (!target || target.closest("button")) return;
      if (target.closest("[data-mc-header]")) {
        pending = "header";
        pendingFooter = null;
      } else {
        const footer = target.closest<HTMLElement>(`[${OPEN}]`);
        if (!footer || footer.scrollTop > 0) return;
        pending = "footer";
        pendingFooter = footer;
      }
      active = false;
      startY = e.touches[0].clientY;
      lastY = startY;
      lastTime = performance.now();
      dy = 0;
      velocity = 0;
    };

    const onMove = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      if (active) {
        e.preventDefault();
        updateDrag(touch.clientY);
        return;
      }
      if (!pending) return;
      const rawDy = touch.clientY - startY;
      if (pending === "footer") {
        if (!pendingFooter || pendingFooter.scrollTop > 0 || rawDy < 0) {
          pending = null;
          pendingFooter = null;
          return;
        }
        if (rawDy <= 4) return;
      } else if (Math.abs(rawDy) <= 2) {
        return;
      }
      pending = null;
      pendingFooter = null;
      e.preventDefault();
      beginDrag();
      updateDrag(touch.clientY);
    };

    const onEnd = (e: TouchEvent) => {
      pending = null;
      pendingFooter = null;
      if (!active) return;
      active = false;
      if (e.type === "touchend" && (dy > 88 || velocity > 0.5)) {
        requestClose(true);
      } else {
        settleBack();
      }
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd, { passive: true });
    document.addEventListener("touchcancel", onEnd, { passive: true });
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
      clearSettle();
    };
  }, [shown, mobile, requestClose, clearSettle]);

  if (!mobile) return null;
  return (
    <>
      <button
        ref={ref}
        type="button"
        data-mc-gear=""
        aria-label="Workspace and composer settings"
        aria-haspopup="dialog"
        aria-expanded={phase === "open"}
        onPointerDown={(e) => {
          // Prevent premature focus blur on iOS Safari while the virtual keyboard
          // is active so the button stays stationary until touchend/click completes.
          e.preventDefault();
          e.stopPropagation();
        }}
        onMouseDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onTouchStart={(e) => {
          e.stopPropagation();
          if (e.touches.length !== 1) {
            touchStartRef.current = null;
            return;
          }
          const touch = e.touches[0];
          if (!touch) return;
          touchStartRef.current = {
            x: touch.clientX,
            y: touch.clientY,
            time: window.performance.now(),
          };
        }}
        onTouchCancel={() => {
          touchStartRef.current = null;
        }}
        onTouchEnd={(e) => {
          const start = touchStartRef.current;
          touchStartRef.current = null;
          if (!start) return;
          const touch = e.changedTouches[0];
          if (!touch) return;
          const moved = Math.hypot(touch.clientX - start.x, touch.clientY - start.y);
          const elapsed = window.performance.now() - start.time;
          if (moved > 14 || elapsed > 550) return;
          e.preventDefault();
          e.stopPropagation();
          lastTouchToggleRef.current = window.performance.now();
          triggerSheet();
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (window.performance.now() - lastTouchToggleRef.current < 500) return;
          triggerSheet();
        }}
        className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <FolderIcon />
      </button>
      {shown ? (
        <SettingsSheetHeader closing={closing} onClose={close} headerRef={headerRef} backdropRef={backdropRef} />
      ) : null}
    </>
  );
}

export default definePluginApp((app) => {
  app.contentScripts.register({
    id: "mobile-composer-style",
    mount() {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
      return () => {
        style.remove();
        document.querySelectorAll(`[${OPEN}]`).forEach((node) => {
          node.removeAttribute(OPEN);
          node.removeAttribute(CLOSING);
        });
        const root = document.documentElement;
        root.style.removeProperty("--mc-drag-y");
        root.style.removeProperty("--mc-drag-progress");
        root.style.removeProperty("--mc-sheet-h");
        root.removeAttribute("data-mc-dragging");
        root.removeAttribute("data-mc-settling");
        root.removeAttribute("data-mc-entered");
      };
    },
  });

  app.slots.experimental_appOverlay({ id: "enabled-flag", component: EnabledFlag });

  app.composer.customize({
    id: "mobile-settings",
    actions: [{ id: "settings", component: SettingsAction }],
  });
});
