# Mobile Shell

A personal BB plugin that gives bb's phone layout an iOS-style shell: a bottom tab bar with a More sheet, a full-width mobile sidebar, a compact pill composer, and a clean floating header.

Every change is scoped to `@media (max-width: 47.99rem)` and uses bb's theme tokens. Desktop viewports (`>= 48rem`) are visually unchanged.

## Settings

Each feature is an independent boolean toggle in **My BB → Interface → Plugins**:

- `bottomTabBar` — show the floating bottom tab bar with Home, Chat, My BB, and More on phones (default on).
- `wideMobileSidebar` — collapse the left icon rail so the mobile sidebar drawer gets its full width (default on).
- `compactPillComposer` — render the composer as a compact rounded pill that expands as you type (default on).
- `floatingMobileHeader` — soften the top header with a translucent blurred backdrop and circular icon buttons (default on).

## Notes

- The tab bar hides inside open threads and chat sessions, when the sidebar or Mobile Composer sheet is open, and while the software keyboard is shown.
- `--ms-tabbar-clearance` is set on `:root` (`76px` when the bar is visible, `0px` otherwise) so the home composer and plugin pages can offset their content.
- The composer pill yields to `Mobile Composer` (`[data-mc-open]`) and leaves its sheet untouched.
