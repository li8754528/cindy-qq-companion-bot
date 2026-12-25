import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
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

  const permanentCfg = lanDownloadFrom({ retentionDays: 0 });
  assert.equal(permanentCfg.retentionDays, 0);

  for (const bad of [
    { port: 80 }, { port: 70000 }, { port: "18765" },
    { retentionDays: -1 }, { retentionDays: 31 },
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

    // 3. Direct link for Group A Excel renders HTML preview by default, and ?download=1 streams exact raw bytes
    const viewExcel = await fetch(pubA.files[0].download_url);
    assert.equal(viewExcel.status, 200);
    assert.equal(viewExcel.headers.get("content-type"), "text/html; charset=utf-8");
    assert.equal(viewExcel.headers.get("x-content-type-options"), "nosniff");
    const viewExcelHtml = await viewExcel.text();
    assert.ok(viewExcelHtml.includes("12月玩家报表.xlsx"));
    assert.ok(viewExcelHtml.includes("?download=1"));

    const dlExcel = await fetch(pubA.files[0].download_url + "?download=1");
    assert.equal(dlExcel.status, 200);
    assert.equal(dlExcel.headers.get("content-type"), safeDownloadMime("a.xlsx"));
    assert.equal(dlExcel.headers.get("x-content-type-options"), "nosniff");
    assert.match(dlExcel.headers.get("content-disposition") || "", /^attachment;.*filename\*=UTF-8''/);
    assert.deepEqual(Buffer.from(await dlExcel.arrayBuffer()), excelBytes);

    // 4. Uploaded .html opens inline in opaque-origin sandbox CSP (no allow-same-origin), and ?download=1 forces safe attachment
    const viewHtml = await fetch(pubA.files[1].download_url);
    assert.equal(viewHtml.status, 200);
    assert.equal(viewHtml.headers.get("content-type"), "text/html; charset=utf-8");
    assert.match(viewHtml.headers.get("content-disposition") || "", /^inline;/);
    const htmlCsp = viewHtml.headers.get("content-security-policy") || "";
    assert.ok(htmlCsp.includes("sandbox") && htmlCsp.includes("allow-scripts"));
    assert.ok(!htmlCsp.includes("allow-same-origin"), "sandboxed HTML must never grant allow-same-origin");
    assert.deepEqual(Buffer.from(await viewHtml.arrayBuffer()), htmlBytes);

    const dlHtml = await fetch(pubA.files[1].download_url + "?download=1");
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

    // 6. Pickup code works case-insensitively and without hyphen (preview default, ?download=1 raw bytes)
    const rawCode = pubA.files[0].pickup_code.replace("-", "").toLowerCase();
    const dlByCode = await fetch(`${base}/c/${rawCode}?download=1`);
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
      assert.equal(excelRec.download_count, 4);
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

    // Verify downloaded bytes match exact source Excel via ?download=1 (and default URL renders preview)
    const previewRes = await fetch(published.files[0].download_url);
    assert.equal(previewRes.status, 200);
    assert.equal(previewRes.headers.get("content-type"), "text/html; charset=utf-8");
    const res = await fetch(published.files[0].download_url + "?download=1");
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
    senderId: "772942C8F9863DACC365E4C47F32DAE7",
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
    const dl1 = await fetch(published.files[0].download_url + "?download=1");
    const dl2 = await fetch(published.files[1].download_url + "?download=1");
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
    messageId: "e2e-c2c-1", senderId: "772942C8F9863DACC365E4C47F32DAE7", timestamp: new Date(h.clock.now).toISOString(), text: "发我链接",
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

test("Permanent LAN retention (retention_days=0) never expires or auto-evicts, persists across restarts, and drops when local file is deleted", async () => {
  const dir = mkTempDir();
  let now = Date.UTC(2026, 11, 23, 2, 0, 0);
  const server = new LanFileServer({ storageDir: dir, now: () => now, allowEphemeralPort: true });
  try {
    const st = await server.configure({
      enabled: true,
      port: 0,
      publicHost: "127.0.0.1",
      retentionDays: 7,
      groups: [{ botId: "bot1", groupOpenid: "grp-perm", label: "长期群", allowed: true }],
    });
    const reportBytes = Buffer.from("<html><body>离线报告</body></html>");
    const cfgBytes = Buffer.from("PK\x03\x04config-7day");

    // 1. Publish permanent report (retentionDays: 0) and 7-day config (retentionDays: 7)
    const pubPerm = server.publishBuffers({
      botId: "bot1",
      groupOpenid: "grp-perm",
      retentionDays: 0,
      note: "永久排查报告",
      items: [{ buffer: reportBytes, fileName: "正式服-排查报告.html", sha256: sha256(reportBytes) }],
    });
    assert.equal(pubPerm.retention_days, 0);
    assert.equal(pubPerm.permanent, true);
    assert.equal(pubPerm.files[0].expires_at, null);
    assert.equal(pubPerm.files[0].permanent, true);

    const pubCfg = server.publishBuffers({
      botId: "bot1",
      groupOpenid: "grp-perm",
      retentionDays: 7,
      note: "策划 config 表",
      items: [{ buffer: cfgBytes, fileName: "config_activity.xlsx", sha256: sha256(cfgBytes) }],
    });
    assert.equal(pubCfg.retention_days, 7);
    assert.equal(pubCfg.permanent, false);
    assert.equal(pubCfg.files[0].permanent, false);
    assert.ok(Number.isSafeInteger(pubCfg.files[0].expires_at));

    // Portal page renders "永久有效" for permanent file and "剩余 7 天" for config file
    const portalHtml = await (await fetch(pubPerm.group_portal_url)).text();
    assert.ok(portalHtml.includes("永久有效"));
    assert.ok(portalHtml.includes("剩余 7 天"));

    // 2. Advance clock by 10 years: 7-day config expires, permanent report survives and downloads cleanly
    now += 3650 * 24 * 60 * 60 * 1000;
    const swept = server.sweep();
    assert.equal(swept.expired, 1);
    assert.equal((await fetch(pubCfg.files[0].download_url)).status, 404);
    const dlPerm = await fetch(pubPerm.files[0].download_url);
    assert.equal(dlPerm.status, 200);
    assert.deepEqual(Buffer.from(await dlPerm.arrayBuffer()), reportBytes);
    const dlByCode = await fetch(`${st.baseUrl}/c/${pubPerm.files[0].pickup_code.replace("-", "")}`);
    assert.equal(dlByCode.status, 200);

    // 3. Persistence across restart keeps permanent file (expiresAt === null) intact
    await server.close();
    const server2 = new LanFileServer({ storageDir: dir, now: () => now, allowEphemeralPort: true });
    try {
      await server2.configure({
        enabled: true,
        port: 0,
        publicHost: "127.0.0.1",
        retentionDays: 7,
        groups: [{ botId: "bot1", groupOpenid: "grp-perm", label: "长期群", allowed: true }],
      });
      const listed = server2.listGroupFiles({ botId: "bot1", groupOpenid: "grp-perm" });
      assert.equal(listed.total_count, 1);
      assert.equal(listed.files[0].file_name, "正式服-排查报告.html");
      assert.equal(listed.files[0].expires_at, null);
      assert.equal(listed.files[0].permanent, true);
      assert.equal((await fetch(listed.files[0].download_url)).status, 200);

      // 4. Quota eviction never deletes permanent files when timed files exceed quota
      const tiny = Buffer.from("t");
      for (let i = 0; i < 205; i++) {
        server2.publishBuffers({
          botId: "bot1",
          groupOpenid: "grp-perm",
          retentionDays: 7,
          items: [{ buffer: tiny, fileName: `tmp_${i}.txt`, sha256: sha256(tiny) }],
        });
      }
      const afterQuotaPage1 = server2.listGroupFiles({ botId: "bot1", groupOpenid: "grp-perm", limit: 200, offset: 0 });
      assert.equal(afterQuotaPage1.total_count, 201, "200 timed files + 1 permanent file should coexist");
      assert.equal(afterQuotaPage1.has_more, true);
      const afterQuotaPage2 = server2.listGroupFiles({ botId: "bot1", groupOpenid: "grp-perm", limit: 200, offset: 200 });
      assert.ok(afterQuotaPage2.files.some(f => f.file_id === pubPerm.files[0].file_id), "permanent file must survive quota eviction and be reachable via pagination");
      assert.equal((await fetch(listed.files[0].download_url)).status, 200);

      // 5. Manually deleting the local disk file makes the link 404 and prunes the stale index entry
      const rec = server2.index.files.find(f => f.id === pubPerm.files[0].file_id);
      const diskPath = server2.fileDiskPath(rec.scopeHash, rec.id);
      fs.unlinkSync(diskPath);
      assert.equal((await fetch(listed.files[0].download_url)).status, 404);
      const afterDiskDelete = server2.listGroupFiles({ botId: "bot1", groupOpenid: "grp-perm", limit: 200, offset: 200 });
      assert.equal(afterDiskDelete.total_count, 200);
      assert.ok(!afterDiskDelete.files.some(f => f.file_id === pubPerm.files[0].file_id), "deleted local file must disappear from listing");
    } finally {
      await server2.close();
    }
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Bundled runtime publish_lan_file accepts retention_days=0 and /files displays 永久有效", async () => {
  const h = await runtime();
  const job = await h.receive("q-perm-1", "生成排查网页");
  const pubPerm = await h.tool("publish_lan_file", {
    request_id: job.id,
    retention_days: 0,
    note: "排查网页报告",
    cindy_handoff_files: [{ ref: "handoff:123e4567-e89b-42d3-a456-426614174099", name: "排查报告.html", size: 512, sha256: "d".repeat(64) }],
    session_context: { session_id: job.taskId },
  });
  assert.equal(pubPerm.ok, true);
  assert.equal(pubPerm.result.retention_days, 0);
  assert.equal(pubPerm.result.permanent, true);
  assert.equal(pubPerm.result.files[0].expires_at, null);

  const pubBad = await h.tool("publish_lan_file", {
    request_id: job.id,
    retention_days: -1,
    cindy_handoff_files: [{ ref: "handoff:123e4567-e89b-42d3-a456-426614174098", name: "bad.html", size: 128, sha256: "e".repeat(64) }],
    session_context: { session_id: job.taskId },
  });
  assert.equal(pubBad.ok, false);
  assert.equal(pubBad.errorCode, "INVALID_MEDIA");

  await h.notify("qq/message", {
    botId: "bot1",
    appId: "12345",
    kind: "group",
    rawEventType: "GROUP_AT_MESSAGE_CREATE",
    messageId: "cmd-perm-files-1",
    groupId: "group",
    senderId: "player-perm",
    timestamp: new Date(h.clock.now).toISOString(),
    msgIdx: "ref-perm-files-1",
    text: "<@!12345> /files",
  });
  const cmdReply = h.calls.filter(c => c.req?.method === "qq/command-reply").at(-1)?.req.params;
  assert.ok(cmdReply.text.includes("排查报告.html"));
  assert.ok(cmdReply.text.includes("永久有效"));
  assert.ok(cmdReply.fallbackText.includes("永久有效"));
});

test("Review P1-1: permanent files use separate quota from timed files, never evict new timed batches, and reject over-capacity permanent batches atomically", async () => {
  const dir = mkTempDir();
  const server = new LanFileServer({
    storageDir: dir,
    allowEphemeralPort: true,
    quotas: {
      maxTimedFilesPerGroup: 3,
      maxTimedBytesPerGroup: 1024,
      maxTimedFilesTotal: 5,
      maxTimedBytesTotal: 2048,
      maxPermanentFilesPerGroup: 4,
      maxPermanentBytesPerGroup: 100,
      maxPermanentFilesTotal: 6,
      maxPermanentBytesTotal: 200,
    },
  });
  try {
    await server.configure({
      enabled: true,
      port: 0,
      publicHost: "127.0.0.1",
      retentionDays: 7,
      groups: [
        { botId: "bot1", groupOpenid: "grp-a", label: "A群", allowed: true },
        { botId: "bot1", groupOpenid: "grp-b", label: "B群", allowed: true },
      ],
    });
    const b10 = Buffer.from("0123456789");

    // Fill Group A permanent quota (4 files, 40 bytes) — exceeds maxTimedFilesPerGroup (3)
    const permA = [];
    for (let i = 0; i < 4; i++) {
      permA.push(server.publishBuffers({
        botId: "bot1",
        groupOpenid: "grp-a",
        retentionDays: 0,
        items: [{ buffer: b10, fileName: `perm_a_${i}.html`, sha256: sha256(b10) }],
      }));
    }

    // 1. Publishing a 2-file timed batch in Group A MUST keep BOTH timed files alive & downloadable
    const timedA = server.publishBuffers({
      botId: "bot1",
      groupOpenid: "grp-a",
      retentionDays: 7,
      items: [
        { buffer: b10, fileName: "config_1.xlsx", sha256: sha256(b10) },
        { buffer: b10, fileName: "config_2.xlsx", sha256: sha256(b10) },
      ],
    });
    assert.equal(timedA.files.length, 2);
    assert.equal((await fetch(timedA.files[0].download_url)).status, 200);
    assert.equal((await fetch(timedA.files[1].download_url)).status, 200);

    // 2. Group A's permanent files never break Group B's timed publishes
    const timedB = server.publishBuffers({
      botId: "bot1",
      groupOpenid: "grp-b",
      retentionDays: 7,
      items: [{ buffer: b10, fileName: "config_b.xlsx", sha256: sha256(b10) }],
    });
    assert.equal((await fetch(timedB.files[0].download_url)).status, 200);

    // 3. Exceeding Group A permanent count quota rejects cleanly with LAN_QUOTA_EXCEEDED without deleting existing permanent files
    assert.throws(
      () => server.publishBuffers({
        botId: "bot1",
        groupOpenid: "grp-a",
        retentionDays: 0,
        items: [{ buffer: b10, fileName: "perm_overflow.html", sha256: sha256(b10) }],
      }),
      err => err.code === "LAN_QUOTA_EXCEEDED",
    );
    for (const p of permA) {
      assert.equal((await fetch(p.files[0].download_url)).status, 200);
    }

    // 4. Exceeding Group B permanent byte quota rejects whole batch atomically and leaves no orphan files
    const b60 = Buffer.alloc(60, 0x41);
    assert.throws(
      () => server.publishBuffers({
        botId: "bot1",
        groupOpenid: "grp-b",
        retentionDays: 0,
        items: [
          { buffer: b60, fileName: "big1.html", sha256: sha256(b60) },
          { buffer: b60, fileName: "big2.html", sha256: sha256(b60) },
        ],
      }),
      err => err.code === "LAN_QUOTA_EXCEEDED",
    );
    assert.deepEqual(server.sweep(), { expired: 0, orphans: 0 });

    // 5. Pagination returns all items cleanly via offset & has_more
    const page1 = server.listGroupFiles({ botId: "bot1", groupOpenid: "grp-a", limit: 2, offset: 0 });
    assert.equal(page1.total_count, 6);
    assert.equal(page1.files.length, 2);
    assert.equal(page1.has_more, true);
    const page3 = server.listGroupFiles({ botId: "bot1", groupOpenid: "grp-a", limit: 2, offset: 4 });
    assert.equal(page3.files.length, 2);
    assert.equal(page3.has_more, false);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Review P1-2: transient EIO never drops permanent index or unlinks files on sweep, and mid-publish missing disk file rolls back batch", async () => {
  const dir = mkTempDir();
  const server = new LanFileServer({ storageDir: dir, allowEphemeralPort: true });
  const realLstat = fs.lstatSync;
  try {
    await server.configure({
      enabled: true,
      port: 0,
      publicHost: "127.0.0.1",
      retentionDays: 7,
      groups: [{ botId: "bot1", groupOpenid: "grp-io", label: "IO测试群", allowed: true }],
    });
    const bytes = Buffer.from("PERMANENT-REPORT-BYTES");
    const pub = server.publishBuffers({
      botId: "bot1",
      groupOpenid: "grp-io",
      retentionDays: 0,
      items: [{ buffer: bytes, fileName: "永不丢失.html", sha256: sha256(bytes) }],
    });
    const rec = server.index.files.find(f => f.id === pub.files[0].file_id);
    const diskPath = server.fileDiskPath(rec.scopeHash, rec.id);

    // 1. Simulate transient EIO on lstatSync during sweep & listGroupFiles
    fs.lstatSync = p => {
      if (path.resolve(String(p)) === diskPath) {
        throw Object.assign(new Error("transient I/O error"), { code: "EIO" });
      }
      return realLstat(p);
    };
    const sweptDuringEio = server.sweep();
    assert.deepEqual(sweptDuringEio, { expired: 0, orphans: 0 });
    const listDuringEio = server.listGroupFiles({ botId: "bot1", groupOpenid: "grp-io" });
    assert.equal(listDuringEio.total_count, 1, "transient EIO must keep index entry");

    // Recover from EIO: subsequent sweep must NOT unlink the file, and download still works
    fs.lstatSync = realLstat;
    assert.deepEqual(server.sweep(), { expired: 0, orphans: 0 });
    assert.equal(fs.existsSync(diskPath), true);
    const dl = await fetch(pub.files[0].download_url);
    assert.equal(dl.status, 200);
    assert.deepEqual(Buffer.from(await dl.arrayBuffer()), bytes);

    // 2. Multi-file publishFromCatalog where file 1 vanishes before file 2 finishes -> whole batch rolls back
    const ref1 = "handoff:123e4567-e89b-42d3-a456-426614174201";
    const ref2 = "handoff:123e4567-e89b-42d3-a456-426614174202";
    const b1 = Buffer.from("BATCH-FILE-1");
    const b2 = Buffer.from("BATCH-FILE-2");
    const store = mockStorage(new Map([[ref1, b1], [ref2, b2]]));
    const wrappedCall = async payload => {
      if (payload.request?.op === "read" && payload.request.ref === ref2) {
        // Delete the newly written file 1 on disk while file 2 is being read
        const groupDir = path.join(dir, "groups", rec.scopeHash);
        for (const f of fs.readdirSync(groupDir)) {
          const full = path.join(groupDir, f);
          if (full !== diskPath && f.endsWith(".bin")) fs.unlinkSync(full);
        }
      }
      return store.call(payload);
    };
    await assert.rejects(
      server.publishFromCatalog({
        botId: "bot1",
        groupOpenid: "grp-io",
        retentionDays: 0,
        catalog: {
          count: 2,
          media: [],
          handoffs: [
            { ref: ref1, name: "part1.html", mimeType: "", size: b1.length, sha256: sha256(b1) },
            { ref: ref2, name: "part2.html", mimeType: "", size: b2.length, sha256: sha256(b2) },
          ],
        },
        call: wrappedCall,
      }),
      err => err.code === "LAN_STORAGE_ERROR",
    );
    assert.equal(server.listGroupFiles({ botId: "bot1", groupOpenid: "grp-io" }).total_count, 1);
    assert.deepEqual(server.sweep(), { expired: 0, orphans: 0 });
  } finally {
    fs.lstatSync = realLstat;
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Review P2: disabling LAN download mid-publish rolls back catalog publish cleanly", async () => {
  const dir = mkTempDir();
  const server = new LanFileServer({ storageDir: dir, allowEphemeralPort: true });
  try {
    await server.configure({
      enabled: true,
      port: 0,
      publicHost: "127.0.0.1",
      retentionDays: 7,
      groups: [{ botId: "bot1", groupOpenid: "grp-toggle", label: "开关测试", allowed: true }],
    });
    const ref1 = "handoff:123e4567-e89b-42d3-a456-426614174211";
    const ref2 = "handoff:123e4567-e89b-42d3-a456-426614174212";
    const b1 = Buffer.from("TOGGLE-1");
    const b2 = Buffer.from("TOGGLE-2");
    const store = mockStorage(new Map([[ref1, b1], [ref2, b2]]));
    const wrappedCall = async payload => {
      if (payload.request?.op === "read" && payload.request.ref === ref2) {
        await server.configure({ enabled: false, port: 0, publicHost: "127.0.0.1", groups: [] });
      }
      return store.call(payload);
    };
    await assert.rejects(
      server.publishFromCatalog({
        botId: "bot1",
        groupOpenid: "grp-toggle",
        retentionDays: 0,
        catalog: {
          count: 2,
          media: [],
          handoffs: [
            { ref: ref1, name: "t1.html", mimeType: "", size: b1.length, sha256: sha256(b1) },
            { ref: ref2, name: "t2.html", mimeType: "", size: b2.length, sha256: sha256(b2) },
          ],
        },
        call: wrappedCall,
      }),
      err => err.code === "LAN_DOWNLOAD_DISABLED",
    );
    assert.equal(server.index.files.length, 0);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Review P2: single-file GET only stats the requested file, and bundled list_lan_files supports offset pagination", async () => {
  const dir = mkTempDir();
  const server = new LanFileServer({ storageDir: dir, allowEphemeralPort: true });
  const realLstat = fs.lstatSync;
  try {
    await server.configure({
      enabled: true,
      port: 0,
      publicHost: "127.0.0.1",
      retentionDays: 7,
      groups: [
        { botId: "bot1", groupOpenid: "grp-1", label: "群1", allowed: true },
        { botId: "bot1", groupOpenid: "grp-2", label: "群2", allowed: true },
      ],
    });
    const b = Buffer.from("sample");
    const pub1 = server.publishBuffers({
      botId: "bot1", groupOpenid: "grp-1", retentionDays: 0,
      items: [{ buffer: b, fileName: "a.html", sha256: sha256(b) }],
    });
    for (let i = 0; i < 15; i++) {
      server.publishBuffers({
        botId: "bot1", groupOpenid: "grp-2", retentionDays: 0,
        items: [{ buffer: b, fileName: `other_${i}.html`, sha256: sha256(b) }],
      });
    }
    let statCalls = 0;
    fs.lstatSync = p => { statCalls++; return realLstat(p); };
    const dl = await fetch(pub1.files[0].download_url);
    assert.equal(dl.status, 200);
    assert.equal(statCalls, 1, "single-file GET must only lstatSync the target file, not scan all groups");
  } finally {
    fs.lstatSync = realLstat;
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // Runtime list_lan_files offset & has_more
  const h = await runtime();
  const job = await h.receive("q-page-1", "分页测试");
  for (let i = 0; i < 3; i++) {
    await h.tool("publish_lan_file", {
      request_id: job.id,
      retention_days: 0,
      cindy_handoff_files: [{ ref: `handoff:123e4567-e89b-42d3-a456-42661417430${i}`, name: `doc_${i}.html`, size: 100, sha256: String(i).repeat(64) }],
      session_context: { session_id: job.taskId },
    });
  }
  const p1 = await h.tool("list_lan_files", { request_id: job.id, limit: 2, offset: 0, session_context: { session_id: job.taskId } });
  assert.equal(p1.ok, true);
  assert.equal(p1.result.total_count, 3);
  assert.equal(p1.result.files.length, 2);
  assert.equal(p1.result.has_more, true);
  const p2 = await h.tool("list_lan_files", { request_id: job.id, limit: 2, offset: 2, session_context: { session_id: job.taskId } });
  assert.equal(p2.ok, true);
  assert.equal(p2.result.files.length, 1);
  assert.equal(p2.result.has_more, false);
});

test("Review R2 P1: index.json EIO on startup never resets index or unlinks permanent .bin files on sweep, and recovers cleanly", async () => {
  const dir = mkTempDir();
  const realReadFileSync = fs.readFileSync;
  const server1 = new LanFileServer({ storageDir: dir, allowEphemeralPort: true });
  const diskPaths = [];
  let portalUrl = "";
  try {
    await server1.configure({
      enabled: true, port: 0, publicHost: "127.0.0.1", retentionDays: 7,
      groups: [{ botId: "bot1", groupOpenid: "grp-eio-idx", label: "重启EIO群", allowed: true }],
    });
    for (let i = 0; i < 3; i++) {
      const b = Buffer.from(`PERM-FILE-${i}`);
      const pub = server1.publishBuffers({
        botId: "bot1", groupOpenid: "grp-eio-idx", retentionDays: 0,
        items: [{ buffer: b, fileName: `perm_${i}.html`, sha256: sha256(b) }],
      });
      portalUrl = pub.group_portal_url;
      const rec = server1.index.files.find(f => f.id === pub.files[0].file_id);
      diskPaths.push(server1.fileDiskPath(rec.scopeHash, rec.id));
    }
    await server1.close();

    // Simulate restart where reading index.json throws EIO
    const indexPath = path.resolve(dir, "index.json");
    const server2 = new LanFileServer({ storageDir: dir, allowEphemeralPort: true });
    try {
      fs.readFileSync = (p, enc) => {
        if (path.resolve(String(p)) === indexPath) {
          throw Object.assign(new Error("index read EIO"), { code: "EIO" });
        }
        return realReadFileSync(p, enc);
      };
      const stErr = await server2.configure({
        enabled: true, port: 0, publicHost: "127.0.0.1", retentionDays: 7,
        groups: [{ botId: "bot1", groupOpenid: "grp-eio-idx", label: "重启EIO群", allowed: true }],
      });
      assert.equal(stErr.state, "error");
      assert.equal(stErr.code, "LAN_STORAGE_ERROR");
      assert.equal(server2.indexLoaded, false);
      assert.equal(fs.existsSync(indexPath), true, "index.json must NOT be renamed/wiped on EIO");
      // Sweep while EIO persists must delete 0 files
      assert.deepEqual(server2.sweep(), { expired: 0, orphans: 0 });
      for (const p of diskPaths) assert.equal(fs.existsSync(p), true);

      // EIO clears: sweep & configure reload all 3 permanent files intact
      fs.readFileSync = realReadFileSync;
      assert.deepEqual(server2.sweep(), { expired: 0, orphans: 0 });
      const stOk = await server2.configure({
        enabled: true, port: 0, publicHost: "127.0.0.1", retentionDays: 7,
        groups: [{ botId: "bot1", groupOpenid: "grp-eio-idx", label: "重启EIO群", allowed: true }],
      });
      assert.equal(stOk.state, "running");
      const listed = server2.listGroupFiles({ botId: "bot1", groupOpenid: "grp-eio-idx" });
      assert.equal(listed.total_count, 3);
      for (const p of diskPaths) assert.equal(fs.existsSync(p), true);
      assert.equal((await fetch(listed.files[0].download_url)).status, 200);
      assert.ok(portalUrl);
    } finally {
      fs.readFileSync = realReadFileSync;
      await server2.close();
    }

    // Corrupt index.json recovery must persist orphanSweepBlocked across consecutive restarts
    fs.writeFileSync(indexPath, "{broken-json", "utf8");
    for (let restart = 0; restart < 2; restart++) {
      const s = new LanFileServer({ storageDir: dir, allowEphemeralPort: true });
      try {
        await s.configure({
          enabled: true, port: 0, publicHost: "127.0.0.1", retentionDays: 7,
          groups: [{ botId: "bot1", groupOpenid: "grp-eio-idx", label: "重启EIO群", allowed: true }],
        });
        assert.equal(s.orphanSweepBlocked, true, `corrupt recovery restart #${restart + 1} must stay protected`);
        assert.deepEqual(s.sweep(), { expired: 0, orphans: 0 });
        for (const p of diskPaths) assert.equal(fs.existsSync(p), true, `corrupt recovery restart #${restart + 1} must preserve .bin files`);
      } finally {
        await s.close();
      }
    }

    // Missing index.json with existing .bin files must also stay protected across two consecutive restarts
    if (fs.existsSync(indexPath)) fs.unlinkSync(indexPath);
    for (let restart = 0; restart < 2; restart++) {
      const s = new LanFileServer({ storageDir: dir, allowEphemeralPort: true });
      try {
        await s.configure({
          enabled: true, port: 0, publicHost: "127.0.0.1", retentionDays: 7,
          groups: [{ botId: "bot1", groupOpenid: "grp-eio-idx", label: "重启EIO群", allowed: true }],
        });
        assert.equal(s.orphanSweepBlocked, true, `missing index restart #${restart + 1} must stay protected`);
        assert.deepEqual(s.sweep(), { expired: 0, orphans: 0 });
        for (const p of diskPaths) assert.equal(fs.existsSync(p), true, `missing index restart #${restart + 1} must preserve .bin files`);
      } finally {
        await s.close();
      }
    }

    // Valid index.json containing a malformed file record (missing pickupCode) must protect .bin files on sweep
    const rawSaved = JSON.parse(fs.readFileSync(indexPath, "utf8"));
    rawSaved.orphanSweepBlocked = false;
    rawSaved.files = [{ id: "0".repeat(24), botId: "bot1", groupOpenid: "grp-eio-idx", fileName: "broken.html", bytes: 10, createdAt: Date.now(), expiresAt: null }];
    fs.writeFileSync(indexPath, JSON.stringify(rawSaved), "utf8");
    const server5 = new LanFileServer({ storageDir: dir, allowEphemeralPort: true });
    try {
      await server5.configure({
        enabled: true, port: 0, publicHost: "127.0.0.1", retentionDays: 7,
        groups: [{ botId: "bot1", groupOpenid: "grp-eio-idx", label: "重启EIO群", allowed: true }],
      });
      assert.equal(server5.orphanSweepBlocked, true, "skipped malformed file record must block orphan sweep");
      assert.deepEqual(server5.sweep(), { expired: 0, orphans: 0 });
      for (const p of diskPaths) assert.equal(fs.existsSync(p), true);
    } finally {
      await server5.close();
    }
  } finally {
    fs.readFileSync = realReadFileSync;
    await server1.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Review R2 P2: publishFromCatalog pre-checks handoff bytes before any disk write, and rolls back if group is removed mid-publish", async () => {
  const dir = mkTempDir();
  const server = new LanFileServer({
    storageDir: dir,
    allowEphemeralPort: true,
    quotas: { maxPermanentBytesPerGroup: 1, maxPermanentBytesTotal: 10 },
  });
  try {
    await server.configure({
      enabled: true, port: 0, publicHost: "127.0.0.1", retentionDays: 7,
      groups: [{ botId: "bot1", groupOpenid: "grp-pre", label: "预检群", allowed: true }],
    });
    const ref1 = "handoff:123e4567-e89b-42d3-a456-426614174401";
    const ref2 = "handoff:123e4567-e89b-42d3-a456-426614174402";
    let readCalls = 0;
    const b1 = Buffer.from("a");
    const store = mockStorage(new Map([[ref1, b1], [ref2, b1]]));
    await assert.rejects(
      server.publishFromCatalog({
        botId: "bot1", groupOpenid: "grp-pre", retentionDays: 0,
        catalog: {
          count: 2,
          media: [],
          handoffs: [
            { ref: ref1, name: "a.html", mimeType: "", size: 1, sha256: sha256(b1) },
            { ref: ref2, name: "b.html", mimeType: "", size: 1, sha256: sha256(b1) },
          ],
        },
        call: async payload => { readCalls++; return store.call(payload); },
      }),
      err => err.code === "LAN_QUOTA_EXCEEDED",
    );
    assert.equal(readCalls, 0, "known handoff bytes over permanent limit must reject before reading storage or writing disk");
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // Group removed from configure({groups:[]}) mid-publish must reject with GROUP_LAN_DOWNLOAD_DISABLED and roll back
  const dir2 = mkTempDir();
  const server2 = new LanFileServer({ storageDir: dir2, allowEphemeralPort: true });
  try {
    await server2.configure({
      enabled: true, port: 0, publicHost: "127.0.0.1", retentionDays: 7,
      groups: [{ botId: "bot1", groupOpenid: "grp-rm", label: "移除测试", allowed: true }],
    });
    const ref1 = "handoff:123e4567-e89b-42d3-a456-426614174411";
    const ref2 = "handoff:123e4567-e89b-42d3-a456-426614174412";
    const b1 = Buffer.from("RM-1");
    const b2 = Buffer.from("RM-2");
    const store = mockStorage(new Map([[ref1, b1], [ref2, b2]]));
    await assert.rejects(
      server2.publishFromCatalog({
        botId: "bot1", groupOpenid: "grp-rm", retentionDays: 0,
        catalog: {
          count: 2,
          media: [],
          handoffs: [
            { ref: ref1, name: "r1.html", mimeType: "", size: b1.length, sha256: sha256(b1) },
            { ref: ref2, name: "r2.html", mimeType: "", size: b2.length, sha256: sha256(b2) },
          ],
        },
        call: async payload => {
          if (payload.request?.op === "read" && payload.request.ref === ref2) {
            await server2.configure({ enabled: true, port: 0, publicHost: "127.0.0.1", groups: [] });
          }
          return store.call(payload);
        },
      }),
      err => err.code === "GROUP_LAN_DOWNLOAD_DISABLED",
    );
    assert.equal(server2.index.files.length, 0);
  } finally {
    await server2.close();
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test("Review R2 P2: bundled node/worker.cjs and main.js preserve LAN_QUOTA_EXCEEDED across the JSON-RPC boundary", async () => {
  const dir = mkTempDir();
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");
  try {
    // Seed index.json with 1000 permanent files in bot1:grp-full so the next permanent publish hits LAN_QUOTA_EXCEEDED
    const scopeHash = createHash("sha256").update(JSON.stringify(["bot1", "grp-full"])).digest("hex").slice(0, 32);
    const groupDir = path.join(dir, "groups", scopeHash);
    fs.mkdirSync(groupDir, { recursive: true });
    const now = Date.now();
    const files = [];
    for (let i = 0; i < 1000; i++) {
      files.push({
        id: i.toString(16).padStart(24, "0"),
        pickupCode: ("PQ" + String(i).padStart(6, "2")).slice(0, 8),
        botId: "bot1",
        groupOpenid: "grp-full",
        scopeHash,
        fileName: `f_${i}.html`,
        mimeType: "application/octet-stream",
        bytes: 10,
        sha256: "a".repeat(64),
        note: "",
        requestId: "",
        uploadedBy: "",
        createdAt: now - 1000 + i,
        expiresAt: null,
        downloadCount: 0,
      });
    }
    fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify({
      schema: 1,
      groups: { "bot1:grp-full": { botId: "bot1", groupOpenid: "grp-full", scopeHash, token: "tok_full_group_1234567890", label: "满配额群", createdAt: now, rotatedAt: now } },
      files,
    }), "utf8");

    const workerPath = path.join(root, "node", "worker.cjs");
    const bootstrap = `
      globalThis.cindy = { host: { call: async (_s, _t, p) => ({ content: [{ type: "text", text: JSON.stringify(p?.request?.op === "delete" ? { ok: true, deleted: true } : { ok: true, size: 4, sha256: "${sha256(Buffer.from("test"))}", base64: "${Buffer.from("test").toString("base64")}", nextOffset: null }) }] }) } };
      require(${JSON.stringify(workerPath)});
    `;
    const child = spawn(process.execPath, ["-e", bootstrap], {
      cwd: root,
      env: { ...process.env, QQ_COMPANION_LAN_DIR: dir },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "", stderr = "", sentPublish = false;
    child.stdout.on("data", chunk => { stdout += chunk; });
    child.stderr.on("data", chunk => { stderr += chunk; });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "lan/configure", params: { enabled: true, port: 19877, publicHost: "127.0.0.1", retentionDays: 7, groups: [{ botId: "bot1", groupOpenid: "grp-full", label: "满配额群", allowed: true }] } }) + "\n");
    const exitCode = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { child.kill(); reject(new Error("worker timed out: " + stdout + " / " + stderr)); }, 8000);
      child.stdout.on("data", () => {
        const lines = stdout.split("\n").filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
        if (!sentPublish && lines.some(x => x.id === 1)) {
          sentPublish = true;
          child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "lan/publish", params: { botId: "bot1", groupId: "grp-full", retentionDays: 0, attachments: [], cindy_handoff_files: [{ ref: "handoff:123e4567-e89b-42d3-a456-426614174499", name: "over.html", size: 4, sha256: sha256(Buffer.from("test")) }] } }) + "\n");
        }
        if (lines.some(x => x.id === 2)) child.stdin.end();
      });
      child.once("error", reject);
      child.once("exit", code => { clearTimeout(timer); resolve(code); });
    });
    assert.equal(exitCode, 0, stderr);
    const msgs = stdout.trim().split("\n").map(l => JSON.parse(l));
    const pubErr = msgs.find(m => m.id === 2);
    assert.equal(pubErr?.error?.message, "LAN_QUOTA_EXCEEDED", "worker.cjs RPC allowlist must forward LAN_QUOTA_EXCEEDED");

    // Verify bundled main.js maps worker LAN_QUOTA_EXCEEDED cleanly instead of QQ_UPLOAD_FAILED
    const h = await runtime();
    const job = await h.receive("q-quota-1", "生成报告");
    h.failures.lan = req => req.method === "lan/publish" ? { ok: false, message: pubErr.error.message } : null;
    const toolRes = await h.tool("publish_lan_file", {
      request_id: job.id,
      retention_days: 0,
      cindy_handoff_files: [{ ref: "handoff:123e4567-e89b-42d3-a456-426614174498", name: "over.html", size: 4, sha256: sha256(Buffer.from("test")) }],
      session_context: { session_id: job.taskId },
    });
    assert.equal(toolRes.ok, false);
    assert.equal(toolRes.errorCode, "LAN_QUOTA_EXCEEDED");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Review R3 P2: qq/tick automatically retries lan/configure after transient LAN_STORAGE_ERROR and clears retry flag on recovery", async () => {
  const h = await runtime();
  let storageFail = true;
  h.failures.lan = req => {
    if (req.method === "lan/configure" && storageFail) {
      return {
        ok: true,
        result: {
          enabled: true, running: false, state: "error", code: "LAN_STORAGE_ERROR",
          port: 18765, configuredPort: 18765, publicHost: "", detectedIp: "10.0.0.8",
          lanIpUnavailable: false, detectedIps: [], baseUrl: "", displayHost: "",
          retentionDays: 7, totalFiles: 0, totalBytes: 0, groups: {},
        },
      };
    }
    return null;
  };
  await h.ui("reload");
  const duringErr = await h.tool("get_status", { session_context: { session_id: "owner" } });
  assert.equal(duringErr.result.lanDownload.state, "error");
  assert.equal(duringErr.result.lanDownload.code, "LAN_STORAGE_ERROR");

  // Once EIO clears, a single qq/tick automatically re-runs lan/configure and recovers to running
  storageFail = false;
  h.failures.lan = null;
  const beforeCfg = h.calls.filter(c => c.req?.method === "lan/configure").length;
  await h.notify("qq/tick", { bots: {} });
  await new Promise(r => setTimeout(r, 0));
  const afterCfg = h.calls.filter(c => c.req?.method === "lan/configure").length;
  assert.equal(afterCfg, beforeCfg + 1, "qq/tick must retry lan/configure after LAN_STORAGE_ERROR");
  const recovered = await h.tool("get_status", { session_context: { session_id: "owner" } });
  assert.equal(recovered.result.lanDownload.state, "running");
  assert.equal(recovered.result.lanDownload.running, true);

  // Subsequent qq/tick does NOT spam lan/configure once recovered
  await h.notify("qq/tick", { bots: {} });
  await new Promise(r => setTimeout(r, 0));
  assert.equal(h.calls.filter(c => c.req?.method === "lan/configure").length, afterCfg);
});
