import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { usePortalScopeProps } from "@/lib/portal-scope";
import {
  ChatIcon,
  HouseIcon,
  MoreDotsIcon,
  MyBbIcon,
} from "@/components/icons";

export type ActiveTab = "home" | "chat" | "mybb" | "more" | null;

const ACTIVE_INDEX: Record<Exclude<ActiveTab, null>, number> = {
  home: 0,
  chat: 1,
  mybb: 2,
  more: 3,
};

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
  const [tapped, setTapped] = useState<string | null>(null);
  const tapTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (tapTimer.current !== null) window.clearTimeout(tapTimer.current);
    };
  }, []);

  const pulse = (key: string) => {
    if (tapTimer.current !== null) window.clearTimeout(tapTimer.current);
    setTapped(null);
    window.requestAnimationFrame(() => {
      setTapped(key);
      tapTimer.current = window.setTimeout(() => {
        setTapped(null);
        tapTimer.current = null;
      }, 320);
    });
  };

  const activeIndex = active === null ? 0 : ACTIVE_INDEX[active];
  const trackStyle = { "--ms-active-index": String(activeIndex) } as CSSProperties;

  const tabs = [
    { key: "home", label: "Home", Icon: HouseIcon, onPress: onHome },
    { key: "chat", label: "Chat", Icon: ChatIcon, onPress: onChat },
    { key: "mybb", label: "My BB", Icon: MyBbIcon, onPress: onMyBb },
    { key: "more", label: "More", Icon: MoreDotsIcon, onPress: onMore },
  ] as const;

  return createPortal(
    <div
      {...scope}
      data-ms-tabbar-root=""
      {...(visible ? { "data-visible": "" } : {})}
      aria-hidden={visible ? undefined : true}
    >
      <nav data-ms-tabbar-bar="" aria-label="Primary">
        <div data-ms-tabbar-track="" style={trackStyle}>
          <div
            data-ms-tab-indicator=""
            {...(active === null ? { "data-hidden": "" } : {})}
            aria-hidden="true"
          >
            <span data-ms-tab-indicator-pill="" />
            <span data-ms-tab-indicator-tick="" />
          </div>
          {tabs.map(({ key, label, Icon, onPress }) => (
            <button
              key={key}
              type="button"
              data-ms-tab-btn=""
              data-tab={key}
              {...(active === key ? { "data-active": "" } : {})}
              {...(tapped === key ? { "data-tapped": "" } : {})}
              aria-label={label}
              title={label}
              aria-expanded={key === "more" ? moreOpen : undefined}
              aria-current={active === key ? "page" : undefined}
              onClick={() => {
                pulse(key);
                onPress();
              }}
            >
              <Icon />
            </button>
          ))}
        </div>
      </nav>
    </div>,
    document.body,
  );
}
