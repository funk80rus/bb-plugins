import { useEffect, useRef } from "react";
import {
  definePluginApp,
  useBbContext,
  useRealtime,
  useRpc,
  useSettings,
} from "@get-bb/plugin-sdk/app";
import type { rpcContract } from "./server";
import type { ApprovalKind, ExplanationRecord } from "./lib/types";

const BOX_ATTR = "data-bb-approval-explainer";
const BOX_KEY_ATTR = "data-bb-approval-explainer-key";
const STYLE_ID = "bb-approval-explainer-style";

const EXPLAINER_CSS = `
[${BOX_ATTR}] {
  margin-top: 8px;
  border-radius: 8px;
  border: 1px solid var(--border, rgba(255, 255, 255, 0.1));
  background: color-mix(in srgb, var(--card, #18181b) 88%, transparent);
  padding: 8px 10px;
  font-size: 12px;
  line-height: 1.45;
  color: var(--foreground, inherit);
}
[${BOX_ATTR}][data-compact="true"] {
  margin-top: 6px;
  padding: 6px 8px;
}
[${BOX_ATTR}][data-risk="high"] {
  border-color: color-mix(in srgb, #ef4444 38%, var(--border, transparent));
  background: color-mix(in srgb, #ef4444 7%, var(--card, #18181b));
}
[${BOX_ATTR}][data-risk="medium"] {
  border-color: color-mix(in srgb, #f59e0b 32%, var(--border, transparent));
  background: color-mix(in srgb, #f59e0b 5%, var(--card, #18181b));
}
[${BOX_ATTR}] .bb-ae-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 5px;
}
[${BOX_ATTR}] .bb-ae-head-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
[${BOX_ATTR}] .bb-ae-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border-radius: 999px;
  padding: 1px 7px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  line-height: 1.5;
  white-space: nowrap;
}
[${BOX_ATTR}] .bb-ae-badge[data-risk="low"] {
  background: color-mix(in srgb, #10b981 15%, transparent);
  color: light-dark(#047857, #34d399);
}
[${BOX_ATTR}] .bb-ae-badge[data-risk="medium"] {
  background: color-mix(in srgb, #f59e0b 17%, transparent);
  color: light-dark(#b45309, #fbbf24);
}
[${BOX_ATTR}] .bb-ae-badge[data-risk="high"] {
  background: color-mix(in srgb, #ef4444 16%, transparent);
  color: light-dark(#b91c1c, #f87171);
}
[${BOX_ATTR}] .bb-ae-tag {
  display: inline-flex;
  align-items: center;
  border-radius: 5px;
  padding: 1px 6px;
  font-size: 10.5px;
  color: var(--muted-foreground, #71717a);
  background: color-mix(in srgb, var(--foreground, #000) 6%, transparent);
  white-space: nowrap;
}
[${BOX_ATTR}] .bb-ae-meta {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
  font-size: 10.5px;
  color: var(--muted-foreground, #71717a);
}
[${BOX_ATTR}] .bb-ae-pulse {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: currentColor;
  animation: bb-ae-pulse-anim 1.2s ease-in-out infinite;
}
@keyframes bb-ae-pulse-anim {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 1; }
}
[${BOX_ATTR}] .bb-ae-refresh {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border: 0;
  border-radius: 5px;
  padding: 0;
  background: transparent;
  color: var(--muted-foreground, #71717a);
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
[${BOX_ATTR}] .bb-ae-refresh:hover {
  background: color-mix(in srgb, var(--foreground, #000) 8%, transparent);
  color: var(--foreground, inherit);
}
[${BOX_ATTR}] .bb-ae-rows {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
[${BOX_ATTR}] .bb-ae-row {
  margin: 0;
  word-break: break-word;
  overflow-wrap: anywhere;
}
[${BOX_ATTR}] .bb-ae-label {
  font-weight: 600;
  color: var(--muted-foreground, #71717a);
  margin-right: 4px;
}
[${BOX_ATTR}] .bb-ae-risk-note {
  margin: 2px 0 0;
  font-size: 11.5px;
  color: light-dark(#b45309, #fbbf24);
  word-break: break-word;
}
[${BOX_ATTR}][data-risk="high"] .bb-ae-risk-note {
  color: light-dark(#b91c1c, #f87171);
}
`;

