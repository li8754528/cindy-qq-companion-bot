import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { fleetConfig, lanDownloadFrom, DEFAULT_LAN_PORT, DEFAULT_LAN_RETENTION_DAYS } from "../src/config.mjs";
import { LanFileServer, detectLanAddresses, safeDownloadMime } from "../src/lan-server.mjs";
import { QQBotFleet } from "../src/qq-fleet.mjs";
import { QQClientBridge } from "../src/qq-client.mjs";
import { runtime, configuration } from "./runtime-fixture.mjs";

const sha256 = buf => createHash("sha256").update(buf).digest("hex");
const mkTempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "qq-lan-test-"));
const envelope = value => ({ content: [{ type: "text", text: JSON.stringify(value) }] });

function mockStorage(files = new Map()) {
  const deleted = [];
  const call = async payload => {
    if (payload.op !== "call" || !["media", "handoff"].includes(payload.provider)) return envelope({ ok: false, errorCode: "UNSUPPORTED_PROVIDER" });
    const req = payload.request || {};
    if (req.op === "delete") {
      deleted.push(req.ref);
      return envelope({ ok: true, deleted: files.delete(req.ref) });
    }
    if (req.op === "read") {
      const buf = files.get(req.ref);
      if (!buf) return envelope({ ok: false, errorCode: payload.provider === "media" ? "MEDIA_UNAVAILABLE" : "HANDOFF_UNAVAILABLE" });
      return envelope({ ok: true, size: buf.length, mimeType: "application/octet-stream", sha256: sha256(buf), base64: buf.toString("base64"), nextOffset: null });
    }
    return envelope({ ok: false, errorCode: "INVALID_REQUEST" });
  };
  return { call, files, deleted };
}

test("LAN download defaults to enabled globally and per group, and validates config bounds", () => {
  const cfg = fleetConfig({ schema: 3, bots: [{ id: "bot1", appId: "12345", groups: [{ groupOpenid: "grp-a" }] }] });
  assert.deepEqual(cfg.lanDownload, { enabled: true, port: DEFAULT_LAN_PORT, publicHost: "", retentionDays: DEFAULT_LAN_RETENTION_DAYS });
  assert.equal(cfg.bots[0].groups[0].allowLanDownload, true);
  assert.equal(cfg.bots[0].groups[0].allowSendFiles, false);

  const disabled = fleetConfig({ schema: 3, lanDownload: { enabled: false, port: 19999, publicHost: "files.corp.local", retentionDays: 14 }, bots: [{ id: "bot1", groups: [{ groupOpenid: "grp-a", allowLanDownload: false }] }] });
  assert.deepEqual(disabled.lanDownload, { enabled: false, port: 19999, publicHost: "files.corp.local", retentionDays: 14 });
  assert.equal(disabled.bots[0].groups[0].allowLanDownload, false);

  for (const bad of [
    { port: 80 }, { port: 70000 }, { port: "18765" },
    { retentionDays: 0 }, { retentionDays: 31 },
    { publicHost: "http://10.0.0.1" }, { publicHost: "10.0.0.1:8080" }, { publicHost: "bad host" },
    { enabled: "yes" },
  ]) {
    assert.throws(() => lanDownloadFrom(bad), { code: "BOT_CONFIG_INVALID" });
  }
});

test("LAN IP detection prefers physical RFC1918 NIC over WSL/Hyper-V virtual interfaces", () => {
  const result = detectLanAddresses(() => ({
    Loopback: [{ address: "127.0.0.1", family: "IPv4", internal: true }],
    "vEthernet (WSL)": [{ address: "172.31.240.1", family: "IPv4", internal: false }],
    "vEthernet (Default Switch)": [{ address: "192.168.48.1", family: "IPv4", internal: false }],
    "Link-Local": [{ address: "169.254.10.20", family: "IPv4", internal: false }],
    以太网: [{ address: "10.198.50.26", family: "IPv4", internal: false }],
  }));
  assert.equal(result.preferredIp, "10.198.50.26");
  assert.equal(result.lanIpUnavailable, false);
  assert.equal(result.candidates[0].virtual, false);
  assert.equal(result.candidates[1].virtual, true);
});

