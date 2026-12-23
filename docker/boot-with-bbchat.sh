#!/usr/bin/env bash
set -euo pipefail

AGENT_ROOT="/agent-data"
WORKSPACE="${GOOSE_WORKSPACE:-$AGENT_ROOT/workspace}"
GOOSE_HOME_DIR="${GOOSE_CLI_HOME:-$AGENT_ROOT/goose-home}"

mkdir -p \
  "$WORKSPACE" \
  "$GOOSE_HOME_DIR/.config/goose/skills/bbchat-goose-skill" \
  "$GOOSE_HOME_DIR/.local/share/goose" \
  "$GOOSE_HOME_DIR/.local/state/goose"

# Sync bundled bbchat-goose-skill into Goose skills directory
cp /opt/bbchat-goose/skills/bbchat-goose-skill/SKILL.md \
   "$GOOSE_HOME_DIR/.config/goose/skills/bbchat-goose-skill/SKILL.md"

# Compose workspace .goosehints from agent persona + BotBrain Chat etiquette skill
{
  if [[ -f "$AGENT_ROOT/AGENTS.md" ]]; then
    cat "$AGENT_ROOT/AGENTS.md"
    printf "\n\n"
  fi
  cat /opt/bbchat-goose/skills/bbchat-goose-skill/SKILL.md
} > "$WORKSPACE/.goosehints"

export HOME="$GOOSE_HOME_DIR"
export XDG_CONFIG_HOME="$GOOSE_HOME_DIR/.config"
export XDG_DATA_HOME="$GOOSE_HOME_DIR/.local/share"
export XDG_STATE_HOME="$GOOSE_HOME_DIR/.local/state"
export GOOSE_CLI_HOME="$GOOSE_HOME_DIR"
export GOOSE_DISABLE_KEYRING=1

cd "$WORKSPACE"
exec bbchat-goose
