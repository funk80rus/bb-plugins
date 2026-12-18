// A "Reset limits" row under the Codex account in bb's Provider usage card,
// shown only while Codex has a reset credit to spend. Plugins cannot add rows
// to that card, so the row is plain DOM appended to the account's <section>
// (aria-label "Codex <account>" on the All tab, "<account>" on the Codex tab).
// Plain DOM, not a portal, for the same reason as the MCP section: a portal's
// events go through this plugin's React tree and bb's card would close.
import { useEffect, useState } from "react";
import { useRpc, useSettings } from "@get-bb/plugin-sdk/app";
import type { CodexResets } from "../lib/codex-resets";
import type { rpcContract } from "../server";

const HEADER = "[data-provider-usage-header]";
const ROW = "data-my-bb-codex-reset";
const CODEX = "Codex";
const CONFIRM_MS = 4000;

type Rpc = ReturnType<typeof useRpc<typeof rpcContract>>;

/** Codex account sections in every open Provider usage view. */
function codexSections(email: string | null): HTMLElement[] {
  const found: HTMLElement[] = [];
  for (const header of Array.from(document.querySelectorAll<HTMLElement>(HEADER))) {
    const panel = header.parentElement?.querySelector('[role="tabpanel"]');
    if (!panel) continue;
    const tab = header.querySelector('[role="tab"][aria-selected="true"]');
    const tabName = tab?.getAttribute("aria-label") ?? null;
    // One provider has no tabs at all; then the panel names it.
    const onlyCodex =
      tabName === CODEX ||
      (tab === null && (panel.getAttribute("aria-label") ?? "").startsWith(`${CODEX} `));
    const sections = Array.from(panel.querySelectorAll<HTMLElement>("section[aria-label]")).filter(
      (section) => onlyCodex || (section.getAttribute("aria-label") ?? "").startsWith(`${CODEX} `),
    );
    if (!onlyCodex && tabName !== "All accounts" && tab !== null) continue;
    const mine = email ? sections.filter((s) => s.textContent?.includes(email)) : [];
    const pick = mine[0] ?? sections[0];
    if (pick) found.push(pick);
  }
  return found;
}

const until = (ms: number) =>
  new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });

function summary(resets: CodexResets): string {
  const count = `${resets.available} ${resets.available === 1 ? "reset" : "resets"} available`;
  const first = resets.credits
    .map((credit) => credit.expiresAt)
    .filter((at): at is number => at !== null)
    .sort((a, b) => a - b)[0];
  return first === undefined ? count : `${count} · until ${until(first)}`;
}

const OUTCOME: Record<string, string> = {
  reset: "Limits reset",
  nothingToReset: "Nothing to reset yet",
  noCredit: "No resets left",
  alreadyRedeemed: "Already used",
};

function drawRow(
  resets: CodexResets,
  section: HTMLElement,
  use: () => Promise<string>,
): HTMLElement {
  const row = document.createElement("div");
  row.setAttribute(ROW, "");
  row.className = "col-span-full flex h-6 min-w-0 items-center gap-2 text-2xs";
  const text = document.createElement("span");
  text.className = "min-w-0 flex-1 truncate text-subtle-foreground";
  text.textContent = summary(resets);
  const credit = resets.credits[0];
  if (credit?.description) text.title = credit.description;
  const button = document.createElement("button");
  button.type = "button";
  button.className =
    "shrink-0 rounded-md border border-sidebar-border px-2 py-0.5 text-2xs text-sidebar-foreground hover:bg-sidebar-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring disabled:opacity-50";
  const idle = "Reset limits";
  button.textContent = idle;
  button.title = "Spends one Codex reset: your 5-hour and weekly limits go back to full.";
  let armed: ReturnType<typeof setTimeout> | null = null;
  button.addEventListener("click", () => {
    if (armed === null) {
      // First click only asks: a reset cannot be undone.
      button.textContent = "Confirm reset";
      button.classList.add("text-warning");
      armed = setTimeout(() => {
        armed = null;
        button.textContent = idle;
        button.classList.remove("text-warning");
      }, CONFIRM_MS);
      return;
    }
    clearTimeout(armed);
    armed = null;
    button.classList.remove("text-warning");
    button.disabled = true;
    button.textContent = "Resetting…";
    use().then(
      (outcome) => {
        text.textContent = OUTCOME[outcome] ?? outcome;
        button.remove();
        // Let bb's card show the refilled windows.
        section
          .closest('[role="tabpanel"]')
          ?.parentElement?.querySelector<HTMLButtonElement>(
            'button[aria-label="Reload provider usage"]',
          )
          ?.click();
      },
      (error: unknown) => {
        button.disabled = false;
        button.textContent = idle;
        text.textContent = error instanceof Error ? error.message : "Reset failed";
      },
    );
  });
  row.append(text, button);
  return row;
}

async function useReset(rpc: Rpc, creditId: string | null): Promise<string> {
  const { outcome } = await rpc.call("use_codex_reset", { creditId });
  return outcome;
}

/** Lives in the app overlay; does nothing while its switch is off. */
export function CodexResetInUsageCard() {
  const { values } = useSettings();
  const on = values?.codexResetButton === true;
  const rpc = useRpc<typeof rpcContract>();
  const [resets, setResets] = useState<CodexResets | null>(null);
  // Bumped after a reset so the count is read again.
  const [epoch, setEpoch] = useState(0);
  const [seen, setSeen] = useState(false);

  // Ask Codex only once a Codex section is on screen, not at app start.
  useEffect(() => {
    if (!on || seen) return;
    const look = () => {
      if (codexSections(null).length > 0) setSeen(true);
    };
    look();
    const observer = new MutationObserver(look);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [on, seen]);

  useEffect(() => {
    if (!on || !seen) return;
    let live = true;
    rpc.call("codex_resets", { refresh: epoch > 0 }).then(
      (value) => live && setResets(value),
      () => live && setResets(null),
    );
    return () => {
      live = false;
    };
  }, [on, seen, epoch]);

  useEffect(() => {
    if (!on || resets === null || resets.available === 0) return;
    const rows: HTMLElement[] = [];
    const sync = () => {
      for (const section of codexSections(resets.email)) {
        if (section.querySelector(`[${ROW}]`)) continue;
        const row = drawRow(resets, section, async () => {
          const outcome = await useReset(rpc, resets.credits[0]?.id ?? null);
          // Read the count again a moment later; the row keeps the outcome.
          setTimeout(() => setEpoch((n) => n + 1), 5000);
          return outcome;
        });
        section.append(row);
        rows.push(row);
      }
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      for (const row of rows) row.remove();
    };
  }, [on, resets]);

  return null;
}
