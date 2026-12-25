import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runtime, configuration } from './runtime-fixture.mjs';
import { DEFAULT_LOCKED_PRIVATE_ADMIN_OPENIDS, effectivePrivateAdminOpenids, privateAdmin } from '../src/config.mjs';
import { readProposalsFromProjects, formatDocListReply } from '../src/doc-status.mjs';
import { QQClientBridge } from '../src/qq-client.mjs';

const privateRoute = { agentKind: 'codex', providerId: 'local', model: 'private-model', effort: 'low', fastMode: false };
const lockedAdminId = DEFAULT_LOCKED_PRIVATE_ADMIN_OPENIDS[0];

const docConfig = (patch = {}) => {
  const cfg = structuredClone(configuration);
  cfg.bots[0].groups[0].label = '策划组';
  cfg.bots[0].groups[0].projectId = 'C:/byzft-doc';
  cfg.bots[0].groups[1].label = '玩家群';
  cfg.bots[0].groups[1].projectId = 'C:/qqGroupBot';
  cfg.bots[0].privateChat = {
    enabled: true,
    projectId: 'C:/pluginManager',
    route: privateRoute,
    allowSendImages: true,
    allowSendFiles: true,
    adminOpenids: [],
    ...patch,
  };
  return cfg;
};

test('privateAdmin is hardcoded strictly to sole owner openid, ignoring non-owners even if listed in adminOpenids', () => {
  const pc = { enabled: true, adminOpenids: ['someone-else', 'admin-2'] };
  assert.deepEqual(effectivePrivateAdminOpenids(pc), [lockedAdminId]);
  assert.equal(privateAdmin(pc, lockedAdminId), true);
  assert.equal(privateAdmin(pc, 'someone-else'), false);
  assert.equal(privateAdmin(pc, 'stranger-openid'), false);
  assert.equal(privateAdmin({ enabled: false, adminOpenids: [lockedAdminId] }, lockedAdminId), false);
});

