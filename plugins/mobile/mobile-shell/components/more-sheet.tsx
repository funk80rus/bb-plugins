import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { ComponentType } from "react";
import { usePortalScopeProps } from "@/lib/portal-scope";
import {
  ActivityIcon,
  BotIcon,
  ClockIcon,
  CloseIcon,
  CloudIcon,
  CompassIcon,
  GearIcon,
  GridIcon,
  PaletteIcon,
  PlugIcon,
  ServerIcon,
  SlidersIcon,
  SparklesIcon,
} from "@/components/icons";

export type MoreTileId =
  | "settings"
  | "customize-footer"
  | "mobile-bar"
  | "plugins"
  | "appearance"
  | "providers"
  | "traces"
  | "automations"
  | "agents"
  | "skills"
  | "mcp"
  | "crossroads";

interface Tile {
  id: MoreTileId;
  title: string;
  Icon: ComponentType<{ size?: number; className?: string }>;
}

const TILES: Tile[] = [
  { id: "customize-footer", title: "Edit footer", Icon: SlidersIcon },
  { id: "mobile-bar", title: "Mobile bar", Icon: GridIcon },
  { id: "settings", title: "Settings", Icon: GearIcon },
  { id: "plugins", title: "Plugins", Icon: PlugIcon },
  { id: "appearance", title: "Appearance", Icon: PaletteIcon },
  { id: "providers", title: "Providers", Icon: ServerIcon },
  { id: "traces", title: "Traces", Icon: ActivityIcon },
  { id: "automations", title: "Automations", Icon: ClockIcon },
  { id: "agents", title: "Agents", Icon: BotIcon },
  { id: "skills", title: "Skills", Icon: SparklesIcon },
  { id: "mcp", title: "MCP", Icon: CloudIcon },
  { id: "crossroads", title: "Crossroads", Icon: CompassIcon },
];

const DISMISS_DISTANCE = 90;
const DISMISS_VELOCITY = 0.55;

interface Props {
  phase: "open" | "closing";
  onClose: () => void;
  onSelect: (id: MoreTileId) => void;
}

