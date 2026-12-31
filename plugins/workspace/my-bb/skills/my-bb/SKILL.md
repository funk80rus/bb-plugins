---
name: my-bb
description: Change the look or layout of the user's bb or of an installed bb plugin so that each change gets an on/off switch in My BB, and log customizations. Use before restyling, hiding, moving or resizing anything in bb's interface, and after you change this bb for the user, such as installing or removing a plugin or skill, switching or authoring a theme, or changing layout, shortcuts, settings or custom instructions. Also use when the user asks what they have customized in bb, or wants a change switched off.
---

# My BB

My BB (sidebar page) shows the user's plugins, skills and interface changes
live from bb, plus a change log.

## Interface changes get a switch

Every interface change must appear as a switch under My BB → Interface:
**General** for bb itself and the plugins that ship with it, **Plugins** for
plugins the user installed. Use the first way that fits:

1. **A bb setting or shortcut** (`bb settings ui set …`): just set it. It shows
   up by itself under General. Then log it.
2. **A setting of an installed plugin** (`bb plugin config <id> set …`): just
   set it. It shows up by itself under Plugins. Then log it.
3. **Anything else visual:** add CSS. This also logs the change, so do not log
   it again.

   ```
   bb my-bb add-style "Narrower sidebar rows" --css '<css>' --details "Rows are 28px high"
   bb my-bb add-style "Square user bubbles" --plugin beautiful-chat --css '<css>'
   ```

One change per style, so each can be switched alone. Inspect the live page for
selectors, and prefer stable attributes over generated class names. Do not edit
an installed plugin's files: an update overwrites them, and there is no switch.
If CSS cannot do it, tell the user before choosing another way.

```
bb my-bb interface                    # ids, and what is on or off
bb my-bb switch <id> on|off
bb my-bb remove-style <style:id>      # deletes it for good
```

Off puts bb's default back and keeps the user's value for switching on again.
Theme and custom instructions have their own controls on the General page.

## The user's skills

Save a version before you edit or replace a skill the user owns, so they can
roll it back in My BB → My skills. A plugin's skills have no versions.

```
bb my-bb save-version <skill-name>
bb my-bb save-version <skill-name> --label 4.0          # name it; named versions are never dropped
bb my-bb save-version <skill-name> --from <folder> --label 3.1   # keep an older copy as a version
```

The user switches versions in the skill's card (Versions tab). One version is
active: its files are in the skill's folder, so the chat command stays the same
and runs the version chosen there. Switching saves the files there first.

```
bb my-bb versions <skill-name>                 # * marks the active one
bb my-bb use-version <skill-name> <name|id>    # switch, as the card does
```

Do not delete a skill's folder yourself: the trash button in My BB keeps it
restorable. Ask the user to press it.

## The user's agents

Roles belong to the Agent Roles plugin; My BB → Agents shows the same ones. The
user picks one with `@` in a message. To hand work to a role, use `bb role`
(see the agent-roles skill).

## Automations after a bb update

An automation that must run only when bb was updated does not need a frequent
schedule. Give it a rare one as a backup, then:

```
bb my-bb after-update <automation-id> on|off
```

## Model, permissions and interval of an automation

My BB → Automations lets the user pick each automation's model and permission
mode, and set an "every N minutes or hours" interval (saved as cron in the
automation's timezone). An agent automation keeps its model and permission mode
in its own fields. A script picks no model, so a script that starts agent
threads must take both from these variables and pass them to `bb thread spawn`
as `--provider`, `--model`, `--reasoning-level`, `--service-tier` and
`--permission-mode`:

```
BB_AUTOMATION_PROVIDER  BB_AUTOMATION_MODEL
BB_AUTOMATION_REASONING BB_AUTOMATION_SERVICE_TIER
BB_AUTOMATION_PERMISSION_MODE
```

Skip the empty ones, except `--permission-mode`. Providers support different
modes (OpenCode has no `auto`), and an unsupported one fails the spawn. So
never hard-code it: use the variable when the provider lists that mode in
`bb provider list --json` (`capabilities.permissionModes`), else `auto` when
listed, else `accept-edits`.

Set the first three when you create it (`--env-json`), so the pickers appear in
My BB. Without them My BB shows no picker for that script.

## Context window per provider

My BB → Providers sets the context window of Claude Code, Codex, OpenCode and
Antigravity, for all models of a provider or for one model. It changes nothing
in the providers' own config files: the value is passed to the provider's CLI
when a thread starts, resumes or takes a turn. Reset returns a model to the
provider's default. Antigravity's value (`AGY_CLI_AUTO_COMPACT_OVERRIDE`) is not
yet confirmed to work in `agy acp`. Check what a thread got in its
`provider.env-resolved` events.

## MCP server updates

`bb my-bb mcp-updates [--refresh] [--json]` shows the installed and latest
version of each local server in `~/.agents/mcp/servers.json`. It only checks.
A server installed from a downloaded folder needs its source in that file:
`"updates": {"git": "<repository url>"}` or `{"pypi": "<package>"}`. When you
add such a server, add it too.

## Local models

`bb my-bb local-models [--refresh] [--json]` lists models in `~/AI/Models`
(configurable via `localModelsDir`) using `models.json` and checks for upstream
updates (Hugging Face, Git, PyPI). When installing a new local model, add an
entry in `~/AI/Models/models.json` with `name`, `url` (the original source URL
where the model was downloaded from), `folder`, `task`, `runtime`, `skills`,
`installedVersion`, and `updates` (`huggingface`, `git`, or `pypi`).
My BB → Local models links each model's title to its source URL, opens the model
folder in Finder from the folder icon, displays disk size, linked skills, update
status, and allows removing a model folder safely.

## Change log

The log adds what bb cannot know: what was done and why. After any other
customization works, log it once:

```
bb my-bb log "Added the My BB page" --details "Plugin my-bb. Source: <path>. Undo: bb plugin disable my-bb"
```

- Write the title in the user's language, as one outcome.
- In `--details`, give where the change lives and how to undo it.
- Never put secrets in the log.
- Log finished changes only, not experiments you reverted.

`bb my-bb list` prints the latest 50 entries. `bb my-bb remove <id>` deletes an
entry; it does not undo the change itself.
