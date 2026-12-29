// Favorites pinned at the top of bb's phone model picker. The phone picker is a
// bottom drawer with one tab per provider; Model Favorites only adapts the
// desktop picker. This adds a star tab before the provider tabs. The star tab
// swaps the model list for every starred model across all providers; any
// provider tab brings that provider's list back. The picker opens on bb's own
// list. A tap on a favorite sets the composer's selection through the SDK
// (`setSelection`). When the composer does not take that provider, as in a
// thread that belongs to another one, the tap falls back to bb's own provider
// tab and model row, so bb offers its handoff; the reasoning level is then bb's.
//
// The block is plain DOM on purpose: bb's drawer is React, and a React portal
// from a plugin tree would route events through the wrong tree.
import { useEffect, useRef } from "react";
import { useComposer, useRpc, useSettings } from "@get-bb/plugin-sdk/app";
import type { PickerFavorite, rpcContract } from "../server";

const MOBILE = "(max-width: 47.99rem)";
const SEARCH = 'input[placeholder="Search models"]';
const BLOCK = "data-ms-favs";
const STYLE_ID = "mobile-shell-picker-favorites";
const MODE = "data-ms-favs-mode";
const TAB = "data-ms-fav-tab";
const BRIDGE = "data-ms-fav-bridge";
const TRIGGER = 'button[aria-label^="Provider, model"]';
const PROVIDERS = '[role="group"][aria-label="Providers"]';

const FAV_CSS = `
[data-persistent-drawer-content]:not([${MODE}]) [${BLOCK}] { display: none; }
[${MODE}] [${BLOCK}] + * { flex: none; }
[${MODE}] [${BLOCK}] + * > .overflow-y-auto { display: none; }
[${MODE}] ${PROVIDERS} button[aria-pressed="true"]:not([${TAB}]) {
  border-color: transparent; color: var(--muted-foreground); }
[${MODE}] button[${TAB}] { border-color: var(--foreground); color: var(--foreground); }
button[${TAB}] svg { width: 100%; height: 100%; fill: currentColor; }
[${BLOCK}] { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding: 4px 4px 6px; }
[${BLOCK}] [data-ms-favs-head] { display: flex; align-items: center; gap: 6px; padding: 6px 8px 4px;
  font-size: 12px; font-weight: 500; color: var(--muted-foreground); }
[${BLOCK}] [data-ms-favs-head] svg { width: 12px; height: 12px; fill: currentColor; }
[${BLOCK}] button[data-ms-fav] { display: flex; width: 100%; align-items: center; gap: 10px;
  min-height: 44px; padding: 0 8px; border: 0; border-radius: 8px; background: transparent;
  color: var(--foreground); font: inherit; font-size: 15px; text-align: left; cursor: pointer;
  -webkit-tap-highlight-color: transparent; }
[${BLOCK}] button[data-ms-fav]:active { background: var(--accent); }
[${BLOCK}] button[data-ms-fav][data-current] { background: color-mix(in oklch, var(--foreground) 6%, transparent); }
[${BLOCK}] [data-ms-fav-icon] { display: inline-flex; width: 16px; height: 16px; flex: none; color: var(--foreground); }
[${BLOCK}] [data-ms-fav-icon] > * { width: 100%; height: 100%; }
[${BLOCK}] [data-ms-fav-name] { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[${BLOCK}] [data-ms-fav-level] { flex: none; font-size: 13px; color: var(--muted-foreground); }
[${BLOCK}][data-busy] { opacity: 0.6; pointer-events: none; }
[${BLOCK}] [data-ms-favs-empty] { padding: 12px 8px; font-size: 13px; color: var(--muted-foreground); }
`;

const STAR =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z"/></svg>';

type Composer = ReturnType<typeof useComposer>;
type Selection = Parameters<Composer["setSelection"]>[0];

/** The composer behind each hidden bridge span. */
const composers = new WeakMap<Element, () => Composer>();

/** Invisible span in every composer, so a tap in the picker can reach its composer. */
export function PickerFavoritesBridge() {
  const composer = useComposer();
  const latest = useRef(composer);
  latest.current = composer;
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    composers.set(node, () => latest.current);
    return () => void composers.delete(node);
  }, []);
  return <span ref={ref} data-ms-fav-bridge="" hidden aria-hidden="true" />;
}

