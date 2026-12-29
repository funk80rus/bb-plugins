// Mobile Shell — phone-only navigation and chrome for bb. On screens narrower
// than 48rem it adds a fixed iOS-style bottom tab bar (Home, Chat, My BB,
// Settings — with hold-for-more & footer customization), widens the mobile
// sidebar, rounds the composer into a compact pill, and softens the top
// header. Nothing changes at 48rem and wider.
import { useCallback, useEffect, useState } from "react";
import {
  definePluginApp,
  useBbContext,
  useBbNavigate,
  useSettings,
} from "@get-bb/plugin-sdk/app";
import { useMedia, usePathname } from "@/lib/hooks";
import {
  clickRailButton,
  hasRailButton,
  closeMobileSidebar,
  openNativeCustomizeFooter,
  pushRoute,
} from "@/lib/navigation";
import { BottomTabBar, type ActiveTab } from "@/components/bottom-tab-bar";
import {
  COMPOSER_SHEET_CSS,
  ComposerSheetAction,
  cleanupComposerSheetDom,
} from "@/components/composer-sheet";
import { MoreSheet, type MoreTileId } from "@/components/more-sheet";
import { installMobileThreadMenu } from "@/lib/thread-menu";
import { PickerFavorites, PickerFavoritesBridge } from "@/components/picker-favorites";

const MOBILE = "(max-width: 47.99rem)";
const STYLE_ID = "mobile-shell-css";
const SHEET_CLOSE_MS = 220;

