# Mobile Shell

A personal BB plugin that gives bb's phone layout an iOS-style shell: a bottom tab bar with a More sheet, a full-width mobile sidebar, a compact pill composer, and a clean floating header.

Every change is scoped to `@media (max-width: 47.99rem)` and uses bb's theme tokens. Desktop viewports (`>= 48rem`) are visually unchanged.

## Settings

Each feature is an independent boolean toggle in **My BB → Interface → Plugins**:

- `bottomTabBar` — show the floating bottom tab bar with Home, Chat, My BB, and More on phones (default on).
- `wideMobileSidebar` — collapse the left icon rail so the mobile sidebar drawer gets its full width (default on).
- `compactPillComposer` — render the composer as a compact rounded pill that expands as you type (default on).
- `floatingMobileHeader` — soften the top header with a translucent blurred backdrop and circular icon buttons (default on).
- `mobileGestures` — add iOS depth styling to open drawers, drag-to-dismiss on the More sheet, and conflict-safe swipe gestures for the left sidebar and right panel (default on).
- `mobileMotion` — animate route transitions, popovers and menus with springs, plus tactile press feedback on sidebar rows, composer actions, and My BB cards (default on).

## Notes

- The tab bar stays visible across all views, including open Home threads and open Chat sessions. It hides only while typing in a text field, while the software keyboard is open, when the mobile sidebar or Mobile Composer sheet is open, and when the More sheet is open.
- Space for the bar is reserved globally through BB's `app-layout-content-shell` bottom inset; `--ms-tabbar-clearance` stays at `0px` so plugin pages are not double-padded.
- The composer pill yields to `Mobile Composer` (`[data-mc-open]`) and leaves its sheet untouched.
