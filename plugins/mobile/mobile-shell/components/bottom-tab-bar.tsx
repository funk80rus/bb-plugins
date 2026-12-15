import { createPortal } from "react-dom";
import { usePortalScopeProps } from "@/lib/portal-scope";
import { ChatIcon, GridIcon, HouseIcon, SlidersIcon } from "@/components/icons";

export type ActiveTab = "home" | "chat" | "mybb" | "more" | null;

interface Props {
  visible: boolean;
  active: ActiveTab;
  moreOpen: boolean;
  onHome: () => void;
  onChat: () => void;
  onMyBb: () => void;
  onMore: () => void;
}

export function BottomTabBar({
  visible,
  active,
  moreOpen,
  onHome,
  onChat,
  onMyBb,
  onMore,
}: Props) {
  const scope = usePortalScopeProps();

  return createPortal(
    <div
      {...scope}
      data-ms-tabbar-root=""
      {...(visible ? { "data-visible": "" } : {})}
      aria-hidden={visible ? undefined : true}
    >
      <nav data-ms-tabbar-bar="" aria-label="Primary">
        <button
          type="button"
          data-ms-tab-btn=""
          data-tab="home"
          {...(active === "home" ? { "data-active": "" } : {})}
          aria-label="Home"
          aria-current={active === "home" ? "page" : undefined}
          onClick={onHome}
        >
          <HouseIcon />
          <span>Home</span>
        </button>
        <button
          type="button"
          data-ms-tab-btn=""
          data-tab="chat"
          {...(active === "chat" ? { "data-active": "" } : {})}
          aria-label="Chat"
          aria-current={active === "chat" ? "page" : undefined}
          onClick={onChat}
        >
          <ChatIcon />
          <span>Chat</span>
        </button>
        <button
          type="button"
          data-ms-tab-btn=""
          data-tab="mybb"
          {...(active === "mybb" ? { "data-active": "" } : {})}
          aria-label="My BB"
          aria-current={active === "mybb" ? "page" : undefined}
          onClick={onMyBb}
        >
          <SlidersIcon />
          <span>My BB</span>
        </button>
        <button
          type="button"
          data-ms-tab-btn=""
          data-tab="more"
          {...(active === "more" ? { "data-active": "" } : {})}
          aria-label="More"
          aria-expanded={moreOpen}
          aria-current={active === "more" ? "page" : undefined}
          onClick={onMore}
        >
          <GridIcon />
          <span>More</span>
        </button>
      </nav>
    </div>,
    document.body,
  );
}
