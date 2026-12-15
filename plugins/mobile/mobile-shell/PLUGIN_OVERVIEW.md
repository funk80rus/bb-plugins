Mobile Shell reshapes bb's phone layout around thumb-friendly navigation while keeping every desktop layout untouched. All styles live behind the `(max-width: 47.99rem)` media query and use the active theme's CSS tokens, so light, dark, and custom themes keep their own palette.

## Fixed bottom tab bar

A translucent glass bar fixed to the bottom edge with four destinations: Home, Chat, My BB, and Settings. It stays stationary across views and panel swipes (never sliding down and back up during swipes) and yields only when the software keyboard is open. BB's `app-layout-content-shell` bottom inset reserves exact space for the bar, and the sidebar footer is padded above it so quotas and BB's native footer customization (`•••`) stay directly accessible.

## Quick destinations & footer customization sheet

Holding the Settings gear (or context-clicking it) opens a bottom sheet with quick links to **Customize footer**, **Mobile bar** settings, Settings, Plugins, Appearance, Providers, Traces, Automations, Agents, Skills, MCP, and Crossroads, plus instant search and drag-to-dismiss.

## Full-width sidebar

The left icon rail is moved out of sight without unmounting its buttons, so navigation still works programmatically while the mobile sidebar drawer uses its full width for its own content.

## Compact pill composer

The composer becomes a rounded pill with a compact resting height that grows naturally as the user types. Focus highlights the border and ring, and the styling steps aside whenever the Mobile Composer sheet is open.

## Floating header

The top header gains a soft translucent blurred backdrop, a faint bottom hairline, circular action buttons, and single-line truncated titles.

## Crisp gestures and calm motion

Drawer depth avoids overriding BB's native 1:1 swipe transitions or clipping `<main>` with `border-radius`/`overflow: hidden`, keeping panel swipes smooth and text razor-sharp on iOS. Route switches are clean without horizontal shake or text vibration, and all animations respect `prefers-reduced-motion: reduce`.
