Mobile Shell reshapes bb's phone layout around thumb-friendly navigation while keeping every desktop layout untouched. All styles live behind the `(max-width: 47.99rem)` media query and use the active theme's CSS tokens, so light, dark, and custom themes keep their own palette.

## Bottom tab bar

A translucent glass bar docked to the bottom edge with four destinations: Home, Chat, My BB, and More. It stays visible across every view — Home compose, open Home threads, new and open Chat sessions, My BB, Settings, and all plugin panels — and hides only while typing or when the software keyboard, mobile sidebar, composer sheet, or More sheet is open. BB's own `app-layout-content-shell` bottom inset is raised to reserve exact space for the bar, and a sliding indicator plus directional content transition give tab switches responsive iOS-style feedback.

## More sheet

Tapping More opens a bottom sheet with a two-column grid of destinations: Settings, Plugins, Appearance, Providers, Traces, Automations, Agents, Skills, MCP, and Crossroads. A compact search field filters the tiles instantly, and the sheet closes on backdrop tap or the close button.

## Full-width sidebar

The left icon rail is moved out of sight without unmounting its buttons, so navigation still works programmatically while the mobile sidebar drawer uses its full width for its own content.

## Compact pill composer

The composer becomes a rounded pill with a compact resting height that grows naturally as the user types. Focus highlights the border and ring, and the styling steps aside whenever the Mobile Composer sheet is open.

## Floating header

The top header gains a soft translucent blurred backdrop, a faint bottom hairline, circular action buttons with press feedback, and single-line truncated titles.

## Gestures, depth and motion

Open drawers get iOS-style depth: the inset rounds its corner and casts a soft shadow while the mobile sidebar backdrop dims. The More sheet can be dragged down by its handle, header, or tile grid to dismiss, fading the backdrop proportionally and springing back if released early. Swipe gestures open and close the left sidebar and right panel from safe edge bands, ignoring multi-touch, dialogs, inputs, canvases, and horizontal scrollers.

With motion enabled, route changes get a subtle directional slide and fade, popovers and menus reveal with an iOS spring, and sidebar rows, composer actions, and My BB cards respond to touch with a soft press scale. Both features respect `prefers-reduced-motion: reduce`.
