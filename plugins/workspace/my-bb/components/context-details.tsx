// bb's context window popover (the ring by the composer) always opens with
// its breakdown folded; the "Show details" state is local and not saved.
// While the `contextDetailsOpen` setting is on, this unfolds each popover once
// when it appears, by clicking bb's own button, so "Hide details" still works.
import { useEffect } from "react";
import { useSettings } from "@get-bb/plugin-sdk/app";

const POPOVER = '[class*="@container/context-window"]';
const DONE = "data-my-bb-details-opened";

function unfold(root: ParentNode) {
  const popovers = root instanceof Element && root.matches(POPOVER)
    ? [root]
    : Array.from(root.querySelectorAll<HTMLElement>(POPOVER));
  for (const popover of popovers) {
    if (popover.hasAttribute(DONE)) continue;
    const toggle = Array.from(
      popover.querySelectorAll<HTMLButtonElement>("button[aria-controls][aria-expanded]"),
    ).find((button) => /details/i.test(button.textContent ?? ""));
    // A popover without a breakdown has no toggle; leave it unmarked until one shows.
    if (!toggle) continue;
    popover.setAttribute(DONE, "");
    if (toggle.getAttribute("aria-expanded") === "false") toggle.click();
  }
}

export function ContextDetailsOpen() {
  const { values } = useSettings();
  const enabled = values?.contextDetailsOpen === true;

  useEffect(() => {
    if (!enabled) return;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of Array.from(record.addedNodes)) {
          if (node instanceof Element) unfold(node);
        }
        if (record.target instanceof Element) {
          const popover = record.target.closest(POPOVER);
          if (popover) unfold(popover);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    unfold(document);
    return () => observer.disconnect();
  }, [enabled]);

  return null;
}
