/** Click a button in bb's own nav rail by its visible label (aria-label). */
function findRailButton(label: string): HTMLButtonElement | null {
  const rail = document.querySelector('[data-testid="app-nav-rail"]');
  if (!rail) return null;
  for (const button of Array.from(rail.querySelectorAll<HTMLButtonElement>("button"))) {
    const aria = button.getAttribute("aria-label") ?? "";
    if (aria === label || aria.startsWith(`${label} (`) || aria.startsWith(`${label} `)) return button;
  }
  return null;
}

/** True when the nav rail has a button with this label (the panel's plugin is on). */
export function hasRailButton(label: string): boolean {
  return findRailButton(label) !== null;
}

export function clickRailButton(label: string): boolean {
  const rail = document.querySelector('[data-testid="app-nav-rail"]');
  if (!rail) return false;
  const buttons = Array.from(rail.querySelectorAll<HTMLButtonElement>("button"));
  for (const button of buttons) {
    const aria = button.getAttribute("aria-label") ?? "";
    if (aria === label || aria.startsWith(`${label} (`) || aria.startsWith(`${label} `)) {
      button.click();
      return true;
    }
  }
  return false;
}

/** Close the mobile sidebar drawer if it is open. */
export function closeMobileSidebar(): void {
  if (!document.querySelector('main[data-sidebar-shelf="open"]')) return;
  const backdrop = document.querySelector<HTMLElement>(
    "[data-sidebar-mobile-backdrop], [data-testid=\"sidebar-mobile-backdrop\"]",
  );
  backdrop?.click();
}

/**
 * Trigger BB's native "Customize footer" item inside the sidebar's
 * "More footer actions" dropdown menu. Returns true if the menu trigger existed.
 */
export function openNativeCustomizeFooter(): boolean {
  const trigger = document.querySelector<HTMLButtonElement>(
    'button[aria-label="More footer actions"]',
  );
  if (!trigger) return false;
  trigger.dispatchEvent(
    new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }),
  );
  trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
  trigger.click();
  window.setTimeout(() => {
    const items = Array.from(
      document.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menu"] button'),
    );
    const customize = items.find((item) =>
      /customize footer/i.test(item.textContent ?? ""),
    );
    customize?.click();
  }, 80);
  return true;
}

/**
 * Push a route and notify React Router's history listener, so navigation to
 * another plugin's panel stays inside the SPA without a page reload.
 */
export function pushRoute(path: string): void {
  if (window.location.pathname === path) return;
  const current = (window.history.state ?? {}) as { idx?: unknown };
  const idx = typeof current.idx === "number" ? current.idx + 1 : 0;
  const state = {
    usr: null,
    key: Math.random().toString(36).slice(2, 10),
    idx,
  };
  window.history.pushState(state, "", path);
  window.dispatchEvent(new PopStateEvent("popstate", { state }));
}