const CSS = `
@media ${MOBILE} {
  :root { --ms-tabbar-clearance: 0px; --ms-bar-height: 46px; }
  :root[data-ms-tabbar-visible] { --ms-tabbar-clearance: 0px; }

  /* ============ Fixed bottom tab bar ============ */
  [data-ms-tabbar-root] {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 41;
    box-sizing: border-box;
    padding: 0;
    pointer-events: none;
    opacity: 0;
    visibility: hidden;
  }
  [data-ms-tabbar-root][data-visible] {
    opacity: 1;
    visibility: visible;
  }
  [data-ms-tabbar-bar] {
    pointer-events: none;
    width: 100%;
    max-width: none;
    margin: 0;
    box-sizing: border-box;
    border-radius: 0;
    background: var(--background);
    background: color-mix(in oklch, var(--background) 88%, transparent);
    -webkit-backdrop-filter: blur(20px) saturate(160%);
    backdrop-filter: blur(20px) saturate(160%);
    border-top: 1px solid var(--border);
    border-top-color: color-mix(in oklch, var(--border) 50%, transparent);
    border-left: 0;
    border-right: 0;
    border-bottom: 0;
    box-shadow: none;
    padding: 2px 12px env(safe-area-inset-bottom, 0px);
  }
  [data-ms-tabbar-root][data-visible] [data-ms-tabbar-bar] { pointer-events: auto; }
  [data-ms-tabbar-track] {
    position: relative;
    display: grid;
    grid-template-columns: repeat(var(--ms-tab-count, 4), minmax(0, 1fr));
    gap: 0;
    width: 100%;
    max-width: calc(66px * var(--ms-tab-count, 4));
    margin: 0 auto;
  }
  [data-ms-tab-indicator] {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: calc(100% / var(--ms-tab-count, 4));
    z-index: 0;
    pointer-events: none;
    opacity: 1;
    transform: translateX(calc(var(--ms-active-index, 0) * 100%));
    transition: transform 220ms cubic-bezier(0.32, 0.72, 0, 1), opacity 160ms ease;
  }
  [data-ms-tab-indicator][data-hidden] { opacity: 0; }
  [data-ms-tab-indicator-pill] {
    position: absolute;
    left: 6px;
    right: 6px;
    top: 2px;
    bottom: 2px;
    border-radius: 12px;
    background: color-mix(in oklch, var(--foreground) 8%, transparent);
  }
  [data-ms-tab-indicator-tick] {
    position: absolute;
    top: 0;
    left: 50%;
    width: 20px;
    height: 2px;
    border-radius: 9999px;
    background: color-mix(in oklch, var(--foreground) 75%, transparent);
    transform: translateX(-50%);
  }
  [data-ms-tab-btn] {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 0;
    height: 42px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 12px;
    background: transparent;
    box-shadow: none;
    color: var(--muted-foreground);
    font: inherit;
    font-size: 10px;
    font-weight: 500;
    line-height: 1;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    -webkit-tap-highlight-color: transparent;
    transition: color 160ms ease, opacity 140ms ease;
  }
  [data-ms-tab-btn] svg {
    display: block;
    flex: none;
    width: 22px;
    height: 22px;
  }
  [data-ms-tab-btn][data-active] { color: var(--foreground); }
  [data-ms-tab-btn][data-active] svg { color: var(--foreground); }
  [data-ms-tab-btn]:active { opacity: 0.7; }
  [data-ms-tab-btn][data-long-pressing] { opacity: 0.6; }

  /* Universal bottom clearance through bb's own content-shell inset (no layout transition). */
  :root[data-ms-tabbar-visible] [data-testid="app-layout-content-shell"] {
    --bb-content-bottom-inset: calc(var(--ms-bar-height, 46px) + env(safe-area-inset-bottom, 0px)) !important;
  }
  :root[data-ms-tabbar-visible] [data-scroll-footer] > div > div,
  :root[data-ms-tabbar-visible] [data-scroll-footer] [data-app-composer] {
    padding-bottom: 8px !important;
  }
  /* Keep the mobile sidebar footer (quotas, More footer actions / Customize footer, updates)
     cleanly visible above the fixed bottom tab bar. */
  :root[data-ms-tabbar-visible] [data-sidebar="sidebar"] {
    padding-bottom: calc(var(--ms-bar-height, 46px) + env(safe-area-inset-bottom, 0px)) !important;
  }

  /* ============ More & footer customization bottom sheet ============ */
  [data-ms-sheet-root] {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    pointer-events: none;
  }
  [data-ms-sheet-root][data-state="open"] { pointer-events: auto; }
  [data-ms-sheet-backdrop] {
    position: absolute;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    -webkit-backdrop-filter: blur(4px);
    backdrop-filter: blur(4px);
    animation: ms-fade-in 200ms ease both;
  }
  [data-ms-sheet-root][data-state="closing"] [data-ms-sheet-backdrop] {
    animation: ms-fade-out 200ms ease both;
  }
  [data-ms-sheet] {
    position: relative;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    max-height: 82dvh;
    background: var(--background);
    border-top: 1px solid var(--border);
    border-radius: 20px 20px 0 0;
    box-shadow: 0 -12px 42px rgba(0, 0, 0, 0.24);
    padding-bottom: env(safe-area-inset-bottom, 0px);
    animation: ms-sheet-in 280ms cubic-bezier(0.32, 0.72, 0, 1) both;
    will-change: transform;
  }
  [data-ms-sheet-root][data-state="closing"] [data-ms-sheet] {
    animation: ms-sheet-out 200ms cubic-bezier(0.4, 0, 1, 1) both;
  }
  [data-ms-sheet-drag] {
    flex: none;
    width: 36px;
    height: 5px;
    margin: 8px auto 2px;
    border-radius: 9999px;
    background: var(--muted-foreground);
    opacity: 0.35;
  }
  [data-ms-sheet-header] {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 18px 10px;
  }
  [data-ms-sheet-title] {
    font-size: 17px;
    font-weight: 600;
    line-height: 1.3;
    color: var(--foreground);
  }
  [data-ms-sheet-close] {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: 9999px;
    background: var(--muted);
    color: var(--muted-foreground);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition: background-color 140ms ease, color 140ms ease;
  }
  [data-ms-sheet-close]:active { color: var(--foreground); opacity: 0.8; }
  [data-ms-sheet-grid] {
    flex: 1 1 auto;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    padding: 0 16px 12px;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  [data-ms-sheet-tile] {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 60px;
    box-sizing: border-box;
    padding: 12px;
    border: 1px solid var(--border);
    border-radius: 16px;
    background: var(--card);
    background: color-mix(in oklch, var(--card) 88%, var(--background));
    color: var(--foreground);
    font: inherit;
    font-size: 14px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition: background-color 140ms ease;
  }
  [data-ms-sheet-tile]:active {
    background: var(--muted);
  }
  [data-ms-sheet-badge] {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: 12px;
    background: color-mix(in oklch, var(--primary) 12%, transparent);
    color: var(--primary);
  }
  [data-ms-sheet-tile-title] {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  [data-ms-sheet-empty] {
    grid-column: 1 / -1;
    padding: 24px;
    text-align: center;
    font-size: 14px;
    color: var(--muted-foreground);
  }
  [data-ms-sheet-search] {
    flex: none;
    padding: 8px 16px 12px;
  }
  [data-ms-sheet-search] input {
    display: block;
    width: 100%;
    height: 44px;
    box-sizing: border-box;
    padding: 0 16px;
    border: 1px solid transparent;
    border-radius: 9999px;
    background: var(--muted);
    color: var(--foreground);
    font: inherit;
    font-size: 16px;
    outline: none;
    -webkit-appearance: none;
    appearance: none;
  }
  [data-ms-sheet-search] input::placeholder { color: var(--muted-foreground); }
  [data-ms-sheet-search] input:focus {
    border-color: var(--primary);
    background: var(--card);
  }

  @keyframes ms-sheet-in { from { transform: translateY(100%); } to { transform: none; } }
  @keyframes ms-sheet-out { from { transform: none; } to { transform: translateY(100%); } }
  @keyframes ms-fade-in { from { opacity: 0; } to { opacity: 1; } }
  @keyframes ms-fade-out { from { opacity: 1; } to { opacity: 0; } }

  @media (prefers-reduced-motion: reduce) {
    [data-ms-tab-indicator],
    [data-ms-tab-btn],
    [data-ms-sheet],
    [data-ms-sheet-backdrop],
    [data-ms-sheet-tile],
    [data-ms-sheet-close] {
      transition: none !important;
      animation: none !important;
    }
    :root[data-ms-motion] [data-sidebar="content"] :is(a, button),
    :root[data-ms-motion] [data-promptbox-action-row] button,
    :root[data-ms-motion] [data-bb-plugin-scope-my-bb] button {
      transition: none !important;
    }
  }

  /* ============ Full-width mobile sidebar ============ */
  :root[data-ms-wide-sidebar] [data-testid="sidebar-navigation-rail"] {
    position: absolute !important;
    left: -9999px !important;
    width: 0 !important;
    min-width: 0 !important;
    max-width: 0 !important;
    overflow: hidden !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }
  :root[data-ms-wide-sidebar] [data-sidebar="sidebar"] > div:has(> [data-testid="nav-rail-sidebar-body"]) {
    grid-template-columns: minmax(0, 1fr) !important;
  }
  :root[data-ms-wide-sidebar] [data-sidebar="sidebar"] > div:has(> [data-testid="nav-rail-sidebar-body"]) > :not([data-testid="nav-rail-sidebar-body"]):not([data-testid="sidebar-footer-body"]) {
    position: absolute !important;
    left: -9999px !important;
    width: 0 !important;
    min-width: 0 !important;
    max-width: 0 !important;
    overflow: hidden !important;
    opacity: 0 !important;
    pointer-events: none !important;
  }
  :root[data-ms-wide-sidebar] [data-testid="nav-rail-sidebar-body"],
  :root[data-ms-wide-sidebar] [data-testid="app-sidebar-body"],
  :root[data-ms-wide-sidebar] [data-testid="sidebar-footer-body"],
  :root[data-ms-wide-sidebar] [data-sidebar="content"],
  :root[data-ms-wide-sidebar] [data-sidebar="footer"] {
    width: 100% !important;
    max-width: 100% !important;
    left: 0 !important;
  }
  :root[data-ms-wide-sidebar] [data-testid="nav-rail-sidebar-body"],
  :root[data-ms-wide-sidebar] [data-testid="sidebar-footer-body"] {
    grid-column: 1 / -1 !important;
  }
  :root[data-ms-wide-sidebar] [data-testid="app-sidebar-top-reserve-row"] {
    padding-left: 48px !important;
  }

  /* ============ Compact pill composer ============ */
  :root[data-ms-pill-composer] [data-promptbox-shell]:not(:has([data-mc-open])) form[data-promptbox] {
    border-radius: 24px !important;
    border-color: var(--border) !important;
    background: var(--card) !important;
    background: color-mix(in oklch, var(--card) 92%, var(--background)) !important;
    box-shadow: 0 2px 12px rgba(0, 0, 0, 0.07) !important;
    transition: border-color 160ms ease, box-shadow 160ms ease, background-color 160ms ease;
  }
  :root[data-ms-pill-composer] [data-promptbox-shell]:not(:has([data-mc-open])) form[data-promptbox]:focus-within {
    border-color: color-mix(in oklch, var(--primary) 55%, var(--border)) !important;
    box-shadow: 0 0 0 3px color-mix(in oklch, var(--primary) 14%, transparent), 0 4px 18px rgba(0, 0, 0, 0.08) !important;
  }
  :root[data-ms-pill-composer] [data-promptbox-shell]:not(:has([data-mc-open])) form[data-promptbox]:not([data-promptbox-compact]) [data-promptbox-editor-scroll] {
    min-height: 44px !important;
    padding-top: 10px !important;
    padding-bottom: 2px !important;
  }
  :root[data-ms-pill-composer] [data-promptbox-shell]:not(:has([data-mc-open])) form[data-promptbox]:not([data-promptbox-compact]) [data-promptbox-action-row] {
    gap: 6px !important;
    padding-top: 2px !important;
    padding-bottom: 7px !important;
    padding-left: 12px !important;
    padding-right: 10px !important;
  }

  /* ============ Clean floating header ============ */
  :root[data-ms-floating-header] header:has([data-testid="app-page-header-content-row"]),
  :root[data-ms-floating-header] :has(> [data-testid="app-page-header-content-row"]) {
    background: var(--background) !important;
    background: color-mix(in oklch, var(--background) 82%, transparent) !important;
    -webkit-backdrop-filter: blur(14px) saturate(150%);
    backdrop-filter: blur(14px) saturate(150%);
    border-bottom-width: 1px !important;
    border-bottom-color: color-mix(in oklch, var(--border) 40%, transparent) !important;
    box-shadow: none !important;
  }
  :root[data-ms-floating-header] [data-testid="app-page-header-content-row"] button:not([data-tab-pill]),
  :root[data-ms-floating-header] header [data-sidebar="trigger"] {
    border-radius: 9999px !important;
    -webkit-tap-highlight-color: transparent;
    transition: background-color 140ms ease, color 140ms ease;
  }
  :root[data-ms-floating-header] [data-testid="app-page-header-content-row"] :is(h1, h2, h3, h4, [data-slot="title"]) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* ============ Crisp drawer depth (never override BB's native swipe transition) ============ */
  /* Keep main[data-sidebar="inset"] free of !important transition overrides,
     border-radius clipping, and overflow:hidden so BB's native 1:1 touch drag
     stays 60/120fps on iOS without jitter or subpixel text blur. */
  :root[data-ms-gestures] main[data-sidebar="inset"][data-sidebar-shelf="open"] {
    box-shadow: -8px 0 24px rgba(0, 0, 0, 0.24);
  }
  :root[data-ms-gestures]:has(main[data-sidebar-shelf="open"]) [data-testid="sidebar-mobile-backdrop"],
  :root[data-ms-gestures]:has(main[data-sidebar-shelf="open"]) [data-sidebar-mobile-backdrop] {
    background: rgba(0, 0, 0, 0.28);
  }

  /* ============ Subtle popover reveals & tactile feedback ============ */
  @media (prefers-reduced-motion: no-preference) {
    :root[data-ms-motion] [data-radix-popper-content-wrapper] > [data-state="open"],
    :root[data-ms-motion] [role="menu"][data-state="open"] {
      animation: ms-pop-in 160ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    @keyframes ms-pop-in {
      from { opacity: 0; transform: translateY(4px); }
      to { opacity: 1; transform: none; }
    }
  }

  :root[data-ms-motion] [data-sidebar="content"] :is(a, button),
  :root[data-ms-motion] [data-promptbox-action-row] button,
  :root[data-ms-motion] [data-bb-plugin-scope-my-bb] button {
    -webkit-tap-highlight-color: transparent;
    transition: opacity 120ms ease, background-color 140ms ease;
  }
  :root[data-ms-motion] [data-sidebar="content"] :is(a, button):active,
  :root[data-ms-motion] [data-promptbox-action-row] button:active,
  :root[data-ms-motion] [data-bb-plugin-scope-my-bb] button:active {
    opacity: 0.78;
  }
}
`;

