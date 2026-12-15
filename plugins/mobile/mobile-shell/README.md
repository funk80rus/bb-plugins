# Mobile Shell

A personal BB plugin that gives bb's phone layout an iOS-style shell: a fixed bottom tab bar (Home, Chat, My BB, Settings — hold Settings for quick destinations and footer customization), a full-width mobile sidebar, a compact pill composer, and a clean floating header.

Every change is scoped to `@media (max-width: 47.99rem)` and uses bb's theme tokens. Desktop viewports (`>= 48rem`) are visually unchanged.

## Settings

Each feature is an independent boolean toggle in **My BB → Interface → Plugins**:

- `bottomTabBar` — show the fixed bottom tab bar with Home, Chat, My BB, and Settings on phones (default on).
- `wideMobileSidebar` — collapse the left icon rail so the mobile sidebar drawer gets its full width (default on).
- `compactPillComposer` — render the composer as a compact rounded pill that expands as you type (default on).
- `floatingMobileHeader` — soften the top header with a translucent blurred backdrop and circular icon buttons (default on).
- `mobileGestures` — add subtle edge depth to the open sidebar drawer and drag-to-dismiss on the quick-navigation sheet without interfering with BB's native 1:1 panel swipes (default on).
- `mobileMotion` — animate popovers and menus cleanly and add subtle touch press feedback without shaking route content (default on).

## Notes

- The bottom tab bar stays fixed in place across views and panel swipes (no slide-away or jump during swipes), yielding only when the mobile software keyboard is open.
- BB's sidebar footer (provider quotas, `•••` More footer actions / Customize footer, and updates) is padded above the fixed bottom bar so it remains directly accessible; holding the Settings gear also opens quick destinations and footer customization.
- Space for the bar is reserved globally through BB's `app-layout-content-shell` bottom inset; `--ms-tabbar-clearance` stays at `0px` so plugin pages are not double-padded.
- The composer pill yields to `Mobile Composer` (`[data-mc-open]`) and leaves its sheet untouched.
