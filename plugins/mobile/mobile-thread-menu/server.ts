import type { BbPluginApi } from "@get-bb/plugin-sdk";

export default function plugin(bb: BbPluginApi) {
  bb.settings.define({
    completionInMenu: {
      type: "boolean",
      label: "Завершение задач в меню открытой сессии на телефоне",
      description: "Показывает Mark as done и Restore to Focus в меню ⋯ рядом с заголовком открытой сессии.",
      default: false,
    },
  });
}
