import test from 'node:test';
import assert from 'node:assert/strict';
import { fleetConfig, groupsFrom, OWNER_PRIVATE_OPENID } from '../src/config.mjs';
import { isValidRealName } from '../src/usage-ledger.mjs';
import { route, runtime } from './runtime-fixture.mjs';

function prodDefaultConfig(overrides = {}) {
  return {
    schema: 3,
    bots: [
      {
        id: 'bot1',
        name: '捕鱼天才',
        appId: '12345',
        enabled: true,
        paused: false,
        groups: [
          {
            groupOpenid: 'group',
            label: '捕鱼炸翻天',
            projectId: 'C:/project',
            route,
            ...overrides,
          },
        ],
        privateChat: {
          enabled: true,
          projectId: 'C:/admin-project',
          route,
          allowSendImages: true,
          allowSendFiles: true,
          adminOpenids: [OWNER_PRIVATE_OPENID],
        },
      },
      {
        id: 'bot2',
        name: '第二机器人',
        appId: '67890',
        enabled: true,
        paused: false,
        groups: [
          {
            groupOpenid: 'group',
            label: '二群',
            projectId: 'C:/project',
            route,
          },
        ],
      },
    ],
  };
}

async function emitGroup(h, id, text, extra = {}) {
  const botId = extra.botId || 'bot1';
  const appId = extra.appId || (botId === 'bot1' ? '12345' : '67890');
  await h.notify('qq/message', {
    botId,
    appId,
    kind: 'group',
    rawEventType: 'GROUP_AT_MESSAGE_CREATE',
    groupId: extra.groupId || 'group',
    senderId: extra.senderId || 'member-u1',
    senderName: extra.senderName ?? '网名小王',
    messageId: id,
    timestamp: new Date(h.clock.now).toISOString(),
    msgIdx: 'REF_' + id,
    text,
    ...extra,
  });
}

function commandReplies(h) {
  return h.calls.filter(c => c.kind === 'node' && c.req.method === 'qq/command-reply');
}

function aiSubmissions(h) {
  return h.calls.filter(c => c.kind === 'project' || c.kind === 'target-task' || c.kind === 'task');
}

test('config defaults requireRealName=true and allowProdAggregateStats=false and validates types', () => {
  const legacy = fleetConfig({
    schema: 3,
    bots: [{ id: 'bot1', appId: '12345', enabled: true, groups: [{ groupOpenid: 'g1', projectId: 'C:/p', route }] }],
  });
  assert.equal(legacy.bots[0].groups[0].requireRealName, true);
  assert.equal(legacy.bots[0].groups[0].allowProdAggregateStats, false);

  const explicit = groupsFrom([
    { groupOpenid: 'g1', projectId: 'C:/p', route, requireRealName: false, allowProdAggregateStats: true },
  ]);
  assert.equal(explicit[0].requireRealName, false);
  assert.equal(explicit[0].allowProdAggregateStats, true);

  for (const bad of ['yes', 1, null, []]) {
    assert.throws(
      () => groupsFrom([{ groupOpenid: 'g1', projectId: 'C:/p', route, requireRealName: bad }]),
      e => e.code === 'BOT_CONFIG_INVALID',
    );
    assert.throws(
      () => groupsFrom([{ groupOpenid: 'g1', projectId: 'C:/p', route, allowProdAggregateStats: bad }]),
      e => e.code === 'BOT_CONFIG_INVALID',
    );
  }
});

test('isValidRealName accepts 2-4 Chinese Han characters and rejects handles, spaces, digits and symbols', () => {
  for (const ok of ['张伟', '黄思涛', '欧阳修文', '  王龙军  ']) {
    assert.equal(isValidRealName(ok), true, `expected valid: ${ok}`);
  }
  for (const bad of ['', '张', '一二三四五', '张 三', 'Wing', '未晞 ༊', '終。', '张三1', '13号波纹疾走', 'pengsheng']) {
    assert.equal(isValidRealName(bad), false, `expected invalid: ${bad}`);
  }
});