/** The composer whose picker is open: the bridge nearest to the open trigger. */
function openComposer(): Composer | null {
  const triggers = Array.from(document.querySelectorAll<HTMLElement>(TRIGGER));
  const trigger =
    triggers.find((b) => b.getAttribute("aria-expanded") === "true") ??
    triggers.find((b) => b.offsetParent !== null);
  for (let node = trigger?.parentElement; node; node = node.parentElement) {
    const bridges = node.querySelectorAll(`[${BRIDGE}]`);
    if (bridges.length > 1) return null; // Past the composer: no telling which one.
    const composer = bridges[0] && composers.get(bridges[0]);
    if (composer) return composer();
  }
  return null;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until<T>(read: () => T | null | undefined, ms = 1500): Promise<T | null> {
  const end = Date.now() + ms;
  for (;;) {
    const value = read();
    if (value) return value;
    if (Date.now() > end) return null;
    await wait(40);
  }
}

function pickerOf(search: HTMLInputElement): HTMLElement | null {
  return search.closest<HTMLElement>("[data-persistent-drawer-content]");
}

function tabFor(picker: HTMLElement, providerName: string): HTMLButtonElement | null {
  return (
    Array.from(
      picker.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Providers"] button[title]'),
    ).find((b) => b.title === providerName) ?? null
  );
}

function rowFor(picker: HTMLElement, modelName: string): HTMLElement | null {
  return (
    Array.from(picker.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]')).find(
      // opencode rows carry their route: "OpenCode Go/DeepSeek V4.1 · opencode-go".
      (row) => row.title === modelName || row.title.startsWith(`${modelName} · `),
    ) ?? null
  );
}

function setSearch(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** The composer's current choice as the picker trigger shows it, e.g. "Sonnet 5.5Medium". */
function triggerText(): string {
  const trigger = Array.from(document.querySelectorAll<HTMLElement>(TRIGGER)).find(
    (b) => b.offsetParent !== null,
  );
  return trigger?.textContent?.replace(/\s+/g, "").toLowerCase() ?? "";
}

async function apply(picker: HTMLElement, favorite: PickerFavorite): Promise<boolean> {
  const { providerId, model, reasoningLevel } = favorite;
  try {
    const set = await openComposer()?.setSelection({
      providerId,
      model,
      ...(reasoningLevel ? { reasoningLevel: reasoningLevel as Selection["reasoningLevel"] } : {}),
    });
    if (set?.providerId === providerId && set.model === model) return true;
  } catch {
    // The composer rejected the value; use bb's own controls.
  }
  return applyByClicks(picker, favorite);
}

async function applyByClicks(picker: HTMLElement, favorite: PickerFavorite): Promise<boolean> {
  const tab = tabFor(picker, favorite.providerName);
  if (!tab) return false;
  if (tab.getAttribute("aria-pressed") !== "true") {
    tab.click();
    if (!(await until(() => tab.getAttribute("aria-pressed") === "true"))) return false;
  }
  let row = await until(() => rowFor(picker, favorite.modelName), 400);
  const search = picker.querySelector<HTMLInputElement>(SEARCH);
  let searched = false;
  if (!row && search) {
    // Long lists (opencode has hundreds) may not render every row.
    setSearch(search, favorite.modelName);
    searched = true;
    row = await until(() => rowFor(picker, favorite.modelName));
  }
  if (!row) {
    if (searched && search) setSearch(search, "");
    return false;
  }
  row.click();
  if (searched && search) setSearch(search, "");
  return true;
}

function close() {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
}

function draw(
  search: HTMLInputElement,
  favorites: PickerFavorite[],
): HTMLElement | null {
  const picker = pickerOf(search);
  // bb's layout: [providers] [search box] [list column]; the block goes before the list column.
  const searchBox = search.closest<HTMLElement>(".border-b");
  const list = searchBox?.nextElementSibling as HTMLElement | null;
  if (!picker || !searchBox || !list) return null;
  picker.querySelector(`[${BLOCK}]`)?.remove();
  if (!favorites.length) return null;

  const block = document.createElement("div");
  block.setAttribute(BLOCK, "");
  block.setAttribute("role", "group");
  block.setAttribute("aria-label", "Favorite models");
  const head = document.createElement("div");
  head.setAttribute("data-ms-favs-head", "");
  head.innerHTML = STAR;
  head.append("Favorites");
  block.append(head);

  const current = triggerText();
  for (const favorite of favorites) {
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("data-ms-fav", "");
    button.dataset.name = `${favorite.modelName} ${favorite.providerName}`.toLowerCase();
    if (current === (favorite.modelName + favorite.reasoningLabel).replace(/\s+/g, "").toLowerCase()) {
      button.setAttribute("data-current", "");
    }
    const icon = document.createElement("span");
    icon.setAttribute("data-ms-fav-icon", "");
    const logo = tabFor(picker, favorite.providerName)?.querySelector("[data-provider-logo]");
    if (logo) icon.append(logo.cloneNode(true));
    const name = document.createElement("span");
    name.setAttribute("data-ms-fav-name", "");
    name.textContent = favorite.modelName;
    const level = document.createElement("span");
    level.setAttribute("data-ms-fav-level", "");
    level.textContent = favorite.reasoningLabel.charAt(0).toUpperCase() + favorite.reasoningLabel.slice(1);
    button.append(icon, name, level);
    button.addEventListener("click", async () => {
      block.setAttribute("data-busy", "");
      const ok = await apply(picker, favorite).catch(() => false);
      block.removeAttribute("data-busy");
      if (ok) close();
    });
    block.append(button);
  }
  const empty = document.createElement("div");
  empty.setAttribute("data-ms-favs-empty", "");
  empty.textContent = "No favorites match";
  block.append(empty);
  list.before(block);
  filter(block, search.value);
  return block;
}

function filter(block: HTMLElement, query: string) {
  const q = query.trim().toLowerCase();
  let shown = 0;
  for (const button of Array.from(block.querySelectorAll<HTMLElement>("button[data-ms-fav]"))) {
    const match = !q || (button.dataset.name ?? "").includes(q);
    button.hidden = !match;
    if (match) shown++;
  }
  const empty = block.querySelector<HTMLElement>("[data-ms-favs-empty]");
  if (empty) empty.hidden = shown > 0;
}

/** The star tab before bb's provider tabs; it toggles the favorites view. */
function ensureTab(picker: HTMLElement): void {
  const group = picker.querySelector<HTMLElement>(PROVIDERS);
  if (!group || group.querySelector(`[${TAB}]`)) return;
  const template = group.querySelector<HTMLButtonElement>('button[aria-pressed="false"]') ??
    group.querySelector<HTMLButtonElement>("button");
  const tab = document.createElement("button");
  tab.type = "button";
  tab.setAttribute(TAB, "");
  tab.title = "Favorites";
  tab.setAttribute("aria-label", "Favorites");
  tab.className = (template?.className ?? "flex items-center justify-center border-b-2")
    .replace(/\bborder-foreground\b/g, "border-transparent")
    .replace(/\btext-foreground\b/g, "text-muted-foreground");
  const box = template?.firstElementChild?.cloneNode(false) as HTMLElement | undefined;
  const icon = box ?? document.createElement("span");
  icon.removeAttribute("style");
  icon.innerHTML = STAR;
  tab.append(icon);
  tab.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    setMode(picker, !picker.hasAttribute(MODE));
  });
  group.prepend(tab);
}

