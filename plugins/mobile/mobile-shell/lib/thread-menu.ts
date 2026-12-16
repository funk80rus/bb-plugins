// Mobile thread menu completion labels — relabels Archive / Unarchive inside
// the open thread's header action drawer on phone viewports to Mark as done /
// Restore to Focus while keeping BB's native handlers and confirmations intact.
const MOBILE = "(max-width: 47.99rem)";
const HEADER_MENU =
  'header [data-testid="app-page-header-content-row"] button[aria-label="Thread actions"][aria-expanded="true"]';
const OPEN_DRAWER =
  '[data-bb-portaled-overlay][data-persistent-drawer-content][role="dialog"][data-state="open"][aria-hidden="false"]';

const COMPLETION_ACTIONS = [
  { icon: "Archive", original: "Archive", label: "Mark as done" },
  { icon: "ArchiveRestore", original: "Unarchive", label: "Restore to Focus" },
];

export function installMobileThreadMenu(): () => void {
  const viewport = window.matchMedia(MOBILE);
  let edit: { node: Text; original: string; replacement: string } | undefined;

  function restoreLabel() {
    if (edit && edit.node.data === edit.replacement) {
      edit.node.data = edit.original;
    }
    edit = undefined;
  }

  function updateMenu() {
    const drawer = document.querySelector(HEADER_MENU)
      ? Array.from(document.querySelectorAll(OPEN_DRAWER)).find((candidate) => {
          const titleId = candidate.getAttribute("aria-labelledby");
          return titleId && document.getElementById(titleId)?.textContent?.trim() === "Thread actions";
        })
      : undefined;

    if (edit && drawer?.contains(edit.node) && edit.node.data === edit.replacement) return;
    restoreLabel();
    if (!drawer) return;

    for (const action of COMPLETION_ACTIONS) {
      const item = drawer.querySelector(
        `button[role="menuitem"]:has(> [data-icon="${action.icon}"])`,
      );
      const node =
        item &&
        Array.from(item.childNodes).find(
          (child): child is Text => child instanceof Text && child.data.trim() === action.original,
        );
      if (!node) continue;

      edit = { node, original: node.data, replacement: action.label };
      node.data = action.label;
      break;
    }
  }

  const observer = new MutationObserver(updateMenu);
  function updateViewport() {
    observer.disconnect();
    if (viewport.matches) {
      observer.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ["aria-expanded", "aria-hidden", "data-state"],
      });
      updateMenu();
    } else {
      restoreLabel();
    }
  }

  updateViewport();
  viewport.addEventListener("change", updateViewport);
  return () => {
    viewport.removeEventListener("change", updateViewport);
    observer.disconnect();
    restoreLabel();
  };
}
