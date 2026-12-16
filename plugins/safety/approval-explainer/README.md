# Approval Explainer

Inline shell-command risk badges and explanations directly inside [BB](https://getbb.app) command approval popups.

## Screenshots

![Approval Explainer inline card inside BB command approval popup](./screenshots/approval-explainer-card.png)

## What it does

- Classifies commands by impact (safe, caution, high risk) and adds concise tags (`удаление файлов`, `сборка проекта`, etc.).
- Explains **what the command does**, **why the agent needs it**, and highlights destructive or irreversible flags before you approve.
- Optionally enriches local rule-based analysis with AI context while redacting obvious secrets and tokens.

## Settings

Toggle `enabled`, `aiEnrichment`, and `aiProvider` in plugin settings or **My BB → Interface → Plugins**.
