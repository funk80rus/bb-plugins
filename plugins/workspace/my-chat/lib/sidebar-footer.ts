import { useEffect } from "react";

const HIDDEN_BY_BB =
  '[data-testid="sidebar-footer-body"], [data-testid="app-sidebar-body"]';

/*
 * app-sidebar-body also holds the thread list. In Chat only its bottom part,
 * where the footer's panels (usage) open, is shown, over the Chat list.
 * The last rules join the sidebar body and the footer into one card, as bb
 * does on Home when it draws them framed.
 */
const CSS = `
[data-testid="app-sidebar-body"] { position: absolute; inset: auto 0 0 0; z-index: 20; }
[data-testid="app-sidebar-body"] > :not(:has([data-testid^="plugin-sidebar-footer-disclosure"])) { display: none !important; }
[data-testid="app-sidebar-body"] > :has([data-testid^="plugin-sidebar-footer-disclosure"]) { background: var(--color-sidebar, var(--sidebar)); }
[data-testid="nav-rail-sidebar-body"] { grid-row: 1 !important; }
[data-testid="nav-rail-sidebar-body"]:has(~ [data-testid="sidebar-footer-body"].rounded-tl-none) {
  border-bottom-width: 0;
  border-bottom-left-radius: 0;
  clip-path: inset(0 -6px 0 0 round var(--bb-frame-card-radius) 0 0 0);
}
`;

/**
 * bb hides its sidebar footer while a plugin draws the sidebar. This shows that
 * same footer again, so whatever Home has there (usage, menu, updates) is in
 * Chat too, with nothing copied.
 */
export function useSidebarFooter(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.append(style);
    const shown = new Set<HTMLElement>();
    const show = () => {
      for (const element of Array.from(document.querySelectorAll<HTMLElement>(HIDDEN_BY_BB))) {
        if (!element.hidden) continue;
        element.hidden = false;
        shown.add(element);
      }
    };
    show();
    const observer = new MutationObserver(show);
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributeFilter: ["hidden"],
    });
    return () => {
      observer.disconnect();
      style.remove();
      // Leaving Chat for Home, bb keeps these shown itself; hide them again only
      // when another plugin's sidebar takes over.
      if (document.querySelector('[data-testid="plugin-sidebar-body"]:not([aria-label="Chat"])')) {
        for (const element of shown) element.hidden = true;
      }
    };
  }, [enabled]);
}