export function MoreSheet({ phase, onClose, onSelect }: Props) {
  const scope = usePortalScopeProps();
  const [query, setQuery] = useState("");
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [settling, setSettling] = useState(false);
  const [hasDragged, setHasDragged] = useState(false);
  const [dismissing, setDismissing] = useState(false);

  const sheetRef = useRef<HTMLDivElement>(null);
  const dragYRef = useRef(0);
  const suppressClickRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);
  const suppressTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (phase === "open") setQuery("");
  }, [phase]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
      if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (phase !== "open") return;
    const sheet = sheetRef.current;
    if (!sheet) return;

    let active = false;
    let startedDragging = false;
    let isGrid = false;
    let startX = 0;
    let startY = 0;
    let lastY = 0;
    let lastT = 0;
    let startT = 0;
    let velocity = 0;

    const onStart = (event: TouchEvent) => {
      active = false;
      startedDragging = false;
      isGrid = false;
      suppressClickRef.current = false;
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      if (!touch) return;
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest('input, textarea, [contenteditable="true"], [contenteditable=""]')) {
        return;
      }
      const header = target.closest(
        "[data-ms-sheet-header], [data-ms-sheet-drag]",
      );
      const grid = target.closest<HTMLElement>("[data-ms-sheet-grid]");
      if (header) {
        active = true;
      } else if (grid) {
        if (grid.scrollTop > 0) return;
        active = true;
        isGrid = true;
      } else {
        return;
      }
      startX = touch.clientX;
      startY = touch.clientY;
      lastY = startY;
      lastT = window.performance.now();
      startT = lastT;
      velocity = 0;
    };

    const onMove = (event: TouchEvent) => {
      if (!active) return;
      if (event.touches.length !== 1) {
        active = false;
        return;
      }
      const touch = event.touches[0];
      if (!touch) return;
      const now = window.performance.now();
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (!startedDragging) {
        if (now - startT > 550) {
          active = false;
          return;
        }
        if (Math.abs(dy) <= 4 && Math.abs(dx) <= 4) return;
        if (Math.abs(dx) > Math.abs(dy)) {
          active = false;
          return;
        }
        if (dy < 0 && isGrid) {
          active = false;
          return;
        }
        if (isGrid) {
          const grid = sheet.querySelector<HTMLElement>("[data-ms-sheet-grid]");
          if (grid && grid.scrollTop > 0) {
            active = false;
            return;
          }
        }
        startedDragging = true;
        suppressClickRef.current = true;
        setHasDragged(true);
        setDragging(true);
      }
      if (event.cancelable) event.preventDefault();
      const dt = now - lastT;
      if (dt > 0) velocity = (touch.clientY - lastY) / dt;
      lastY = touch.clientY;
      lastT = now;
      const damped = dy >= 0 ? dy : dy * 0.16;
      dragYRef.current = damped;
      setDragY(damped);
    };

    const finish = () => {
      if (!active) return;
      active = false;
      if (!startedDragging) return;
      setDragging(false);
      const currentY = dragYRef.current;
      const shouldDismiss = currentY > DISMISS_DISTANCE || velocity > DISMISS_VELOCITY;
      if (shouldDismiss) {
        setSettling(true);
        setDismissing(true);
        setDragY(window.innerHeight);
        dragYRef.current = window.innerHeight;
        if (suppressTimerRef.current !== null) {
          window.clearTimeout(suppressTimerRef.current);
        }
        suppressTimerRef.current = window.setTimeout(() => {
          suppressClickRef.current = false;
          suppressTimerRef.current = null;
        }, 320);
        onClose();
      } else {
        setSettling(true);
        setDragY(0);
        dragYRef.current = 0;
        if (settleTimerRef.current !== null) {
          window.clearTimeout(settleTimerRef.current);
        }
        settleTimerRef.current = window.setTimeout(() => {
          setSettling(false);
          suppressClickRef.current = false;
          settleTimerRef.current = null;
        }, 280);
      }
    };

    sheet.addEventListener("touchstart", onStart, { passive: true });
    sheet.addEventListener("touchmove", onMove, { passive: false });
    sheet.addEventListener("touchend", finish, { passive: true });
    sheet.addEventListener("touchcancel", finish, { passive: true });

    return () => {
      sheet.removeEventListener("touchstart", onStart);
      sheet.removeEventListener("touchmove", onMove);
      sheet.removeEventListener("touchend", finish);
      sheet.removeEventListener("touchcancel", finish);
    };
  }, [phase, onClose]);

  const needle = query.trim().toLowerCase();
  const tiles = needle
    ? TILES.filter((tile) => tile.title.toLowerCase().includes(needle))
    : TILES;

  const dragged = hasDragged || settling || dismissing;
  const sheetStyle: CSSProperties | undefined = dragged
    ? {
        animation: "none",
        transform: `translateY(${dragY}px)`,
        transition: dragging
          ? "none"
          : dismissing
            ? "transform 200ms cubic-bezier(0.4, 0, 1, 1)"
            : "transform 260ms cubic-bezier(0.22, 1, 0.36, 1)",
      }
    : undefined;
  const backdropStyle: CSSProperties | undefined = dragged
    ? {
        animation: "none",
        opacity: Math.max(0, 1 - dragY / 320),
        transition: dragging ? "none" : "opacity 200ms ease",
      }
    : undefined;

  return createPortal(
    <div
      {...scope}
      data-ms-more-sheet=""
      data-ms-sheet-root=""
      data-state={phase}
      {...(dragging ? { "data-dragging": "" } : {})}
    >
      <div
        data-ms-sheet-backdrop=""
        aria-hidden="true"
        style={backdropStyle}
        onClick={onClose}
      />
      <div
        ref={sheetRef}
        data-ms-sheet=""
        role="dialog"
        aria-modal="true"
        aria-label="More destinations"
        style={sheetStyle}
        onClickCapture={(event) => {
          if (!suppressClickRef.current) return;
          suppressClickRef.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        <div data-ms-sheet-drag="" aria-hidden="true" />
        <div data-ms-sheet-header="">
          <span data-ms-sheet-title="">Navigation &amp; footer</span>
          <button
            type="button"
            data-ms-sheet-close=""
            aria-label="Close"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>
        <div data-ms-sheet-grid="">
          {tiles.map((tile) => (
            <button
              key={tile.id}
              type="button"
              data-ms-sheet-tile=""
              onClick={() => onSelect(tile.id)}
            >
              <span data-ms-sheet-badge="">
                <tile.Icon size={19} />
              </span>
              <span data-ms-sheet-tile-title="">{tile.title}</span>
            </button>
          ))}
          {tiles.length === 0 ? (
            <div data-ms-sheet-empty="">No destinations found</div>
          ) : null}
        </div>
        <div data-ms-sheet-search="">
          <input
            type="text"
            inputMode="search"
            enterKeyHint="search"
            placeholder="Search destinations"
            aria-label="Search destinations"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}
