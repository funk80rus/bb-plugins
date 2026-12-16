# bb-plugin-image-canvas

An infinite image canvas per thread, for the user and agents together.

- **Canvas tab**: in a thread's right panel (New tab → Canvas), and in the
  Chat section (my-chat). Every thread has its own canvas; the New thread
  screen has a separate draft canvas.
- **Auto-capture**: a completed `imageGeneration` item (Codex's built-in image
  tool, and any provider that reports one) is copied onto its thread's canvas.
  Its parents are, most trusted first: the source the agent declared with
  `bb canvas source` earlier in the turn; images the agent opened; images the
  user attached (brought over from another canvas when needed); the user's
  selection; the variation of this turn the prompt names; the turn's first
  source; the previous turn's images.
- **Agents**: `bb canvas …` (source, list, selection, show, reparent, add,
  select, link, unlink, move, rename, remove), all scoped to the calling
  thread's canvas (`--thread <id>` for another). A short instruction in every
  thread tells agents to declare the source before each generation;
  `skills/image-canvas` has the details.

## Using the canvas

- Pan: two-finger scroll, middle-button drag, or Space + drag.
- Zoom: pinch, or ⌘/Ctrl + wheel. **F** shows everything.
- Select: click, Shift/⌘-click to add, drag on empty space for a frame,
  ⌘/Ctrl + A for all. Escape clears.
- Move: drag images (the whole selection moves). Resize: the corner square of a
  single selected image.
- Link: drag the dot on an image's right edge onto another image. Click a link
  and press Delete to remove it.
- Delete/Backspace removes the selected images from the canvas (after a
  confirmation); source files are never touched.
- Drop, paste, or add (toolbar button) your own images.
- Double-click an image to open it full size.

## Storage

`<bb data>/plugins/image-canvas/data.db` (nodes with their canvas, links,
selection, declared sources) and `…/files/images/<sha256>.<ext>` (copies).
Identical bytes are stored once, even when several canvases show them. The
first start of this version moves the old shared canvas to per-thread
canvases (`upgradeToCanvases` in `lib/store.ts`) and drops links that crossed
threads.

## Develop

```
npx tsc --noEmit && bb plugin build && bb plugin reload image-canvas
```

## Screenshots

![Image Canvas infinite board with automatic edit and variation lineage alongside inline chat previews](./screenshots/image-canvas-board.png)
