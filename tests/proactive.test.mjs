import test from "node:test";
import assert from "node:assert/strict";
import { ProactiveSender } from "../src/proactive.mjs";
const args = { bot_id: "bot2", group_openid: "group_2", text: "通知正文_MARKER", request_key: "notice-001" };
function setup({ disk = null, send, write, now = 1000000 } = {}) {
  const h = { disk, calls: [], writes: [], now, current: true, context: { botId: "bot2", appId: "23456", sandbox: true, enabled: true, connection: "connected", epoch: "epoch" } };
  h.sender = new ProactiveSender({
    read: async () => h.disk,
    write: async data => { if (write) await write(data, h); h.disk = structuredClone(data); h.writes.push(h.disk); },
    now: () => h.now,
    context: id => ({ ...h.context, botId: id }), current: () => h.current, isQQSession: id => id === "qq-task",
    send: async (params, callId) => { h.calls.push({ params, callId }); return send ? send(params, h) : { sent: true, messageId: "out-id", timestamp: "2026-11-05T12:00:00+08:00" }; },
  });
  h.send = (input = args, session = "owner-task") => h.sender.send(input, session, "call-1");
  return h;
}
test("proactive send durably records intent, returns exact destination, deduplicates and never stores text", async () => {
  const h = setup({ send: async (_, h) => { assert.equal(h.disk.records[0].state, "sending"); return { sent: true, messageId: "out-id" }; } });
  const result = await h.send();
  assert.deepEqual(result, { sent: true, bot_id: "bot2", app_id: "23456", sandbox: true, group_openid: "group_2", request_key: "notice-001", message_id: "out-id" });
  assert.deepEqual(await h.send(), result); assert.equal(h.calls.length, 1); assert.equal(h.calls[0].callId, "call-1");
  assert.equal(h.calls[0].params.messageId, undefined); assert.equal(h.calls[0].params.epoch, "epoch");
  assert.ok(!JSON.stringify(h.disk).includes(args.text)); assert.ok(!JSON.stringify(h.sender.snapshot()).includes("fingerprint"));
  assert.match(h.disk.records[0].fingerprint, /^[a-f0-9]{64}$/);
  const restarted = setup({ disk: h.disk }); await restarted.sender.init();
  assert.deepEqual(await restarted.send(), result); assert.equal(restarted.calls.length, 0);
});
test("proactive request key cannot change robot, AppID, environment, group or text", async () => {
  const h = setup(); await h.send();
  for (const patch of [{ bot_id: "bot1" }, { group_openid: "another-group" }, { text: "different" }]) await assert.rejects(h.send({ ...args, ...patch }), { code: "GROUP_MESSAGE_CONFLICT" });
  h.context.appId = "99999"; await assert.rejects(h.send(), { code: "GROUP_MESSAGE_CONFLICT" });
  h.context.appId = "23456"; h.context.sandbox = false; await assert.rejects(h.send(), { code: "GROUP_MESSAGE_CONFLICT" });
  assert.equal(h.calls.length, 1);
});
test("concurrent identical calls send once; uncertain calls stay blocked after restart", async () => {
  let finish, started; const signal = new Promise(r => started = r);
  const h = setup({ send: () => { started(); return new Promise(r => finish = r); } });
  const first = h.send(); await signal;
  await assert.rejects(h.send(), { code: "QQ_SEND_UNCERTAIN" }); assert.equal(h.calls.length, 1);
  const restarted = setup({ disk: h.disk }); await restarted.sender.init();
  assert.equal(restarted.disk.records[0].state, "uncertain"); await assert.rejects(restarted.send(), { code: "QQ_SEND_UNCERTAIN" }); assert.equal(restarted.calls.length, 0);
  finish({ sent: true, messageId: "out-id" }); await first;
});
test("network errors, missing receipt and late connection changes never permit retry", async () => {
  for (const send of [async () => { throw new Error("private token"); }, async () => ({ sent: true }), async (_, h) => { h.current = false; return { sent: true, messageId: "late-id" }; }]) {
    const h = setup({ send });
    await assert.rejects(h.send(), e => e.code === "QQ_SEND_UNCERTAIN" && !e.message.includes("private token"));
    h.current = true; await assert.rejects(h.send(), { code: "QQ_SEND_UNCERTAIN" }); assert.equal(h.calls.length, 1);
    assert.equal(h.disk.records[0].state, "uncertain");
  }
});
test("platform rejections keep numeric code, explain next step and do not replay", async () => {
  for (const [code, message] of [["QQ_API_40034100", "配额"], ["QQ_API_40034105", "权限"], ["QQ_API_40034101", "群成员"], ["QQ_HTTP_403", "权限"]]) {
    const h = setup({ send: async () => { throw Object.assign(new Error("private token"), { code }); } });
    await assert.rejects(h.send(), e => e.code === code && e.message.includes(message) && !e.message.includes("private token"));
    await assert.rejects(h.send(), { code }); assert.equal(h.calls.length, 1); assert.equal(h.disk.records[0].state, "failed");
  }
});
test("invalid arguments, QQ-origin sessions, paused bots and changed settings fail before sends", async () => {
  const h = setup();
  for (const patch of [{ bot_id: "bot5" }, { group_openid: "group/path" }, { text: "   " }, { text: "a".repeat(1801) }, { request_key: "a/path" }]) await assert.rejects(h.send({ ...args, ...patch }), { code: "INVALID_GROUP_MESSAGE" });
  await assert.rejects(h.send(args, "qq-task"), { code: "PROACTIVE_FORBIDDEN" }); await assert.rejects(h.send(args, ""), { code: "PROACTIVE_FORBIDDEN" });
  h.context.enabled = false; await assert.rejects(h.send(), { code: "QQ_NOT_CONNECTED" });
  h.context.enabled = true; h.current = false; await assert.rejects(h.send(), { code: "CONFIG_CHANGED" });
  assert.equal(h.calls.length, 0); assert.equal(h.writes.length, 0);
});
test("failed durable writes stop external actions; late receipt-write failure cannot resend", async () => {
  const h = setup({ write: async () => { throw Object.assign(new Error("disk full"), { code: "PROACTIVE_STATE_WRITE_FAILED" }); } });
  await assert.rejects(h.send(), { code: "PROACTIVE_STATE_WRITE_FAILED" }); assert.equal(h.calls.length, 0);
  const late = setup({ write: async (_, h) => { if (h.calls.length) throw Object.assign(new Error("disk full"), { code: "PROACTIVE_STATE_WRITE_FAILED" }); } });
  const receipt = await late.send(); assert.equal(receipt.sent, true); assert.equal(receipt.message_id, "out-id"); assert.equal(receipt.state_saved, false); assert.match(receipt.warning, /QQ 已确认.*保存失败/);
  assert.equal((await late.send()).message_id, "out-id"); assert.equal(late.calls.length, 1);
  const restarted = setup({ disk: late.disk }); await restarted.sender.init(); await assert.rejects(restarted.send(), { code: "QQ_SEND_UNCERTAIN" });
});
test("transient intent-write failure blocks that request but does not disable a separate new send", async () => {
  let writes = 0; const h = setup({ write: async () => { if (++writes === 1) throw new Error("temporarily unwritable"); } });
  await assert.rejects(h.send(), e => e.code === "PROACTIVE_STATE_WRITE_FAILED" && e.message.includes("消息未发出"));
  await assert.rejects(h.send(), { code: "PROACTIVE_STATE_WRITE_FAILED" }); assert.equal(h.calls.length, 0);
  assert.equal((await h.send({ ...args, request_key: "separate-notice" })).sent, true); assert.equal(h.calls.length, 1); assert.equal(writes, 3);
  const restarted = setup({ disk: h.disk }); await restarted.sender.init(); await assert.rejects(restarted.send(), { code: "PROACTIVE_STATE_WRITE_FAILED" }); assert.equal(restarted.calls.length, 0);
});
test("an uncertain network send stays uncertain even when its terminal state cannot be saved", async () => {
  const h = setup({ write: async (_, h) => { if (h.calls.length) throw new Error("disk full"); }, send: async () => { throw new Error("network interrupted"); } });
  await assert.rejects(h.send(), e => e.code === "QQ_SEND_UNCERTAIN" && e.message.includes("查看目标群"));
  await assert.rejects(h.send(), { code: "QQ_SEND_UNCERTAIN" }); assert.equal(h.calls.length, 1);
});
test("configuration change while persisting intent is caught before node dispatch", async () => {
  const h = setup({ write: async (_, h) => { h.current = false; } });
  await assert.rejects(h.send(), { code: "CONFIG_CHANGED" }); assert.equal(h.calls.length, 0); assert.equal(h.disk.records[0].state, "failed");
});
test("outbox expires after seven days and rejects incompatible state", async () => {
  const h = setup(); await h.send(); h.now += 7 * 24 * 60 * 60 * 1000; assert.equal(h.sender.snapshot().length, 0);
  const restarted = setup({ disk: h.disk, now: h.now }); await restarted.sender.init(); assert.equal(restarted.sender.snapshot().length, 0); assert.equal(restarted.disk.records.length, 0);
  await h.send(); assert.equal(h.calls.length, 2); assert.equal(h.disk.records.length, 1);
  for (const disk of [{ schema: 2, records: [] }, { schema: 1, records: [{ state: "sent" }] }]) await assert.rejects(setup({ disk }).sender.init(), { code: "PROACTIVE_STATE_INVALID" });
  const corruptReceipt = structuredClone(h.disk); delete corruptReceipt.records[0].messageId;
  await assert.rejects(setup({ disk: corruptReceipt }).sender.init(), { code: "PROACTIVE_STATE_INVALID" });
});
test("proactive send supports mention_openids and mention_all, deduplicates, checks conflicts and persists fallback state", async () => {
  const h = setup({
    send: async params => ({
      sent: true,
      messageId: "mention-out",
      mentionsApplied: params.mentionAll ? false : true,
      ...(params.mentionAll ? { mentionFallback: "plain_text_url_rejected" } : {}),
    }),
  });
  const firstArgs = { ...args, request_key: "mention-1", mention_openids: ["u_alice", "u_bob", "u_alice"] };
  const receipt = await h.send(firstArgs);
  assert.deepEqual(receipt, {
    sent: true,
    bot_id: "bot2",
    app_id: "23456",
    sandbox: true,
    group_openid: "group_2",
    request_key: "mention-1",
    message_id: "mention-out",
    mention_count: 2,
    mentions_applied: true,
  });
  assert.deepEqual(h.calls[0].params.mentionOpenids, ["u_alice", "u_bob"]);
  assert.equal(h.calls[0].params.mentionAll, undefined);
  // Deduplicated openid list matches the same request_key.
  assert.deepEqual(await h.send({ ...args, request_key: "mention-1", mention_openids: ["u_alice", "u_bob"] }), receipt);
  assert.equal(h.calls.length, 1);
  // Changing mention targets, order, or removing mentions on the same request_key conflicts.
  for (const variant of [
    { ...args, request_key: "mention-1" },
    { ...args, request_key: "mention-1", mention_openids: ["u_bob", "u_alice"] },
    { ...args, request_key: "mention-1", mention_openids: ["u_alice"] },
    { ...args, request_key: "mention-1", mention_openids: ["u_alice", "u_bob"], mention_all: true },
  ]) {
    await assert.rejects(h.send(variant), { code: "GROUP_MESSAGE_CONFLICT" });
  }
  assert.equal(h.calls.length, 1);
  // Fallback state persists across restart and does not leak raw openids into disk state.
  const allArgs = { ...args, request_key: "mention-all", mention_all: true };
  const allReceipt = await h.send(allArgs);
  assert.equal(allReceipt.mention_all, true);
  assert.equal(allReceipt.mentions_applied, false);
  assert.equal(allReceipt.mention_fallback, "plain_text_url_rejected");
  assert.ok(!JSON.stringify(h.disk).includes("u_alice"));
  assert.ok(!JSON.stringify(h.disk).includes("u_bob"));
  const restarted = setup({ disk: h.disk });
  await restarted.sender.init();
  assert.deepEqual(await restarted.send(firstArgs), receipt);
  assert.deepEqual(await restarted.send(allArgs), allReceipt);
  assert.equal(restarted.calls.length, 0);
  // Corrupt persisted mention fields fail closed.
  const badFallback = structuredClone(h.disk);
  badFallback.records[1].mentionFallback = "unexpected";
  await assert.rejects(setup({ disk: badFallback }).sender.init(), { code: "PROACTIVE_STATE_INVALID" });
});
test("invalid mention arguments and media-only mentions fail before sending or writing state", async () => {
  const h = setup();
  const HASH = "a".repeat(64);
  for (const invalid of [
    { ...args, mention_all: "yes" },
    { ...args, mention_openids: "u1" },
    { ...args, mention_openids: ["u1", "u2", "u3", "u4", "u5", "u6"] },
    { ...args, mention_openids: ["bad/id"] },
    { ...args, mention_openids: [""] },
    { ...args, text: 'hello <qqbot-at-user id="u1" />' },
    { ...args, text: "hello <QQBOT-AT-EVERYONE />" },
    { bot_id: "bot2", group_openid: "group_2", request_key: "media-mention", attachments: [HASH], mention_openids: ["u1"] },
    { bot_id: "bot2", group_openid: "group_2", request_key: "media-all", text: "   ", attachments: [HASH], mention_all: true },
  ]) {
    await assert.rejects(h.send(invalid), { code: "INVALID_GROUP_MESSAGE" });
  }
  assert.equal(h.calls.length, 0);
  assert.equal(h.writes.length, 0);
});
test("missing or contradictory worker mention receipts mark mention status uncertain while preserving message_id and dedup", async () => {
  for (const [key, workerRes] of [
    ["uncertain-missing", { sent: true, messageId: "legacy-worker-msg" }],
    ["uncertain-bad-fallback", { sent: true, messageId: "bad-fb-msg", mentionsApplied: false, mentionFallback: "unknown_reason" }],
    ["uncertain-true-with-fallback", { sent: true, messageId: "conflict-msg", mentionsApplied: true, mentionFallback: "plain_text_url_rejected" }],
  ]) {
    const h = setup({ send: async () => workerRes });
    const input = { ...args, request_key: key, mention_openids: ["u1"] };
    const receipt = await h.send(input);
    assert.equal(receipt.sent, true);
    assert.equal(receipt.message_id, workerRes.messageId);
    assert.equal(receipt.mention_count, 1);
    assert.equal(receipt.mentions_applied, null);
    assert.equal(receipt.mentions_uncertain, true);
    assert.equal(receipt.mention_fallback, undefined);
    assert.match(receipt.warning, /未返回 @ 提醒状态/);
    assert.deepEqual(await h.send(input), receipt);
    assert.equal(h.calls.length, 1);
    const restarted = setup({ disk: h.disk });
    await restarted.sender.init();
    assert.deepEqual(await restarted.send(input), receipt);
    assert.equal(restarted.calls.length, 0);
  }
});
test("init rejects false root, missing catalogKey on mentions, non-sent messageId/code objects, oversized timestamps, and strips unknown fields", async () => {
  for (const root of [false, 0, "", []]) {
    await assert.rejects(setup({ disk: root }).sender.init(), { code: "PROACTIVE_STATE_INVALID" });
  }
  // Oversized timestamp from worker is ignored on write so next startup never fails init().
  const longTs = setup({ send: async () => ({ sent: true, messageId: "ok-ts", mentionsApplied: true, timestamp: "T".repeat(200) }) });
  const tsReceipt = await longTs.send({ ...args, request_key: "long-ts", mention_openids: ["u1"] });
  assert.equal(tsReceipt.timestamp, undefined);
  const reloadTs = setup({ disk: longTs.disk });
  await reloadTs.sender.init();
  assert.deepEqual(await reloadTs.send({ ...args, request_key: "long-ts", mention_openids: ["u1"] }), tsReceipt);

  const h = setup({ send: async () => ({ sent: true, messageId: "ok-1", mentionsApplied: true }) });
  await h.send({ ...args, request_key: "clean-1", mention_openids: ["u1"] });
  // Contradictory combinations, missing catalogKey on mentions, or object messageId/code in uncertain records must fail closed.
  const contradictory = structuredClone(h.disk);
  contradictory.records[0].mentionFallback = "plain_text_url_rejected";
  await assert.rejects(setup({ disk: contradictory }).sender.init(), { code: "PROACTIVE_STATE_INVALID" });

  const missingMentionCatalog = structuredClone(h.disk);
  delete missingMentionCatalog.records[0].catalogKey;
  await assert.rejects(setup({ disk: missingMentionCatalog }).sender.init(), { code: "PROACTIVE_STATE_INVALID" });

  const uncertainWithObj = structuredClone(h.disk);
  uncertainWithObj.records[0].state = "uncertain";
  uncertainWithObj.records[0].messageId = { leaked: true };
  uncertainWithObj.records[0].code = { leaked: true };
  delete uncertainWithObj.records[0].mentionsApplied;
  await assert.rejects(setup({ disk: uncertainWithObj }).sender.init(), { code: "PROACTIVE_STATE_INVALID" });

  const badCatalog = structuredClone(h.disk);
  badCatalog.records[0].catalogKey = "not-json";
  await assert.rejects(setup({ disk: badCatalog }).sender.init(), { code: "PROACTIVE_STATE_INVALID" });

  const wrongArity = structuredClone(h.disk);
  wrongArity.records[0].catalogKey = JSON.stringify(JSON.parse(wrongArity.records[0].catalogKey).slice(0, 6));
  await assert.rejects(setup({ disk: wrongArity }).sender.init(), { code: "PROACTIVE_STATE_INVALID" });

  // Unknown fields injected into stored record are stripped on save and never appear in snapshot.
  const withExtras = structuredClone(h.disk);
  withExtras.records[0].leakedText = "SECRET_BODY";
  withExtras.records[0].leakedMember = "MEM_RAW_ID";
  const cleaned = setup({ disk: withExtras });
  await cleaned.sender.init();
  assert.ok(!JSON.stringify(cleaned.disk).includes("SECRET_BODY"));
  assert.ok(!JSON.stringify(cleaned.disk).includes("MEM_RAW_ID"));
  assert.ok(!JSON.stringify(cleaned.sender.snapshot()).includes("SECRET_BODY"));
  assert.ok(!JSON.stringify(cleaned.sender.snapshot()).includes("MEM_RAW_ID"));
});
