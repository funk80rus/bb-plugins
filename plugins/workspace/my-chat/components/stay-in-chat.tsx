import { useEffect } from "react";
import { useBbContext, useBbNavigate } from "@get-bb/plugin-sdk/app";
import { useChatTree } from "@/lib/chat-tree";

/**
 * A session or subsession opened from anywhere (a link in the conversation,
 * search, a notification) opens in the Chat section, not on a Home thread page.
 */
export function StayInChat() {
  const { threadId } = useBbContext();
  const navigate = useBbNavigate();
  const { byId } = useChatTree();
  const mine = threadId !== null && byId.has(threadId);
  useEffect(() => {
    if (!mine) return;
    navigate.toPluginPanel("chats", {
      subPath: `t/${threadId}`,
      replace: true,
    });
  }, [mine, threadId, navigate]);
  return null;
}
