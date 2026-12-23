# AGENTS.md — Personal BB Plugins Monorepo

This repository (`~/.bb/plugins/personal`, remote `https://github.com/funk80rus/bb-plugins.git`) is the **single source of truth** for all custom BB plugins on this machine.

## Layout & Naming Rules

- All personal BB plugins live under `plugins/<group>/<plugin-id>/`.
- Subgroups:
  - `plugins/workspace/` — core BB UI, sidebar, chat, setup (`my-bb`, `focus-hub`, `my-chat`, `subagent-models`)
  - `plugins/creative/` — visual & generative workflows (`image-canvas`)
  - `plugins/mobile/` — phone / touch adaptations (`mobile-shell`)
  - `plugins/safety/` — approvals, security, guardrails (`approval-explainer`, `skill-spector`)
  - `plugins/discovery/` — marketplace, plugin authors, feeds (`marketplace-links`, `crossroads`)
- Package naming:
  - `package.json` `"name"` MUST be `bb-plugin-<plugin-id>`.
  - Directory basename MUST equal `<plugin-id>`.
  - Every plugin MUST be listed in `.bb/plugins.json` with `{ "name": "<plugin-id>", "source": "./plugins/<group>/<plugin-id>" }`.
  - Every plugin MUST have `bbMarketplace.category`, `bbMarketplace.screenshots` (for visual plugins), `keywords` (including `"bb-plugin"`), `repository`, `README.md`, and `PLUGIN_OVERVIEW.md`.
- Never commit `node_modules/`, `dist/`, `.env*`, secrets, tokens, emails, or personal local paths (`/Users/...`).

## Screenshots & Privacy Rules

- Every plugin with a visible UI should include 1–3 crisp screenshots under `plugins/<group>/<plugin-id>/screenshots/` listed in `package.json` (`bbMarketplace.screenshots`) and embedded in the plugin's `README.md`.
- BB Marketplace requirements: PNG/JPEG/WebP, **at least 1200 px wide**, **at most 2 MiB** per image. For mobile-only plugins, compose 2–3 real phone captures side-by-side on a clean neutral backdrop (`>= 1200 px` wide).
- **Zero personal data**: before capturing any screenshot from BB, sanitize the rendered DOM in memory (never mutating real BB data) to replace all real project names, thread titles, chat messages, usernames/handles, file paths, emails, tokens, and private servers with neutral demo examples. Inspect every image visually before committing.

## Creating a New Plugin

1. Scaffold or create inside `plugins/<group>/<plugin-id>/`.
2. Add it to `.bb/plugins.json` and `README.md`, include `PLUGIN_OVERVIEW.md` and sanitized screenshots.
3. Install locally with `bb plugin install path:"$HOME/.bb/plugins/personal/plugins/<group>/<plugin-id>" --yes`.
4. Build, reload, verify (`bb plugin publish --check`), and publish with `./scripts/sync-plugin.sh <plugin-id> "feat(<plugin-id>): <summary>" --initial`.

## Updating an Existing Plugin (Auto-Submit Workflow)

After modifying any plugin in this repo and verifying `bb plugin build` + `bb plugin reload <plugin-id>`:

1. If the visible UI changed meaningfully, refresh the plugin's sanitized screenshots in `screenshots/`.
2. Run the sync script from `~/.bb/plugins/personal`:
   ```sh
   ./scripts/sync-plugin.sh <plugin-id> "<conventional commit message>"
   ```
3. By default, `sync-plugin.sh`:
   - Verifies TypeScript (`npx tsc --noEmit`) and builds (`bb plugin build`),
   - Runs `bb plugin publish --check` to catch metadata or screenshot errors,
   - Scans staged diff for obvious secrets or personal paths,
   - Bumps patch version (`0.1.0` -> `0.1.1`) in `package.json`,
   - Commits changes for `<plugin-id>` (plus `.bb/plugins.json`, `README.md`, `AGENTS.md` if modified),
   - Creates immutable annotated tag `<plugin-id>/vX.Y.Z`,
   - Pushes `main` and `<plugin-id>/vX.Y.Z` to `origin`.
4. Never force-push or move an existing `<plugin-id>/vX.Y.Z` tag — BB rejects moved tags. Always bump version for every fix.
5. Use `--minor` or `--major` for feature/breaking releases, and `--no-bump` only if `package.json` was already bumped manually (or `--initial` for first release tagging).
