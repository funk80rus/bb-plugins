import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { ChatCanvasTab } from "@/components/chat-canvas-tab";
import { ChatFilesTab } from "@/components/chat-files-tab";
import { ChatPage, ChatTitle, sessionId } from "@/components/chat-page";
import { ChatSideChatTab } from "@/components/chat-side-chat-tab";
import { ChatSidebar } from "@/components/chat-sidebar";
import { ChatTraceTab } from "@/components/chat-trace-tab";
import { HomeGreeting } from "@/components/greeting";
import { CanvasIcon, ChatIcon } from "@/components/icons";
import { StayInChat } from "@/components/stay-in-chat";

const CHAT_NAV_CONTEXT = { kind: "nav-panel", panelId: "chats" } as const;

const SIDE_CHAT_TAB = {
  id: "side-chat",
  context: CHAT_NAV_CONTEXT,
  availability: "action",
} as const;

export default definePluginApp((app) => {
  app.experimental_icons.register({ name: "my-chat-icon", component: ChatIcon });
  app.experimental_icons.register({
    name: "my-chat-canvas-icon",
    component: CanvasIcon,
  });

  app.slots.navPanel({
    id: "chats",
    title: "Chat",
    icon: "my-chat-icon",
    path: "chats",
    component: ChatPage,
    experimental_sidebar: ChatSidebar,
    experimental_headerTitle: ChatTitle,
  });

  app.slots.experimental_appOverlay({
    id: "stay-in-chat",
    component: StayInChat,
  });

  // Right-panel Actions inside the Chat section (alongside built-in Browser & Terminal).
  app.slots.experimental_tab({
    context: CHAT_NAV_CONTEXT,
    availability: "action",
    id: "canvas",
    title: "Canvas",
    tooltip: "Image canvas",
    icon: "my-chat-canvas-icon",
    component: ChatCanvasTab,
    layout: "flush",
  });

  app.slots.experimental_tab({
    context: CHAT_NAV_CONTEXT,
    availability: "action",
    id: "files",
    title: "Project files",
    tooltip: "Browse files in this Chat session's folder",
    icon: "Code",
    component: ChatFilesTab,
    layout: "flush",
  });

  app.slots.experimental_tab({
    ...SIDE_CHAT_TAB,
    title: "Start side chat",
    tooltip: "Start a side chat forked from this session",
    icon: "SideChat",
    component: ChatSideChatTab,
    layout: "flush",
    useVisible: ({ subPath }) => sessionId(subPath) !== null,
    run: ({ subPath, panel }) => {
      const sourceThreadId = sessionId(subPath);
      if (!sourceThreadId) return;
      panel.openTab({
        tab: SIDE_CHAT_TAB,
        title: "Side chat",
        params: { sourceThreadId, nonce: Date.now() },
      });
    },
  });

  app.slots.experimental_tab({
    context: CHAT_NAV_CONTEXT,
    availability: "action",
    id: "trace",
    title: "Trace",
    tooltip: "See where this session's time went",
    icon: "agent-traces/waterfall",
    component: ChatTraceTab,
    layout: "flush",
    useVisible: ({ subPath }) => sessionId(subPath) !== null,
  });

  app.slots.homepageSection({
    id: "greeting",
    title: "Greeting",
    component: HomeGreeting,
  });
});