test('readProposalsFromProjects isolates symlinks/junctions, keeps same-ID items across projects and diagnoses malformed JSON', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'qq-doc-test-'));
  try {
    const projA = path.join(tmp, 'projA');
    const projB = path.join(tmp, 'projB');
    const projBad = path.join(tmp, 'projBad');
    const outside = path.join(tmp, 'outside');
    const projLink = path.join(tmp, 'projLink');
    fs.mkdirSync(path.join(projA, 'proposals'), { recursive: true });
    fs.mkdirSync(path.join(projB, 'proposals'), { recursive: true });
    fs.mkdirSync(path.join(projBad, 'proposals'), { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.mkdirSync(projLink, { recursive: true });

    fs.writeFileSync(
      path.join(projA, 'proposals', 'index.json'),
      JSON.stringify({
        schema: 1,
        items: [
          { id: 'REQ-20261225-01', title: '哪吒客栈-笑脸活动', status: '策划定稿中', version: 'v0.2', domain: 'BY', updatedAt: '2026-12-25 14:30' },
          { id: 'REQ-20261225-02', title: '瑞兽迎春', status: '等待程序确认', version: 'v1.0', domain: 'BY', source: 'V12.3.0策划案/瑞兽迎春.xlsx', updatedAt: '2026-12-25 15:10' },
        ],
      }),
      'utf8'
    );
    fs.writeFileSync(
      path.join(projB, 'proposals', 'index.json'),
      JSON.stringify({
        schema: 1,
        items: [
          { id: 'REQ-20261225-01', title: '另一项目同名编号', status: '已完成', version: 'v1.0', domain: 'BY', updatedAt: '2026-12-25 14:45' },
        ],
      }),
      'utf8'
    );
    fs.writeFileSync(path.join(projBad, 'proposals', 'index.json'), '{bad json', 'utf8');
    fs.writeFileSync(
      path.join(outside, 'index.json'),
      JSON.stringify({ schema: 1, items: [{ id: 'REQ-20261225-99', title: '越界机密', status: '已完成', updatedAt: '2026-12-25 16:00' }] }),
      'utf8'
    );

    // Multi-project aggregation preserves both REQ-20261225-01 entries and shows groupLabel
    const multi = readProposalsFromProjects({
      projects: [
        { projectId: projA, groupLabel: '策划组A' },
        { projectId: projB, groupLabel: '策划组B' },
      ],
    });
    assert.equal(multi.indexFound, 2);
    assert.equal(multi.projectCount, 2);
    assert.equal(multi.total, 3);
    const listText = formatDocListReply(multi);
    assert.match(listText, /\[策划组A\] REQ-20261225-02 \| 瑞兽迎春 \| 等待程序确认/);
    assert.match(listText, /\[策划组B\] REQ-20261225-01 \| 另一项目同名编号 \| 已完成/);
    assert.match(listText, /\[策划组A\] REQ-20261225-01 \| 哪吒客栈-笑脸活动 \| 策划定稿中/);

    // Malformed index.json reports corruption instead of "empty"
    const bad = readProposalsFromProjects({ projects: [{ projectId: projBad, groupLabel: '坏索引' }] });
    assert.equal(bad.indexFound, 0);
    assert.equal(bad.indexErrors, 1);
    assert.match(formatDocListReply(bad), /损坏或不可读取/);

    // Partial failure (good project + bad project) includes explicit missing-result note
    const partial = readProposalsFromProjects({
      projects: [
        { projectId: projA, groupLabel: '策划组A' },
        { projectId: projBad, groupLabel: '坏索引' },
      ],
    });
    assert.equal(partial.indexFound, 1);
    assert.equal(partial.indexErrors, 1);
    assert.match(formatDocListReply(partial), /另有 1 个项目需求清单读取异常/);

    // Junction / symlink escape on proposals directory must be blocked
    const linkTarget = path.join(projLink, 'proposals');
    let linkCreated = false;
    try {
      fs.symlinkSync(outside, linkTarget, process.platform === 'win32' ? 'junction' : 'dir');
      linkCreated = true;
    } catch {}
    if (linkCreated) {
      const escaped = readProposalsFromProjects({ projects: [{ projectId: projLink, groupLabel: '越界群' }] });
      assert.equal(escaped.total, 0);
      assert.equal(escaped.indexFound, 0);
      assert.equal(escaped.indexErrors, 1);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('/doc works zero-AI per group (including without route and blocking attached images) and in locked admin private chat', async () => {
  const byzftItems = [
    { id: 'REQ-20261225-01', title: '哪吒客栈', status: '策划定稿中', version: 'v0.1', domain: 'BY', updatedAt: '2026-12-25 14:30' },
    { id: 'REQ-20261225-02', title: '瑞兽迎春', status: '等待程序确认', version: 'v1.0', domain: 'BY', updatedAt: '2026-12-25 15:00' },
  ];
  const cfg = docConfig();
  cfg.bots[0].groups[0].route = null; // Even without an AI route, zero-AI /doc works!
  const h = await runtime({
    config: cfg,
    docByProject: { 'C:/byzft-doc': byzftItems },
  });

  // Group member sends /doc in 策划组 -> zero AI, gets byzft-doc items
  await h.notify('qq/message', {
    botId: 'bot1', appId: '12345', kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE',
    messageId: 'grp-doc-1', groupId: 'group', senderId: 'planner-a',
    timestamp: new Date(h.clock.now).toISOString(), text: '/doc',
  });
  assert.equal(h.calls.filter(c => c.kind === 'project').length, 0);
  const grpReply = h.calls.find(c => c.kind === 'node' && c.req.method === 'qq/command-reply' && c.req.params.messageId === 'grp-doc-1');
  assert.match(grpReply.req.params.text, /REQ-20261225-02 \| 瑞兽迎春 \| 等待程序确认/);

  // Group member sends /doc with an image attachment -> rejected zero-AI without creating AI task
  await h.notify('qq/message', {
    botId: 'bot1', appId: '12345', kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE',
    messageId: 'grp-doc-img', groupId: 'group', senderId: 'planner-a',
    timestamp: new Date(h.clock.now).toISOString(), text: '/doc', hasAttachments: true, imageCount: 1,
  });
  assert.equal(h.calls.filter(c => c.kind === 'project').length, 0);
  const imgReply = h.calls.find(c => c.kind === 'node' && c.req.method === 'qq/command-reply' && c.req.params.messageId === 'grp-doc-img');
  assert.match(imgReply.req.params.text, /无需附带图片/);

  // Group2 (玩家群) sends /doc -> isolated to C:/qqGroupBot, sees NO byzft-doc items!
  await h.notify('qq/message', {
    botId: 'bot1', appId: '12345', kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE',
    messageId: 'grp2-doc-1', groupId: 'group2', senderId: 'player-a',
    timestamp: new Date(h.clock.now).toISOString(), text: '/doc',
  });
  const grp2Reply = h.calls.find(c => c.kind === 'node' && c.req.method === 'qq/command-reply' && c.req.params.messageId === 'grp2-doc-1');
  assert.match(grp2Reply.req.params.text, /暂未启用需求清单/);

  // Stranger private /doc -> completely silent
  await h.notify('qq/message', {
    botId: 'bot1', appId: '12345', kind: 'c2c', rawEventType: 'C2C_MESSAGE_CREATE',
    messageId: 'stranger-doc', senderId: 'stranger-999',
    timestamp: new Date(h.clock.now).toISOString(), text: '/doc',
  });
  assert.equal(h.calls.filter(c => c.kind === 'node' && c.req.method === 'qq/command-reply' && c.req.params.messageId === 'stranger-doc').length, 0);

  // Locked admin private /doc scans configured groups (not privateChat.projectId)
  await h.notify('qq/message', {
    botId: 'bot1', appId: '12345', kind: 'c2c', rawEventType: 'C2C_MESSAGE_CREATE',
    messageId: 'admin-doc-1', senderId: lockedAdminId,
    timestamp: new Date(h.clock.now).toISOString(), text: '/doc REQ-20261225-02',
  });
  const lastDocCall = h.calls.findLast(c => c.kind === 'node' && c.req.method === 'doc/list');
  assert.ok(!lastDocCall.req.params.projects.some(p => p.projectId === 'C:/pluginManager'));
  const dmReply = h.calls.find(c => c.kind === 'node' && c.req.method === 'qq/command-reply' && c.req.params.messageId === 'admin-doc-1');
  assert.match(dmReply.req.params.text, /需求详情：REQ-20261225-02/);
});

test('notify_private_admin enforces frozen proposal check, hides admin openid from group, blocks cross-group, revocation race, and restart uncertain', async () => {
  const byzftItems = [
    { id: 'REQ-20261225-01', title: '草稿需求', status: '策划定稿中', version: 'v0.1', domain: 'BY', updatedAt: '2026-12-25 14:30' },
    { id: 'REQ-20261225-02', title: '瑞兽迎春', status: '等待程序确认', version: 'v1.0', domain: 'BY', updatedAt: '2026-12-25 15:00' },
  ];
  const h = await runtime({
    config: docConfig(),
    docByProject: { 'C:/byzft-doc': byzftItems },
  });

  // 1. Non-planning group (玩家群 group2) cannot notify admin even with valid proposal_id
  const playerJob = await h.receive('player-1', '试试提醒', { groupId: 'group2', senderId: 'player-a' });
  const playerDenied = await h.tool('notify_private_admin', {
    request_id: playerJob.id,
    proposal_id: 'REQ-20261225-02',
    text: '假冒通知',
    request_key: 'fake-key-1',
    session_context: { session_id: playerJob.taskId },
  });
  assert.equal(playerDenied.ok, false);
  assert.equal(playerDenied.errorCode, 'ADMIN_NOTICE_FORBIDDEN');

  // 2. Planning group with unfrozen proposal (策划定稿中) is denied
  const planJob = await h.receive('grp-freeze-1', '确认定稿提交程序', { groupId: 'group', senderId: 'planner-a' });
  const draftDenied = await h.tool('notify_private_admin', {
    request_id: planJob.id,
    proposal_id: 'REQ-20261225-01',
    text: '未冻结提醒',
    request_key: 'draft-key-1',
    session_context: { session_id: planJob.taskId },
  });
  assert.equal(draftDenied.ok, false);
  assert.equal(draftDenied.errorCode, 'ADMIN_NOTICE_FORBIDDEN');

  // 3. Planning group with frozen proposal succeeds, hides user_openid from group receipt, deduplicates same key, blocks second key on same request
  const ok1 = await h.tool('notify_private_admin', {
    request_id: planJob.id,
    proposal_id: 'REQ-20261225-02',
    text: '【需求待确认】REQ-20261225-02 瑞兽迎春（v1.0，BY）已定稿。',
    request_key: 'freeze-key-1',
    session_context: { session_id: planJob.taskId },
  });
  assert.equal(ok1.ok, true);
  assert.equal(ok1.result.deduplicated, false);
  assert.equal(ok1.result.user_openid, undefined);
  assert.equal(ok1.result.proposal_id, 'REQ-20261225-02');

  const ok2 = await h.tool('notify_private_admin', {
    request_id: planJob.id,
    proposal_id: 'REQ-20261225-02',
    text: '【需求待确认】REQ-20261225-02 瑞兽迎春（v1.0，BY）已定稿。',
    request_key: 'freeze-key-1',
    session_context: { session_id: planJob.taskId },
  });
  assert.equal(ok2.ok, true);
  assert.equal(ok2.result.deduplicated, true);
  assert.equal(h.calls.filter(c => c.kind === 'node' && c.req.method === 'qq/send-private-notice').length, 1);

  const secondKeySameTurn = await h.tool('notify_private_admin', {
    request_id: planJob.id,
    proposal_id: 'REQ-20261225-02',
    text: '第二条刷屏提醒',
    request_key: 'freeze-key-2',
    session_context: { session_id: planJob.taskId },
  });
  assert.equal(secondKeySameTurn.ok, false);
  assert.equal(secondKeySameTurn.errorCode, 'ADMIN_NOTICE_CONFLICT');

  // 4. Even if adminOpenids is tampered with non-owner entries, target stays hardcoded to sole owner; disabling privateChat blocks send
  h.setConfig(docConfig({ adminOpenids: ['admin-a', 'admin-b'] }));
  await h.ui('reload');
  const planJob2 = await h.receive('grp-freeze-2', '再定稿', { groupId: 'group', senderId: 'planner-b' });
  const forcedOwner = await h.tool('notify_private_admin', {
    request_id: planJob2.id,
    proposal_id: 'REQ-20261225-02',
    text: '无论白名单如何都只发给唯一主人',
    request_key: 'freeze-owner-only-1',
    session_context: { session_id: planJob2.taskId },
  });
  assert.equal(forcedOwner.ok, true);
  assert.equal(h.calls.findLast(c => c.kind === 'node' && c.req.method === 'qq/send-private-notice').req.params.userId, lockedAdminId);

  // 5. TOCTOU race disabling privateChat during intent write aborts before network dispatch
  h.setConfig(docConfig({ adminOpenids: [] }));
  await h.ui('reload');
  const planJob3 = await h.receive('grp-freeze-3', '竞态测试', { groupId: 'group', senderId: 'planner-c' });
  const beforeSends = h.calls.filter(c => c.kind === 'node' && c.req.method === 'qq/send-private-notice').length;
  h.failures.beforeWrite = async req => {
    if (req.path === 'private-notice-state.json') {
      h.failures.beforeWrite = null;
      h.setConfig(docConfig({ enabled: false }));
      await h.ui('reload');
    }
  };
  const raced = await h.tool('notify_private_admin', {
    request_id: planJob3.id,
    proposal_id: 'REQ-20261225-02',
    text: '关闭私聊竞态提醒',
    request_key: 'freeze-race-1',
    session_context: { session_id: planJob3.taskId },
  });
  assert.equal(raced.ok, false);
  assert.equal(raced.errorCode, 'PRIVATE_CHAT_DISABLED');
  assert.equal(h.calls.filter(c => c.kind === 'node' && c.req.method === 'qq/send-private-notice').length, beforeSends);

  // 6. Uncertain result persists across restart and blocks resend
  h.setConfig(docConfig({ adminOpenids: [] }));
  await h.ui('reload');
  const planJob4 = await h.receive('grp-freeze-4', '不确定测试', { groupId: 'group', senderId: 'planner-d' });
  h.failures.node = req => {
    if (req.method === 'qq/send-private-notice') return { ok: true, result: { sent: false } };
    return { ok: true, result: { sent: true, messageId: 'ok' } };
  };
  const unc = await h.tool('notify_private_admin', {
    request_id: planJob4.id,
    proposal_id: 'REQ-20261225-02',
    text: '异常回执测试',
    request_key: 'freeze-unc-1',
    session_context: { session_id: planJob4.taskId },
  });
  assert.equal(unc.ok, false);
  assert.equal(unc.errorCode, 'QQ_SEND_UNCERTAIN');

  // Reboot with same disk: same request_key MUST stay QQ_SEND_UNCERTAIN and NOT resend
  const reboot = await runtime({
    disk: h.disk,
    tasks: h.tasks,
    receipts: h.receipts,
    runs: h.runs,
    config: docConfig(),
    docByProject: { 'C:/byzft-doc': byzftItems },
  });
  const afterReboot = await reboot.tool('notify_private_admin', {
    request_id: planJob4.id,
    proposal_id: 'REQ-20261225-02',
    text: '异常回执测试',
    request_key: 'freeze-unc-1',
    session_context: { session_id: planJob4.taskId },
  });
  assert.equal(afterReboot.ok, false);
  assert.equal(afterReboot.errorCode, 'QQ_SEND_UNCERTAIN');
  assert.equal(reboot.calls.filter(c => c.kind === 'node' && c.req.method === 'qq/send-private-notice').length, 0);
});

test('QQClientBridge.sendPrivateNotice keeps explicit 4xx rejection stable on repeat query instead of turning uncertain', async () => {
  const sent = [];
  let failNext = null;
  const fakeBot = {
    on() {},
    async start() {},
    stop() {},
    async sendText(target, content) {
      if (failNext) throw failNext;
      sent.push({ target, content });
      return { id: 'c2c-msg-1', timestamp: '2026-12-25T15:00:00+08:00' };
    },
  };
  const bridge = new QQClientBridge(() => fakeBot, () => {});
  bridge.client = fakeBot;
  bridge.appId = '12345';
  bridge.sandbox = false;
  bridge.epoch = 1;
  bridge.connectionState = 'connected';

  const res = await bridge.sendPrivateNotice({
    appId: '12345', sandbox: false, epoch: 1,
    userId: lockedAdminId, text: '需求定稿提醒', requestId: 'notice:bot1:k1',
  });
  assert.equal(res.sent, true);
  assert.equal(res.messageId, 'c2c-msg-1');
  assert.deepEqual(sent[0], { target: { scope: 'c2c', targetId: lockedAdminId }, content: '需求定稿提醒' });

  failNext = Object.assign(new Error('quota'), { httpStatus: 429, bizCode: 40034100 });
  await assert.rejects(
    () => bridge.sendPrivateNotice({
      appId: '12345', sandbox: false, epoch: 1,
      userId: lockedAdminId, text: '第二条提醒', requestId: 'notice:bot1:k2',
    }),
    err => err.code === 'QQ_API_40034100'
  );
  // Repeat query on same rejected requestId MUST stay QQ_API_40034100 (NOT QQ_SEND_UNCERTAIN)
  await assert.rejects(
    () => bridge.sendPrivateNotice({
      appId: '12345', sandbox: false, epoch: 1,
      userId: lockedAdminId, text: '第二条提醒', requestId: 'notice:bot1:k2',
    }),
    err => err.code === 'QQ_API_40034100'
  );
});

test('notify_private_admin hashes long scope into <=160 worker requestId, blocks retry after 4xx, aborts on post-save proposal rollback and rolls back failed intent write', async () => {
  const longGroupId = 'G'.repeat(64);
  const longKey = 'K'.repeat(80);
  const cfg = docConfig();
  cfg.bots[0].groups[0].groupOpenid = longGroupId;
  const byzftItems = [
    { id: 'REQ-20261225-02', title: '瑞兽迎春', status: '等待程序确认', version: 'v1.0', domain: 'BY', updatedAt: '2026-12-25 15:00' },
  ];
  const h = await runtime({
    config: cfg,
    docByProject: { 'C:/byzft-doc': byzftItems },
  });

  // 1. Long 64-char groupId + 80-char key produces hashed 71-char worker requestId (<= 160 limit)
  const job1 = await h.receive('long-1', '定稿', { groupId: longGroupId, senderId: 'planner-1' });
  const okLong = await h.tool('notify_private_admin', {
    request_id: job1.id,
    proposal_id: 'REQ-20261225-02',
    text: '超长作用域测试提醒',
    request_key: longKey,
    session_context: { session_id: job1.taskId },
  });
  assert.equal(okLong.ok, true);
  const sentReq = h.calls.findLast(c => c.kind === 'node' && c.req.method === 'qq/send-private-notice').req.params;
  assert.equal(sentReq.requestId.length, 71);
  assert.ok(sentReq.requestId.startsWith('notice:'));

  // 2. Post-save proposal status change (e.g., rejected back to 策划定稿中 during write) aborts before network dispatch
  const job2 = await h.receive('rollback-1', '定稿', { groupId: longGroupId, senderId: 'planner-2' });
  const beforeCount = h.calls.filter(c => c.kind === 'node' && c.req.method === 'qq/send-private-notice').length;
  h.failures.beforeWrite = async req => {
    if (req.path === 'private-notice-state.json') {
      h.failures.beforeWrite = null;
      byzftItems[0].status = '策划定稿中';
    }
  };
  const aborted = await h.tool('notify_private_admin', {
    request_id: job2.id,
    proposal_id: 'REQ-20261225-02',
    text: '落盘中被打回测试',
    request_key: 'rollback-key-1',
    session_context: { session_id: job2.taskId },
  });
  assert.equal(aborted.ok, false);
  assert.equal(aborted.errorCode, 'ADMIN_NOTICE_FORBIDDEN');
  assert.equal(h.calls.filter(c => c.kind === 'node' && c.req.method === 'qq/send-private-notice').length, beforeCount);

  // 3. Explicit 4xx failure on job3 blocks retrying with a DIFFERENT request_key on the same group request
  byzftItems[0].status = '等待程序确认';
  const job3 = await h.receive('fail4xx-1', '定稿', { groupId: longGroupId, senderId: 'planner-3' });
  h.failures.node = req => {
    if (req.method === 'qq/send-private-notice') return { ok: false, message: 'QQ_API_40034100' };
    return { ok: true, result: { sent: true, messageId: 'ok' } };
  };
  const fail1 = await h.tool('notify_private_admin', {
    request_id: job3.id,
    proposal_id: 'REQ-20261225-02',
    text: '配额失败测试',
    request_key: 'quota-key-1',
    session_context: { session_id: job3.taskId },
  });
  assert.equal(fail1.ok, false);
  assert.equal(fail1.errorCode, 'QQ_API_40034100');
  assert.ok(!fail1.message.includes('使用新的请求编号'));

  h.failures.node = null;
  const retryNewKey = await h.tool('notify_private_admin', {
    request_id: job3.id,
    proposal_id: 'REQ-20261225-02',
    text: '配额失败后换键重试',
    request_key: 'quota-key-2',
    session_context: { session_id: job3.taskId },
  });
  assert.equal(retryNewKey.ok, false);
  assert.equal(retryNewKey.errorCode, 'ADMIN_NOTICE_CONFLICT');

  // 4. Initial intent write failure does NOT leave ghost sending record in memory
  const job4 = await h.receive('writefail-1', '定稿', { groupId: longGroupId, senderId: 'planner-4' });
  h.failures.fs = req => req.op === 'write' && req.path === 'private-notice-state.json';
  const wfail = await h.tool('notify_private_admin', {
    request_id: job4.id,
    proposal_id: 'REQ-20261225-02',
    text: '写盘失败回滚测试',
    request_key: 'write-fail-key-1',
    session_context: { session_id: job4.taskId },
  });
  assert.equal(wfail.ok, false);
  assert.equal(wfail.errorCode, 'STATE_WRITE_FAILED');
  h.failures.fs = null;
  const afterRecover = await h.tool('notify_private_admin', {
    request_id: job4.id,
    proposal_id: 'REQ-20261225-02',
    text: '写盘失败回滚测试',
    request_key: 'write-fail-key-1',
    session_context: { session_id: job4.taskId },
  });
  assert.equal(afterRecover.ok, true);
});
