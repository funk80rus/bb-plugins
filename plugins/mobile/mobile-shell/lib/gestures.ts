const BLOCKED_TARGET = [
  "[data-ms-more-sheet]",
  "[data-mc-open]",
  '[role="dialog"]',
  '[role="menu"]',
  "[data-bb-portaled-overlay]",
  "canvas",
  "[data-image-canvas]",
  "[data-canvas-board]",
  "input",
  "textarea",
  '[contenteditable="true"]',
  '[contenteditable=""]',
].join(", ");

function isElement(target: EventTarget | null): target is Element {
  return target instanceof Element;
}

function hasHorizontalScroller(from: Element): boolean {
  for (let node: Element | null = from; node; node = node.parentElement) {
    if (node === document.documentElement || node === document.body) break;
    if (!(node instanceof HTMLElement)) continue;
    if (node.scrollWidth > node.clientWidth + 4) {
      const overflowX = window.getComputedStyle(node).overflowX;
      if (overflowX === "auto" || overflowX === "scroll") return true;
    }
  }
  return false;
}

function mainElement(): HTMLElement | null {
  return document.querySelector<HTMLElement>('main[data-sidebar="inset"]');
}

function clickFirst(selectors: string[]): boolean {
  for (const selector of selectors) {
    const el = document.querySelector<HTMLElement>(selector);
    if (el) {
      el.click();
      return true;
    }
  }
  return false;
}

/** Install the phone swipe gestures; returns the cleanup function. */
export function installSwipeGestures(): () => void {
  let tracking = false;
  let invalid = false;
  let startX = 0;
  let startY = 0;
  let startTime = 0;

  const onStart = (event: TouchEvent) => {
    tracking = false;
    invalid = false;
    if (event.touches.length !== 1) {
      invalid = true;
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;
    const target = isElement(event.target) ? event.target : null;
    if (!target) return;
    if (target.closest(BLOCKED_TARGET)) return;
    if (hasHorizontalScroller(target)) return;
    startX = touch.clientX;
    startY = touch.clientY;
    startTime = window.performance.now();
    tracking = true;
  };

  const onMove = (event: TouchEvent) => {
    if (!tracking || invalid) return;
    if (event.touches.length !== 1) {
      invalid = true;
      return;
    }
    const touch = event.touches[0];
    if (!touch) return;
    const dx = touch.clientX - startX;
    const dy = touch.clientY - startY;
    if (Math.hypot(dx, dy) >= 12 && Math.abs(dy) > Math.abs(dx) * 0.75) invalid = true;
    if (window.performance.now() - startTime > 550) invalid = true;
  };

  const finish = (event: TouchEvent) => {
    if (!tracking) return;
    const wasInvalid = invalid;
    tracking = false;
    invalid = false;
    if (wasInvalid) return;
    if (event.touches.length > 0) return;
    if (window.performance.now() - startTime > 550) return;

    const changed = event.changedTouches[0];
    if (!changed) return;
    const endX = changed.clientX;
    const endY = changed.clientY;
    const dx = endX - startX;
    const dy = endY - startY;
    if (Math.abs(dy) > Math.abs(dx) * 0.65) return;
    if (Math.abs(dx) < 40) return;

    const main = mainElement();
    if (!main) return;
    const sidebarOpen = main.getAttribute("data-sidebar-shelf") === "open";
    const panelOpen = main.getAttribute("data-panel-shelf") === "open";

    // Open the left sidebar with a rightward swipe from inside the safe edge band.
    if (!sidebarOpen && !panelOpen && startX >= 22 && startX <= 120 && dx >= 64) {
      clickFirst(['button[data-sidebar="trigger"]']);
      return;
    }

    // Close the left sidebar with a leftward swipe.
    if (sidebarOpen && dx <= -56) {
      clickFirst([
        '[data-testid="sidebar-mobile-backdrop"]',
        "[data-sidebar-mobile-backdrop]",
      ]);
      return;
    }

    // Open the right panel with a leftward swipe from the right edge band.
    if (
      !sidebarOpen &&
      !panelOpen &&
      startX >= window.innerWidth - 104 &&
      startX <= window.innerWidth - 18 &&
      dx <= -64
    ) {
      clickFirst(['button[aria-label^="Show right panel"]']);
      return;
    }

    // Close the right panel with a rightward swipe.
    if (panelOpen && dx >= 64) {
      clickFirst([
        'button[aria-label^="Hide right panel"]',
        '[data-testid="panel-mobile-backdrop"]',
        "[data-panel-mobile-backdrop]",
      ]);
    }
  };

  document.addEventListener("touchstart", onStart, { passive: true });
  document.addEventListener("touchmove", onMove, { passive: true });
  document.addEventListener("touchend", finish, { passive: true });
  document.addEventListener("touchcancel", finish, { passive: true });

  return () => {
    document.removeEventListener("touchstart", onStart);
    document.removeEventListener("touchmove", onMove);
    document.removeEventListener("touchend", finish);
    document.removeEventListener("touchcancel", finish);
  };
}
