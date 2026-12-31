import type { ReactNode } from "react";

function Svg({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={className}
    >
      {children}
    </svg>
  );
}

/** Two speech bubbles. */
export function ChatIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M14 9a2 2 0 0 1-2 2H7l-3.5 3V5a2 2 0 0 1 2-2H12a2 2 0 0 1 2 2z" />
      <path d="M17.5 9h1a2 2 0 0 1 2 2v10L17 18h-6a2 2 0 0 1-2-2v-1" />
    </Svg>
  );
}

export function ResearchIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </Svg>
  );
}

/** Two stacked pictures: the canvas tab. */
export function CanvasIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M18 22H4a2 2 0 0 1-2-2V6" />
      <path d="m22 13-1.296-1.296a2.41 2.41 0 0 0-3.408 0L11 18" />
      <circle cx="12" cy="8" r="2" />
      <rect width="16" height="16" x="6" y="2" rx="2" />
    </Svg>
  );
}

/** A picture with a plus: add images. */
export function ImagePlusIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M16 5h6" />
      <path d="M19 2v6" />
      <path d="M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5" />
      <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
      <circle cx="9" cy="9" r="2" />
    </Svg>
  );
}

/** Circular refresh arrows. */
export function RefreshIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M16 16h5v5" />
    </Svg>
  );
}

/** Chain link: connect two images on the canvas. */
export function LinkIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </Svg>
  );
}

/** Broken chain link: remove an edge between two images. */
export function UnlinkIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="m18.84 12.25 1.72-1.71h-.02a5.004 5.004 0 0 0-.12-7.07 5.006 5.006 0 0 0-6.95 0l-1.72 1.71" />
      <path d="m5.17 11.75-1.71 1.71a5.004 5.004 0 0 0 .12 7.07 5.006 5.006 0 0 0 6.95 0l1.71-1.71" />
      <line x1="8" x2="8" y1="2" y2="5" />
      <line x1="2" x2="5" y1="8" y2="8" />
      <line x1="16" x2="16" y1="19" y2="22" />
      <line x1="19" x2="22" y1="16" y2="16" />
    </Svg>
  );
}

/** Multi-select checkbox toggle for touch devices. */
export function MultiSelectIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <rect width="14" height="14" x="3" y="3" rx="2" />
      <path d="m7 10 2 2 4-4" />
      <path d="M21 7v11a3 3 0 0 1-3 3H7" />
    </Svg>
  );
}

/** Globe: the web as a research source. */
export function GlobeIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18" />
      <path d="M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18z" />
    </Svg>
  );
}

/** Telegram's paper plane. */
export function TelegramIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M21 4.5 2.9 11.6c-.8.3-.8 1.5.1 1.8l4.5 1.5 1.7 5.4c.2.7 1.1.9 1.6.4l2.6-2.4 4.7 3.5c.6.4 1.4.1 1.6-.6L22.3 5.7c.2-.8-.6-1.5-1.3-1.2z" />
      <path d="m7.5 14.9 10-7-7.6 8.6" />
    </Svg>
  );
}

/** Google's G, in the same line style as the other icons. */
export function GoogleIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <path d="M18.4 5.6A9 9 0 1 0 21 12h-8.5" />
    </Svg>
  );
}

/** A calendar page. */
export function CalendarIcon({ className }: { className?: string }) {
  return (
    <Svg className={className}>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </Svg>
  );
}
