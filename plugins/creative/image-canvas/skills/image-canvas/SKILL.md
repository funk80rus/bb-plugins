---
name: image-canvas
description: Work with bb's Image Canvas — every thread has its own canvas where images form a tree of edits and variations. Declare what each generation is made from, read which images the user selected, and fix wrong links. Use when you generate, edit or combine images, or when the user refers to images on the canvas or to selected images.
---

# Image Canvas

Every thread has its own canvas: an infinite board the user opens from the
thread's right panel (New tab → Canvas). The New thread screen has a separate
draft canvas. Each image is a node with a number id (`#12`). A link from one
node to another means the second was made from the first, so edits form
chains and variations form branches. Getting those links right is your job:
the canvas cannot see which picture your image tool really started from.

## Declare the source before every generation

Before each image generation or edit, decide which canvas image it is made
from and say so:

```
bb canvas source 16          # the next images come from #16
bb canvas source 3,7         # a combination of #3 and #7
bb canvas source /abs/in.png # a file (put on the canvas if it is not there yet)
bb canvas source --root      # a new image, unrelated to anything on the canvas
```

A declaration covers every generation after it in the same turn, until the
next declaration. It does not carry into the next turn.

Worked example. The user asks: "a red car, then two colour variations, then
take the variation you like and make two backgrounds for it":

1. `bb canvas source --root`, generate the red car (it lands as #16).
2. `bb canvas source 16`, generate the green and the blue variations (#17, #18).
3. Pick one. Run `bb canvas list` to see its id, then `bb canvas source 17`.
4. Generate the two backgrounds. Both link from #17.

The tree comes out `#16 → #17, #18` and `#17 → #19, #20`. Without step 3 both
backgrounds would hang off the red car.

When nothing is declared, the canvas guesses from images you opened, images
the user attached, the user's selection, and earlier images of the turn. The
guess is often wrong for chains inside one turn.

## Commands

All commands work on the canvas of the thread you run them in. Pass
`--thread <id>` (or `--thread draft`) to reach another one.

```
bb canvas source <id|file>... | --root   # what the next generations are made from
bb canvas selection [--json]     # what the user selected: ids and files to use as inputs
bb canvas list [--json]          # every node: id, caption/prompt, parents, file
bb canvas show <id> [--json]     # one node, with its prompt and children
bb canvas reparent <id>... --parent <id>[,<id>] | --root   # fix a wrong link
bb canvas add <file>... [--parent <id>[,<id>]] [--root] [--title "…"] [--prompt "…"]
bb canvas select [<id>...]       # set the selection; no ids clears it
bb canvas link <from> <to>       # from = source, to = image made from it
bb canvas unlink <from> <to>
bb canvas move <id> <x> <y>
bb canvas rename <id> [caption…]
bb canvas remove <id>...         # takes nodes off the canvas; source files stay
```

The `path` each command prints is the canvas's own copy of the image. Read it
or pass it to your image tool as an input; don't write to it.

## How to work

1. When the user says "this", "these", "the selected ones", "the characters on
   the canvas" and so on, run `bb canvas selection` before anything else and
   use those files. If nothing is selected and it matters, ask.
2. Images from built-in image generation are added by themselves. Do not add
   them again with `bb canvas add`; if you do, the canvas notices the same
   bytes and only adds the links.
3. When you make an image some other way (a script, an API, a model run, a
   download), add it right after: `bb canvas add /abs/path.png --parent <source
   id> --prompt "<what you asked for>"`. Without `--parent` the parents are the
   declared source of this turn, else the selection.
4. Put all variations of one request in a single `add` call, so they branch
   from the same parents instead of chaining one after another.
5. Combining images (for example two characters into one scene): pass every
   source id, `--parent 3,7` or `bb canvas source 3,7`.
6. At the end of a turn that made several images, a quick `bb canvas list`
   shows the tree. If a link is wrong, fix it with `bb canvas reparent`.
