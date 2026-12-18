#!/usr/bin/env bash
set -euo pipefail

# Sync a single BB plugin update to GitHub:
# 1. Typecheck & build the plugin
# 2. Bump patch version (unless --no-bump or --initial)
# 3. Scan diff for obvious secrets/local paths
# 4. Commit plugin changes (+ .bb/plugins.json & README.md if modified)
# 5. Create immutable tag <plugin-id>/vX.Y.Z
# 6. Push main and tag to origin

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

usage() {
  echo "Usage: $0 <plugin-id> \"<commit message>\" [--minor | --major | --no-bump | --initial | --dry-run]"
  exit 1
}

if [ $# -lt 2 ]; then
  usage
fi

PLUGIN_ID="$1"
COMMIT_MSG="$2"
shift 2

BUMP_MODE="patch"
DRY_RUN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --minor) BUMP_MODE="minor" ;;
    --major) BUMP_MODE="major" ;;
    --no-bump|--initial) BUMP_MODE="none" ;;
    --dry-run) DRY_RUN=1 ;;
    *) echo "Unknown option: $1"; usage ;;
  esac
  shift
done

# Resolve plugin path from .bb/plugins.json
REL_PATH="$(node -e '
const fs = require("fs");
const manifest = JSON.parse(fs.readFileSync(".bb/plugins.json", "utf8"));
const entry = manifest.plugins.find((p) => p.name === process.argv[1]);
if (!entry) process.exit(1);
console.log(entry.source.replace(/^\.\//, ""));
' "$PLUGIN_ID" 2>/dev/null || true)"

if [ -z "$REL_PATH" ] || [ ! -d "$REPO_ROOT/$REL_PATH" ]; then
  echo "Error: plugin '$PLUGIN_ID' not found in .bb/plugins.json" >&2
  exit 1
fi

PLUGIN_DIR="$REPO_ROOT/$REL_PATH"
echo "==> Plugin: $PLUGIN_ID ($REL_PATH)"

# Check if there are changes to sync (unless --initial)
if [ "$BUMP_MODE" != "none" ]; then
  if [ -z "$(git status --porcelain -- "$REL_PATH" .bb/plugins.json README.md)" ]; then
    echo "No changes detected in $REL_PATH — nothing to commit."
    exit 0
  fi
fi

# 1. Typecheck if tsconfig.json exists
if [ -f "$PLUGIN_DIR/tsconfig.json" ]; then
  echo "==> Typechecking $PLUGIN_ID..."
  (cd "$PLUGIN_DIR" && npx --no-install tsc --noEmit)
fi

# 2. Build plugin
echo "==> Building $PLUGIN_ID..."
bb plugin build "$PLUGIN_DIR"

# 2b. Check marketplace listing metadata & screenshots (fail on errors only)
echo "==> Checking marketplace metadata for $PLUGIN_ID..."
PUBLISH_CHECK="$(cd "$PLUGIN_DIR" && bb plugin publish --check 2>&1 || true)"
if echo "$PUBLISH_CHECK" | grep -E '^error \[' >/dev/null 2>&1; then
  echo "$PUBLISH_CHECK" >&2
  echo "Error: bb plugin publish --check reported errors for $PLUGIN_ID! Aborting." >&2
  exit 1
fi

# 3. Bump version in package.json if requested
NEW_VERSION="$(node -e '
const fs = require("fs");
const path = process.argv[1];
const mode = process.argv[2];
const pkg = JSON.parse(fs.readFileSync(path, "utf8"));
const parts = String(pkg.version || "0.1.0").split(".").map((n) => parseInt(n, 10));
if (parts.length !== 3 || parts.some(Number.isNaN)) {
  throw new Error("Invalid semver version: " + pkg.version);
}
if (mode === "patch") parts[2] += 1;
else if (mode === "minor") { parts[1] += 1; parts[2] = 0; }
else if (mode === "major") { parts[0] += 1; parts[1] = 0; parts[2] = 0; }
const next = parts.join(".");
// --dry-run only reports the next version; package.json stays untouched.
if (mode !== "none" && process.argv[3] !== "1") {
  pkg.version = next;
  fs.writeFileSync(path, JSON.stringify(pkg, null, 2) + "\n", "utf8");
}
console.log(next);
' "$PLUGIN_DIR/package.json" "$BUMP_MODE" "$DRY_RUN")"

TAG="${PLUGIN_ID}/v${NEW_VERSION}"
echo "==> Target version: $NEW_VERSION (tag: $TAG)"

# Verify tag does not already exist (tags are immutable in BB!)
if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null 2>&1; then
  echo "Error: tag $TAG already exists! Bump the version instead of moving an existing tag." >&2
  exit 1
fi

# Re-build after version bump so dist metadata matches package.json version
if [ "$BUMP_MODE" != "none" ] && [ "$DRY_RUN" -eq 0 ]; then
  bb plugin build "$PLUGIN_DIR"
fi

# 4. Paths that go into the release commit (+ root index/README/AGENTS if modified)
RELEASE_PATHS=("$REL_PATH")
for f in .bb/plugins.json README.md AGENTS.md; do
  [ -n "$(git status --porcelain -- "$f")" ] && RELEASE_PATHS+=("$f")
done

# 5. Secret & personal path guard on the release diff.
# --dry-run stages nothing: it checks the working tree against HEAD instead,
# so files the user staged before running the script stay staged.
SECRET_RE='^\+.*(gho_[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|/Users/[A-Za-z0-9._-]+/)'
LOCK_EXCLUDES=(':!package-lock.json' ':!*package-lock.json')
if [ "$DRY_RUN" -eq 1 ]; then
  RELEASE_DIFF="$(git diff HEAD -- "${RELEASE_PATHS[@]}" "${LOCK_EXCLUDES[@]}")"
  while IFS= read -r f; do
    [ -n "$f" ] && RELEASE_DIFF+=$'\n'"$(git diff --no-index -- /dev/null "$f" || true)"
  done < <(git ls-files --others --exclude-standard -- "${RELEASE_PATHS[@]}" "${LOCK_EXCLUDES[@]}")
else
  git add -- "${RELEASE_PATHS[@]}"
  RELEASE_DIFF="$(git diff --cached -- . "${LOCK_EXCLUDES[@]}")"
fi
if echo "$RELEASE_DIFF" | grep -E "$SECRET_RE" >/dev/null 2>&1; then
  echo "Error: potential secret or personal home path detected in release diff! Aborting." >&2
  # Unstage only what this script staged.
  [ "$DRY_RUN" -eq 0 ] && git reset --quiet -- "${RELEASE_PATHS[@]}"
  exit 1
fi

if [ "$DRY_RUN" -eq 1 ]; then
  echo "==> [dry-run] Would commit: $COMMIT_MSG"
  echo "==> [dry-run] Would tag: $TAG"
  echo "==> [dry-run] Would bump package.json to $NEW_VERSION (not written)"
  git status -s -- "${RELEASE_PATHS[@]}"
  exit 0
fi

# 6. Commit & Tag
if ! git diff --cached --quiet; then
  git commit -m "$COMMIT_MSG"
fi
git tag -a "$TAG" -m "Release $PLUGIN_ID v$NEW_VERSION"

# 7. Push to origin if configured
if git remote get-url origin >/dev/null 2>&1; then
  echo "==> Pushing main and $TAG to origin..."
  git push origin main
  git push origin "$TAG"
  echo "==> Done: $PLUGIN_ID v$NEW_VERSION pushed!"
else
  echo "==> Committed and tagged $TAG locally (no 'origin' remote configured yet)."
fi
