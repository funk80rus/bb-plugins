import { useEffect, useRef, useState } from "react";
import {
  definePluginApp,
  useBbContext,
  useBbNavigate,
  useSdk,
  useSettings,
} from "@get-bb/plugin-sdk/app";

interface CatalogItem {
  entryId: string;
  displayName: string;
  description: string;
  marketplace: string;
  repositoryUrl: string | null;
  authorUrl: string | null;
}

const MARK_ATTR = "data-bb-marketplace-link";
const MARK_NAME_ATTR = "data-bb-marketplace-name";
const ICON_ATTR = "data-bb-marketplace-link-icon";
const STYLE_ID = "bb-marketplace-links-style";

const OFFICIAL_MARKETPLACES = new Set(["bb-official", "bb-community"]);

function resolveMarketplaceUrl(item: CatalogItem): string | null {
  if (OFFICIAL_MARKETPLACES.has(item.marketplace)) {
    return `https://getbb.app/marketplace/${encodeURIComponent(item.entryId)}`;
  }
  return item.repositoryUrl ?? item.authorUrl ?? null;
}

function isBrowsePluginsRoute(
  panel: { pluginId: string; path: string; subPath: string } | null,
): boolean {
  if (panel?.pluginId === "my-bb" && panel.subPath === "plugins/browse") {
    return true;
  }
  const pathname = window.location.pathname;
  return (
    pathname.endsWith("/plugins/browse") ||
    pathname === "/extensions" ||
    pathname.startsWith("/extensions/")
  );
}

function createExternalIconButton(title: string): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.setAttribute(ICON_ATTR, "");
  btn.setAttribute("aria-label", title);
  btn.setAttribute("title", title);

  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.style.width = "13px";
  svg.style.height = "13px";
  svg.style.display = "block";

  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", "M7 17L17 7M9 7h8v8");
  svg.appendChild(path);
  btn.appendChild(svg);
  return btn;
}

const ENHANCE_CSS = `
[${MARK_ATTR}] {
  cursor: pointer;
  transition: color 120ms ease;
}
[${MARK_ATTR}]:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
[${MARK_ATTR}]:focus-visible {
  outline: 2px solid var(--ring, currentColor);
  outline-offset: 2px;
  border-radius: 4px;
}
[${ICON_ATTR}] {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin-left: -6px;
  padding: 2px;
  border: 0;
  background: transparent;
  color: var(--muted-foreground, currentColor);
  cursor: pointer;
  opacity: 0;
  transform: translate(-1px, 1px);
  transition: opacity 120ms ease, transform 120ms ease, color 120ms ease;
}
[${MARK_ATTR}]:hover + [${ICON_ATTR}],
[${MARK_ATTR}]:focus-visible + [${ICON_ATTR}],
[${ICON_ATTR}]:hover,
[${ICON_ATTR}]:focus-visible {
  opacity: 0.85;
  transform: translate(0, 0);
  color: var(--foreground, currentColor);
}
`;