function isTextEntry(element: Element | null): boolean {
  if (!element) return false;
  if (element.closest("[data-ms-more-sheet]")) return false;
  if (element.matches("textarea")) return true;
  if (element.matches("input")) {
    const type = (element.getAttribute("type") ?? "text").toLowerCase();
    return ![
      "button",
      "checkbox",
      "radio",
      "range",
      "file",
      "submit",
      "reset",
      "color",
      "image",
    ].includes(type);
  }
  const editable = element.closest("[contenteditable]");
  return editable !== null && editable.getAttribute("contenteditable") !== "false";
}

function MobileShell() {
  const { values } = useSettings();
  const context = useBbContext();
  const navigate = useBbNavigate();
  const pathname = usePathname();
  const narrow = useMedia(MOBILE);

  const bottomTabBar = values?.bottomTabBar === true;
  const wideMobileSidebar = values?.wideMobileSidebar === true;
  const compactPillComposer = values?.compactPillComposer === true;
  const composerSheet = values?.composerSheet === true;
  const floatingMobileHeader = values?.floatingMobileHeader === true;
  const mobileGestures = values?.mobileGestures === true;
  const mobileMotion = values?.mobileMotion === true;
  const threadMenuCompletion = values?.threadMenuCompletion === true;

  const [focusInInput, setFocusInInput] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [sheetPhase, setSheetPhase] = useState<"closed" | "open" | "closing">("closed");
  const [pendingTab, setPendingTab] = useState<ActiveTab>(null);

  const tabbarEnabled = bottomTabBar && narrow;
  const moreOpen = sheetPhase !== "closed";

  const openSheet = useCallback(() => setSheetPhase("open"), []);
  const closeSheet = useCallback(() => {
    setSheetPhase((current) => {
      if (current !== "open") return current;
      return window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "closed"
        : "closing";
    });
  }, []);

  useEffect(() => {
    if (sheetPhase !== "closing") return;
    const timer = window.setTimeout(() => setSheetPhase("closed"), SHEET_CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [sheetPhase]);

  useEffect(() => {
    if (tabbarEnabled) return;
    setSheetPhase("closed");
    setPendingTab(null);
  }, [tabbarEnabled]);

  // Root attributes drive the phone-only stylesheet.
  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-ms-wide-sidebar", wideMobileSidebar);
    return () => root.removeAttribute("data-ms-wide-sidebar");
  }, [wideMobileSidebar]);

  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-ms-pill-composer", compactPillComposer);
    return () => root.removeAttribute("data-ms-pill-composer");
  }, [compactPillComposer]);

  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-ms-floating-header", floatingMobileHeader);
    return () => root.removeAttribute("data-ms-floating-header");
  }, [floatingMobileHeader]);

  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-ms-gestures", mobileGestures);
    return () => root.removeAttribute("data-ms-gestures");
  }, [mobileGestures]);

  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-ms-motion", mobileMotion);
    return () => root.removeAttribute("data-ms-motion");
  }, [mobileMotion]);

  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-mc-on", composerSheet);
    return () => root.removeAttribute("data-mc-on");
  }, [composerSheet]);

  useEffect(() => {
    if (threadMenuCompletion) return installMobileThreadMenu();
  }, [threadMenuCompletion]);

  // Hide the bar the moment the user taps into a text field, before the
  // keyboard finishes opening. Focus alone is not enough: bb and Chat focus the
  // composer by themselves (a new session, after sending), which opens no
  // keyboard on a phone, and the bar must stay. Once the keyboard is up,
  // keyboardOpen takes over; if it never opens, the bar comes back.
  useEffect(() => {
    if (!tabbarEnabled) {
      setFocusInInput(false);
      return;
    }
    let lastTouch = 0;
    let timer: number | null = null;
    const clear = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
    };
    const onTouch = () => { lastTouch = Date.now(); };
    const onFocusIn = () => {
      clear();
      const byTouch = Date.now() - lastTouch < 700;
      if (!byTouch || !isTextEntry(document.activeElement)) {
        setFocusInInput(false);
        return;
      }
      setFocusInInput(true);
      timer = window.setTimeout(() => { timer = null; setFocusInInput(false); }, 1500);
    };
    const onFocusOut = () => queueMicrotask(() => {
      if (!isTextEntry(document.activeElement)) { clear(); setFocusInInput(false); }
    });
    document.addEventListener("touchstart", onTouch, true);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    return () => {
      clear();
      document.removeEventListener("touchstart", onTouch, true);
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
    };
  }, [tabbarEnabled]);

  // Also detect software keyboard via visualViewport height (handles iOS Safari
  // where window.innerHeight can shrink alongside visualViewport).
  useEffect(() => {
    if (!tabbarEnabled) {
      setKeyboardOpen(false);
      return;
    }
    const viewport = window.visualViewport;
    let baselineHeight = Math.max(
      window.innerHeight,
      document.documentElement.clientHeight,
      viewport?.height ?? 0,
    );
    const update = () => {
      const currentHeight = viewport?.height ?? window.innerHeight;
      const layoutHeight = Math.max(window.innerHeight, document.documentElement.clientHeight);
      if (layoutHeight > baselineHeight) baselineHeight = layoutHeight;
      if (currentHeight > baselineHeight) baselineHeight = currentHeight;
      setKeyboardOpen(
        currentHeight < layoutHeight * 0.8 || currentHeight < baselineHeight * 0.78,
      );
    };
    const onOrientation = () => {
      baselineHeight = Math.max(window.innerHeight, document.documentElement.clientHeight);
      update();
    };
    update();
    viewport?.addEventListener("resize", update);
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", onOrientation);
    return () => {
      viewport?.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", onOrientation);
    };
  }, [tabbarEnabled]);

  const panel = context.experimental_pluginPanel;
  const isSettingsPath = pathname.startsWith("/settings");

  // Always fixed in place across views and panel swipes; yields only while
  // typing / when the mobile software keyboard is open.
  const tabbarVisible = tabbarEnabled && !focusInInput && !keyboardOpen;

  // Clearance is handled by app-layout-content-shell; keep the legacy var at 0.
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--ms-tabbar-clearance", "0px");
    return () => {
      root.style.removeProperty("--ms-tabbar-clearance");
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-ms-tabbar", tabbarEnabled);
    return () => root.removeAttribute("data-ms-tabbar");
  }, [tabbarEnabled]);

  useEffect(() => {
    const root = document.documentElement;
    root.toggleAttribute("data-ms-tabbar-visible", tabbarVisible);
    return () => root.removeAttribute("data-ms-tabbar-visible");
  }, [tabbarVisible]);

  const activeTab: ActiveTab =
    moreOpen || isSettingsPath
      ? "settings"
      : panel?.pluginId === "my-chat"
        ? "chat"
        : panel?.pluginId === "my-bb"
          ? "mybb"
          : panel?.pluginId === "personal-space"
            ? "personal"
          : panel === null && !isSettingsPath
            ? "home"
            : null;

  // Clear optimistic selection once bb's route catches up.
  useEffect(() => {
    if (pendingTab === null) return;
    if (activeTab === pendingTab) {
      setPendingTab(null);
      return;
    }
    const timer = window.setTimeout(() => setPendingTab(null), 350);
    return () => window.clearTimeout(timer);
  }, [pendingTab, activeTab]);

  const displayTab = pendingTab ?? activeTab;

  // The Personal tab follows the Personal plugin: it is shown while its rail button exists.
  const [personalAvailable, setPersonalAvailable] = useState(false);
  useEffect(() => {
    if (!tabbarEnabled) return;
    const check = () => setPersonalAvailable(hasRailButton("Personal") || panel?.pluginId === "personal-space");
    check();
    const timers = [800, 2500, 6000].map((ms) => window.setTimeout(check, ms));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [tabbarEnabled, pathname, panel?.pluginId]);

  const goHome = () => {
    setPendingTab("home");
    const from = window.location.pathname;
    (document.activeElement as HTMLElement | null)?.blur?.();
    const clicked = clickRailButton("Home");
    closeMobileSidebar();
    if (!clicked) {
      navigate.toCompose();
      return;
    }
    // The rail button can be a no-op (for example while Chat holds the route);
    // if nothing moved, go Home directly.
    window.setTimeout(() => {
      if (window.location.pathname === from && from.startsWith("/plugins/")) navigate.toCompose();
    }, 400);
  };

  const goChat = () => {
    setPendingTab("chat");
    const clicked = clickRailButton("Chat");
    closeMobileSidebar();
    if (!clicked) pushRoute("/plugins/my-chat/chats");
  };

  const goMyBb = () => {
    setPendingTab("mybb");
    const clicked = clickRailButton("My BB");
    closeMobileSidebar();
    if (!clicked) pushRoute("/plugins/my-bb/setup");
  };

  const goPersonal = () => {
    setPendingTab("personal");
    const clicked = clickRailButton("Personal");
    closeMobileSidebar();
    if (!clicked) pushRoute("/plugins/personal-space/personal");
  };

  const goSettings = () => {
    if (moreOpen) {
      closeSheet();
      return;
    }
    setPendingTab("settings");
    closeMobileSidebar();
    navigate.experimental_toSettings({ section: "general" });
  };

  const runTile = (id: MoreTileId) => {
    closeSheet();
    switch (id) {
      case "customize-footer":
        if (!openNativeCustomizeFooter()) {
          closeMobileSidebar();
          navigate.experimental_toPluginManagement("mobile-shell");
        }
        break;
      case "mobile-bar":
        closeMobileSidebar();
        navigate.experimental_toPluginManagement("mobile-shell");
        break;
      case "settings":
        closeMobileSidebar();
        navigate.experimental_toSettings({ section: "general" });
        break;
      case "plugins":
        closeMobileSidebar();
        navigate.experimental_toSettings({ section: "plugins" });
        break;
      case "appearance":
        closeMobileSidebar();
        navigate.experimental_toSettings({ section: "appearance" });
        break;
      case "providers":
        closeMobileSidebar();
        navigate.experimental_toSettings({ section: "providers" });
        break;
      case "traces":
        closeMobileSidebar();
        if (!clickRailButton("Traces")) pushRoute("/plugins/agent-traces/traces");
        break;
      case "automations":
        closeMobileSidebar();
        pushRoute("/plugins/my-bb/setup/automations");
        break;
      case "agents":
        closeMobileSidebar();
        pushRoute("/plugins/my-bb/setup/agents");
        break;
      case "skills":
        closeMobileSidebar();
        pushRoute("/plugins/my-bb/setup/skills");
        break;
      case "mcp":
        closeMobileSidebar();
        pushRoute("/plugins/my-bb/setup/mcp");
        break;
      case "crossroads":
        closeMobileSidebar();
        if (!clickRailButton("Crossroads")) pushRoute("/plugins/crossroads/crossroads");
        break;
    }
  };

  return (
    <>
      {tabbarEnabled ? (
        <BottomTabBar
          visible={tabbarVisible}
          active={displayTab}
          moreOpen={moreOpen}
          onHome={goHome}
          onChat={goChat}
          onMyBb={goMyBb}
          onPersonal={personalAvailable ? goPersonal : null}
          onSettings={goSettings}
          onOpenMore={openSheet}
        />
      ) : null}
      {tabbarEnabled && sheetPhase !== "closed" ? (
        <MoreSheet
          phase={sheetPhase}
          onClose={closeSheet}
          onSelect={runTile}
        />
      ) : null}
    </>
  );
}

export default definePluginApp((app) => {
  app.contentScripts.register({
    id: "mobile-shell-style",
    mount() {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS + "\n" + COMPOSER_SHEET_CSS;
      document.head.appendChild(style);
      return () => {
        style.remove();
        cleanupComposerSheetDom();
        const root = document.documentElement;
        root.removeAttribute("data-ms-tabbar");
        root.removeAttribute("data-ms-tabbar-visible");
        root.removeAttribute("data-ms-wide-sidebar");
        root.removeAttribute("data-ms-pill-composer");
        root.removeAttribute("data-ms-floating-header");
        root.removeAttribute("data-ms-gestures");
        root.removeAttribute("data-ms-motion");
        root.style.removeProperty("--ms-tabbar-clearance");
      };
    },
  });

  app.slots.experimental_appOverlay({ id: "mobile-shell", component: MobileShell });
  app.slots.experimental_appOverlay({ id: "picker-favorites", component: PickerFavorites });

  app.composer.customize({
    id: "mobile-settings",
    actions: [
      { id: "settings", component: ComposerSheetAction },
      { id: "favorites-bridge", component: PickerFavoritesBridge },
    ],
  });
});
