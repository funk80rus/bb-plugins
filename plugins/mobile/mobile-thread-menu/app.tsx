import { useEffect } from "react";
import { definePluginApp, useSettings } from "@get-bb/plugin-sdk/app";

const mobile = "(max-width: 47.99rem)";
const headerMenu = 'header [data-testid="app-page-header-content-row"] button[aria-label="Thread actions"][aria-expanded="true"]';
const openDrawer = '[data-bb-portaled-overlay][data-persistent-drawer-content][role="dialog"][data-state="open"][aria-hidden="false"]';

const completionActions = [
  { icon: "Archive", original: "Archive", label: "Mark as done" },
  { icon: "ArchiveRestore", original: "Unarchive", label: "Restore to Focus" },
];

function installMobileMenu() {
  const viewport = window.matchMedia(mobile);
  let edit: { node: Text; original: string; replacement: string } | undefined;

  function restoreLabel() {
    if (edit && edit.node.data === edit.replacement) {
      edit.node.data = edit.original;
    }
    edit = undefined;
  }

  function updateMenu() {
    const drawer = document.querySelector(headerMenu)
      ? Array.from(document.querySelectorAll(openDrawer)).find((candidate) => {
        const titleId = candidate.getAttribute("aria-labelledby");
        return titleId && document.getElementById(titleId)?.textContent?.trim() === "Thread actions";
      })
      : undefined;

    if (edit && drawer?.contains(edit.node) && edit.node.data === edit.replacement) return;
    restoreLabel();
    if (!drawer) return;

    // Relabel the host's action so its handler and confirmation stay intact.
    for (const action of completionActions) {
      const item = drawer.querySelector(
        `button[role="menuitem"]:has(> [data-icon="${action.icon}"])`,
      );
      const node = item && Array.from(item.childNodes).find(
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

function MobileThreadMenu() {
  const { values } = useSettings();
  const enabled = values?.completionInMenu === true;
  useEffect(() => {
    if (enabled) return installMobileMenu();
  }, [enabled]);
  return null;
}

export default definePluginApp((app) => {
  app.slots.experimental_appOverlay({ id: "mobile-thread-menu", component: MobileThreadMenu });
});
