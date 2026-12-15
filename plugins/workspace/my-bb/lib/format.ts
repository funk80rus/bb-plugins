interface Shortcut {
  key: string;
  mod: boolean;
  meta: boolean;
  control: boolean;
  alt: boolean;
  shift: boolean;
}

export function formatShortcut(shortcut: Shortcut | null): string {
  if (shortcut === null) return "Turned off";
  return [
    shortcut.mod && "Mod",
    shortcut.control && "Ctrl",
    shortcut.meta && "Meta",
    shortcut.alt && "Alt",
    shortcut.shift && "Shift",
    shortcut.key,
  ]
    .filter(Boolean)
    .join("+");
}

export function formatValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === true) return "On";
  if (value === false) return "Off";
  if (Array.isArray(value)) {
    return value.map((item) => String(item).replace("__bb__/", "")).join(", ");
  }
  return JSON.stringify(value);
}
