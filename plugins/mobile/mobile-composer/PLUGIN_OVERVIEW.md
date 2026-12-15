Reclaim screen space on phones by collapsing composer pickers into a single full-screen menu.

## What you get

- **Gear button on mobile**: on viewports narrower than 48rem, hides BB's bottom row of project, workspace, branch, agent mode, and permission pickers and replaces them with a gear button in the composer action row.
- **Full-screen picker menu**: tapping the gear opens every picker as a large, touch-friendly row with a **Done** button to close it.
- **Desktop unchanged**: wider desktop layouts keep BB's native picker row untouched.

## Configuration

Controlled by `gearMenu` via `bb plugin config mobile-composer set gearMenu true|false` or the toggle in My BB → Interface → Plugins.