test("LanFileServer enforces strict per-group isolation, safe Excel/HTML headers, pickup codes, token rotation, persistence, and expiry", async () => {
  const dir = mkTempDir();
  let now = Date.UTC(2026, 11, 21, 8, 0, 0);
  const server = new LanFileServer({
    storageDir: dir,
    now: () => now,
    allowEphemeralPort: true,
    networkInterfaces: () => ({ 以太网: [{ address: "127.0.0.1", family: "IPv4", internal: false }] }),
  });

  try {
    const status = await server.configure({
      enabled: true,
      port: 0,
      publicHost: "127.0.0.1",
      retentionDays: 7,
      groups: [
        { botId: "bot1", groupOpenid: "group_A", label: "一服 <img src=x>", allowed: true },
        { botId: "bot1", groupOpenid: "group_B", label: "二服", allowed: true },
        { botId: "bot2", groupOpenid: "group_A", label: "机器人2的一服", allowed: true },
      ],
    });
    assert.equal(status.state, "running");
    assert.equal(status.running, true);
    const base = status.baseUrl;

    // Publish an Excel file in bot1:group_A and a secret file in bot1:group_B and bot2:group_A
    const excelBytes = Buffer.from("PK\x03\x04fake-xlsx-content-for-group-a");
    const htmlBytes = Buffer.from("<script>alert(1)</script>");
    const pubA = server.publishBuffers({
      botId: "bot1",
      groupOpenid: "group_A",
      groupLabel: "一服 <img src=x>",
      note: "本周报表 <b>测试</b>",
      items: [
        { buffer: excelBytes, fileName: "12月玩家报表.xlsx", sha256: sha256(excelBytes) },
        { buffer: htmlBytes, fileName: "evil.html", sha256: sha256(htmlBytes) },
      ],
    });
    const secretB = Buffer.from("GROUP-B-CONFIDENTIAL-EXCEL");
    const pubB = server.publishBuffers({
      botId: "bot1",
      groupOpenid: "group_B",
      groupLabel: "二服",
      items: [{ buffer: secretB, fileName: "二服机密.xlsx", sha256: sha256(secretB) }],
    });
    const secretBot2 = Buffer.from("BOT2-GROUP-A-ISOLATED");
    const pubBot2 = server.publishBuffers({
      botId: "bot2",
      groupOpenid: "group_A",
      groupLabel: "机器人2的一服",
      items: [{ buffer: secretBot2, fileName: "bot2-a.csv", sha256: sha256(secretBot2) }],
    });

    // All three scopes have completely distinct portal URLs
    assert.notEqual(pubA.group_portal_url, pubB.group_portal_url);
    assert.notEqual(pubA.group_portal_url, pubBot2.group_portal_url);

    // 1. Root page never discloses any group or file names
    const homeRes = await fetch(base + "/");
    assert.equal(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    for (const secret of ["12月玩家报表", "二服机密", "bot2-a", "group_A", "group_B", pubA.files[0].pickup_code]) {
      assert.ok(!homeHtml.includes(secret), `home page must not leak ${secret}`);
    }

    // 2. Group A portal lists ONLY Group A files, with proper HTML escaping
    const portalARes = await fetch(pubA.group_portal_url);
    assert.equal(portalARes.status, 200);
    const portalAHtml = await portalARes.text();
    assert.ok(portalAHtml.includes("12月玩家报表.xlsx"));
    assert.ok(!portalAHtml.includes("<img src=x>"));
    assert.ok(portalAHtml.includes("&lt;img src=x&gt;"));
    assert.ok(!portalAHtml.includes("二服机密"));
    assert.ok(!portalAHtml.includes("bot2-a"));

    const apiARes = await fetch(pubA.group_portal_url + "api/files");
    assert.equal(apiARes.status, 200);
    const apiAData = await apiARes.json();
    assert.equal(apiAData.files.length, 2);
    assert.ok(apiAData.files.every(f => f.fileName !== "二服机密.xlsx" && f.fileName !== "bot2-a.csv"));

    // 3. Direct download for Group A Excel has attachment header and exact bytes
    const dlExcel = await fetch(pubA.files[0].download_url);
    assert.equal(dlExcel.status, 200);
    assert.equal(dlExcel.headers.get("content-type"), safeDownloadMime("a.xlsx"));
    assert.equal(dlExcel.headers.get("x-content-type-options"), "nosniff");
    assert.match(dlExcel.headers.get("content-disposition") || "", /^attachment;.*filename\*=UTF-8''/);
    assert.deepEqual(Buffer.from(await dlExcel.arrayBuffer()), excelBytes);

    // 4. Uploaded .html file MUST be served as application/octet-stream attachment (no stored XSS)
    const dlHtml = await fetch(pubA.files[1].download_url);
    assert.equal(dlHtml.status, 200);
    assert.equal(dlHtml.headers.get("content-type"), "application/octet-stream");
    assert.match(dlHtml.headers.get("content-disposition") || "", /^attachment;/);
    assert.deepEqual(Buffer.from(await dlHtml.arrayBuffer()), htmlBytes);

    // 5. Cross-group isolation: Group A token CANNOT download Group B fileId or Bot2:group_A fileId
    const tokenA = new URL(pubA.group_portal_url).pathname.split("/")[2];
    const cross1 = await fetch(`${base}/g/${tokenA}/f/${pubB.files[0].file_id}/二服机密.xlsx`);
    assert.equal(cross1.status, 404);
    const cross2 = await fetch(`${base}/g/${tokenA}/f/${pubBot2.files[0].file_id}/bot2-a.csv`);
    assert.equal(cross2.status, 404);
    const traversal = await fetch(`${base}/g/${tokenA}/f/..%2F..%2Findex.json`);
    assert.equal(traversal.status, 404);

    // 6. Pickup code download works case-insensitively and without hyphen
    const rawCode = pubA.files[0].pickup_code.replace("-", "").toLowerCase();
    const dlByCode = await fetch(`${base}/c/${rawCode}`);
    assert.equal(dlByCode.status, 200);
    assert.deepEqual(Buffer.from(await dlByCode.arrayBuffer()), excelBytes);

    // 7. Turning off Group A blocks Group A portal, direct link, and pickup code immediately while Group B keeps working
    await server.configure({
      enabled: true,
      port: status.port,
      publicHost: "127.0.0.1",
      retentionDays: 7,
      groups: [
        { botId: "bot1", groupOpenid: "group_A", label: "一服", allowed: false },
        { botId: "bot1", groupOpenid: "group_B", label: "二服", allowed: true },
        { botId: "bot2", groupOpenid: "group_A", label: "机器人2的一服", allowed: true },
      ],
    });
    assert.equal((await fetch(pubA.group_portal_url)).status, 404);
    assert.equal((await fetch(pubA.files[0].download_url)).status, 404);
    assert.equal((await fetch(`${base}/c/${rawCode}`)).status, 404);
    assert.equal((await fetch(pubB.files[0].download_url)).status, 200);

    // Re-enable Group A and rotate its token: old URL AND old pickup code die, new URL & new pickup code work, Group B unaffected
    await server.configure({
      enabled: true,
      port: status.port,
      publicHost: "127.0.0.1",
      retentionDays: 7,
      groups: [
        { botId: "bot1", groupOpenid: "group_A", label: "一服", allowed: true },
        { botId: "bot1", groupOpenid: "group_B", label: "二服", allowed: true },
      ],
    });
    const codeB = pubB.files[0].pickup_code.replace("-", "");
    const rotated = server.rotateGroupToken({ botId: "bot1", groupOpenid: "group_A" });
    assert.notEqual(rotated.group_portal_url, pubA.group_portal_url);
    assert.equal(rotated.rotated_files, 2);
    assert.equal((await fetch(pubA.group_portal_url)).status, 404);
    assert.equal((await fetch(pubA.files[0].download_url)).status, 404);
    assert.equal((await fetch(`${base}/c/${rawCode}`)).status, 404, "old pickup code must be invalidated on token rotation");
    assert.equal((await fetch(rotated.group_portal_url)).status, 200);
    const listAfterRotate = server.listGroupFiles({ botId: "bot1", groupOpenid: "group_A" });
    const rotatedExcel = listAfterRotate.files.find(f => f.file_name === "12月玩家报表.xlsx");
    assert.notEqual(rotatedExcel.pickup_code, pubA.files[0].pickup_code);
    assert.equal((await fetch(`${base}/c/${rotatedExcel.pickup_code.replace("-", "")}`)).status, 200);
    assert.equal((await fetch(`${base}/c/${codeB}`)).status, 200, "Group B pickup code must stay unaffected");

    // 8. Persistence across server restart preserves rotated token, files, and download counts
    await server.close();
    const server2 = new LanFileServer({ storageDir: dir, now: () => now, allowEphemeralPort: true });
    try {
      const s2 = await server2.configure({
        enabled: true,
        port: 0,
        publicHost: "127.0.0.1",
        retentionDays: 7,
        groups: [
          { botId: "bot1", groupOpenid: "group_A", label: "一服", allowed: true },
          { botId: "bot1", groupOpenid: "group_B", label: "二服", allowed: true },
        ],
      });
      const listA = server2.listGroupFiles({ botId: "bot1", groupOpenid: "group_A" });
      assert.equal(listA.total_count, 2);
      const excelRec = listA.files.find(f => f.file_name === "12月玩家报表.xlsx");
      assert.equal(excelRec.download_count, 3);
      assert.equal((await fetch(excelRec.download_url)).status, 200);

      // 9. Expiration cleans up expired files & sweep deletes orphan .bin files
      const orphanDir = path.join(dir, "groups", "a".repeat(32));
      fs.mkdirSync(orphanDir, { recursive: true });
      const orphanFile = path.join(orphanDir, "f".repeat(24) + ".bin");
      fs.writeFileSync(orphanFile, "orphan");
      now += 8 * 24 * 60 * 60 * 1000;
      const swept = server2.sweep();
      assert.ok(swept.expired >= 3);
      assert.equal(swept.orphans, 1);
      assert.equal(fs.existsSync(orphanFile), false);
      assert.equal((await fetch(excelRec.download_url)).status, 404);
      assert.ok(s2.port > 0);
    } finally {
      await server2.close();
    }
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("LanFileServer reports LAN_PORT_IN_USE cleanly on port conflict without crashing", async () => {
  const dir1 = mkTempDir(), dir2 = mkTempDir();
  const s1 = new LanFileServer({ storageDir: dir1, allowEphemeralPort: true });
  const s2 = new LanFileServer({ storageDir: dir2, allowEphemeralPort: true });
  try {
    const st1 = await s1.configure({ enabled: true, port: 0, publicHost: "127.0.0.1", groups: [] });
    assert.equal(st1.state, "running");
    const st2 = await s2.configure({ enabled: true, port: st1.port, publicHost: "127.0.0.1", groups: [] });
    assert.equal(st2.state, "error");
    assert.equal(st2.code, "LAN_PORT_IN_USE");
    assert.equal(st2.running, false);
  } finally {
    await s1.close();
    await s2.close();
    fs.rmSync(dir1, { recursive: true, force: true });
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test("QQBotFleet lan/publish reads handoff copies from Cindy storage, writes isolated file, and always reclaims handoff copies", async () => {
  const dir = mkTempDir();
  const handoffRef = "handoff:123e4567-e89b-42d3-a456-426614174011";
  const xlsx = Buffer.from("PK\x03\x04excel-from-cindy-handoff");
  const store = mockStorage(new Map([[handoffRef, xlsx]]));
  const fleet = new QQBotFleet(() => ({ on() {}, start() {}, stop() {} }), () => {}, undefined, () => store.call, { storageDir: dir, allowEphemeralPort: true });
  try {
    const st = await fleet.request("lan/configure", {
      enabled: true,
      port: 0,
      publicHost: "127.0.0.1",
      groups: [{ botId: "bot1", groupOpenid: "grp-1", label: "财务群", allowed: true }],
    });
    assert.equal(st.running, true);

    const published = await fleet.request("lan/publish", {
      botId: "bot1",
      groupId: "grp-1",
      groupLabel: "财务群",
      note: "Q4 汇总",
      attachments: [],
      cindy_handoff_files: [{ ref: handoffRef, name: "Q4汇总.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", size: xlsx.length, sha256: sha256(xlsx) }],
    });
    assert.equal(published.ok, true);
    assert.equal(published.files.length, 1);
    assert.equal(published.files[0].file_name, "Q4汇总.xlsx");
    // One-shot handoff copy must be deleted immediately after publishing
    assert.equal(store.files.has(handoffRef), false);
    assert.ok(store.deleted.includes(handoffRef));

    // Verify downloaded bytes match exact source Excel
    const res = await fetch(published.files[0].download_url);
    assert.equal(res.status, 200);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), xlsx);

    // Even when blocked by disabled group switch, handoff copy is still reclaimed
    const ref2 = "handoff:123e4567-e89b-42d3-a456-426614174012";
    store.files.set(ref2, xlsx);
    await fleet.request("lan/configure", {
      enabled: true,
      port: st.port,
      publicHost: "127.0.0.1",
      groups: [{ botId: "bot1", groupOpenid: "grp-1", label: "财务群", allowed: false }],
    });
    await assert.rejects(
      fleet.request("lan/publish", {
        botId: "bot1",
        groupId: "grp-1",
        attachments: [],
        cindy_handoff_files: [{ ref: ref2, name: "blocked.xlsx", mimeType: "", size: xlsx.length, sha256: sha256(xlsx) }],
      }),
      { code: "GROUP_LAN_DOWNLOAD_DISABLED" },
    );
    assert.equal(store.files.has(ref2), false);
  } finally {
    fleet.disconnect();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("bundled runtime enforces per-group isolation for publish_lan_file, list_lan_files, delete_lan_file, get_status, and zero-AI /files command", async () => {
  const cfg = structuredClone(configuration);
  cfg.bots[0].groups[0].label = "一服群";
  cfg.bots[0].groups[1].label = "二服群";
  cfg.bots[0].privateChat = {
    enabled: true,
    projectId: "C:/private",
    route: { agentKind: "codex", providerId: "local", model: "private-model", effort: "low", fastMode: false },
    allowSendImages: true,
    allowSendFiles: true,
    adminOpenids: ["admin-1"],
  };
  const h = await runtime({ config: cfg });

  const jobA = await h.receive("q-a", "帮我导出Excel", { groupId: "group", senderId: "player-a" });
  const jobB = await h.receive("q-b", "二服提问", { groupId: "group2", senderId: "player-b" });

  // get_question advertises allow_lan_download=true by default while allow_send_files=false
  const qInfo = await h.tool("get_question", { request_id: jobA.id, session_context: { session_id: jobA.taskId } });
  assert.equal(qInfo.ok, true);
  assert.equal(qInfo.result.allow_send_files, false);
  assert.equal(qInfo.result.allow_lan_download, true);
  assert.equal(qInfo.result.lan_download_enabled, true);

  const handoffA = { ref: "handoff:123e4567-e89b-42d3-a456-426614174021", name: "一服导出.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", size: 2048, sha256: "a".repeat(64) };
  const handoffB = { ref: "handoff:123e4567-e89b-42d3-a456-426614174022", name: "二服导出.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", size: 4096, sha256: "b".repeat(64) };

  // 1. Group A task publishes to Group A successfully
  const pubA = await h.tool("publish_lan_file", {
    request_id: jobA.id,
    note: "玩家道具明细",
    cindy_handoff_files: [handoffA],
    session_context: { session_id: jobA.taskId },
  });
  assert.equal(pubA.ok, true);
  assert.equal(pubA.result.group_openid, "group");
  assert.equal(pubA.result.files[0].file_name, "一服导出.xlsx");
  assert.match(pubA.result.files[0].pickup_code, /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.ok(pubA.result.qq_reply_tip.includes("download_url"));
  assert.ok(pubA.result.qq_reply_tip.includes("40054010"));

  // Group B publishes to Group B
  const pubB = await h.tool("publish_lan_file", {
    request_id: jobB.id,
    cindy_handoff_files: [handoffB],
    session_context: { session_id: jobB.taskId },
  });
  assert.equal(pubB.ok, true);
  assert.equal(pubB.result.group_openid, "group2");

  // 2. Group A task CANNOT publish to Group B (cross-group rejected + handoff cleaned up)
  const crossPub = await h.tool("publish_lan_file", {
    request_id: jobA.id,
    bot_id: "bot1",
    group_openid: "group2",
    cindy_handoff_files: [handoffA],
    session_context: { session_id: jobA.taskId },
  });
  assert.equal(crossPub.ok, false);
  assert.equal(crossPub.errorCode, "QUESTION_FORBIDDEN");
  assert.ok(h.calls.some(c => c.req?.method === "qq/cleanup-handoff" && c.req.params.refs.includes(handoffA.ref)));

  // Group A task without request_id cannot call publish_lan_file directly
  const noReqPub = await h.tool("publish_lan_file", {
    bot_id: "bot1",
    group_openid: "group2",
    cindy_handoff_files: [handoffA],
    session_context: { session_id: jobA.taskId },
  });
  assert.equal(noReqPub.ok, false);
  assert.equal(noReqPub.errorCode, "PROACTIVE_FORBIDDEN");

  // 3. Group A task list_lan_files ONLY sees Group A files, never Group B
  const listA = await h.tool("list_lan_files", { request_id: jobA.id, session_context: { session_id: jobA.taskId } });
  assert.equal(listA.ok, true);
  assert.equal(listA.result.files.length, 1);
  assert.equal(listA.result.files[0].file_name, "一服导出.xlsx");

  const crossList = await h.tool("list_lan_files", { bot_id: "bot1", group_openid: "group2", session_context: { session_id: jobA.taskId } });
  assert.equal(crossList.ok, false);
  assert.equal(crossList.errorCode, "PROACTIVE_FORBIDDEN");

  // 4. Group A task CANNOT delete any file
  const groupDel = await h.tool("delete_lan_file", {
    bot_id: "bot1",
    group_openid: "group",
    file_id: pubA.result.files[0].file_id,
    session_context: { session_id: jobA.taskId },
  });
  assert.equal(groupDel.ok, false);
  assert.equal(groupDel.errorCode, "PROACTIVE_FORBIDDEN");

  // 5. Group task get_status MUST NOT leak lanDownload portal URLs
  const groupStatus = await h.tool("get_status", { session_context: { session_id: jobA.taskId } });
  assert.equal(groupStatus.ok, true);
  assert.equal(groupStatus.result.lanDownload, undefined);

  // 6. Zero-AI group command /files replies only with Group A files and direct download URLs, zero AI submission
  const submissionsBefore = h.calls.filter(c => ["project", "target-task", "task", "create"].includes(c.kind)).length;
  await h.notify("qq/message", {
    botId: "bot1",
    appId: "12345",
    kind: "group",
    rawEventType: "GROUP_AT_MESSAGE_CREATE",
    messageId: "cmd-files-1",
    groupId: "group",
    senderId: "player-a",
    timestamp: new Date(h.clock.now).toISOString(),
    msgIdx: "ref-files-1",
    text: "<@!12345> /files group2",
  });
  const submissionsAfter = h.calls.filter(c => ["project", "target-task", "task", "create"].includes(c.kind)).length;
  assert.equal(submissionsAfter, submissionsBefore, "/files must not invoke AI");
  const cmdReply = h.calls.filter(c => c.req?.method === "qq/command-reply").at(-1)?.req.params;
  assert.ok(cmdReply);
  assert.ok(cmdReply.text.includes("一服导出.xlsx"));
  assert.ok(cmdReply.text.includes(pubA.result.files[0].download_url), "/files should include Group A direct download_url");
  assert.ok(!cmdReply.text.includes("二服导出.xlsx"), "/files must never leak other groups");
  assert.ok(!cmdReply.text.includes(pubB.result.files[0].download_url), "/files must never leak Group B download_url");

  // 7. Private Admin can manage bot1's configured groups, cannot touch bot2
  await h.notify("qq/message", {
    botId: "bot1",
    appId: "12345",
    kind: "c2c",
    rawEventType: "C2C_MESSAGE_CREATE",
    messageId: "dm-admin-1",
    senderId: "admin-1",
    timestamp: new Date(h.clock.now).toISOString(),
    text: "管理文件",
  });
  const adminTaskId = (await h.tool("get_status", { session_context: { session_id: "owner" } }))
    .result.bots[0].jobs.find(j => j.chatType === "c2c").taskId;

  // Private Admin get_status sees only bot1 groups in lanDownload
  const adminStatus = await h.tool("get_status", { session_context: { session_id: adminTaskId } });
  assert.equal(adminStatus.ok, true);
  assert.ok(adminStatus.result.lanDownload.groups["bot1:group"]);
  assert.equal(adminStatus.result.lanDownload.groups["bot2:group"], undefined);

  // Private Admin cannot publish or delete for bot2
  const adminCrossBot = await h.tool("publish_lan_file", {
    bot_id: "bot2",
    group_openid: "group",
    cindy_handoff_files: [handoffA],
    session_context: { session_id: adminTaskId },
  });
  assert.equal(adminCrossBot.ok, false);
  assert.equal(adminCrossBot.errorCode, "PRIVATE_ADMIN_FORBIDDEN");

  // Private Admin disables Group A LAN download via update_group_settings
  const disableA = await h.tool("update_group_settings", {
    bot_id: "bot1",
    group_openid: "group",
    allow_lan_download: false,
    session_context: { session_id: adminTaskId },
  });
  assert.equal(disableA.ok, true);
  assert.equal(disableA.result.allow_lan_download, false);

  // Subsequent publish to Group A fails with GROUP_LAN_DOWNLOAD_DISABLED while Group B still works
  const blockedA = await h.tool("publish_lan_file", {
    request_id: jobA.id,
    cindy_handoff_files: [handoffA],
    session_context: { session_id: jobA.taskId },
  });
  assert.equal(blockedA.ok, false);
  assert.equal(blockedA.errorCode, "GROUP_LAN_DOWNLOAD_DISABLED");

  const stillOkB = await h.tool("publish_lan_file", {
    request_id: jobB.id,
    cindy_handoff_files: [handoffB],
    session_context: { session_id: jobB.taskId },
  });
  assert.equal(stillOkB.ok, true);

  // Private Admin deletes Group A's existing file
  const delA = await h.tool("delete_lan_file", {
    bot_id: "bot1",
    group_openid: "group",
    file_id: pubA.result.files[0].file_id,
    session_context: { session_id: adminTaskId },
  });
  assert.equal(delA.ok, true);
});

test("LanFileServer rate-limits brute-force failed pickup/token probes per client IP", async () => {
  const dir = mkTempDir();
  const server = new LanFileServer({ storageDir: dir, allowEphemeralPort: true });
  try {
    const st = await server.configure({ enabled: true, port: 0, publicHost: "127.0.0.1", groups: [] });
    let lastStatus = 0;
    for (let i = 0; i < 31; i++) {
      const res = await fetch(`${st.baseUrl}/c/BADCODE${i}`, { headers: { Accept: "application/json" } });
      lastStatus = res.status;
    }
    assert.equal(lastStatus, 429);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Regression Major-1: concurrent sweep during multi-file publishFromCatalog never deletes in-flight files", async () => {
  const dir = mkTempDir();
  const ref1 = "handoff:123e4567-e89b-42d3-a456-426614174101";
  const ref2 = "handoff:123e4567-e89b-42d3-a456-426614174102";
  const b1 = Buffer.from("EXCEL-ONE-CONTENT");
  const b2 = Buffer.from("EXCEL-TWO-CONTENT");
  let releaseSecond;
  let secondReadStarted;
  const waitSecondStart = new Promise(r => { secondReadStarted = r; });
  const gateSecond = new Promise(r => { releaseSecond = r; });

  const storageCall = async payload => {
    const req = payload.request || {};
    if (req.op === "delete") return envelope({ ok: true, deleted: true });
    if (req.op === "read") {
      if (req.ref === ref1) return envelope({ ok: true, size: b1.length, sha256: sha256(b1), base64: b1.toString("base64"), nextOffset: null });
      if (req.ref === ref2) {
        secondReadStarted();
        await gateSecond;
        return envelope({ ok: true, size: b2.length, sha256: sha256(b2), base64: b2.toString("base64"), nextOffset: null });
      }
    }
    return envelope({ ok: false, errorCode: "HANDOFF_UNAVAILABLE" });
  };

  const fleet = new QQBotFleet(() => ({ on() {}, start() {}, stop() {} }), () => {}, undefined, () => storageCall, { storageDir: dir, allowEphemeralPort: true });
  try {
    await fleet.request("lan/configure", {
      enabled: true,
      port: 0,
      publicHost: "127.0.0.1",
      groups: [{ botId: "bot1", groupOpenid: "grp-race", label: "并发群", allowed: true }],
    });
    const publishPromise = fleet.request("lan/publish", {
      botId: "bot1",
      groupId: "grp-race",
      attachments: [],
      cindy_handoff_files: [
        { ref: ref1, name: "表1.xlsx", mimeType: "", size: b1.length, sha256: sha256(b1) },
        { ref: ref2, name: "表2.xlsx", mimeType: "", size: b2.length, sha256: sha256(b2) },
      ],
    });
    await waitSecondStart;
    // File 1 is already written to disk while file 2 is awaiting storage IPC.
    const swept = fleet.lanServer.sweep();
    assert.deepEqual(swept, { expired: 0, orphans: 0 });
    releaseSecond();
    const published = await publishPromise;
    assert.equal(published.files.length, 2);
    const dl1 = await fetch(published.files[0].download_url);
    const dl2 = await fetch(published.files[1].download_url);
    assert.equal(dl1.status, 200);
    assert.equal(dl2.status, 200);
    assert.deepEqual(Buffer.from(await dl1.arrayBuffer()), b1);
    assert.deepEqual(Buffer.from(await dl2.arrayBuffer()), b2);
  } finally {
    fleet.disconnect();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Regression Major-2: worker crash clears stale lanStatus and recovers on subsequent retry/publish/tick", async () => {
  const h = await runtime();
  const job = await h.receive("q-crash", "导出表格");
  const handoff = { ref: "handoff:123e4567-e89b-42d3-a456-426614174103", name: "恢复测试.xlsx", mimeType: "", size: 128, sha256: "c".repeat(64) };

  // Simulate worker crash while the 2s recovery attempt fails transiently
  let failLan = true;
  h.failures.lan = () => {
    if (failLan) return { ok: false, message: "LAN_SERVER_UNAVAILABLE" };
    return null;
  };
  await h.nodeStatus("crashed");
  await new Promise(r => setTimeout(r, 0));
  const duringOutage = await h.tool("get_status", { session_context: { session_id: "owner" } });
  assert.equal(duringOutage.result.lanDownload, null, "stale running status must be cleared on worker crash");

  // Once worker comes back online, publish_lan_file re-syncs lan/configure automatically and succeeds
  failLan = false;
  h.failures.lan = null;
  const configuresBefore = h.calls.filter(c => c.req?.method === "lan/configure").length;
  const published = await h.tool("publish_lan_file", {
    request_id: job.id,
    cindy_handoff_files: [handoff],
    session_context: { session_id: job.taskId },
  });
  assert.equal(published.ok, true);
  const configuresAfter = h.calls.filter(c => c.req?.method === "lan/configure").length;
  assert.ok(configuresAfter > configuresBefore, "publish_lan_file must trigger lan/configure when worker restarted");
  const afterRecovery = await h.tool("get_status", { session_context: { session_id: "owner" } });
  assert.equal(afterRecovery.result.lanDownload.running, true);

  // Also verify qq/tick triggers automatic recovery after another crash
  failLan = true;
  h.failures.lan = () => (failLan ? { ok: false, message: "LAN_SERVER_UNAVAILABLE" } : null);
  await h.nodeStatus("stopped");
  await new Promise(r => setTimeout(r, 0));
  assert.equal((await h.tool("get_status", { session_context: { session_id: "owner" } })).result.lanDownload, null);
  failLan = false;
  h.failures.lan = null;
  await h.notify("qq/tick", { bots: {} });
  await new Promise(r => setTimeout(r, 0));
  assert.equal((await h.tool("get_status", { session_context: { session_id: "owner" } })).result.lanDownload.running, true);
});

test("Regression Minor-1/2/4: HTTP prune save failure does not throw, fs errors map to LAN_STORAGE_ERROR, and '..' filename downloads cleanly", async () => {
  const dir = mkTempDir();
  let now = Date.UTC(2026, 11, 21, 8, 0, 0);
  const server = new LanFileServer({ storageDir: dir, now: () => now, allowEphemeralPort: true });
  try {
    const st = await server.configure({
      enabled: true,
      port: 0,
      publicHost: "127.0.0.1",
      retentionDays: 1,
      groups: [{ botId: "bot1", groupOpenid: "grp-edge", label: "边界群", allowed: true }],
    });
    const bytes = Buffer.from("dotdot-excel-bytes");
    // Minor-4: '..' and '.' filenames are sanitized to 'file' so URL path normalization cannot break download
    const pub = server.publishBuffers({
      botId: "bot1",
      groupOpenid: "grp-edge",
      items: [
        { buffer: bytes, fileName: "..", sha256: sha256(bytes) },
        { buffer: bytes, fileName: ".", sha256: sha256(bytes) },
      ],
    });
    assert.equal(pub.files[0].file_name, "file");
    assert.equal(pub.files[1].file_name, "file");
    const dlDot = await fetch(pub.files[0].download_url);
    assert.equal(dlDot.status, 200);
    assert.deepEqual(Buffer.from(await dlDot.arrayBuffer()), bytes);

    // Minor-1: expired file + saveIndex failure during HTTP request must not throw/crash worker
    now += 2 * 24 * 60 * 60 * 1000;
    const realSave = server.saveIndex.bind(server);
    server.saveIndex = () => { throw Object.assign(new Error("disk full"), { code: "LAN_STORAGE_ERROR" }); };
    const expiredRes = await fetch(`${st.baseUrl}/c/${pub.files[0].pickup_code.replace("-", "")}`);
    assert.equal(expiredRes.status, 404);
    const portalRes = await fetch(pub.group_portal_url);
    assert.equal(portalRes.status, 200);
    server.saveIndex = realSave;

    // Minor-2: raw Node fs error (e.g. ENOTDIR/EEXIST on mkdirSync) maps to LAN_STORAGE_ERROR
    const blockedScopeHash = createHash("sha256").update(JSON.stringify(["bot1", "grp-blocked-fs"])).digest("hex").slice(0, 32);
    const blockerPath = path.join(dir, "groups", blockedScopeHash);
    fs.writeFileSync(blockerPath, "not-a-directory");
    assert.throws(
      () => server.publishBuffers({
        botId: "bot1",
        groupOpenid: "grp-blocked-fs",
        items: [{ buffer: bytes, fileName: "a.xlsx", sha256: sha256(bytes) }],
      }),
      err => err.code === "LAN_STORAGE_ERROR",
    );
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Regression Minor-5: legacy near-64KB schema-3 config upgrades cleanly on startup without bootError", async () => {
  // Build a legacy v1.15.0 config (~63,400 bytes) without lanDownload or allowLanDownload
  const longDir = "C:/" + "p".repeat(1400);
  const groups = Array.from({ length: 38 }, (_, i) => ({
    groupOpenid: "legacy_group_" + String(i).padStart(2, "0"),
    label: "旧群" + i,
    projectId: longDir + "/" + i,
    route: { agentKind: "codex", providerId: "local", model: "model-one", effort: "high", fastMode: false },
    allowSendImages: false,
    allowSendFiles: false,
    quiet: false,
    quietPermission: "follow",
  }));
  const legacyCfg = {
    schema: 3,
    bots: [{ id: "bot1", idleMinutes: 120, waitAttentionMinutes: 20, name: "大配置机器人", appId: "12345", enabled: true, paused: false, sandbox: false, groupMode: "all", groups }],
  };
  const rawBytes = new TextEncoder().encode(JSON.stringify(legacyCfg)).length;
  assert.ok(rawBytes > 61000 && rawBytes <= 64000, `expected near-64KB legacy config, got ${rawBytes}`);
  const expandedBytes = new TextEncoder().encode(JSON.stringify(fleetConfig(legacyCfg, { enforceSizeLimit: false }))).length;
  assert.ok(expandedBytes > 64000, `expected expanded config to exceed 64000 bytes, got ${expandedBytes}`);

  // Startup load must succeed without bootError while still enabling LAN download by default
  const h = await runtime({ config: legacyCfg });
  assert.equal(h.first.result.bootError, null);
  assert.equal(h.first.result.lanDownload.running, true);
});

test("QQClientBridge falls back from markdown (msg_type=2) to plain text (msg_type=0) on QQ 40054010 URL rejection", async () => {
  const sentPayloads = [];
  let rejectPlainText = false;
  const api40054010 = path => Object.assign(new Error("url blocked"), {
    name: "ApiError",
    path,
    httpStatus: 400,
    bizCode: 40054010,
  });
  const handlers = new Map();
  const fakeBot = {
    on(evt, fn) { handlers.set(evt, fn); },
    start() { handlers.get("ready")?.(); return Promise.resolve(); },
    stop() {},
    async send(payload) {
      sentPayloads.push(payload);
      const path = `/v2/groups/${payload.target.targetId}/messages`;
      if (payload.msgType === 2) throw api40054010(path);
      if (rejectPlainText) throw api40054010(path);
      return { id: "msg-ok-" + sentPayloads.length, ext_info: { ref_idx: "ref-next" } };
    },
  };
  const bridge = new QQClientBridge(() => fakeBot, () => {});
  bridge.connect({ botId: "bot1", appId: "12345", epoch: "ep-1", sandbox: false }, "secret");
  await Promise.resolve();

  const urlText = "下载链接：\nhttp://10.198.50.26:18765/g/tok/f/000000000000000000000001/test.xlsx";
  const replyRes = await bridge.reply({
    appId: "12345",
    sandbox: false,
    epoch: "ep-1",
    requestId: "qq:url-fallback-1",
    chatType: "group",
    groupId: "group-a",
    messageId: "m-1",
    senderId: "user-1",
    msgIdx: "ref-orig",
    replySeq: 2,
    text: urlText,
  });
  assert.equal(replyRes.sent, true);
  assert.equal(sentPayloads.length, 2);
  assert.equal(sentPayloads[0].msgType, 2);
  assert.equal(sentPayloads[1].msgType, 0);
  assert.equal(sentPayloads[1].content, urlText);
  assert.deepEqual(sentPayloads[1].messageReference, { message_id: "ref-orig" });
  assert.equal(sentPayloads[1].extra.msg_seq, 2);

  // commandReply without msgIdx also falls back from markdown to plain text on 40054010
  const cmdRes = await bridge.commandReply({
    appId: "12345",
    sandbox: false,
    epoch: "ep-1",
    chatType: "group",
    groupId: "group-a",
    messageId: "m-2",
    senderId: "user-1",
    text: urlText,
  });
  assert.equal(cmdRes.sent, true);
  assert.equal(sentPayloads.length, 4);
  assert.equal(sentPayloads[2].msgType, 2);
  assert.equal(sentPayloads[3].msgType, 0);
  assert.equal(sentPayloads[3].content, urlText);

  // If plain text also returns 40054010, outcome is explicitly rejected and terminal (no proactive retry)
  rejectPlainText = true;
  const rejectedRes = await bridge.reply({
    appId: "12345",
    sandbox: false,
    epoch: "ep-1",
    requestId: "qq:url-fallback-2",
    chatType: "group",
    groupId: "group-a",
    messageId: "m-3",
    senderId: "user-1",
    replySeq: 2,
    text: "http://blocked.example.com/file.xlsx",
  });
  assert.equal(rejectedRes.sent, false);
  assert.equal(rejectedRes.outcome, "rejected");
  assert.equal(rejectedRes.code, "QQ_API_40054010");
  assert.equal(rejectedRes.terminal, true);
  await assert.rejects(
    () => bridge.finalActive({
      appId: "12345",
      sandbox: false,
      epoch: "ep-1",
      requestId: "qq:url-fallback-2",
      chatType: "group",
      groupId: "group-a",
      messageId: "m-3",
      senderId: "user-1",
      replySeq: 2,
      text: "http://blocked.example.com/file.xlsx",
    }),
    err => err.code === "FINAL_STATE_REQUIRED",
  );

  // Terminal 40054010 reply records must be evictable so finalRecords never fills to 200
  for (let i = 0; i < 205; i++) {
    const res = await bridge.reply({
      appId: "12345",
      sandbox: false,
      epoch: "ep-1",
      requestId: "qq:url-evict-" + i,
      chatType: "group",
      groupId: "group-a",
      messageId: "me-" + i,
      senderId: "user-1",
      replySeq: 2,
      text: "http://blocked.example.com/" + i,
    });
    assert.equal(res.code, "QQ_API_40054010");
    assert.equal(res.terminal, true);
  }
});

test("End-to-end bundled runtime + QQClientBridge: persistent 40054010 never triggers proactive retry, and /files falls back cleanly", async () => {
  const sentPayloads = [];
  let mode = "block_all_40054010";
  const api40054010 = path => Object.assign(new Error("url blocked"), {
    name: "ApiError",
    path,
    httpStatus: 400,
    bizCode: 40054010,
  });
  const handlers = new Map();
  const fakeBot = {
    on(evt, fn) { handlers.set(evt, fn); },
    start() { handlers.get("ready")?.(); return Promise.resolve(); },
    stop() {},
    async send(payload) {
      sentPayloads.push(payload);
      const path = payload.target.scope === "c2c"
        ? `/v2/users/${payload.target.targetId}/messages`
        : `/v2/groups/${payload.target.targetId}/messages`;
      if (mode === "block_all_40054010") throw api40054010(path);
      if (mode === "block_urls_only") {
        const body = payload.msgType === 2 ? payload.markdown?.content || "" : payload.content || "";
        if (/https?:\/\//i.test(body)) throw api40054010(path);
        return { id: "ok-" + sentPayloads.length, ext_info: { ref_idx: "ref-ok" } };
      }
      if (mode === "timeout") throw new Error("ETIMEDOUT");
      return { id: "ok-" + sentPayloads.length, ext_info: { ref_idx: "ref-ok" } };
    },
  };
  const bridge = new QQClientBridge(() => fakeBot, () => {});
  let epoch = "ep-e2e";
  const cfg = structuredClone(configuration);
  cfg.bots[0].privateChat = { enabled: true, projectId: "C:/project", route: cfg.bots[0].groups[0].route, adminOpenids: ["admin-1"] };

  const h = await runtime({ config: cfg });
  epoch = h.calls.findLast(c => c.kind === "node" && c.req.method.startsWith("qq/connect") && c.req.params.botId === "bot1").req.params.epoch;
  bridge.connect({ botId: "bot1", appId: "12345", epoch, sandbox: false }, "secret");
  await Promise.resolve();

  h.failures.node = async req => {
    if (req.method === "qq/reply") return { ok: true, result: await bridge.reply(req.params) };
    if (req.method === "qq/final-active") return { ok: true, result: await bridge.finalActive(req.params) };
    if (req.method === "qq/command-reply") return { ok: true, result: await bridge.commandReply(req.params) };
    return { ok: true, result: { sent: true, messageId: "other" } };
  };

  // 1. Group reply_to_qq hitting persistent 40054010: ONLY passive 2 -> 0, ZERO proactive active calls
  const jobG = await h.receive("e2e-g-1", "生成表格", { msgIdx: "ref-g-1" });
  const r1 = await h.reply(jobG, "下载链接：\nhttp://10.0.0.8:18765/g/tok/f/1/a.xlsx");
  assert.equal(r1.ok, false);
  assert.equal(r1.errorCode, "QQ_API_40054010");
  assert.equal(sentPayloads.length, 2, "must only try passive markdown(2) -> plain(0), zero proactive retries");
  assert.equal(sentPayloads[0].msgType, 2);
  assert.equal(sentPayloads[0].target.msgId, "e2e-g-1");
  assert.equal(sentPayloads[1].msgType, 0);
  assert.equal(sentPayloads[1].target.msgId, "e2e-g-1");
  assert.equal(h.calls.filter(c => c.req?.method === "qq/final-active").length, 0);
  const st1 = (await h.tool("get_status", { session_context: { session_id: "owner" } })).result.bots[0].jobs.find(j => j.id === jobG.id);
  assert.equal(st1.state, "failed");
  assert.equal(st1.code, "QQ_API_40054010");
  // Retrying same request_id is rejected with QUESTION_NOT_WAITING and issues zero SDK calls
  const retrySame = await h.reply(jobG, "提取码：ABCD-1234");
  assert.equal(retrySame.ok, false);
  assert.equal(retrySame.errorCode, "QUESTION_NOT_WAITING");
  assert.equal(sentPayloads.length, 2);

  // 2. C2C reply_to_qq hitting 40054010: ONLY 1 passive plain-text call, ZERO proactive retries
  sentPayloads.length = 0;
  await h.notify("qq/message", {
    botId: "bot1", appId: "12345", kind: "c2c", rawEventType: "C2C_MESSAGE_CREATE",
    messageId: "e2e-c2c-1", senderId: "admin-1", timestamp: new Date(h.clock.now).toISOString(), text: "发我链接",
  });
  const c2cJob = (await h.tool("get_status", { session_context: { session_id: "owner" } })).result.bots[0].jobs.find(j => j.chatType === "c2c");
  const rC2c = await h.reply(c2cJob, "http://10.0.0.8:18765/g/tok/f/1/a.xlsx");
  assert.equal(rC2c.ok, false);
  assert.equal(rC2c.errorCode, "QQ_API_40054010");
  assert.equal(sentPayloads.length, 1);
  assert.equal(sentPayloads[0].msgType, 0);
  assert.equal(h.calls.filter(c => c.req?.method === "qq/final-active").length, 0);

  // Publish one file to group and one to group2 for /files tests
  const pub1 = await h.tool("publish_lan_file", {
    bot_id: "bot1", group_openid: "group",
    cindy_handoff_files: [{ ref: "handoff:123e4567-e89b-42d3-a456-426614174031", name: "一服表.xlsx", size: 100, sha256: "a".repeat(64) }],
    session_context: { session_id: "owner" },
  });
  assert.equal(pub1.ok, true);
  const pub2 = await h.tool("publish_lan_file", {
    bot_id: "bot1", group_openid: "group2",
    cindy_handoff_files: [{ ref: "handoff:123e4567-e89b-42d3-a456-426614174032", name: "二服机密.xlsx", size: 100, sha256: "b".repeat(64) }],
    session_context: { session_id: "owner" },
  });
  assert.equal(pub2.ok, true);

  // 3. /files with msgIdx when URLs are blocked by 40054010 -> falls back to same-group pickup-code list and marks replied
  sentPayloads.length = 0;
  mode = "block_urls_only";
  await h.notify("qq/message", {
    botId: "bot1", appId: "12345", kind: "group", rawEventType: "GROUP_AT_MESSAGE_CREATE",
    messageId: "cmd-f-1", groupId: "group", senderId: "u1", msgIdx: "ref-f-1",
    timestamp: new Date(h.clock.now).toISOString(), text: "<@!12345> /files",
  });
  assert.equal(sentPayloads.length, 2, "with msgIdx: plain(URL)->40054010, then plain(pickup_code)->ok");
  assert.equal(sentPayloads[0].msgType, 0);
  assert.ok(sentPayloads[0].content.includes(pub1.result.files[0].download_url));
  assert.equal(sentPayloads[1].msgType, 0);
  assert.ok(sentPayloads[1].content.includes(pub1.result.files[0].pickup_code));
  assert.ok(!/https?:\/\//i.test(sentPayloads[1].content));
  assert.ok(!sentPayloads[1].content.includes("二服机密.xlsx"));
  let fJob = (await h.tool("get_status", { session_context: { session_id: "owner" } })).result.bots[0].jobs.find(j => j.code === "LAN_FILES_QUERY");
  assert.equal(fJob.state, "replied");

  // 4. /files without msgIdx when URLs are blocked by 40054010 -> 2(URL)->0(URL)->0(pickup_code) and marks replied
  sentPayloads.length = 0;
  await h.notify("qq/message", {
    botId: "bot1", appId: "12345", kind: "group", rawEventType: "GROUP_AT_MESSAGE_CREATE",
    messageId: "cmd-f-2", groupId: "group", senderId: "u1",
    timestamp: new Date(h.clock.now).toISOString(), text: "<@!12345> /files",
  });
  assert.equal(sentPayloads.length, 3, "without msgIdx: markdown(URL)->plain(URL)->plain(pickup_code)");
  assert.equal(sentPayloads[0].msgType, 2);
  assert.equal(sentPayloads[1].msgType, 0);
  assert.equal(sentPayloads[2].msgType, 0);
  assert.ok(sentPayloads[2].content.includes(pub1.result.files[0].pickup_code));

  // 5. /files when even pickup-code fallback is rejected by 40054010 -> state MUST be failed, NOT replied
  sentPayloads.length = 0;
  mode = "block_all_40054010";
  await h.notify("qq/message", {
    botId: "bot1", appId: "12345", kind: "group", rawEventType: "GROUP_AT_MESSAGE_CREATE",
    messageId: "cmd-f-3", groupId: "group", senderId: "u1", msgIdx: "ref-f-3",
    timestamp: new Date(h.clock.now).toISOString(), text: "<@!12345> /files",
  });
  const jobsAfterFail = (await h.tool("get_status", { session_context: { session_id: "owner" } })).result.bots[0].jobs;
  assert.equal(jobsAfterFail[0].state, "failed");
  assert.equal(jobsAfterFail[0].code, "QQ_API_40054010");

  // 6. /files on timeout/network fault -> MUST NOT send fallbackText and MUST record uncertain (not replied)
  sentPayloads.length = 0;
  mode = "timeout";
  await h.notify("qq/message", {
    botId: "bot1", appId: "12345", kind: "group", rawEventType: "GROUP_AT_MESSAGE_CREATE",
    messageId: "cmd-f-4", groupId: "group", senderId: "u1", msgIdx: "ref-f-4",
    timestamp: new Date(h.clock.now).toISOString(), text: "<@!12345> /files",
  });
  assert.equal(sentPayloads.length, 1, "timeout must not trigger pickup-code fallback");
  const jobsAfterTimeout = (await h.tool("get_status", { session_context: { session_id: "owner" } })).result.bots[0].jobs;
  assert.equal(jobsAfterTimeout[0].state, "uncertain");
  assert.equal(jobsAfterTimeout[0].code, "QQ_SEND_UNCERTAIN");
});
