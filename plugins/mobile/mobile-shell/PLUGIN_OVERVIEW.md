Mobile Shell reshapes BB's phone layout around thumb-friendly navigation while keeping every desktop layout untouched. All styles live behind the `(max-width: 47.99rem)` media query and use the active theme's CSS tokens, so light, dark, and custom themes keep their own palette.

## Fixed bottom tab bar

A translucent glass bar fixed to the bottom edge with Home, Chat, My BB, Personal (shown only while the Personal plugin is on), and Settings. It stays stationary across views and panel swipes and yields only when the software keyboard is open. BB's `app-layout-content-shell` bottom inset reserves exact space for the bar, and the sidebar footer is padded above it so quotas and BB's native footer customization (`•••`) stay directly accessible.

## Quick destinations and footer customization sheet

Holding the Settings gear (or context-clicking it) opens a bottom sheet with quick links to **Edit footer**, **Mobile bar** settings, Settings, Plugins, Appearance, Providers, Traces, Automations, Agents, Skills, MCP, and Crossroads, plus instant search and drag-to-dismiss.

## Full-width sidebar

The left icon rail is moved out of sight without unmounting its buttons, so navigation still works programmatically while the mobile sidebar drawer uses its full width for its own content.

## Compact pill composer and settings bottom sheet

The composer becomes a rounded pill with a compact resting height that grows naturally as you type. Project, workspace, branch, agent mode, and permission pickers move behind a folder button in the composer action row and open as a touch-friendly bottom sheet with drag-to-dismiss — working on the first tap even while the iPhone keyboard is active.

## Floating header and mobile thread actions

The top header gains a translucent blurred backdrop, faint bottom hairline, circular action buttons, and single-line truncated titles. An optional `threadMenuCompletion` toggle relabels Archive and Unarchive to **Mark as done** and **Restore to Focus** inside the open thread's mobile `⋯` header menu without changing BB's native archive handlers.

## Crisp gestures and calm motion

Drawer depth avoids overriding BB's native 1:1 swipe transitions or clipping `<main>`, keeping panel swipes smooth and text sharp on iOS. Route switches stay steady without horizontal shake, and all animations respect `prefers-reduced-motion: reduce`. Every one of the eight features can be toggled independently in plugin settings or **My BB → Interface → Plugins**.
