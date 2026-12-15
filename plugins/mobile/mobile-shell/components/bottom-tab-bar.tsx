import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import { usePortalScopeProps } from "@/lib/portal-scope";
import {
  ChatIcon,
  GearIcon,
  HouseIcon,
  MyBbIcon,
} from "@/components/icons";

export type ActiveTab = "home" | "chat" | "mybb" | "settings" | null;

const ACTIVE_INDEX: Record<Exclude<ActiveTab, null>, number> = {
  home: 0,
  chat: 1,
  mybb: 2,
  settings: 3,
};

const LONG_PRESS_MS = 450;

interface Props {
  visible: boolean;
  active: ActiveTab;
  moreOpen: boolean;
  onHome: () => void;
  onChat: () => void;
  onMyBb: () => void;
  onSettings: () => void;
  onOpenMore: () => void;
}

export function BottomTabBar({
  visible,
  active,
  moreOpen,
  onHome,
  onChat,
  onMyBb,
  onSettings,
  onOpenMore,
}: Props) {
  const scope = usePortalScopeProps();
  const [longPressed, setLongPressed] = useState(false);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    touchStartRef.current = null;
    setLongPressed(false);
  };

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
    };
  }, []);

  const activeIndex = active === null ? 0 : ACTIVE_INDEX[active];
  const trackStyle = { "--ms-active-index": String(activeIndex) } as CSSProperties;

  const tabs = [
    { key: "home", label: "Home", Icon: HouseIcon, onPress: onHome },
    { key: "chat", label: "Chat", Icon: ChatIcon, onPress: onChat },
    { key: "mybb", label: "My BB", Icon: MyBbIcon, onPress: onMyBb },
    {
      key: "settings",
      label: "Settings (hold for more & footer customization)",
      Icon: GearIcon,
      onPress: onSettings,
    },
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
          {tabs.map(({ key, label, Icon, onPress }) => {
            const isSettings = key === "settings";
            return (
              <button
                key={key}
                type="button"
                data-ms-tab-btn=""
                data-tab={key}
                {...(active === key ? { "data-active": "" } : {})}
                {...(isSettings && longPressed ? { "data-long-pressing": "" } : {})}
                aria-label={label}
                title={label}
                aria-expanded={isSettings && moreOpen ? true : undefined}
                aria-current={active === key ? "page" : undefined}
                onTouchStart={
                  isSettings
                    ? (event) => {
                        if (event.touches.length !== 1) return;
                        const touch = event.touches[0];
                        if (!touch) return;
                        longPressTriggeredRef.current = false;
                        touchStartRef.current = { x: touch.clientX, y: touch.clientY };
                        setLongPressed(true);
                        if (longPressTimerRef.current !== null) {
                          window.clearTimeout(longPressTimerRef.current);
                        }
                        longPressTimerRef.current = window.setTimeout(() => {
                          longPressTimerRef.current = null;
                          longPressTriggeredRef.current = true;
                          setLongPressed(false);
                          onOpenMore();
                        }, LONG_PRESS_MS);
                      }
                    : undefined
                }
                onTouchMove={
                  isSettings
                    ? (event) => {
                        const start = touchStartRef.current;
                        const touch = event.touches[0];
                        if (!start || !touch) return;
                        if (
                          Math.hypot(touch.clientX - start.x, touch.clientY - start.y) > 12
                        ) {
                          clearLongPress();
                        }
                      }
                    : undefined
                }
                onTouchEnd={isSettings ? clearLongPress : undefined}
                onTouchCancel={isSettings ? clearLongPress : undefined}
                onContextMenu={
                  isSettings
                    ? (event) => {
                        event.preventDefault();
                        clearLongPress();
                        onOpenMore();
                      }
                    : undefined
                }
                onClick={(event) => {
                  if (isSettings && longPressTriggeredRef.current) {
                    longPressTriggeredRef.current = false;
                    event.preventDefault();
                    return;
                  }
                  onPress();
                }}
              >
                <Icon />
              </button>
            );
          })}
        </div>
      </nav>
    </div>,
    document.body,
  );
}
