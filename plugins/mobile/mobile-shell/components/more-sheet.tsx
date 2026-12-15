import { useEffect, useState } from "react";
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
  PaletteIcon,
  PlugIcon,
  ServerIcon,
  SparklesIcon,
} from "@/components/icons";

export type MoreTileId =
  | "settings"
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

interface Props {
  phase: "open" | "closing";
  onClose: () => void;
  onSelect: (id: MoreTileId) => void;
}

export function MoreSheet({ phase, onClose, onSelect }: Props) {
  const scope = usePortalScopeProps();
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (phase === "open") setQuery("");
  }, [phase]);

  const needle = query.trim().toLowerCase();
  const tiles = needle
    ? TILES.filter((tile) => tile.title.toLowerCase().includes(needle))
    : TILES;

  return createPortal(
    <div
      {...scope}
      data-ms-more-sheet=""
      data-ms-sheet-root=""
      data-state={phase}
    >
      <div data-ms-sheet-backdrop="" aria-hidden="true" onClick={onClose} />
      <div
        data-ms-sheet=""
        role="dialog"
        aria-modal="true"
        aria-label="More destinations"
      >
        <div data-ms-sheet-drag="" aria-hidden="true" />
        <div data-ms-sheet-header="">
          <span data-ms-sheet-title="">More</span>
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