function MarketplaceLinksOverlay() {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const context = useBbContext();
  const { values, isLoading } = useSettings();
  const enabled = !isLoading && values?.clickableBrowseTitles === true;
  const activeRoute = isBrowsePluginsRoute(context.experimental_pluginPanel);

  const [catalog, setCatalog] = useState<CatalogItem[] | null>(null);
  const navigateRef = useRef(navigate);
  navigateRef.current = navigate;

  // Fetch plugin catalog once when enabled on a Browse plugins route.
  useEffect(() => {
    if (!enabled || !activeRoute || catalog !== null) return;
    let cancelled = false;
    sdk.plugins.catalog
      .search({ query: "" })
      .then((res) => {
        if (cancelled) return;
        setCatalog(
          res.results.map((entry) => ({
            entryId: entry.entryId,
            displayName: entry.displayName,
            description: entry.description,
            marketplace: entry.marketplace,
            repositoryUrl: entry.repositoryUrl ?? null,
            authorUrl: entry.author?.url ?? null,
          })),
        );
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [enabled, activeRoute, catalog, sdk]);

  useEffect(() => {
    if (!enabled || !activeRoute || !catalog || catalog.length === 0) return;

    const byName = new Map<string, CatalogItem[]>();
    for (const item of catalog) {
      const key = item.displayName.trim();
      const list = byName.get(key) ?? [];
      list.push(item);
      byName.set(key, list);
    }

    let styleEl = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = STYLE_ID;
      styleEl.textContent = ENHANCE_CSS;
      document.head.appendChild(styleEl);
    }

    const cleanups = new Map<HTMLElement, () => void>();

    const detachNode = (el: HTMLElement) => {
      const dispose = cleanups.get(el);
      if (dispose) {
        dispose();
        cleanups.delete(el);
      }
    };

    const matchItem = (card: Element, titleText: string): CatalogItem | null => {
      const matches = byName.get(titleText);
      if (!matches || matches.length === 0) return null;
      if (matches.length === 1) return matches[0]!;
      const cardDesc = card.querySelector("p")?.textContent?.trim() ?? "";
      return (
        matches.find((m) => m.description.trim() === cardDesc) ?? matches[0]!
      );
    };

    const enhance = () => {
      for (const el of [...cleanups.keys()]) {
        if (!el.isConnected) detachNode(el);
      }

      const cards = document.querySelectorAll(
        '[data-bb-plugin="my-bb"] ul > li',
      );
      for (const card of cards) {
        const header = card.querySelector<HTMLElement>(":scope > div:first-child");
        if (!header) continue;
        // Second child is the title span (first is PluginIcon span).
        const titleEl = header.querySelector<HTMLElement>(
          ":scope > span:nth-of-type(2)",
        );
        if (!titleEl) continue;

        const text = titleEl.textContent?.trim() ?? "";
        if (!text) continue;

        if (cleanups.has(titleEl)) {
          if (titleEl.getAttribute(MARK_NAME_ATTR) === text) continue;
          detachNode(titleEl);
        }

        const item = matchItem(card, text);
        if (!item) continue;
        const url = resolveMarketplaceUrl(item);
        if (!url) continue;

        const prevRole = titleEl.getAttribute("role");
        const prevTabIndex = titleEl.getAttribute("tabindex");
        const prevTitle = titleEl.getAttribute("title");
        const tooltip = `Open ${item.displayName} on bb Marketplace (${url})`;

        titleEl.setAttribute(MARK_ATTR, url);
        titleEl.setAttribute(MARK_NAME_ATTR, text);
        titleEl.setAttribute("role", "link");
        titleEl.setAttribute("tabindex", "0");
        titleEl.setAttribute("title", tooltip);

        const iconBtn = createExternalIconButton(tooltip);
        titleEl.insertAdjacentElement("afterend", iconBtn);

        const openPage = (event: MouseEvent | KeyboardEvent) => {
          event.preventDefault();
          event.stopPropagation();
          const handled = navigateRef.current.openUrl(url);
          if (!handled) {
            window.open(url, "_blank", "noopener,noreferrer");
          }
        };

        const onClick = (event: MouseEvent) => openPage(event);
        const onAuxClick = (event: MouseEvent) => {
          if (event.button === 1) openPage(event);
        };
        const onKeyDown = (event: KeyboardEvent) => {
          if (event.key === "Enter" || event.key === " ") {
            openPage(event);
          }
        };

        titleEl.addEventListener("click", onClick);
        titleEl.addEventListener("auxclick", onAuxClick);
        titleEl.addEventListener("keydown", onKeyDown);
        iconBtn.addEventListener("click", onClick);
        iconBtn.addEventListener("auxclick", onAuxClick);

        cleanups.set(titleEl, () => {
          titleEl.removeEventListener("click", onClick);
          titleEl.removeEventListener("auxclick", onAuxClick);
          titleEl.removeEventListener("keydown", onKeyDown);
          iconBtn.removeEventListener("click", onClick);
          iconBtn.removeEventListener("auxclick", onAuxClick);
          iconBtn.remove();
          titleEl.removeAttribute(MARK_ATTR);
          titleEl.removeAttribute(MARK_NAME_ATTR);
          if (prevRole === null) titleEl.removeAttribute("role");
          else titleEl.setAttribute("role", prevRole);
          if (prevTabIndex === null) titleEl.removeAttribute("tabindex");
          else titleEl.setAttribute("tabindex", prevTabIndex);
          if (prevTitle === null) titleEl.removeAttribute("title");
          else titleEl.setAttribute("title", prevTitle);
        });
      }
    };

    enhance();

    let rafId: number | null = null;
    const observer = new MutationObserver(() => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        enhance();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });

    return () => {
      observer.disconnect();
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      for (const el of [...cleanups.keys()]) detachNode(el);
      styleEl?.remove();
    };
  }, [enabled, activeRoute, catalog]);

  return null;
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({
    id: "browse-marketplace-links",
    component: MarketplaceLinksOverlay,
  });
});
