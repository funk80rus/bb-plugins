// Mobile Shell — phone-only navigation and chrome for bb. On screens narrower
// than 48rem it adds a floating iOS-style bottom tab bar with a More sheet,
// widens the mobile sidebar, rounds the composer into a compact pill, and
// softens the top header. Nothing changes at 48rem and wider.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  definePluginApp,
  useBbContext,
  useBbNavigate,
  useSettings,
} from "@get-bb/plugin-sdk/app";
import { useMedia, usePathname } from "@/lib/hooks";
import { clickRailButton, closeMobileSidebar, pushRoute } from "@/lib/navigation";
import { installSwipeGestures } from "@/lib/gestures";
import { BottomTabBar, type ActiveTab } from "@/components/bottom-tab-bar";
import { MoreSheet, type MoreTileId } from "@/components/more-sheet";

const MOBILE = "(max-width: 47.99rem)";
const STYLE_ID = "mobile-shell-css";
const SHEET_CLOSE_MS = 220;

const CSS = `
@media ${MOBILE} {
  :root { --ms-tabbar-clearance: 0px; --ms-bar-height: 46px; }
  :root[data-ms-tabbar-visible] { --ms-tabbar-clearance: 0px; }

  /* ============ Bottom tab bar ============ */
  [data-ms-tabbar-root] {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 35;
    box-sizing: border-box;
    padding: 0;
    pointer-events: none;
    transform: translateY(120%);
    opacity: 0;
    transition: transform 220ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms cubic-bezier(0.32, 0.72, 0, 1);
    will-change: transform, opacity;
  }
  [data-ms-tabbar-root][data-visible] { transform: translateY(0); opacity: 1; }
  [data-ms-tabbar-bar] {
    pointer-events: none;
    width: 100%;
    max-width: none;
    margin: 0;
    box-sizing: border-box;
    border-radius: 0;
    background: var(--background);
    background: color-mix(in oklch, var(--background) 86%, transparent);
    -webkit-backdrop-filter: blur(24px) saturate(180%);
    backdrop-filter: blur(24px) saturate(180%);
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
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0;
    width: 100%;
    max-width: 264px;
    margin: 0 auto;
  }
  [data-ms-tab-indicator] {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 0;
    width: 25%;
    z-index: 0;
    pointer-events: none;
    opacity: 1;
    transform: translateX(calc(var(--ms-active-index, 0) * 100%));
    transition: transform 320ms cubic-bezier(0.32, 1.28, 0.56, 1), opacity 180ms ease;
    will-change: transform;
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
    -webkit-tap-highlight-color: transparent;
    transition: color 180ms ease, opacity 180ms ease, transform 160ms ease;
  }
  [data-ms-tab-btn]::after {
    content: "";
    position: absolute;
    inset: 2px 6px;
    border-radius: 12px;
    pointer-events: none;
    background: radial-gradient(circle at center, color-mix(in oklch, var(--foreground) 16%, transparent), transparent 70%);
    opacity: 0;
    transform: scale(0.6);
  }
  [data-ms-tab-btn][data-tapped]::after {
    animation: ms-tap-pulse 320ms ease-out both;
  }
  [data-ms-tab-btn] svg {
    display: block;
    flex: none;
    width: 22px;
    height: 22px;
    transition: color 180ms ease;
  }
  [data-ms-tab-btn][data-active] { color: var(--foreground); }
  [data-ms-tab-btn][data-active] svg {
    color: var(--foreground);
    animation: ms-icon-pop 320ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  [data-ms-tab-btn][data-tapped] svg {
    animation: ms-icon-pop 320ms cubic-bezier(0.22, 1, 0.36, 1);
  }
  [data-ms-tab-btn]:active { transform: scale(0.88); }

  /* Universal bottom clearance through bb's own content-shell inset. */
  :root[data-ms-tabbar-visible] [data-testid="app-layout-content-shell"] {
    --bb-content-bottom-inset: calc(var(--ms-bar-height, 46px) + env(safe-area-inset-bottom, 0px)) !important;
    transition: padding-bottom 220ms cubic-bezier(0.32, 0.72, 0, 1);
  }
  :root[data-ms-tabbar-visible] [data-scroll-footer] > div > div,
  :root[data-ms-tabbar-visible] [data-scroll-footer] [data-app-composer] {
    padding-bottom: 8px !important;
  }

  /* Directional content transition when switching between content tabs. */
  :root[data-ms-route-enter] [data-testid="app-layout-content-shell"] > main {
    animation: ms-route-slide 210ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  /* ============ More bottom sheet ============ */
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
    animation: ms-fade-in 220ms ease both;
  }
  [data-ms-sheet-root][data-state="closing"] [data-ms-sheet-backdrop] {
    animation: ms-fade-out 220ms ease both;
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
    animation: ms-sheet-in 320ms cubic-bezier(0.32, 0.72, 0, 1) both;
    will-change: transform;
  }
  [data-ms-sheet-root][data-state="closing"] [data-ms-sheet] {
    animation: ms-sheet-out 220ms cubic-bezier(0.4, 0, 1, 1) both;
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
    transition: transform 160ms ease, background-color 160ms ease, color 160ms ease;
  }
  [data-ms-sheet-close]:active { transform: scale(0.92); color: var(--foreground); }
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
    transition: transform 140ms ease, background-color 140ms ease;
  }
  [data-ms-sheet-tile]:active {
    transform: scale(0.97);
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
  @keyframes ms-tap-pulse {
    0% { opacity: 0; transform: scale(0.6); }
    30% { opacity: 1; transform: scale(1); }
    100% { opacity: 0; transform: scale(1.08); }
  }
  @keyframes ms-icon-pop {
    0% { transform: scale(0.85); }
    55% { transform: scale(1.16); }
    100% { transform: scale(1); }
  }
  @keyframes ms-route-slide {
    from { opacity: 0.72; transform: translateX(var(--ms-slide-from, 0px)); }
    to { opacity: 1; transform: none; }
  }

  @media (prefers-reduced-motion: reduce) {
    [data-ms-tabbar-root],
    [data-ms-tabbar-bar],
    [data-ms-tab-indicator],
    [data-ms-tab-btn],
    [data-ms-tab-btn] svg,
    [data-ms-tab-btn]::after,
    [data-ms-sheet],
    [data-ms-sheet-backdrop],
    [data-ms-sheet-tile],
    [data-ms-sheet-close] {
      transition: none !important;
      animation: none !important;
    }
    [data-ms-tab-btn]:active { transform: none !important; }
    :root[data-ms-route-enter] [data-testid="app-layout-content-shell"] > main {
      animation: none !important;
      transform: none !important;
      opacity: 1 !important;
    }
    :root[data-ms-gestures] main[data-sidebar="inset"] { transition: none !important; }
    :root[data-ms-gestures]:has(main[data-sidebar-shelf="open"]) [data-testid="sidebar-mobile-backdrop"] {
      transition: none !important;
    }
    :root[data-ms-motion] [data-sidebar="content"] :is(a, button):active,
    :root[data-ms-motion] [data-promptbox-action-row] button:active,
    :root[data-ms-motion] [data-bb-plugin-scope-my-bb] button:active,
    :root[data-ms-motion] [data-sidebar="content"] :is(a, button),
    :root[data-ms-motion] [data-promptbox-action-row] button,
    :root[data-ms-motion] [data-bb-plugin-scope-my-bb] button {
      transition: none !important;
      transform: none !important;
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
    transition: border-radius 180ms ease, padding 180ms ease, box-shadow 180ms ease, border-color 180ms ease, background-color 180ms ease;
  }
  :root[data-ms-pill-composer] [data-promptbox-shell]:not(:has([data-mc-open])) form[data-promptbox]:focus-within {
    border-color: color-mix(in oklch, var(--primary) 55%, var(--border)) !important;
    box-shadow: 0 0 0 3px color-mix(in oklch, var(--primary) 14%, transparent), 0 4px 18px rgba(0, 0, 0, 0.08) !important;
  }
  :root[data-ms-pill-composer] [data-promptbox-shell]:not(:has([data-mc-open])) form[data-promptbox]:not([data-promptbox-compact]) [data-promptbox-editor-scroll] {
    min-height: 44px !important;
    padding-top: 10px !important;
    padding-bottom: 2px !important;
    transition: min-height 180ms ease, padding 180ms ease;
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
    background: color-mix(in oklch, var(--background) 76%, transparent) !important;
    -webkit-backdrop-filter: blur(16px) saturate(160%);
    backdrop-filter: blur(16px) saturate(160%);
    border-bottom-width: 1px !important;
    border-bottom-color: color-mix(in oklch, var(--border) 40%, transparent) !important;
    box-shadow: none !important;
    transition: background-color 180ms ease, border-color 180ms ease;
  }
  :root[data-ms-floating-header] [data-testid="app-page-header-content-row"] button:not([data-tab-pill]),
  :root[data-ms-floating-header] header [data-sidebar="trigger"] {
    border-radius: 9999px !important;
    -webkit-tap-highlight-color: transparent;
    transition: transform 160ms ease, background-color 160ms ease, color 160ms ease;
  }
  :root[data-ms-floating-header] [data-testid="app-page-header-content-row"] button:not([data-tab-pill]):active,
  :root[data-ms-floating-header] header [data-sidebar="trigger"]:active {
    transform: scale(0.92);
  }
  :root[data-ms-floating-header] [data-testid="app-page-header-content-row"] :is(h1, h2, h3, h4, [data-slot="title"]) {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* ============ Sidebar & right panel depth ============ */
  :root[data-ms-gestures] main[data-sidebar="inset"] {
    transition: translate 280ms cubic-bezier(0.32, 0.72, 0, 1), border-radius 280ms cubic-bezier(0.32, 0.72, 0, 1), box-shadow 280ms cubic-bezier(0.32, 0.72, 0, 1) !important;
  }
  :root[data-ms-gestures] main[data-sidebar="inset"][data-sidebar-shelf="open"] {
    border-radius: 18px 0 0 18px !important;
    overflow: hidden !important;
    box-shadow: -14px 0 38px rgba(0, 0, 0, 0.42) !important;
  }
  :root[data-ms-gestures]:has(main[data-sidebar-shelf="open"]) [data-testid="sidebar-mobile-backdrop"] {
    background: rgba(0, 0, 0, 0.34) !important;
  }
  :root[data-ms-gestures] main[data-sidebar="inset"][data-panel-shelf="open"] {
    border-radius: 0 18px 18px 0 !important;
    box-shadow: 14px 0 38px rgba(0, 0, 0, 0.36) !important;
  }

  /* ============ Popover, menu & drawer springs ============ */
  @media (prefers-reduced-motion: no-preference) {
    :root[data-ms-motion] [data-radix-popper-content-wrapper] > [data-state="open"],
    :root[data-ms-motion] [role="menu"][data-state="open"],
    :root[data-ms-motion] [data-bb-portaled-overlay][data-persistent-drawer-content][data-state="open"] {
      animation: ms-pop-in 200ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    @keyframes ms-pop-in {
      from { opacity: 0; transform: scale(0.95) translateY(6px); }
      to { opacity: 1; transform: none; }
    }
  }

  /* ============ Tactile press ============ */
  :root[data-ms-motion] [data-sidebar="content"] :is(a, button),
  :root[data-ms-motion] [data-promptbox-action-row] button,
  :root[data-ms-motion] [data-bb-plugin-scope-my-bb] button {
    transition: transform 140ms ease;
    -webkit-tap-highlight-color: transparent;
  }
  :root[data-ms-motion] [data-sidebar="content"] :is(a, button):active,
  :root[data-ms-motion] [data-promptbox-action-row] button:active,
  :root[data-ms-motion] [data-bb-plugin-scope-my-bb] button:active {
    transform: scale(0.975);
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

const TAB_INDEX: Record<Exclude<ActiveTab, null>, number> = {
  home: 0,
  chat: 1,
  mybb: 2,
  more: 3,
};

function tabIndex(tab: ActiveTab): number | null {
  return tab === null ? null : TAB_INDEX[tab];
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
  const floatingMobileHeader = values?.floatingMobileHeader === true;
  const mobileGestures = values?.mobileGestures === true;
  const mobileMotion = values?.mobileMotion === true;

  const [focusInInput, setFocusInInput] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [hostOverlayOpen, setHostOverlayOpen] = useState(false);
  const [sheetPhase, setSheetPhase] = useState<"closed" | "open" | "closing">("closed");
  const [pendingTab, setPendingTab] = useState<ActiveTab>(null);
  const routeSlideTimer = useRef<number | null>(null);
  const lastTabSlideAt = useRef(0);
  const previousPathname = useRef(pathname);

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
    if (!mobileGestures || !narrow) return;
    return installSwipeGestures();
  }, [mobileGestures, narrow]);

  // Detect focus in a text field (except the More sheet search) to hide the tab bar.
  useEffect(() => {
    if (!tabbarEnabled) {
      setFocusInInput(false);
      return;
    }
    const sync = () => setFocusInInput(isTextEntry(document.activeElement));
    const onFocusOut = () => queueMicrotask(sync);
    document.addEventListener("focusin", sync, true);
    document.addEventListener("focusout", onFocusOut, true);
    sync();
    return () => {
      document.removeEventListener("focusin", sync, true);
      document.removeEventListener("focusout", onFocusOut, true);
    };
  }, [tabbarEnabled]);

  // Detect the mobile software keyboard through visualViewport height.
  useEffect(() => {
    if (!tabbarEnabled) {
      setKeyboardOpen(false);
      return;
    }
    const viewport = window.visualViewport;
    const update = () => {
      const height = viewport?.height ?? window.innerHeight;
      setKeyboardOpen(height < window.innerHeight * 0.78);
    };
    update();
    viewport?.addEventListener("resize", update);
    window.addEventListener("resize", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      window.removeEventListener("resize", update);
    };
  }, [tabbarEnabled]);

  // Detect the mobile sidebar drawer and Mobile Composer sheet.
  useEffect(() => {
    if (!tabbarEnabled) {
      setHostOverlayOpen(false);
      return;
    }
    const check = () => {
      setHostOverlayOpen(
        document.querySelector('main[data-sidebar-shelf="open"]') !== null ||
          document.querySelector("[data-mc-open]") !== null,
      );
    };
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["data-sidebar-shelf", "data-mc-open"],
      childList: true,
      subtree: true,
    });
    return () => observer.disconnect();
  }, [tabbarEnabled]);

  const panel = context.experimental_pluginPanel;
  const isSettingsPath = pathname.startsWith("/settings");

  const tabbarVisible =
    tabbarEnabled &&
    !focusInInput &&
    !keyboardOpen &&
    !hostOverlayOpen &&
    !moreOpen;

  // Clearance is handled by app-layout-content-shell; keep the legacy var at 0.
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--ms-tabbar-clearance", "0px");
    return () => {
      root.style.removeProperty("--ms-tabbar-clearance");
    };
  }, []);

  useEffect(() => {
    return () => {
      if (routeSlideTimer.current !== null) {
        window.clearTimeout(routeSlideTimer.current);
      }
      const root = document.documentElement;
      root.removeAttribute("data-ms-route-enter");
      root.style.removeProperty("--ms-slide-from");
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
    moreOpen ||
    isSettingsPath ||
    (panel !== null && panel.pluginId !== "my-chat" && panel.pluginId !== "my-bb")
      ? "more"
      : panel?.pluginId === "my-chat"
        ? "chat"
        : panel?.pluginId === "my-bb"
          ? "mybb"
          : panel === null && !isSettingsPath
            ? "home"
            : null;

  // Clear the optimistic selection once bb's route catches up (or after a short fallback).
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

  const runRouteEnter = (offset: number) => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const root = document.documentElement;
    root.style.setProperty("--ms-slide-from", `${offset}px`);
    root.removeAttribute("data-ms-route-enter");
    void root.offsetWidth;
    root.setAttribute("data-ms-route-enter", "");
    if (routeSlideTimer.current !== null) {
      window.clearTimeout(routeSlideTimer.current);
    }
    routeSlideTimer.current = window.setTimeout(() => {
      root.removeAttribute("data-ms-route-enter");
      routeSlideTimer.current = null;
    }, 240);
  };

  const triggerRouteSlide = (fromIdx: number | null, toIdx: number) => {
    if (fromIdx === null || fromIdx === toIdx) return;
    if (fromIdx > 2 || toIdx > 2) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    lastTabSlideAt.current = window.performance.now();
    const dir = toIdx > fromIdx ? 1 : -1;
    runRouteEnter(dir * 12);
  };

  // Animate ordinary route changes (not already handled by a tab tap).
  useEffect(() => {
    const previous = previousPathname.current;
    if (previous === pathname) return;
    previousPathname.current = pathname;
    if (!mobileMotion || !narrow) return;
    if (window.performance.now() - lastTabSlideAt.current < 150) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const depth = (path: string) => path.split("/").filter(Boolean).length;
    const enteringSettings =
      pathname.startsWith("/settings") && !previous.startsWith("/settings");
    const forward = enteringSettings || depth(pathname) >= depth(previous);
    runRouteEnter(forward ? 14 : -14);
  }, [pathname, mobileMotion, narrow]);

  const beginTabPress = (next: Exclude<ActiveTab, null>) => {
    const current = pendingTab ?? activeTab;
    triggerRouteSlide(tabIndex(current), TAB_INDEX[next]);
    setPendingTab(next);
  };

  const goHome = () => {
    beginTabPress("home");
    const clicked = clickRailButton("Home");
    closeMobileSidebar();
    if (!clicked) navigate.toCompose();
  };

  const goChat = () => {
    beginTabPress("chat");
    const clicked = clickRailButton("Chat");
    closeMobileSidebar();
    if (!clicked) pushRoute("/plugins/my-chat/chats");
  };

  const goMyBb = () => {
    beginTabPress("mybb");
    const clicked = clickRailButton("My BB");
    closeMobileSidebar();
    if (!clicked) pushRoute("/plugins/my-bb/setup");
  };

  const onMore = () => {
    if (moreOpen) {
      closeSheet();
    } else {
      beginTabPress("more");
      openSheet();
    }
  };

  const runTile = (id: MoreTileId) => {
    closeSheet();
    closeMobileSidebar();
    switch (id) {
      case "settings":
        navigate.experimental_toSettings({ section: "general" });
        break;
      case "plugins":
        navigate.experimental_toSettings({ section: "plugins" });
        break;
      case "appearance":
        navigate.experimental_toSettings({ section: "appearance" });
        break;
      case "providers":
        navigate.experimental_toSettings({ section: "providers" });
        break;
      case "traces":
        if (!clickRailButton("Traces")) pushRoute("/plugins/agent-traces/traces");
        break;
      case "automations":
        pushRoute("/plugins/my-bb/setup/automations");
        break;
      case "agents":
        pushRoute("/plugins/my-bb/setup/agents");
        break;
      case "skills":
        pushRoute("/plugins/my-bb/setup/skills");
        break;
      case "mcp":
        pushRoute("/plugins/my-bb/setup/mcp");
        break;
      case "crossroads":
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
          onMore={onMore}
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
      style.textContent = CSS;
      document.head.appendChild(style);
      return () => {
        style.remove();
        const root = document.documentElement;
        root.removeAttribute("data-ms-tabbar");
        root.removeAttribute("data-ms-tabbar-visible");
        root.removeAttribute("data-ms-wide-sidebar");
        root.removeAttribute("data-ms-pill-composer");
        root.removeAttribute("data-ms-floating-header");
        root.removeAttribute("data-ms-gestures");
        root.removeAttribute("data-ms-motion");
        root.removeAttribute("data-ms-route-enter");
        root.style.removeProperty("--ms-tabbar-clearance");
        root.style.removeProperty("--ms-slide-from");
      };
    },
  });

  app.slots.experimental_appOverlay({ id: "mobile-shell", component: MobileShell });
});
