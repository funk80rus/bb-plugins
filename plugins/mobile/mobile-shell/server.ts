// Mobile Shell's server part: eight independent boolean switches, read by the frontend.
import type { BbPluginApi } from "@get-bb/plugin-sdk";

export default async function plugin(bb: BbPluginApi) {
  bb.settings.define({
    bottomTabBar: {
      type: "boolean",
      label: "Bottom navigation bar on phones",
      description:
        "On screens narrower than 48rem, show a fixed iOS-style bottom tab bar for Home, Chat, My BB, and Settings (hold Settings for more destinations & footer customization).",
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
    composerSheet: {
      type: "boolean",
      label: "Composer settings bottom sheet on phones",
      description:
        "On phones, move project, workspace, branch, agent, and permission pickers behind a folder button and iOS-style bottom sheet with drag-to-dismiss.",
      default: true,
    },
    floatingMobileHeader: {
      type: "boolean",
      label: "Clean floating header on phones",
      description:
        "On phones, soften the top header with a translucent blurred backdrop and circular icon buttons.",
      default: true,
    },
    mobileGestures: {
      type: "boolean",
      label: "Swipe gestures & sidebar depth on phones",
      description:
        "On phones, add subtle edge depth to the open sidebar drawer and drag-to-dismiss on the quick-navigation sheet without interfering with BB's native swipe gestures.",
      default: true,
    },
    mobileMotion: {
      type: "boolean",
      label: "Smooth transitions, popovers & tactile press on phones",
      description:
        "On phones, animate popovers and menus cleanly and add subtle touch press feedback without shaking route content.",
      default: true,
    },
    threadMenuCompletion: {
      type: "boolean",
      label: "Completion labels in thread menu on phones",
      description:
        "On phones, show Mark as done and Restore to Focus in the open thread's header menu (⋯) while preserving BB's native archive handlers.",
      default: false,
    },
  });
}
