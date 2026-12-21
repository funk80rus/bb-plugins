# Mobile Shell

A complete phone-first layout for [BB](https://getbb.app) on screens narrower than `48rem`: a fixed iOS-style bottom tab bar (Home, Chat, My BB, Personal when the Personal plugin is on, Settings — hold Settings for quick destinations and footer customization), a full-width mobile sidebar, a compact pill composer with a folder-triggered settings bottom sheet, a clean floating header, and mobile thread menu labels.

Every change is scoped to `@media (max-width: 47.99rem)` and uses BB's theme tokens. Desktop viewports (`>= 48rem`) are visually unchanged.

## Settings

Each feature is an independent boolean toggle in plugin settings and **My BB → Interface → Plugins**:

- `bottomTabBar` — show the fixed bottom tab bar with Home, Chat, My BB, Personal (when installed), and Settings on phones (default on).
- `wideMobileSidebar` — collapse the left icon rail so the mobile sidebar drawer gets its full width (default on).
- `compactPillComposer` — render the composer as a compact rounded pill that expands as you type (default on).
- `composerSheet` — hide the crowded picker row under the composer and open project, workspace, branch, agent, and permission pickers from a folder button as an iOS-style bottom sheet with drag-to-dismiss, opening on the first tap even while the iPhone keyboard is active (default on).
- `floatingMobileHeader` — soften the top header with a translucent blurred backdrop and circular icon buttons (default on).
- `mobileGestures` — add subtle edge depth to the open sidebar drawer and drag-to-dismiss on the quick-navigation sheet without interfering with BB's native 1:1 panel swipes (default on).
- `mobileMotion` — animate popovers and menus cleanly and add subtle touch press feedback without shaking route content (default on).
- `threadMenuCompletion` — show **Mark as done** and **Restore to Focus** in the open thread's header menu (`⋯`) on phones while keeping BB's native archive handlers intact (default off).
- `pickerFavorites` — add a star tab before the provider tabs of the phone model picker. It lists the models starred with the [Model Favorites](https://github.com/QUNETOL57/bb-model-favorites) plugin across all providers; any provider tab brings that provider's own list back. The picker opens on bb's own list. One tap on a favorite switches provider, model and reasoning, then closes the picker (default off). Star models in the desktop picker; without Model Favorites the star tab stays hidden.

## Notes

- The bottom tab bar stays fixed in place across views and panel swipes (no slide-away or jump during swipes), yielding only while typing / when the mobile software keyboard is open.
- BB's sidebar footer (provider quotas, `•••` More footer actions / Customize footer, and updates) is padded above the fixed bottom bar so it remains directly accessible; holding the Settings gear also opens quick destinations and footer customization.
- Space for the bar is reserved globally through BB's `app-layout-content-shell` bottom inset; `--ms-tabbar-clearance` stays at `0px` so plugin pages are not double-padded.

## Screenshots

![Mobile Shell overview: full-width sidebar, floating header with pill composer, and quick destinations sheet](./screenshots/mobile-overview.png)

![Mobile Shell composer settings bottom sheet triggered from the folder button](./screenshots/mobile-composer-sheet.png)
