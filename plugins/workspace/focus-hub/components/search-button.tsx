import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  experimental_useSidebarNavigation as useSidebarNavigation,
  useSettings,
} from "@get-bb/plugin-sdk/app";
import { Icon } from "@/components/ui/icon";
import { usePortalScopeProps } from "@/lib/portal-scope";

/** The row that holds bb's New thread button above the thread list. */
const HEADER_SLOT =
  '[data-testid="app-sidebar-body"] [data-testid="sidebar-header-slot"]';
/** bb's own item that opens its thread search. */
const SEARCH = "__bb__/search-threads";

/**
 * Puts bb's thread search as an icon to the right of New thread. Draw it inside
 * the sidebar: bb gives its navigation items to nothing outside it.
 */
export function SearchButton() {
  const { values } = useSettings();
  const enabled = values?.searchButton === true;
  const { items, actions } = useSidebarNavigation();
  const scope = usePortalScopeProps();
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const element = document.createElement("div");
    element.style.flex = "none";
    const mount = () => {
      const slot = document.querySelector(HEADER_SLOT);
      if (slot && element.parentElement !== slot) slot.append(element);
    };
    mount();
    setHost(element);
    // bb draws the row again when the sidebar opens or its layout changes.
    const observer = new MutationObserver(mount);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      element.remove();
      setHost(null);
    };
  }, [enabled]);

  const search = items.find(({ id }) => id === SEARCH);
  if (!host || !search) return null;
  return createPortal(
    <div {...scope} className="flex">
      <button
        type="button"
        title={
          search.shortcut
            ? `${search.label} (${search.shortcut.label})`
            : search.label
        }
        aria-label={search.label}
        aria-keyshortcuts={search.shortcut?.ariaKeyShortcuts}
        onClick={() => actions.activate(SEARCH, { target: "current" })}
        className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring max-md:pointer-coarse:size-9"
      >
        <Icon name="Search" aria-hidden className="size-4" />
      </button>
    </div>,
    host,
  );
}
