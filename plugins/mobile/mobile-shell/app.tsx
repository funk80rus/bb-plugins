// Mobile Shell — phone-only navigation and chrome for bb. On screens narrower
// than 48rem it adds a floating iOS-style bottom tab bar with a More sheet,
// widens the mobile sidebar, rounds the composer into a compact pill, and
// softens the top header. Nothing changes at 48rem and wider.
import { useCallback, useEffect, useState } from "react";
import {
  definePluginApp,
  useBbContext,
  useBbNavigate,
  useSettings,
} from "@get-bb/plugin-sdk/app";
import { useMedia, usePathname } from "@/lib/hooks";
import { clickRailButton, closeMobileSidebar, pushRoute } from "@/lib/navigation";
import { BottomTabBar, type ActiveTab } from "@/components/bottom-tab-bar";
import { MoreSheet, type MoreTileId } from "@/components/more-sheet";

const MOBILE = "(max-width: 47.99rem)";
const STYLE_ID = "mobile-shell-css";
const SHEET_CLOSE_MS = 220;

const CSS = `
@media ${MOBILE} {
  :root { --ms-tabbar-clearance: 0px; }
  :root[data-ms-tabbar-visible] { --ms-tabbar-clearance: 76px; }

  /* ============ Bottom tab bar ============ */
  [data-ms-tabbar-root] {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 35;
    box-sizing: border-box;
    padding: 0 10px calc(env(safe-area-inset-bottom, 0px) + 8px);
    pointer-events: none;
    transform: translateY(120%);
    opacity: 0;
    transition: transform 220ms cubic-bezier(0.32, 0.72, 0, 1), opacity 220ms cubic-bezier(0.32, 0.72, 0, 1);
    will-change: transform, opacity;
  }
  [data-ms-tabbar-root][data-visible] { transform: translateY(0); opacity: 1; }
  [data-ms-tabbar-bar] {
    pointer-events: none;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 2px;
    max-width: 420px;
    margin: 0 auto;
    box-sizing: border-box;
    padding: 5px;
    border-radius: 24px;
    background: var(--background);
    background: color-mix(in oklch, var(--background) 82%, transparent);
    -webkit-backdrop-filter: blur(20px) saturate(180%);
    backdrop-filter: blur(20px) saturate(180%);
    border: 1px solid var(--border);
    border-color: color-mix(in oklch, var(--border) 72%, transparent);
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.06);
  }
  [data-ms-tabbar-root][data-visible] [data-ms-tabbar-bar] { pointer-events: auto; }
  [data-ms-tab-btn] {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    height: 48px;
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--muted-foreground);
    font: inherit;
    font-size: 10px;
    font-weight: 500;
    line-height: 1;
    border-radius: 18px;
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    transition: color 160ms ease, background-color 160ms ease, transform 160ms ease;
  }
  [data-ms-tab-btn] svg { display: block; flex: none; width: 22px; height: 22px; }
  [data-ms-tab-btn][data-active] {
    color: var(--foreground);
    background: color-mix(in oklch, var(--primary) 12%, transparent);
  }
  [data-ms-tab-btn][data-active] svg { color: var(--primary); }
  [data-ms-tab-btn]:active { transform: scale(0.93); }

  /* Keep the home composer and scroll viewport clear of the tab bar. */
  :root[data-ms-tabbar] [data-testid="root-compose-compact-composer"] {
    bottom: var(--ms-tabbar-clearance, 0px) !important;
    transition: bottom 220ms cubic-bezier(0.32, 0.72, 0, 1);
  }
  :root[data-ms-tabbar] [data-testid="root-compose-compact-scroll-viewport"] {
    bottom: var(--ms-tabbar-clearance, 0px) !important;
    transition: bottom 220ms cubic-bezier(0.32, 0.72, 0, 1);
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

  @media (prefers-reduced-motion: reduce) {
    [data-ms-tabbar-root],
    [data-ms-tab-btn],
    [data-ms-sheet],
    [data-ms-sheet-backdrop],
    [data-ms-sheet-tile],
    [data-ms-sheet-close] {
      transition: none !important;
      animation-duration: 1ms !important;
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
  const floatingMobileHeader = values?.floatingMobileHeader === true;

  const [focusInInput, setFocusInInput] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [hostOverlayOpen, setHostOverlayOpen] = useState(false);
  const [sheetPhase, setSheetPhase] = useState<"closed" | "open" | "closing">("closed");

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
    if (!tabbarEnabled) setSheetPhase("closed");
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
  const inChatSession =
    panel?.pluginId === "my-chat" && panel.subPath.startsWith("t/");

  const tabbarVisible =
    tabbarEnabled &&
    context.threadId === null &&
    !inChatSession &&
    !focusInInput &&
    !keyboardOpen &&
    !hostOverlayOpen &&
    !moreOpen;

  // The clearance custom property lets Home, my-chat and my-bb stay above the bar.
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--ms-tabbar-clearance", tabbarVisible ? "76px" : "0px");
    return () => {
      root.style.removeProperty("--ms-tabbar-clearance");
    };
  }, [tabbarVisible]);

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

  const goHome = () => {
    const clicked = clickRailButton("Home");
    closeMobileSidebar();
    if (!clicked) navigate.toCompose();
  };

  const goChat = () => {
    const clicked = clickRailButton("Chat");
    closeMobileSidebar();
    if (!clicked) pushRoute("/plugins/my-chat/chats");
  };

  const goMyBb = () => {
    const clicked = clickRailButton("My BB");
    closeMobileSidebar();
    if (!clicked) pushRoute("/plugins/my-bb/setup");
  };

  const onMore = () => {
    if (moreOpen) closeSheet();
    else openSheet();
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
          active={activeTab}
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
        root.style.removeProperty("--ms-tabbar-clearance");
      };
    },
  });

  app.slots.experimental_appOverlay({ id: "mobile-shell", component: MobileShell });
});
