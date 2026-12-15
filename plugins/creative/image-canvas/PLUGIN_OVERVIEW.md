An infinite image canvas and inline chat gallery for every thread, where you and your agents iterate on generated images.

## What you get

- **Canvas tab**: open the right-panel Canvas tab in any Home or Chat thread to view generated images as a connected tree of edits and variations.
- **Inline chat previews**: optionally display generated images right inside assistant replies — compact single previews, grids for 2–3 images, or a slider with a thumbnail filmstrip for 4+ images, with full-screen Lightbox, one-click composer attachment, copy, download, and jump-to-Canvas.
- **Desktop and iPhone touch controls**: supports trackpad scroll/zoom on macOS plus 1-finger pan, 2-finger pinch-zoom, double-tap Lightbox/Fit, tap-to-link, and multi-select mode on touch screens.
- **Automatic lineage**: tracks which image an agent inspected or edited before generating variations so branches connect to the right parent.

## How it works

Each image is copied into plugin storage on the BB server so canvas nodes remain intact even if temporary files are cleaned up. Nothing leaves the machine.

## For agents

Agents use `bb canvas source <id>`, `bb canvas selection`, `bb canvas reparent`, and `bb canvas add <file> --parent <id>` as documented in the bundled `image-canvas` skill.
