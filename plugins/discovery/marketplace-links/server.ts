import type { BbPluginApi } from "@get-bb/plugin-sdk";

export default function plugin(bb: BbPluginApi) {
  bb.settings.define({
    clickableBrowseTitles: {
      type: "boolean",
      label: "Clickable plugin titles in Browse plugins",
      description:
        "Turn plugin names in Browse plugins into links that open the official bb Marketplace page.",
      default: false,
    },
  });
}