test('real-name gate blocks unregistered members with 0 AI traffic across text, images, and local commands until /name 真名', async () => {
  const h = await runtime({ config: prodDefaultConfig({ btwAdminOpenids: ['member-u1'] }) });

  // 1. Normal question blocked (0 AI traffic)
  await emitGroup(h, 'm1', '帮我查一下活动规则');
  assert.equal(aiSubmissions(h).length, 0);
  assert.equal(commandReplies(h).length, 1);
  assert.match(commandReplies(h).at(-1).req.params.text, /请先完成实名登记/);
  assert.match(commandReplies(h).at(-1).req.params.text, /\/name 你的真实姓名/);

  // Member is still observed so admin can inspect or set alias in settings UI
  const membersRes = await h.tool('list_group_members', {
    bot_id: 'bot1',
    group_openid: 'group',
    session_context: { session_id: 'owner' },
  });
  assert.equal(membersRes.ok, true);
  assert.equal(membersRes.result.members.some(m => m.member_openid === 'member-u1'), true);

  // 2. Image-only question blocked without downloading image or creating task
  await emitGroup(h, 'm2', '', { hasAttachments: true, imageCount: 1 });
  assert.equal(aiSubmissions(h).length, 0);
  assert.equal(h.calls.filter(c => c.kind === 'node' && c.req.method === 'qq/images').length, 0);
  assert.equal(commandReplies(h).length, 2);

  // 3. Other local commands (/usage, /files, /doc, /new, /btw) also blocked before real-name registration
  for (const [idx, cmd] of ['/usage', '/files', '/doc', '/new', '/btw @某人 你好'].entries()) {
    await emitGroup(h, 'cmd-' + idx, cmd);
  }
  assert.equal(aiSubmissions(h).length, 0);
  assert.equal(commandReplies(h).length, 7);

  // 4. Invalid /name attempts do not unlock member
  for (const [idx, badName] of ['/name', '/name Wing', '/name 张 三', '/name 终。', '/name 一二三四五'].entries()) {
    await emitGroup(h, 'bad-name-' + idx, badName);
  }
  await emitGroup(h, 'bad-name-img', '/name 张三', { hasAttachments: true, imageCount: 1 });
  await emitGroup(h, 'still-blocked', '现在能问了吗');
  assert.equal(aiSubmissions(h).length, 0);
  assert.match(commandReplies(h).at(-1).req.params.text, /请先完成实名登记/);

  // 5. Valid 2-4 Chinese /name registers and unlocks member immediately
  await emitGroup(h, 'ok-name', '/name 黄思涛');
  assert.match(commandReplies(h).at(-1).req.params.text, /已完成实名登记：黄思涛/);

  await emitGroup(h, 'ok-q1', '查一下道具配置');
  assert.equal(aiSubmissions(h).length, 1);
  assert.equal(JSON.parse(aiSubmissions(h)[0].req.text).question, '查一下道具配置');

  // 6. Clearing alias via /name - immediately re-engages the gate
  await emitGroup(h, 'clear-name', '/name -');
  assert.match(commandReplies(h).at(-1).req.params.text, /已清除你在本群的实名登记/);
  await emitGroup(h, 'blocked-again', '清完还能问吗');
  assert.equal(aiSubmissions(h).length, 1);
  assert.match(commandReplies(h).at(-1).req.params.text, /请先完成实名登记/);
});

test('owner is auto-exempt from real-name gate and admin-set or pre-existing alias passes automatically', async () => {
  const h = await runtime({ config: prodDefaultConfig() });

  // Owner (OWNER_PRIVATE_OPENID) passes without setting /name
  await emitGroup(h, 'owner-q1', '主人直接提问', { senderId: OWNER_PRIVATE_OPENID, senderName: '超甜西瓜' });
  assert.equal(aiSubmissions(h).length, 1);
  assert.equal(commandReplies(h).length, 0);

  // Admin sets alias for foreign colleague via Settings UI (even non-Chinese display name)
  const uiRes = await h.ui('set-member-alias', {
    groupId: 'group',
    memberId: 'foreign-u2',
    alias: 'Frederick',
    filterGroupId: '',
    period: 'total',
  });
  assert.equal(uiRes.ok, true);
  assert.equal(uiRes.data.updated.alias, 'Frederick');

  // That member passes immediately without having to run /name
  await emitGroup(h, 'foreign-q1', 'Hello question', { senderId: 'foreign-u2', senderName: 'Frederick' });
  assert.equal(aiSubmissions(h).length, 2);

  // Restart with persisted ledger keeps the alias valid
  const reboot = await runtime({ disk: h.disk, tasks: h.tasks, receipts: h.receipts, config: prodDefaultConfig() });
  await emitGroup(reboot, 'foreign-q2', 'Restart followup', { senderId: 'foreign-u2', senderName: 'Frederick' });
  assert.equal(aiSubmissions(reboot).length, 1);
});

