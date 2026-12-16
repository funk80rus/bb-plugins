// Keeps bb's update card open while the pointer travels from its footer button
// to the card. bb's hover card closes 200 ms after the pointer leaves the
// button, which is too short to reach the card's buttons. The card's own
// ::after (so the pointer counts as being on the card) covers the button and
// the space between it and the card, with a margin. Its box is measured from
// where the card and the button really are, so any window size works.
import { useEffect } from "react";
import { useSettings } from "@get-bb/plugin-sdk/app";

const CARD = '[data-testid="sidebar-update-card"]';
const BUTTON = '[data-testid="sidebar-update-button"]';
const MARGIN = 32;
const VARS = ["left", "top", "width", "height"].map((v) => `--my-bb-zone-${v}`);

function measure() {
  const card = document.querySelector<HTMLElement>(CARD);
  const button = document.querySelector(BUTTON);
  if (card === null || button === null) return card !== null;
  const c = card.getBoundingClientRect();
  const b = button.getBoundingClientRect();
  // The card may be scaled while it animates in; offsets are in its units.
  const scale = card.offsetWidth > 0 ? c.width / card.offsetWidth : 1;
  const above = b.top >= c.bottom - 1;
  // Between the card and the button, whichever side the card opened on.
  const left = Math.min(c.left, b.left) - MARGIN;
  const right = Math.max(c.right, b.right) + MARGIN;
  const top = above ? c.bottom - 1 : Math.min(c.top, b.top) - MARGIN;
  const bottom = above ? b.bottom + MARGIN : Math.max(c.bottom, b.bottom) + MARGIN;
  const values = [left - c.left, top - c.top, right - left, bottom - top];
  values.forEach((value, i) =>
    card.style.setProperty(VARS[i]!, `${value / scale}px`),
  );
  return true;
}

/** Lives in the app overlay; does nothing while its switch is off. */
export function UpdateCardHover() {
  const { values } = useSettings();
  const on = values?.updateCardHoverZone === true;
  useEffect(() => {
    if (!on) return;
    let frame = 0;
    const tick = () => {
      frame = measure() ? requestAnimationFrame(tick) : 0;
    };
    const observer = new MutationObserver(() => {
      if (frame === 0 && document.querySelector(CARD) !== null)
        frame = requestAnimationFrame(tick);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    frame = requestAnimationFrame(tick);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [on]);
  if (!on) return null;
  return (
    <style>{`@media (hover: hover) {
  ${CARD} { position: relative; isolation: isolate; }
  ${CARD}::after {
    content: ""; position: absolute; z-index: -1;
    left: var(${VARS[0]}, 0); top: var(${VARS[1]}, 100%);
    width: var(${VARS[2]}, 0); height: var(${VARS[3]}, 0);
  }
}`}</style>
  );
}
