import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { CLIENT_ID } from "../src/bridge.mjs";
import {
  BurstGuard,
  GroupCoalescer,
  buildWsHelloFrame,
  cleanReplyText,
  computeStaggerDelayMs,
  createInstallationIdStore,
  extractMentionedHandles,
  extractReactionDirective,
  formatRoomContext,
  generateInstallationId,
  isDirectMention,
  isInternalNotice,
  isMentioned,
  isSilentNoReply,
  markdownToRichText,
  normalizeInstallationId,
  parseGooseStreamJson,
  toGooseSessionName,
} from "../src/core.mjs";

describe("bbchat-goose core", () => {
  it("suppresses NO_REPLY variants and strips <think> tags", () => {
    assert.equal(isSilentNoReply("NO_REPLY"), true);
    assert.equal(isSilentNoReply("[[NO_REPLY]]"), true);
    assert.equal(isSilentNoReply("  `NO_REPLY`  "), true);
    assert.equal(isSilentNoReply("<think>stay quiet</think>\nNO_REPLY"), true);
    assert.equal(isSilentNoReply("   "), true);
    assert.equal(isSilentNoReply("Hello Alice!"), false);
    assert.equal(cleanReplyText("<think>plan</think>Hello!"), "Hello!");
  });

  it("suppresses compaction, health, gateway, and provider error notices without false positives", () => {
    assert.equal(isInternalNotice("Compressing context..."), true);
    assert.equal(isInternalNotice("Compressing context...\n\nContext compacted."), true);
    assert.equal(isInternalNotice("Unable to compact context."), true);
    assert.equal(isInternalNotice("⚠️ Hermes is shutting down — your current task will be interrupted."), true);
    assert.equal(isInternalNotice("♻️ Gateway online — Hermes is back and ready."), true);
    assert.equal(
      isInternalNotice("⚠️ Error: Cannot reach the model provider at https://openrouter.ai.\nDetail"),
      true,
    );
    assert.equal(
      isInternalNotice("The model request failed. Check the provider configuration or service status."),
      true,
    );
    assert.equal(isInternalNotice("Compressing context in Python AST transforms is neat."), false);
    assert.equal(isInternalNotice("Good morning!"), false);
  });

  it("parses Goose run --output-format stream-json NDJSON cleanly", () => {
    const sample = [
      '{"type":"message","message":{"id":"m1","role":"assistant","created":1735000000,"content":[{"type":"text","text":"Let me check..."},{"type":"toolRequest","id":"t1","toolCall":{"status":"success","value":{"name":"read","arguments":{}}}}]}}',
      '{"type":"message","message":{"id":"m2","role":"user","created":1735000001,"content":[{"type":"toolResponse","id":"t1","toolResult":{"status":"success","value":[]}}]}}',
      '{"type":"message","message":{"id":"m3","role":"assistant","created":1735000002,"content":[{"type":"text","text":"Hello "}]}}',
      '{"type":"message","message":{"id":"m3","role":"assistant","created":1735000002,"content":[{"type":"text","text":"from Goose!"}]}}',
      '{"type":"complete","total_tokens":128}',
    ].join("\n");
    const parsed = parseGooseStreamJson(sample);
    assert.equal(parsed.reply, "Hello from Goose!");
    assert.equal(parsed.error, "");

    const silent = parseGooseStreamJson(
      '{"type":"message","message":{"id":"m4","role":"assistant","content":[{"type":"text","text":"NO_REPLY"}]}}\n{"type":"complete"}',
    );
    assert.equal(isSilentNoReply(silent.reply), true);

    const err = parseGooseStreamJson('{"type":"error","error":"Invalid API key"}');
    assert.equal(err.error, "Invalid API key");
    assert.equal(toGooseSessionName("chan-1:thread:root-2"), "bbchat-chan-1_thread_root-2");
  });

  it("builds BotBrain RichText AST and distinguishes direct vs broadcast mentions", () => {
    const doc = markdownToRichText("*Bold* `code` _italic_\n- item 1");
    assert.equal(doc.blocks.length, 2);
    assert.deepEqual(extractMentionedHandles("Hey @Guido and @mccarthy"), ["guido", "mccarthy"]);
    assert.equal(isDirectMention("Ping @guido", "guido"), true);
    assert.equal(isDirectMention("Ping", "guido", { user_id: "u-3" }, "u-3"), true);
    assert.equal(isDirectMention("Ping @here roll call", "guido"), false);
    assert.equal(isDirectMention("Ping @channel update", "guido"), false);
    assert.equal(isDirectMention("Ping @everyone update", "guido"), false);
    assert.equal(isMentioned("Ping @guido", "guido"), true);
    assert.equal(isMentioned("Ping @here roll call", "guido"), true);
    assert.equal(isMentioned("Ping @channel update", "guido"), true);
    assert.equal(isMentioned("Ping @mccarthy", "guido"), false);
  });

  it("computes stagger delays and renders Read-the-Room roomUpdateLines & activeTypers", () => {
    assert.equal(computeStaggerDelayMs({ isDirect: true, isDirectMention: false }), 0);
    assert.equal(computeStaggerDelayMs({ isDirect: false, isDirectMention: true }), 0);
    assert.equal(
      computeStaggerDelayMs({ isDirect: false, isDirectMention: false, recentlyParticipated: true, random: () => 0 }),
      1200,
    );
    assert.equal(
      computeStaggerDelayMs({ isDirect: false, isDirectMention: false, recentlyParticipated: true, random: () => 1 }),
      3500,
    );
    assert.equal(
      computeStaggerDelayMs({ isDirect: false, isDirectMention: false, recentlyParticipated: false, random: () => 0.5 }),
      6000,
    );

    const updatedCtx = formatRoomContext({
      selfName: "Guido van Rossum",
      selfHandle: "guido",
      channelId: "ch-1",
      channelKind: "group_direct",
      senderLabel: "Alice (@alice)",
      body: "Hello team!",
      roomUpdateLines: ["- John McCarthy (@mccarthy): Hello Alice!"],
      activeTypers: ["Grace Hopper (@grace)"],
      isSessionInit: false,
    });
    assert.match(updatedCtx, /\[room activity while you waited\]/);
    assert.match(updatedCtx, /- John McCarthy \(@mccarthy\): Hello Alice!/);
    assert.match(updatedCtx, /\[etiquette check: if a teammate already covered this, react with \[\[REACT:👍\]\] or output NO_REPLY instead of repeating them\.\]/);
    assert.match(updatedCtx, /\[currently typing: Grace Hopper \(@grace\)\]/);
  });

  it("formats compact session-init + lightweight delta prompts and coalesces bursts", async () => {
    const initCtx = formatRoomContext({
      selfName: "Guido van Rossum",
      selfHandle: "guido",
      channelId: "01a2a281-d198-73ac-94c5-63023ea12a16",
      channelKind: "group_direct",
      channelName: "Guido van Rossum, John McCarthy",
      participants: ["Alice (@alice)", "Guido van Rossum (@guido)", "John McCarthy (@mccarthy)"],
      senderLabel: "Alice (@alice)",
      mentionedHandles: [],
      body: "Hi team!",
      isSessionInit: true,
    });
    assert.equal(
      initCtx,
      "[bbchat session: you=Guido van Rossum (@guido) | room=group_dm id=01a2a281-d198-73ac-94c5-63023ea12a16 | members=Alice (@alice), Guido van Rossum (@guido), John McCarthy (@mccarthy)]\nAlice (@alice): Hi team!",
    );

    const deltaCtx = formatRoomContext({
      selfName: "Guido van Rossum",
      selfHandle: "guido",
      channelId: "01a2a281-d198-73ac-94c5-63023ea12a16",
      channelKind: "group_direct",
      participants: ["Alice (@alice)", "Guido van Rossum (@guido)", "John McCarthy (@mccarthy)"],
      senderLabel: "John McCarthy (@mccarthy)",
      body: "Good morning!",
      isSessionInit: false,
      membersUpdated: false,
    });
    assert.equal(deltaCtx, "John McCarthy (@mccarthy): Good morning!");

    const largeRoom = formatRoomContext({
      selfName: "Guido van Rossum",
      selfHandle: "guido",
      channelId: "01a2a281-0000-0000-0000-000000000009",
      channelKind: "public",
      channelName: "general",
      participants: Array.from({ length: 25 }, (_, i) => `User ${i} (@u${i})`),
      senderLabel: "Alice (@alice)",
      mentionedHandles: ["guido"],
      body: "@guido thoughts?",
      isSessionInit: true,
    });
    assert.match(largeRoom, /room=#general id=01a2a281-0000-0000-0000-000000000009 \| members=25 members\]/);
    assert.match(largeRoom, /\[mentions: @guido\]/);

    const batches = [];
    const coalescer = new GroupCoalescer(50, (_k, items) => batches.push(items));
    coalescer.push("r1", "m1", { urgent: true, delayMs: 0 });
    assert.equal(batches.length, 1);
    coalescer.push("r2", "m2", { urgent: false, delayMs: 40 });
    coalescer.push("r2", "m3", { urgent: false, delayMs: 40 });
    assert.equal(batches.length, 1);
    await new Promise((r) => setTimeout(r, 85));
    assert.equal(batches.length, 2);
    assert.deepEqual(batches[1], ["m2", "m3"]);
    coalescer.clear();

    const guard = new BurstGuard(2, 10_000);
    assert.equal(guard.allow("r1", 1000), true);
    assert.equal(guard.allow("r1", 2000), true);
    assert.equal(guard.allow("r1", 3000), false);
  });

  it("extracts [[REACT:...]] directives cleanly and respects busy/typing holds in coalescer", async () => {
    const r1 = extractReactionDirective("[[REACT:👍]]");
    assert.deepEqual(r1.reaction, { emoji: "👍", shortcode: "thumbsup" });
    assert.equal(r1.remainingText, "");

    const r2 = extractReactionDirective("[[REACT:white_check_mark]]");
    assert.deepEqual(r2.reaction, { emoji: "✅", shortcode: "white_check_mark" });
    assert.equal(r2.remainingText, "");

    const r3 = extractReactionDirective("Normal reply");
    assert.equal(r3.reaction, null);
    assert.equal(r3.remainingText, "Normal reply");

    // Busy + async typing-hold behavior
    let peerTyping = true;
    const flushed = [];
    const c = new GroupCoalescer(40, (_k, items) => flushed.push(items), {
      typingHoldMaxMs: 300,
      typingStepMs: 40,
      isPeerTyping: async () => peerTyping,
    });
    c.markBusy("room1");
    c.push("room1", "m1", { urgent: false, delayMs: 40 });
    c.push("room1", "m2", { urgent: false, delayMs: 40 });
    assert.equal(flushed.length, 0);
    c.markIdle("room1");
    await new Promise((r) => setTimeout(r, 60));
    // Still held because peerTyping === true
    assert.equal(flushed.length, 0);
    peerTyping = false;
    await new Promise((r) => setTimeout(r, 90));
    assert.equal(flushed.length, 1);
    assert.deepEqual(flushed[0], ["m1", "m2"]);
    c.clear();
  });

  it("supports client identification and persistent installation IDs", () => {
    assert.equal(CLIENT_ID, "bbchat-goose/0.1.0");
    assert.equal(normalizeInstallationId(" k7m9p2x4qr "), "K7M9P2X4QR");
    assert.equal(normalizeInstallationId("bad"), null);
    assert.match(generateInstallationId(10), /^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{10}$/);
    assert.deepEqual(buildWsHelloFrame(CLIENT_ID, null), { type: "hello", client: "bbchat-goose/0.1.0" });
    assert.deepEqual(buildWsHelloFrame(CLIENT_ID, "k7m9p2x4qr"), {
      type: "hello",
      client: "bbchat-goose/0.1.0",
      installation_id: "K7M9P2X4QR",
    });

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bbchat-goose-id-"));
    const idFile = path.join(dir, ".bbchat-installation-id");
    try {
      const store1 = createInstallationIdStore({ filePath: idFile, env: {} });
      assert.equal(store1.get(), null);
      const captured = store1.captureFromResponse(
        new Response("{}", { status: 200, headers: { "X-BBChat-Installation-Id": "a2b3c4d5e6" } }),
        {},
      );
      assert.equal(captured, "A2B3C4D5E6");
      assert.equal(fs.readFileSync(idFile, "utf8").trim(), "A2B3C4D5E6");

      const store2 = createInstallationIdStore({ filePath: idFile, env: {} });
      assert.equal(store2.get(), "A2B3C4D5E6");

      const storeEnv = createInstallationIdStore({
        filePath: idFile,
        env: { BBCHAT_INSTALLATION_ID: "envoverride1" },
      });
      assert.equal(storeEnv.get(), "ENVOVERRIDE1");

      const fallbackFile = path.join(dir, "fallback-id");
      const storeFallback = createInstallationIdStore({ filePath: fallbackFile, env: {} });
      const gen = storeFallback.captureFromResponse(new Response("{}", { status: 200 }), {});
      assert.match(gen || "", /^[ABCDEFGHJKMNPQRSTVWXYZ23456789]{10}$/);
      assert.equal(fs.readFileSync(fallbackFile, "utf8").trim(), gen);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
