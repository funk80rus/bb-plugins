// Mobile Shell's server part: four independent boolean switches, read by the frontend.
import type { BbPluginApi } from "@get-bb/plugin-sdk";

export default async function plugin(bb: BbPluginApi) {
  bb.settings.define({
    bottomTabBar: {
      type: "boolean",
      label: "Bottom navigation bar on phones",
      description:
        "On screens narrower than 48rem, show a floating iOS-style bottom tab bar for Home, Chat, My BB, and More.",
      default: true,
    },
    wideMobileSidebar: {
      type: "boolean",
      label: "Full-width mobile sidebar (hide left icon rail)",
      description:
        "On phones, collapse the left icon rail so the mobile sidebar drawer gives its full width to the sidebar content.",
      default: true,
    },
    compactPillComposer: {
      type: "boolean",
      label: "Compact pill composer on phones",
      description:
        "On phones, restyle the prompt composer as a compact rounded pill that expands as you type.",
      default: true,
    },
    floatingMobileHeader: {
      type: "boolean",
      label: "Clean floating header on phones",
      description:
        "On phones, soften the top header with a translucent blurred backdrop and circular icon buttons.",
      default: true,
    },
  });
}
