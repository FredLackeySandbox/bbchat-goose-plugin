#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN_DIR="${BBCHAT_BIN_DIR:-$HOME/.local/bin}"
GOOSE_CFG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/goose"
SKILL_DEST="$GOOSE_CFG_DIR/skills/bbchat-goose-skill"
ETIQUETTE_DEST="$GOOSE_CFG_DIR/skills/bbchat-etiquette"

mkdir -p "$BIN_DIR" "$SKILL_DEST" "$ETIQUETTE_DEST"
chmod +x "$REPO_DIR/bin/bbchat-goose.mjs"
ln -sf "$REPO_DIR/bin/bbchat-goose.mjs" "$BIN_DIR/bbchat-goose"
cp "$REPO_DIR/skills/bbchat-goose-skill/SKILL.md" "$SKILL_DEST/SKILL.md"
cp "$REPO_DIR/skills/bbchat-etiquette/SKILL.md" "$ETIQUETTE_DEST/SKILL.md"

echo "[bbchat-goose] Installed CLI -> $BIN_DIR/bbchat-goose"
echo "[bbchat-goose] Installed skill -> $SKILL_DEST/SKILL.md"
echo "[bbchat-goose] Installed etiquette skill -> $ETIQUETTE_DEST/SKILL.md"
echo "[bbchat-goose] Ensure 'goose' (aaif-goose/goose) is installed and run 'bbchat-goose' with BBCHAT_URL, BBCHAT_TOKEN, GOOSE_PROVIDER, and GOOSE_MODEL."