test('update_group_settings toggles require_real_name and allow_prod_aggregate_stats live with proper scoping', async () => {
  const h = await runtime({ config: prodDefaultConfig() });

  // Owner triggers a group question so we can inspect get_question live flags
  await emitGroup(h, 'q-owner-1', '测试开关', { senderId: OWNER_PRIVATE_OPENID, senderName: '超甜西瓜' });
  const status1 = await h.tool('get_status', { session_context: { session_id: 'owner' } });
  const job1 = status1.result.bots[0].jobs.find(j => j.senderId === OWNER_PRIVATE_OPENID && j.finalEligible);
  assert.ok(job1);

  // Default get_question reports allow_prod_aggregate_stats=false, require_real_name=true
  const qBefore = await h.tool('get_question', {
    request_id: job1.id,
    session_context: { session_id: job1.taskId },
  });
  assert.equal(qBefore.ok, true);
  assert.equal(qBefore.result.allow_prod_aggregate_stats, false);
  assert.equal(qBefore.result.require_real_name, true);

  // Group Q&A task cannot modify switches
  const forbidden = await h.tool('update_group_settings', {
    bot_id: 'bot1',
    group_openid: 'group',
    allow_prod_aggregate_stats: true,
    session_context: { session_id: job1.taskId },
  });
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.errorCode, 'PROACTIVE_FORBIDDEN');

  // Owner enables allow_prod_aggregate_stats and disables require_real_name
  const upd = await h.tool('update_group_settings', {
    bot_id: 'bot1',
    group_openid: 'group',
    allow_prod_aggregate_stats: true,
    require_real_name: false,
    session_context: { session_id: 'owner' },
  });
  assert.equal(upd.ok, true);
  assert.equal(upd.result.allow_prod_aggregate_stats, true);
  assert.equal(upd.result.require_real_name, false);

  // Live get_question reflects updated switches immediately without restarting session
  const qAfter = await h.tool('get_question', {
    request_id: job1.id,
    session_context: { session_id: job1.taskId },
  });
  assert.equal(qAfter.ok, true);
  assert.equal(qAfter.result.allow_prod_aggregate_stats, true);
  assert.equal(qAfter.result.require_real_name, false);

  // Unregistered member can now ask freely and use lenient /name when require_real_name=false
  await emitGroup(h, 'free-q1', '放开后直接提问', { senderId: 'member-u9', senderName: 'Wing' });
  assert.equal(aiSubmissions(h).length, 2);
  await emitGroup(h, 'lenient-name', '/name Wing 99', { senderId: 'member-u9', senderName: 'Wing' });
  assert.match(commandReplies(h).at(-1).req.params.text, /已将你在本群的统计名称设为：Wing 99/);

  // Private Admin can inspect and toggle both flags on own configured group, but not other bot
  await h.notify('qq/message', {
    botId: 'bot1',
    appId: '12345',
    kind: 'c2c',
    rawEventType: 'C2C_MESSAGE_CREATE',
    senderId: OWNER_PRIVATE_OPENID,
    messageId: 'c2c-1',
    timestamp: new Date(h.clock.now).toISOString(),
    text: '查状态',
  });
  const st2 = await h.tool('get_status', { session_context: { session_id: 'owner' } });
  const c2cJob = st2.result.bots[0].jobs.find(j => j.chatType === 'c2c');
  assert.ok(c2cJob);

  const c2cQuestion = await h.tool('get_question', {
    request_id: c2cJob.id,
    session_context: { session_id: c2cJob.taskId },
  });
  assert.equal(c2cQuestion.ok, true);
  assert.equal(c2cQuestion.result.allow_prod_aggregate_stats, true);

  const adminStatus = await h.tool('get_status', { session_context: { session_id: c2cJob.taskId } });
  assert.equal(adminStatus.ok, true);
  assert.equal(adminStatus.result.bots[0].groups[0].allow_prod_aggregate_stats, true);
  assert.equal(adminStatus.result.bots[0].groups[0].require_real_name, false);

  const adminToggle = await h.tool('update_group_settings', {
    bot_id: 'bot1',
    group_openid: 'group',
    allow_prod_aggregate_stats: false,
    require_real_name: true,
    session_context: { session_id: c2cJob.taskId },
  });
  assert.equal(adminToggle.ok, true);
  assert.equal(adminToggle.result.allow_prod_aggregate_stats, false);
  assert.equal(adminToggle.result.require_real_name, true);

  const crossBot = await h.tool('update_group_settings', {
    bot_id: 'bot2',
    group_openid: 'group',
    allow_prod_aggregate_stats: true,
    session_context: { session_id: c2cJob.taskId },
  });
  assert.equal(crossBot.ok, false);
  assert.equal(crossBot.errorCode, 'PRIVATE_ADMIN_FORBIDDEN');
});

test('usage-ledger corruption fails closed on real-name gate for regular members while owner stays exempt', async () => {
  const corruptDisk = new Map([
    ['usage-ledger.a.json', '{"schema":999,"bad":true}'],
    ['usage-ledger.b.json', '{"schema":999,"bad":true}'],
  ]);
  const h = await runtime({ disk: corruptDisk, config: prodDefaultConfig() });
  await emitGroup(h, 'u-blocked', '测试受损账本拦截', { senderId: 'member-u1' });
  assert.equal(aiSubmissions(h).length, 0);
  assert.equal(commandReplies(h).length, 1);
  assert.match(commandReplies(h)[0].req.params.text, /实名登记状态暂时不可用/);

  await emitGroup(h, 'owner-ok', '主人仍可用', { senderId: OWNER_PRIVATE_OPENID });
  assert.equal(aiSubmissions(h).length, 1);
});
