// Image Canvas frontend: the Canvas tab in a thread's right panel (New tab →
// Canvas), on the New thread screen, and inline generated image previews
// attached directly to agent replies in chat.
import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { Board } from "@/components/board";
import { ChatMessageImages } from "@/components/chat-images";
import { CanvasIcon } from "@/components/icons";

// Every thread has its own canvas; the New thread screen has a draft one.
function ThreadCanvasTab({ threadId }: { threadId: string }) {
  return <Board key={threadId} canvas={threadId} />;
}

function DraftCanvasTab() {
  return <Board canvas="draft" />;
}

export default definePluginApp((app) => {
  app.experimental_icons.register({ name: "image-canvas-icon", component: CanvasIcon });
  app.slots.experimental_messageMetadata({
    id: "inline-images",
    placement: "above",
    component: ChatMessageImages,
  });
  app.slots.experimental_tab({
    context: { kind: "thread" },
    availability: "action",
    id: "canvas",
    title: "Canvas",
    tooltip: "This thread's image canvas",
    icon: "image-canvas-icon",
    component: ThreadCanvasTab,
    layout: "flush",
  });
  app.slots.experimental_newThreadPanelAction({
    id: "canvas",
    title: "Canvas",
    icon: "image-canvas-icon",
    component: DraftCanvasTab,
    layout: "flush",
  });
});
