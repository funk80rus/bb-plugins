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
