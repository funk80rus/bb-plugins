// Mobile Composer — on a phone, bb's row of project, workspace, branch, agent
// mode and permission pickers under the composer is replaced by a gear button
// in the composer's action row. The gear opens the same host pickers as a
// full-screen menu with one large row each. Nothing changes at 48rem and wider.
//
// The pickers stay bb's own: the menu is bb's footer element, restyled while
// it carries `data-mc-open`. A content script owns the stylesheet so it goes
// away when the plugin is disabled.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { definePluginApp, useSettings } from "@get-bb/plugin-sdk/app";
import { usePortalScopeProps } from "@/lib/portal-scope";

const MOBILE = "(max-width: 47.99rem)";
const OPEN = "data-mc-open";
const CLOSING = "data-mc-closing";
const CLOSE_MS = 220;
const FOOTER = "[data-new-thread-footer], [data-follow-up-composer-footer]";
const STYLE_ID = "mobile-composer-css";

// `:is(:root[data-mc-on], #mc)` lifts specificity above bb's and Beautiful Chat's footer
// rules. bb hides some labels with `!important` inside its `components`
// layer, which no unlayered rule can beat, so those overrides sit in the same
// layer.
const CSS = `
@media ${MOBILE} {
  :is(:root[data-mc-on], #mc) :is(${FOOTER}):not([${OPEN}]) { display: none !important; }
  :is(:root[data-mc-on], #mc) [data-promptbox-shell]:has([${OPEN}]) { container-type: normal !important; }
  :is(:root[data-mc-on], #mc) *:has([${OPEN}]) { transform: none !important; contain: none !important; filter: none !important; backdrop-filter: none !important; }
  :is(:root[data-mc-on], #mc) [${OPEN}] {
    position: fixed !important; inset: 0 !important; z-index: 45 !important;
    display: flex !important; flex-direction: column !important; flex-wrap: nowrap !important;
    align-items: stretch !important; justify-content: flex-start !important; gap: 8px !important;
    margin: 0 !important; max-height: none !important; height: 100dvh !important; overflow-y: auto !important;
    padding: calc(env(safe-area-inset-top, 0px) + 68px) 16px calc(env(safe-area-inset-bottom, 0px) + 16px) !important;
    background: var(--background) !important; border: 0 !important; border-radius: 0 !important;
    box-shadow: none !important; opacity: 1 !important; pointer-events: auto !important; will-change: transform;
  }
  :is(:root[data-mc-on], #mc) [${OPEN}] > div { display: contents !important; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button {
    display: flex !important; align-items: center !important; justify-content: flex-start !important; gap: 10px !important;
    flex: 0 0 auto !important; width: 100% !important; max-width: none !important; height: 52px !important;
    min-height: 52px !important; margin: 0 !important; padding: 0 14px !important; border-radius: 12px !important;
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
}
@media ${MOBILE} and (prefers-reduced-motion: no-preference) {
  @keyframes mc-sheet-in { from { transform: translateY(100%); } to { transform: none; } }
  @keyframes mc-sheet-out { from { transform: none; } to { transform: translateY(100%); } }
  @keyframes mc-row-in { from { opacity: 0; transform: translateY(10px) scale(0.98); } to { opacity: 1; transform: none; } }
  @keyframes mc-header-in { from { transform: translateY(100dvh); } to { transform: none; } }
  @keyframes mc-header-out { from { transform: none; } to { transform: translateY(100dvh); } }
  :is(:root[data-mc-on], #mc) [${OPEN}] { animation: mc-sheet-in 340ms cubic-bezier(0.32, 0.72, 0, 1) both; }
  :is(:root[data-mc-on], #mc) [${OPEN}][${CLOSING}] { animation: mc-sheet-out 220ms cubic-bezier(0.4, 0, 1, 1) forwards; pointer-events: none !important; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button {
    animation: mc-row-in 360ms cubic-bezier(0.22, 1, 0.36, 1) 120ms backwards;
    transition: transform 160ms ease, background-color 160ms ease !important;
  }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label="Environment"] { animation-delay: 160ms; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label="Branch"], :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label^="Context window"] { animation-delay: 200ms; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label="Agent options"] { animation-delay: 240ms; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button[aria-label="Permission mode"] { animation-delay: 280ms; }
  :is(:root[data-mc-on], #mc) [${OPEN}] button:active { transform: scale(0.97); }
  :root[data-mc-on] [data-mc-header] { animation: mc-header-in 340ms cubic-bezier(0.32, 0.72, 0, 1) both; }
  [data-mc-header][${CLOSING}] { animation: mc-header-out 220ms cubic-bezier(0.4, 0, 1, 1) forwards; }
  [data-mc-header] button, button[data-mc-gear] { transition: transform 160ms ease, background-color 160ms ease, color 160ms ease; }
  [data-mc-header] button:active { transform: scale(0.94); }
  button[data-mc-gear] svg { transition: transform 360ms cubic-bezier(0.22, 1, 0.36, 1); }
  button[data-mc-gear][aria-expanded="true"] svg { transform: rotate(90deg); }
  button[data-mc-gear]:active { transform: scale(0.88); }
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

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function SettingsSheetHeader({ closing, onClose }: { closing: boolean; onClose: () => void }) {
  const scope = usePortalScopeProps();
  return createPortal(
    <div
      {...scope}
      data-mc-header=""
      {...(closing ? { [CLOSING]: "" } : {})}
      className="fixed inset-x-0 top-0 z-[46] flex items-center justify-between border-b border-border bg-background px-4"
      style={{ paddingTop: "env(safe-area-inset-top, 0px)", height: "calc(env(safe-area-inset-top, 0px) + 56px)" }}
    >
      <span className="text-base font-semibold text-foreground">Settings</span>
      <button
        type="button"
        onClick={onClose}
        className="rounded-full bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground"
      >
        Done
      </button>
    </div>,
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
  const [phase, setPhase] = useState<Phase>("closed");
  const shown = phase !== "closed";
  const closing = phase === "closing";

  const close = useCallback(() => {
    const instant = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setPhase((current) => (current === "open" ? (instant ? "closed" : "closing") : current));
  }, []);

  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => setPhase("closed"), CLOSE_MS);
    return () => window.clearTimeout(timer);
  }, [closing]);

  // Keep the attributes on the live footer while shown: bb may re-render it,
  // for example after the project changes.
  useEffect(() => {
    if (!shown || !mobile) return;
    let footer: HTMLElement | null = null;
    const apply = () => {
      const next = footerFor(ref.current);
      if (next !== footer) {
        footer?.removeAttribute(OPEN);
        footer?.removeAttribute(CLOSING);
        footer = next;
      }
      if (footer && !footer.hasAttribute(OPEN)) footer.setAttribute(OPEN, "");
      if (footer && closing !== footer.hasAttribute(CLOSING)) footer.toggleAttribute(CLOSING, closing);
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      footer?.removeAttribute(OPEN);
      footer?.removeAttribute(CLOSING);
    };
  }, [shown, closing, mobile]);

  useEffect(() => {
    if (!mobile) setPhase("closed");
  }, [mobile]);

  if (!mobile) return null;
  return (
    <>
      <button
        ref={ref}
        type="button"
        data-mc-gear=""
        aria-label="Composer settings"
        aria-expanded={phase === "open"}
        onClick={() => setPhase("open")}
        className="inline-flex size-8 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <GearIcon />
      </button>
      {shown ? <SettingsSheetHeader closing={closing} onClose={close} /> : null}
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
        document.querySelectorAll(`[${OPEN}]`).forEach((node) => node.removeAttribute(OPEN));
      };
    },
  });

  app.slots.experimental_appOverlay({ id: "enabled-flag", component: EnabledFlag });

  app.composer.customize({
    id: "mobile-settings",
    actions: [{ id: "settings", component: SettingsAction }],
  });
});
