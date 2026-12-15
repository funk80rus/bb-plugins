# AGENTS.md — Personal BB Plugins Monorepo

This repository (`~/.bb/plugins/personal`, remote `https://github.com/funk80rus/bb-plugins.git`) is the **single source of truth** for all custom BB plugins on this machine.

## Layout & Naming Rules

- All personal BB plugins live under `plugins/<group>/<plugin-id>/`.
- Subgroups:
  - `plugins/workspace/` — core BB UI, sidebar, chat, setup (`my-bb`, `focus-hub`, `my-chat`)
  - `plugins/creative/` — visual & generative workflows (`image-canvas`)
  - `plugins/mobile/` — phone / touch adaptations (`mobile-composer`, `mobile-thread-menu`)
  - `plugins/safety/` — approvals, security, guardrails (`approval-explainer`)
  - `plugins/discovery/` — marketplace, plugin authors, feeds (`marketplace-links`, `crossroads`)
- Package naming:
  - `package.json` `"name"` MUST be `bb-plugin-<plugin-id>`.
  - Directory basename MUST equal `<plugin-id>`.
  - Every plugin MUST be listed in `.bb/plugins.json` with `{ "name": "<plugin-id>", "source": "./plugins/<group>/<plugin-id>" }`.
  - Every plugin MUST have `bbMarketplace.category`, `keywords` (including `"bb-plugin"`), `repository`, and `PLUGIN_OVERVIEW.md`.
- Never commit `node_modules/`, `dist/`, `.env*`, secrets, tokens, or personal local paths (`/Users/...`).

## Creating a New Plugin

1. Scaffold or create inside `plugins/<group>/<plugin-id>/`.
2. Add it to `.bb/plugins.json` and `README.md`.
3. Install locally with `bb plugin install path:"$HOME/.bb/plugins/personal/plugins/<group>/<plugin-id>" --yes`.
4. Build, reload, verify, and publish with `./scripts/sync-plugin.sh <plugin-id> "feat(<plugin-id>): <summary>" --initial`.

## Updating an Existing Plugin (Auto-Submit Workflow)

After modifying any plugin in this repo and verifying `bb plugin build` + `bb plugin reload <plugin-id>`:

1. Run the sync script from `~/.bb/plugins/personal`:
   ```sh
   ./scripts/sync-plugin.sh <plugin-id> "<conventional commit message>"
   ```
2. By default, `sync-plugin.sh`:
   - Verifies TypeScript (`npx tsc --noEmit`) and builds (`bb plugin build`),
   - Scans staged diff for obvious secrets or personal paths,
   - Bumps patch version (`0.1.0` -> `0.1.1`) in `package.json`,
   - Commits changes for `<plugin-id>` (plus `.bb/plugins.json` / `README.md` if modified),
   - Creates immutable annotated tag `<plugin-id>/vX.Y.Z`,
   - Pushes `main` and `<plugin-id>/vX.Y.Z` to `origin`.
3. Never force-push or move an existing `<plugin-id>/vX.Y.Z` tag — BB rejects moved tags. Always bump version for every fix.
4. Use `--no-bump` only if you already bumped `package.json` version manually (e.g. minor/major bump) or for initial release tagging (`--initial`).