function normalizeDomText(text: string | null | undefined): string {
  if (!text) return "";
  return text
    .replace(/^\$\s+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}

function extractThreadIdFromPath(pathname: string): string | null {
  const m1 = pathname.match(/\/threads\/(thr_[a-zA-Z0-9_-]+)/);
  if (m1?.[1]) return m1[1];
  const m2 = pathname.match(/\/chats\/t\/(thr_[a-zA-Z0-9_-]+)/);
  if (m2?.[1]) return m2[1];
  return null;
}

function collectVisibleThreadIds(
  contextThreadId: string | null,
  bannerEl?: Element,
): string[] {
  const ids = new Set<string>();
  if (contextThreadId) ids.add(contextThreadId);

  const fromPath = extractThreadIdFromPath(window.location.pathname);
  if (fromPath) ids.add(fromPath);

  if (bannerEl) {
    // Check sibling/ancestor child-thread link for inline approval banners
    const parent = bannerEl.parentElement?.parentElement;
    const link = parent?.querySelector<HTMLAnchorElement>('a[href*="/threads/thr_"]');
    const hrefId = link ? extractThreadIdFromPath(link.getAttribute("href") ?? "") : null;
    if (hrefId) ids.add(hrefId);
  }

  return [...ids];
}

interface ParsedBannerDom {
  kind: ApprovalKind;
  command: string | null;
  title: string | null;
  detail: string | null;
  matchKey: string;
  anchor: HTMLElement | null;
  isCompact: boolean;
}

function parseBannerDom(banner: HTMLElement): ParsedBannerDom | null {
  const isCompact = banner.getAttribute("data-presentation") === "inline";
  const titleEl = banner.querySelector<HTMLElement>("h3");
  const title = titleEl?.textContent?.trim() || null;

  const cmdPreview = banner.querySelector<HTMLElement>('[data-testid="command-preview"]');
  if (cmdPreview) {
    const pre = cmdPreview.querySelector("pre");
    const rawPre = pre?.textContent ?? "";
    const command = rawPre.replace(/^\$\s*/, "").trim() || null;
    const detailLis = [...cmdPreview.querySelectorAll("ul li")]
      .map((li) => li.textContent?.trim())
      .filter(Boolean)
      .join("\n");
    return {
      kind: "command",
      command,
      title,
      detail: detailLis || null,
      matchKey: `command:${normalizeDomText(command)}`,
      anchor: cmdPreview,
      isCompact,
    };
  }

  const toolAsk = banner.querySelector<HTMLElement>('[data-testid="tool-use-ask"]');
  if (toolAsk) {
    const toolLine = [...toolAsk.querySelectorAll("p")]
      .map((p) => p.textContent?.trim() ?? "")
      .find((t) => t.startsWith("Tool: "));
    const toolName = toolLine ? toolLine.slice(6).trim() : toolAsk.querySelector("span")?.textContent?.trim() || title;
    const detail = toolAsk.textContent?.trim() || null;
    return {
      kind: "tool_use",
      command: null,
      title: toolName,
      detail,
      matchKey: `tool_use:${normalizeDomText(toolName)}`,
      anchor: toolAsk,
      isCompact,
    };
  }

  const bodyList = banner.querySelector<HTMLElement>("ul");
  const isPermission =
    title?.toLowerCase().includes("permission") === true;
  const kind: ApprovalKind = isPermission ? "permission_grant" : "file_change";
  const detail = bodyList?.textContent?.trim() || null;
  const anchor = bodyList ?? titleEl;
  if (!anchor) return null;

  return {
    kind,
    command: null,
    title,
    detail,
    matchKey: `${kind}:${normalizeDomText(title ?? detail)}`,
    anchor,
    isCompact,
  };
}

function findMatchingRecord(
  parsed: ParsedBannerDom,
  records: Map<string, ExplanationRecord>,
  threadIds: string[],
): ExplanationRecord | null {
  const all = [...records.values()];
  const preferThread = (rec: ExplanationRecord) =>
    threadIds.length === 0 || (rec.threadId !== null && threadIds.includes(rec.threadId));

  // Exact matchKey match (preferring current thread)
  const exactInThread = all.find(
    (r) => preferThread(r) && r.matchKey === parsed.matchKey,
  );
  if (exactInThread) return exactInThread;

  const exactAny = all.find((r) => r.matchKey === parsed.matchKey);
  if (exactAny) return exactAny;

  // Prefix match for truncated multi-line commands (BB shows first 4 lines by default)
  if (parsed.kind === "command" && parsed.command) {
    const domNorm = normalizeDomText(parsed.command);
    if (domNorm.length >= 6) {
      const partial = all.find(
        (r) =>
          preferThread(r) &&
          r.kind === "command" &&
          r.matchKey.startsWith(`command:${domNorm.slice(0, 60)}`),
      );
      if (partial) return partial;
    }
  }

  return null;
}

function riskLabel(risk: ExplanationRecord["risk"]): string {
  if (risk === "high") return "Высокий риск";
  if (risk === "medium") return "Внимание";
  return "Безопасно";
}

function createRefreshIcon(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.style.width = "12px";
  svg.style.height = "12px";

  const p1 = document.createElementNS(ns, "path");
  p1.setAttribute("d", "M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8");
  const p2 = document.createElementNS(ns, "path");
  p2.setAttribute("d", "M3 3v5h5");
  const p3 = document.createElementNS(ns, "path");
  p3.setAttribute("d", "M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16");
  const p4 = document.createElementNS(ns, "path");
  p4.setAttribute("d", "M16 16h5v5");

  svg.append(p1, p2, p3, p4);
  return svg;
}

function renderExplainerBox(
  box: HTMLDivElement,
  record: ExplanationRecord,
  isCompact: boolean,
  onRefresh: (id: string) => void,
) {
  box.setAttribute("data-risk", record.risk);
  box.setAttribute("data-compact", isCompact ? "true" : "false");
  box.setAttribute(
    BOX_KEY_ATTR,
    `${record.id}:${record.updatedAt}:${record.loadingAi ? "1" : "0"}`,
  );

  box.replaceChildren();

  const head = document.createElement("div");
  head.className = "bb-ae-head";

  const headLeft = document.createElement("div");
  headLeft.className = "bb-ae-head-left";

  const badge = document.createElement("span");
  badge.className = "bb-ae-badge";
  badge.setAttribute("data-risk", record.risk);
  badge.textContent = riskLabel(record.risk);
  headLeft.appendChild(badge);

  for (const tag of record.tags.slice(0, 3)) {
    const tagEl = document.createElement("span");
    tagEl.className = "bb-ae-tag";
    tagEl.textContent = tag;
    headLeft.appendChild(tagEl);
  }

  const meta = document.createElement("div");
  meta.className = "bb-ae-meta";

  if (record.loadingAi) {
    const dot = document.createElement("span");
    dot.className = "bb-ae-pulse";
    const status = document.createElement("span");
    status.textContent = "Уточняю контекст…";
    meta.append(dot, status);
  } else {
    const src = document.createElement("span");
    src.textContent = record.source === "ai" ? "ИИ-пояснение" : "Авторазбор";
    meta.appendChild(src);

    const refreshBtn = document.createElement("button");
    refreshBtn.type = "button";
    refreshBtn.className = "bb-ae-refresh";
    refreshBtn.title = "Обновить пояснение";
    refreshBtn.setAttribute("aria-label", "Обновить пояснение");
    refreshBtn.appendChild(createRefreshIcon());
    refreshBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      onRefresh(record.id);
    });
    meta.appendChild(refreshBtn);
  }

  head.append(headLeft, meta);

  const rows = document.createElement("div");
  rows.className = "bb-ae-rows";

  const summaryRow = document.createElement("p");
  summaryRow.className = "bb-ae-row";
  const summaryLabel = document.createElement("span");
  summaryLabel.className = "bb-ae-label";
  summaryLabel.textContent = "Что делает:";
  summaryRow.append(summaryLabel, document.createTextNode(record.summary));
  rows.appendChild(summaryRow);

  if (record.purpose) {
    const purposeRow = document.createElement("p");
    purposeRow.className = "bb-ae-row";
    const purposeLabel = document.createElement("span");
    purposeLabel.className = "bb-ae-label";
    purposeLabel.textContent = "Зачем:";
    purposeRow.append(purposeLabel, document.createTextNode(record.purpose));
    rows.appendChild(purposeRow);
  }

  if (record.riskNote) {
    const noteRow = document.createElement("p");
    noteRow.className = "bb-ae-risk-note";
    noteRow.textContent = `⚠ ${record.riskNote}`;
    rows.appendChild(noteRow);
  }

  box.append(head, rows);
}