function setMode(picker: HTMLElement, on: boolean): void {
  if (on) picker.setAttribute(MODE, "");
  else picker.removeAttribute(MODE);
  picker.querySelector(`[${TAB}]`)?.setAttribute("aria-pressed", String(on));
}

export function PickerFavorites() {
  const { values } = useSettings();
  const rpc = useRpc<typeof rpcContract>();
  const enabled = values?.pickerFavorites === true;

  useEffect(() => {
    if (!enabled) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `@media ${MOBILE} {${FAV_CSS}}`;
    document.head.append(style);

    let open: HTMLInputElement | null = null;
    let favorites: PickerFavorite[] | null = null;
    let loading = false;
    const onInput = (event: Event) => {
      const input = event.target as HTMLInputElement;
      const block = pickerOf(input)?.querySelector<HTMLElement>(`[${BLOCK}]`);
      if (block) filter(block, input.value);
    };

    const sync = () => {
      if (!window.matchMedia(MOBILE).matches) return;
      // bb keeps the drawer mounted when closed (data-state="closed", inert).
      const search = Array.from(document.querySelectorAll<HTMLInputElement>(SEARCH)).find(
        (input) => pickerOf(input)?.getAttribute("data-state") === "open",
      );
      if (!search) {
        document.querySelectorAll(`[${BLOCK}], [${TAB}]`).forEach((node) => node.remove());
        document.querySelectorAll(`[${MODE}]`).forEach((node) => node.removeAttribute(MODE));
        if (open) open.removeEventListener("input", onInput);
        open = null;
        favorites = null; // Fetch again next time, so new stars show up.
        return;
      }
      if (search !== open) {
        open?.removeEventListener("input", onInput);
        open = search;
        search.addEventListener("input", onInput);
      }
      if (favorites === null) {
        if (loading) return;
        loading = true;
        rpc
          .call("favorites", null)
          .then((result) => {
            favorites = result.favorites;
          })
          .catch(() => {
            favorites = [];
          })
          .finally(() => {
            loading = false;
            sync();
          });
        return;
      }
      const picker = pickerOf(search);
      if (!picker) return;
      if (!favorites.length) {
        picker.querySelector(`[${TAB}]`)?.remove();
        setMode(picker, false);
        return;
      }
      ensureTab(picker);
      if (!picker.querySelector(`[${BLOCK}]`)) draw(search, favorites);
    };

    // A provider tab brings that provider's own list back.
    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const tab = target?.closest(`${PROVIDERS} button`);
      if (!tab || tab.hasAttribute(TAB)) return;
      const picker = tab.closest<HTMLElement>("[data-persistent-drawer-content]");
      if (picker) setMode(picker, false);
    };
    document.addEventListener("click", onClick, true);

    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });
    sync();
    return () => {
      observer.disconnect();
      document.removeEventListener("click", onClick, true);
      open?.removeEventListener("input", onInput);
      document.querySelectorAll(`[${BLOCK}], [${TAB}]`).forEach((node) => node.remove());
      document.querySelectorAll(`[${MODE}]`).forEach((node) => node.removeAttribute(MODE));
      style.remove();
    };
  }, [enabled, rpc]);

  return null;
}
