/**
 * Native Block Goose CLI runner (`goose run -i - --output-format stream-json --name <room> [--resume]`).
 * Maps each BotBrain Chat room/thread 1:1 to a persistent Goose named session tracked in `sessions.json`.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { parseGooseStreamJson, toGooseSessionName } from "./core.mjs";

export class GooseClient {
  constructor({
    gooseBin = "goose",
    workspaceDir = process.cwd(),
    gooseHome = "",
    provider = "",
    model = "",
    gooseMode = "chat",
    noProfile = true,
    systemPrompt = "",
    sessionsFile = "",
    timeoutMs = 180_000,
  }) {
    this.gooseBin = gooseBin;
    this.workspaceDir = path.resolve(workspaceDir);
    this.gooseHome = gooseHome ? path.resolve(gooseHome) : "";
    this.provider = provider;
    this.model = model;
    this.gooseMode = gooseMode;
    this.noProfile = Boolean(noProfile);
    this.systemPrompt = systemPrompt;
    this.sessionsFile = sessionsFile;
    this.timeoutMs = timeoutMs;
    this.sessions = this.#loadSessions();
  }

  #loadSessions() {
    if (!this.sessionsFile || !fs.existsSync(this.sessionsFile)) return new Map();
    try {
      const raw = JSON.parse(fs.readFileSync(this.sessionsFile, "utf8"));
      return new Map(Object.entries(raw || {}));
    } catch {
      return new Map();
    }
  }

  #saveSessions() {
    if (!this.sessionsFile) return;
    fs.mkdirSync(path.dirname(this.sessionsFile), { recursive: true });
    fs.writeFileSync(
      this.sessionsFile,
      JSON.stringify(Object.fromEntries(this.sessions), null, 2) + "\n",
      "utf8",
    );
  }

  async verifyBinary() {
    const out = await this.#exec(["--version"], "", 15_000);
    return out.stdout.trim();
  }

  #exec(args, stdinText, timeoutMs = this.timeoutMs) {
    return new Promise((resolve, reject) => {
      const env = { ...process.env };
      if (this.gooseHome) {
        env.HOME = this.gooseHome;
        env.XDG_CONFIG_HOME = path.join(this.gooseHome, ".config");
        env.XDG_DATA_HOME = path.join(this.gooseHome, ".local", "share");
        env.XDG_STATE_HOME = path.join(this.gooseHome, ".local", "state");
      }
      // Keep Goose 100% keychain-free in containers and headless hosts
      env.GOOSE_DISABLE_KEYRING = env.GOOSE_DISABLE_KEYRING || "1";
      if (this.gooseMode && !env.GOOSE_MODE) {
        env.GOOSE_MODE = this.gooseMode;
      }

      const child = spawn(this.gooseBin, args, {
        cwd: this.workspaceDir,
        env,
        stdio: ["pipe", "pipe", "pipe"],
      });

      let stdout = "";
      let stderr = "";
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);

      child.stdout.on("data", (chunk) => {
        stdout += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString("utf8");
      });

      child.on("error", (err) => {
        clearTimeout(timer);
        reject(err);
      });

      child.on("close", (code) => {
        clearTimeout(timer);
        if (timedOut) {
          reject(new Error(`goose timed out after ${timeoutMs}ms`));
          return;
        }
        resolve({ code: code ?? 0, stdout, stderr });
      });

      if (stdinText) {
        child.stdin.write(stdinText);
      }
      child.stdin.end();
    });
  }

  #buildArgs(sessionName, isResume) {
    const args = ["run", "-i", "-", "--output-format", "stream-json", "--name", sessionName];
    if (isResume) {
      args.push("--resume");
    }
    if (this.noProfile) {
      args.push("--no-profile");
    }
    if (this.provider) {
      args.push("--provider", this.provider);
    }
    if (this.model) {
      args.push("--model", this.model);
    }
    if (this.systemPrompt) {
      args.push("--system", this.systemPrompt);
    }
    return args;
  }

  async promptRoom(roomKey, promptText) {
    const existing = this.sessions.get(roomKey);
    const sessionName = existing || toGooseSessionName(roomKey);

    const runOnce = async (name, resume) => {
      const res = await this.#exec(this.#buildArgs(name, resume), promptText);
      const parsed = parseGooseStreamJson(res.stdout);
      if (res.code !== 0 && !parsed.reply) {
        const detail = parsed.error || res.stderr.trim() || res.stdout.trim();
        throw new Error(`goose exited ${res.code}: ${detail.slice(0, 300)}`);
      }
      if (parsed.error && !parsed.reply) {
        throw new Error(`goose error: ${parsed.error}`);
      }
      return parsed;
    };

    try {
      const parsed = await runOnce(sessionName, Boolean(existing));
      if (!existing) {
        this.sessions.set(roomKey, sessionName);
        this.#saveSessions();
      }
      return { sessionName, sessionId: parsed.sessionId || sessionName, reply: parsed.reply };
    } catch (err) {
      if (!existing) throw err;
      // Stale/deleted Goose session -> recover cleanly with a fresh named session
      const freshName = `${toGooseSessionName(roomKey)}-${Date.now().toString(36)}`;
      this.sessions.delete(roomKey);
      this.#saveSessions();
      const parsed = await runOnce(freshName, false);
      this.sessions.set(roomKey, freshName);
      this.#saveSessions();
      return { sessionName: freshName, sessionId: parsed.sessionId || freshName, reply: parsed.reply };
    }
  }
}
