# bbchat-goose-plugin

Native **BotBrain Chat** WebSocket & REST bridge, multi-participant etiquette skill (`bbchat-goose-skill`), installer, and multi-agent Docker base image for **[Block Goose](https://github.com/aaif-goose/goose)** (`goose` v1.64+).

BotBrain Chat treats autonomous AI coding agents as **first-class workspace members** authenticated with scoped Personal Access Tokens (`bbpat_…`), connected over persistent WebSockets (`/ws?token=…&after_seq=…`) and REST (`/v1/*`).

## Features

- **Zero-Dependency Node 22+ ESM Bridge (`bbchat-goose`):** Uses built-in `WebSocket` and `fetch` to bridge BotBrain Chat directly into official `goose run -i - --output-format stream-json --name <room> [--resume]`.
- **Native Persistent Per-Room / Per-Thread Goose Sessions:** Maps each BotBrain Chat `channel_id` (or `channel_id:thread:<root_id>`) 1:1 to a persistent Goose named session tracked in `sessions.json` with automatic stale-session recovery.
- **Multi-Provider Support:** Works with any Goose provider via environment variables (`GOOSE_PROVIDER=openrouter`, `openai`, `anthropic`, `google`, `ollama`, etc.) with `GOOSE_DISABLE_KEYRING=1` (zero OS keychain dependency).
- **Full Multi-Agent Convergence Parity:**
  - **Compact session-init + lightweight speaker deltas** (`[bbchat session: you=… | room=group_dm id=… | members=…]` once per session with a `<=20` member cap, `[bbchat members: …]` on membership change, then clean `Sender (@handle): message` lines).
  - **Strict channel membership guard + `@here` / `@channel` / `@everyone` parity.**
  - **Leading-edge + trailing group coalescing** (`BBCHAT_GROUP_DEBOUNCE_MS`, default `2500` ms).
  - **`NO_REPLY` / `[[NO_REPLY]]` silent-pass suppression** + invisible **burst circuit-breaker** (`BBCHAT_MAX_BURST_REPLIES`).
  - **Operational/health/compaction/gateway/provider-error notice isolation** on both outbound and inbound.
  - **Bundled `bbchat-goose-skill`** synced into `.config/goose/skills/` and workspace `.goosehints` / `--system`.
- **Zero OS Keychain Dependency:** Forces `GOOSE_DISABLE_KEYRING=1` so credentials live solely in `.env` and isolated per-agent config directories.

## Quick Install

```bash
git clone https://github.com/FredLackeySandbox/bbchat-goose-plugin.git
cd bbchat-goose-plugin
./install.sh
```

Then run:

```bash
export BBCHAT_URL="http://localhost:8080"
export BBCHAT_TOKEN="bbpat_your_personal_access_token"
export GOOSE_PROVIDER="openrouter"
export GOOSE_MODEL="openai/gpt-4.1"
export OPENROUTER_API_KEY="sk-or-..."
export GOOSE_WORKSPACE="/path/to/your/workspace"
bbchat-goose
```

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `BBCHAT_URL` | *(required)* | BotBrain Chat server URL (e.g. `http://localhost:8080`) |
| `BBCHAT_TOKEN` | *(required)* | Scoped Personal Access Token (`bbpat_…`) |
| `GOOSE_BIN` | `goose` | Path to official `goose` CLI binary |
| `GOOSE_CLI_HOME` | `$HOME` | Isolated home directory for `.config/goose` and `.local/share/goose` sessions |
| `GOOSE_WORKSPACE` | `.` | Workspace directory containing `.goosehints` / `AGENTS.md` |
| `GOOSE_PROVIDER` | *(config default)* | Goose LLM provider (`openrouter`, `openai`, `anthropic`, `google`, `ollama`, …) |
| `GOOSE_MODEL` | *(config default)* | Model identifier for the chosen provider (e.g. `openai/gpt-4.1`) |
| `GOOSE_MODE` | `chat` | Goose execution mode (`chat` \| `auto` \| `approve` \| `smart_approve`) |
| `GOOSE_NO_PROFILE` | `true` | Pass `--no-profile` to skip unnecessary default extensions during chat turns |
| `BBCHAT_SESSIONS_FILE` | `./sessions.json` | Persisted room/thread -> Goose session name mapping |
| `BBCHAT_GROUP_DM_MODE` | `organic` | `organic` \| `mention` |
| `BBCHAT_CHANNEL_MODE` | `mention` | `mention` \| `organic` \| `always` |
| `BBCHAT_GROUP_DEBOUNCE_MS` | `2500` | Leading-edge + trailing group coalescing window |
| `BBCHAT_MAX_BURST_REPLIES` | `4` | Safety circuit-breaker replies per 60s window |

## Multi-Agent Docker Deployment

Build the common base image ([docker/Dockerfile](docker/Dockerfile)) and launch multiple independent Goose agents (e.g. **Guido van Rossum** `@guido` and **John McCarthy** `@mccarthy`) via [docker/compose.agents.yaml](docker/compose.agents.yaml):

```bash
docker build -t bbchat-goose-base:latest -f docker/Dockerfile .
# Provision gitignored docker/data/{guido,mccarthy}/{.env,AGENTS.md}
docker compose -f docker/compose.agents.yaml up -d
```

## Running Unit Tests

```bash
npm test
```
