# bb-plugins

Personal collection of plugins for [BB](https://getbb.app), organized by functional subgroup and indexed via `.bb/plugins.json`.

## Plugins

### Workspace (`plugins/workspace/`)
| Plugin | ID | Description | Install |
|---|---|---|---|
| **My BB** | `my-bb` | Manage your whole BB setup on one page: plugins, skills, agents, MCP, automations, interface switches, and a change log. | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin my-bb` |
| **Focus Hub** | `focus-hub` | Organize BB threads into Focus, Projects, and History tabs with auto-archive, quick completion, custom icons, and an inline usage bar. | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin focus-hub` |
| **Chat** | `my-chat` | Keep quick talks and research in a dedicated Chat sidebar section with a Canvas tab and a custom New thread greeting. | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin my-chat` |

### Creative (`plugins/creative/`)
| Plugin | ID | Description | Install |
|---|---|---|---|
| **Image Canvas** | `image-canvas` | Work with generated images on a touch-friendly infinite canvas and inline chat galleries with automatic edit and variation lineage. | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin image-canvas` |

### Mobile (`plugins/mobile/`)
| Plugin | ID | Description | Install |
|---|---|---|---|
| **Mobile Composer** | `mobile-composer` | Move composer pickers behind a gear button and full-screen menu on phone screens. | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin mobile-composer` |
| **Mobile Thread Menu** | `mobile-thread-menu` | Show Mark as done and Restore to Focus actions in the open session header menu on phones. | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin mobile-thread-menu` |
| **Mobile Shell** | `mobile-shell` | Add an iOS-style bottom navigation bar, wider sidebar, compact pill composer, and clean floating header on phones. | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin mobile-shell` |

### Safety (`plugins/safety/`)
| Plugin | ID | Description | Install |
|---|---|---|---|
| **Approval Explainer** | `approval-explainer` | Explain what a command does, why the agent needs it, and its risk level directly inside BB approval popups. | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin approval-explainer` |

### Discovery (`plugins/discovery/`)
| Plugin | ID | Description | Install |
|---|---|---|---|
| **Marketplace Links** | `marketplace-links` | Turn plugin titles in Browse plugins into direct links to their official BB Marketplace pages. | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin marketplace-links` |
| **Crossroads** | `crossroads` | Follow BB plugin authors on GitHub to track their published plugins, work-in-progress repos, and release feed. | `bb plugin install git:https://github.com/funk80rus/bb-plugins.git@main --plugin crossroads` |

## Versioning & Releases

Each plugin is released independently using prefixed semver tags:

```text
<plugin-id>/vX.Y.Z
```

Example:

```sh
bb plugin install git:https://github.com/funk80rus/bb-plugins.git@^0.1.0 --plugin image-canvas --tag-prefix image-canvas/
```

## Syncing Updates

Local development runs directly from `~/.bb/plugins/personal`. Use `./scripts/sync-plugin.sh` to validate, build, bump patch version, commit, tag, and push updates to GitHub.