function ApprovalExplainerOverlay() {
  const rpc = useRpc<typeof rpcContract>();
  const context = useBbContext();
  const { values, isLoading } = useSettings();
  const enabled = !isLoading && values?.enabled === true;

  const rpcRef = useRef(rpc);
  rpcRef.current = rpc;
  const threadIdRef = useRef<string | null>(context.threadId ?? null);
  threadIdRef.current = context.threadId ?? null;

  const recordsRef = useRef<Map<string, ExplanationRecord>>(new Map());
  const requestedInlineRef = useRef<Set<string>>(new Set());
  const enhanceRef = useRef<() => void>(() => {});
  const fetchThreadsRef = useRef<(ids: string[]) => void>(() => {});
  const fetchByIdRef = useRef<(id: string) => void>(() => {});

  useRealtime("updated", (payload) => {
    if (!enabled) return;
    const rec = payload as { id?: unknown; threadId?: unknown } | null;
    if (rec && typeof rec.id === "string" && rec.id.length > 0) {
      fetchByIdRef.current(rec.id);
    }
    const ids = collectVisibleThreadIds(threadIdRef.current);
    if (ids.length > 0) {
      fetchThreadsRef.current(ids);
    }
    enhanceRef.current();
  });

  useEffect(() => {
    if (!enabled) {
      document.querySelectorAll(`[${BOX_ATTR}]`).forEach((el) => el.remove());
      document.getElementById(STYLE_ID)?.remove();
      return;
    }

    let disposed = false;

    let styleEl = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement("style");
      styleEl.id = STYLE_ID;
      styleEl.textContent = EXPLAINER_CSS;
      document.head.appendChild(styleEl);
    }

    let lastFetchedSig = "";
    let lastFetchedAt = 0;

    const upsertRecords = (items: ExplanationRecord[]) => {
      for (const item of items) {
        recordsRef.current.set(item.id, item);
      }
      if (!disposed) enhance();
    };

    const fetchForThreads = (threadIds: string[], force = false) => {
      if (threadIds.length === 0) return;
      const sig = [...threadIds].sort().join(",");
      const now = Date.now();
      if (!force && sig === lastFetchedSig && now - lastFetchedAt < 900) return;
      lastFetchedSig = sig;
      lastFetchedAt = now;

      void rpcRef.current
        .call("getForThreads", { threadIds })
        .then((res) => {
          if (disposed) return;
          upsertRecords(res.items);
        })
        .catch(() => undefined);
    };

    fetchThreadsRef.current = (ids: string[]) => fetchForThreads(ids, true);

    fetchByIdRef.current = (id: string) => {
      void rpcRef.current
        .call("getById", { id })
        .then((res) => {
          if (disposed || !res.item) return;
          upsertRecords([res.item]);
        })
        .catch(() => undefined);
    };

    const requestRefresh = (id: string) => {
      void rpcRef.current
        .call("refresh", { id })
        .then((res) => {
          if (disposed || !res.item) return;
          upsertRecords([res.item]);
        })
        .catch(() => undefined);
    };

    const requestInlineExplain = (
      parsed: ParsedBannerDom,
      threadId: string | null,
    ) => {
      const reqKey = `${threadId ?? ""}|${parsed.matchKey}`;
      if (requestedInlineRef.current.has(reqKey)) return;
      requestedInlineRef.current.add(reqKey);

      void rpcRef.current
        .call("explainInline", {
          threadId,
          kind: parsed.kind,
          command: parsed.command,
          title: parsed.title,
          detail: parsed.detail,
        })
        .then((res) => {
          if (disposed) return;
          upsertRecords([res.item]);
        })
        .catch(() => {
          requestedInlineRef.current.delete(reqKey);
        });
    };

    const enhance = () => {
      if (disposed) return;
      const banners = document.querySelectorAll<HTMLElement>(
        '[data-testid="approval-banner"]',
      );
      if (banners.length === 0) return;

      const allThreadIds = new Set<string>();
      for (const banner of banners) {
        for (const id of collectVisibleThreadIds(threadIdRef.current, banner)) {
          allThreadIds.add(id);
        }
      }
      if (allThreadIds.size > 0) {
        fetchForThreads([...allThreadIds]);
      }

      for (const banner of banners) {
        const parsed = parseBannerDom(banner);
        if (!parsed || !parsed.anchor) continue;

        const bannerThreadIds = collectVisibleThreadIds(
          threadIdRef.current,
          banner,
        );
        const record = findMatchingRecord(
          parsed,
          recordsRef.current,
          bannerThreadIds,
        );

        if (!record) {
          requestInlineExplain(parsed, bannerThreadIds[0] ?? null);
          continue;
        }

        let box = banner.querySelector<HTMLDivElement>(`[${BOX_ATTR}]`);
        const nextKey = `${record.id}:${record.updatedAt}:${record.loadingAi ? "1" : "0"}`;
        if (box && box.getAttribute(BOX_KEY_ATTR) === nextKey) {
          continue;
        }

        if (!box) {
          box = document.createElement("div");
          box.setAttribute(BOX_ATTR, "");
          parsed.anchor.insertAdjacentElement("afterend", box);
        }

        renderExplainerBox(box, record, parsed.isCompact, requestRefresh);
      }
    };

    enhanceRef.current = enhance;
    enhance();

    let rafId: number | null = null;
    const observer = new MutationObserver((mutations) => {
      // Ignore mutations that happen strictly inside our own explainer box
      const relevant = mutations.some((m) => {
        const target = m.target instanceof Element ? m.target : m.target.parentElement;
        return !target?.closest(`[${BOX_ATTR}]`);
      });
      if (!relevant) return;

      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        enhance();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // Poll lightly only while an approval banner is actively loading AI context
    const pollTimer = window.setInterval(() => {
      if (disposed) return;
      const loadingItems = [...recordsRef.current.values()].filter(
        (r) => r.loadingAi,
      );
      if (loadingItems.length === 0) return;
      const banners = document.querySelectorAll('[data-testid="approval-banner"]');
      if (banners.length === 0) return;
      for (const item of loadingItems) {
        fetchByIdRef.current(item.id);
      }
      const ids = collectVisibleThreadIds(threadIdRef.current);
      if (ids.length > 0) {
        fetchForThreads(ids, true);
      }
    }, 1800);

    return () => {
      disposed = true;
      observer.disconnect();
      window.clearInterval(pollTimer);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      document.querySelectorAll(`[${BOX_ATTR}]`).forEach((el) => el.remove());
      styleEl?.remove();
    };
  }, [enabled]);

  // Trigger a scan when the active thread changes
  useEffect(() => {
    if (!enabled) return;
    const ids = collectVisibleThreadIds(context.threadId ?? null);
    if (ids.length > 0) {
      fetchThreadsRef.current(ids);
    }
    enhanceRef.current();
  }, [enabled, context.threadId]);

  return null;
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({
    id: "approval-explainer",
    component: ApprovalExplainerOverlay,
  });
});
