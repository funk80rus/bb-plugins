// Model Favorites 0.1.0 adds a star to every row of bb's model picker and reads
// a model's name from the first `title` inside its row. Since bb 0.52 the title
// is on the row itself, so the plugin reads its own star's tooltip instead, no
// longer knows the row, and takes the stars away. The next frame it adds them
// again: the rows change height about 30 times a second.
// While the `steadyModelList` setting is on, this removes the tooltip from
// those stars; their `aria-label` stays. Drop it once the plugin is fixed.
import { useEffect } from "react";
import { useSettings } from "@get-bb/plugin-sdk/app";

const STAR = '[role="option"] [data-mf-star][title]';

function strip(root: ParentNode) {
  root.querySelectorAll(STAR).forEach((star) => star.removeAttribute("title"));
}

export function SteadyModelList() {
  const { values } = useSettings();
  const enabled = values?.steadyModelList === true;

  useEffect(() => {
    if (!enabled) return;
    // Runs before the plugin's next frame. Its later passes set the tooltip
    // again but add no nodes, so neither side wakes the other.
    const observer = new MutationObserver((records) => {
      for (const { type, target, addedNodes } of records) {
        if (!(target instanceof Element)) continue;
        if (type === "attributes") {
          if (target.matches(STAR)) target.removeAttribute("title");
        } else if (addedNodes.length > 0) {
          strip(target);
        }
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["title"],
    });
    strip(document);
    return () => observer.disconnect();
  }, [enabled]);

  return null;
}
