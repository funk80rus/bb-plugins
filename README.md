# bb-plugins

Personal collection of plugins for [BB](https://getbb.app), organized by functional subgroup and indexed via `.bb/plugins.json`.

## Plugins

### Workspace (`plugins/workspace/`)
| Plugin | ID | Description | Install |
|---|---|---|---|
| **My BB** | `my-bb` | Manage your whole BB setup on one page: plugins, skills, agents, MCP, automations, interface switches, and a change log. ([screenshots](./plugins/workspace/my-bb/README.md#screenshots)) | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin my-bb` |
| **Focus Hub** | `focus-hub` | Organize BB threads into Focus, Projects, and History tabs with auto-archive, quick completion, custom icons, and an inline usage bar. ([screenshot](./plugins/workspace/focus-hub/README.md#screenshots)) | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin focus-hub` |
| **Chat** | `my-chat` | Keep quick talks and research in a dedicated Chat sidebar section with a Canvas tab and a custom New thread greeting. ([screenshot](./plugins/workspace/my-chat/README.md#screenshots)) | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin my-chat` |
| **Personal** | `personal-space` | Experimental Personal section: a read-only Google Calendar month view and trip cards with a fun route, day-by-day timeline, budget and a private chat per trip that records what you tell it. ([screenshot](./plugins/workspace/personal-space/README.md#screenshots)) | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin personal-space` |
| **Subagent models** | `subagent-models` | Choose which models from your providers agents may use for subagents; bb rejects any other model. Edited in My BB. ([screenshot](./plugins/workspace/subagent-models/README.md#screenshots)) | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin subagent-models` |

### Creative (`plugins/creative/`)
| Plugin | ID | Description | Install |
|---|---|---|---|
| **Image Canvas** | `image-canvas` | Work with generated images on a touch-friendly infinite canvas and inline chat galleries with automatic edit and variation lineage. ([screenshot](./plugins/creative/image-canvas/README.md#screenshots)) | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin image-canvas` |

### Mobile (`plugins/mobile/`)
| Plugin | ID | Description | Install |
|---|---|---|---|
| **Mobile Shell** | `mobile-shell` | Complete phone-first layout for BB: fixed bottom navigation bar, full-width sidebar, compact pill composer with folder settings bottom sheet, floating header, and mobile thread completion labels — all via 8 independent switches. ([screenshots](./plugins/mobile/mobile-shell/README.md#screenshots)) | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin mobile-shell` |

> **Note:** Previously separate `mobile-composer` and `mobile-thread-menu` plugins were consolidated into `mobile-shell` (starting with `mobile-shell/v0.3.0`) as independent `composerSheet` and `threadMenuCompletion` toggles.

### Safety (`plugins/safety/`)
| Plugin | ID | Description | Install |
|---|---|---|---|
| **Approval Explainer** | `approval-explainer` | Explain what a command does, why the agent needs it, and its risk level directly inside BB approval popups. ([screenshot](./plugins/safety/approval-explainer/README.md#screenshots)) | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin approval-explainer` |
| **SkillSpector** | `skill-spector` | Check agent skills for security risks before you install them, with NVIDIA's open-source SkillSpector scanner. ([screenshot](./plugins/safety/skill-spector/README.md#screenshots)) | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin skill-spector` |

### Discovery (`plugins/discovery/`)
| Plugin | ID | Description | Install |
|---|---|---|---|
| **Marketplace Links** | `marketplace-links` | Turn plugin titles in Browse plugins into direct links to their official BB Marketplace pages. ([screenshot](./plugins/discovery/marketplace-links/README.md#screenshots)) | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin marketplace-links` |
| **Crossroads** | `crossroads` | Follow BB plugin authors on GitHub to track their published plugins, work-in-progress repos, and release feed. ([screenshot](./plugins/discovery/crossroads/README.md#screenshots)) | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin crossroads` |

## Versioning & Releases

Each plugin is released independently using prefixed semver tags:

```text
<plugin-id>/vX.Y.Z
```

Example:

```sh
bb plugin install git:https://github.com/funk80rus/bb-plugins.git@^0.3.0 --plugin mobile-shell --tag-prefix mobile-shell/
```

## Syncing Updates

Local development runs directly from `~/.bb/plugins/personal`. Use `./scripts/sync-plugin.sh` to typecheck, build, validate marketplace metadata (`bb plugin publish --check`), scan diffs for secrets/local paths, bump version, commit, tag, and push updates to GitHub. See [AGENTS.md](./AGENTS.md) for screenshot and privacy guidelines.
