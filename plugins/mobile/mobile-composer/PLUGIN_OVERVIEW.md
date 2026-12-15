Reclaim screen space on phones by collapsing composer pickers into a single bottom sheet.

## What you get

- **Folder button on mobile**: on viewports narrower than 48rem, hides BB's bottom row of project, workspace, branch, agent mode, and permission pickers and replaces them with a folder button in the composer action row that opens cleanly on the first tap even while the iPhone keyboard is active.
- **iOS-style bottom sheet**: tapping the gear slides up a rounded, bottom-docked sheet over a blurred darkened backdrop, with each picker as a large touch-friendly row. It has an integrated header with a drag handle, title, and close button.
- **Drag to dismiss**: pull the sheet down by its header (or from the top of the sheet body) to dismiss it; flick or drag past the threshold to close smoothly, or release to spring back. Tapping the backdrop or the close button also closes it.
- **Desktop unchanged**: wider desktop layouts keep BB's native picker row untouched.

## Configuration

Controlled by `gearMenu` via `bb plugin config mobile-composer set gearMenu true|false` or the toggle in My BB → Interface → Plugins.
