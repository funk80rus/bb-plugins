// Mobile Composer's only server part is its setting, read by the frontend.
import type { BbPluginApi } from "@get-bb/plugin-sdk";

export default async function plugin(bb: BbPluginApi) {
  bb.settings.define({
    gearMenu: {
      type: "boolean",
      label: "Gear menu on phones",
      description:
        "On screens narrower than 48rem, hide the picker row under the composer and open it from a gear button as an iOS-style bottom sheet with drag-to-dismiss.",
      default: false,
    },
  });
}
