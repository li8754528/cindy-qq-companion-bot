import test from 'node:test';
import assert from 'node:assert/strict';
import { fleetConfig, groupsFrom, wakeupNoticeFrom, DEFAULT_WAKEUP_THRESHOLD_MINUTES, OWNER_PRIVATE_OPENID } from '../src/config.mjs';
import {
  WAKEUP_TEMPLATES,
  WAKEUP_PENDING_WINDOW_MS,
  formatDowntimeLabel,
  pickWakeupMessage,
  WakeupNoticeManager,
} from '../src/wakeup-notice.mjs';
import { runtime, configuration, group, route } from './runtime-fixture.mjs';

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

const wakeupSends = h => h.calls.filter(c => c.kind === 'node' && c.req?.method === 'qq/send-group');

test('wakeupNotice config defaults, overrides and rejects invalid values', () => {
  assert.equal(DEFAULT_WAKEUP_THRESHOLD_MINUTES, 60);
  const def = fleetConfig({ schema: 3, bots: [{ id: 'bot1', appId: '12345', groups: [{ groupOpenid: 'grp1' }] }] });
  assert.deepEqual(def.wakeupNotice, { enabled: true, thresholdMinutes: 60 });
  assert.equal(def.bots[0].groups[0].allowWakeupNotice, true);

  const custom = fleetConfig({
    schema: 3,
    wakeupNotice: { enabled: false, thresholdMinutes: 120 },
    bots: [{ id: 'bot1', appId: '12345', groups: [{ groupOpenid: 'grp1', allowWakeupNotice: false }] }],
  });
  assert.deepEqual(custom.wakeupNotice, { enabled: false, thresholdMinutes: 120 });
  assert.equal(custom.bots[0].groups[0].allowWakeupNotice, false);

  for (const bad of ['bad', [], { enabled: 'yes' }, { thresholdMinutes: 9 }, { thresholdMinutes: 1441 }, { thresholdMinutes: 60.5 }]) {
    assert.throws(() => wakeupNoticeFrom(bad), { code: 'BOT_CONFIG_INVALID' });
  }
  assert.throws(() => groupsFrom([{ groupOpenid: 'grp1', allowWakeupNotice: 'no' }]), { code: 'BOT_CONFIG_INVALID' });
});

test('playful wakeup templates are clean plain text and avoid consecutive repeats', () => {
  assert.ok(WAKEUP_TEMPLATES.length >= 10);
  assert.equal(formatDowntimeLabel(60 * MINUTE), '1 小时');
  assert.equal(formatDowntimeLabel(95 * MINUTE), '1 个多小时');
  assert.equal(formatDowntimeLabel(3 * HOUR + 5 * MINUTE), '3 小时');
  assert.equal(formatDowntimeLabel(24 * HOUR), '1 天');
  assert.equal(formatDowntimeLabel(28 * HOUR), '1 天 4 小时');

  for (let i = 0; i < WAKEUP_TEMPLATES.length; i++) {
    const rendered = WAKEUP_TEMPLATES[i].replaceAll('{duration}', formatDowntimeLabel(2 * HOUR));
    assert.ok(rendered.trim().length > 0 && rendered.length <= 1800);
    assert.ok(!/https?:\/\//i.test(rendered), 'templates must not contain URLs that trigger 40054010');
    assert.ok(!/<\/?qqbot-at-/i.test(rendered), 'templates must not embed qqbot-at tags');
  }

  const first = pickWakeupMessage({ downtimeMs: 2 * HOUR, random: () => 0 });
  const second = pickWakeupMessage({ downtimeMs: 2 * HOUR, avoidIndices: [first.index], random: () => 0 });
  assert.notEqual(second.index, first.index);
});

test('first boot writes baseline heartbeat without sending any wakeup message', async () => {
  const t0 = 1_767_000_000_000;
  const h = await runtime({ now: t0 });
  assert.equal(wakeupSends(h).length, 0);
  const persisted = JSON.parse(h.disk.get('wakeup-notice-state.json'));
  assert.equal(persisted.schema, 1);
  assert.equal(persisted.lastAliveAt, t0);
  assert.equal(persisted.pendingCycle, null);
});

test('short Cindy restart under 1 hour does not trigger wakeup notice', async () => {
  const t0 = 1_767_000_000_000;
  const h1 = await runtime({ now: t0 });
  assert.equal(wakeupSends(h1).length, 0);

  // Restart after 59m59s (< 60m)
  const h2 = await runtime({ disk: h1.disk, now: t0 + HOUR - 1000 });
  assert.equal(wakeupSends(h2).length, 0);
  assert.equal(h2.first.result.wakeupNotice.pendingCycle, null);
});

test('Cindy restart after >= 1 hour sends one distinct playful ready message per eligible configured group and never duplicates', async () => {
  const t0 = 1_767_000_000_000;
  const cfg = {
    schema: 3,
    bots: [
      {
        id: 'bot1',
        name: '机器人1',
        appId: '12345',
        enabled: true,
        paused: false,
        groups: [
          group('grp_a', 'C:/project', route),
          group('grp_b', 'C:/project', route),
          { ...group('grp_muted', 'C:/project', route), allowWakeupNotice: false },
          { groupOpenid: 'grp_unconfigured', projectId: '', route: null },
        ],
      },
      {
        id: 'bot2',
        name: '机器人2',
        appId: '67890',
        enabled: true,
        paused: false,
        groups: [group('grp_c', 'C:/project', route)],
      },
      {
        id: 'bot3',
        name: '暂停机器人',
        appId: '33333',
        enabled: false,
        paused: true,
        groups: [group('grp_paused', 'C:/project', route)],
      },
    ],
  };

  const h1 = await runtime({ config: cfg, now: t0 });
  assert.equal(wakeupSends(h1).length, 0);

  // Simulate Cindy offline for 2 hours 30 minutes
  const t1 = t0 + 2 * HOUR + 30 * MINUTE;
  const h2 = await runtime({ config: cfg, disk: h1.disk, now: t1 });
  const sends = wakeupSends(h2);
  assert.equal(sends.length, 3);
  assert.deepEqual(
    sends.map(c => `${c.req.params.botId}:${c.req.params.groupId}`).sort(),
    ['bot1:grp_a', 'bot1:grp_b', 'bot2:grp_c'],
  );
  // Each group in the same wakeup cycle receives a distinct playful line
  const texts = sends.map(c => c.req.params.text);
  assert.equal(new Set(texts).size, 3);
  for (const text of texts) {
    assert.ok(text.length > 5 && text.length <= 1800);
    assert.ok(!text.includes('{duration}'));
  }

  // Duplicate qq/status, qq/tick, self-check, and immediate restart must NEVER send again
  await h2.notify('qq/status', {
    botId: 'bot1',
    state: 'connected',
    epoch: h2.calls.findLast(c => c.kind === 'node' && c.req.params.botId === 'bot1' && c.req.method.startsWith('qq/connect')).req.params.epoch,
  });
  await h2.notify('qq/tick', { bots: {} });
  await h2.ui('self-check');
  assert.equal(wakeupSends(h2).length, 3);

  const h3 = await runtime({ config: cfg, disk: h2.disk, now: t1 + 30_000 });
  assert.equal(wakeupSends(h3).length, 0);
});

test('PC sleep/resume gap >= 1 hour while Cindy stays open triggers wakeup notice on tick', async () => {
  const t0 = 1_767_000_000_000;
  const h = await runtime({ now: t0 });
  assert.equal(wakeupSends(h).length, 0);

  // Normal tick 30 minutes later: no trigger
  h.clock.now = t0 + 30 * MINUTE;
  await h.notify('qq/tick', { bots: {} });
  assert.equal(wakeupSends(h).length, 0);

  // PC sleeps 2 hours from t0 + 30m -> t0 + 150m
  h.clock.now = t0 + 150 * MINUTE;
  await h.notify('qq/tick', { bots: {} });
  const sends = wakeupSends(h);
  assert.equal(sends.length, 3); // bot1:group, bot1:group2, bot2:group

  const status = await h.tool('get_status', { session_context: { session_id: 'owner' } });
  assert.equal(status.result.wakeupNotice.pendingCycle.reason, 'sleep_resume');
  assert.equal(status.result.wakeupNotice.pendingCycle.targets.length, 3);
  assert.ok(status.result.wakeupNotice.pendingCycle.targets.every(t => t.state === 'sent'));

  // Subsequent ticks do not resend
  h.clock.now += 20_000;
  await h.notify('qq/tick', { bots: {} });
  assert.equal(wakeupSends(h).length, 3);
});

test('backward clock jump never triggers false wakeup notice', async () => {
  const t0 = 1_767_000_000_000;
  const h1 = await runtime({ now: t0 });
  const h2 = await runtime({ disk: h1.disk, now: t0 - 3 * HOUR });
  assert.equal(wakeupSends(h2).length, 0);

  h2.clock.now -= 2 * HOUR;
  await h2.notify('qq/tick', { bots: {} });
  assert.equal(wakeupSends(h2).length, 0);
});

test('delayed bot connection within 15m sends once; after 15m expiry sends nothing', async () => {
  const t0 = 1_767_000_000_000;
  const disk = new Map([[
    'wakeup-notice-state.json',
    JSON.stringify({ schema: 1, lastAliveAt: t0 - 3 * HOUR, lastMessageIndex: -1, pendingCycle: null, recentCycles: [] }),
  ]]);
  let now = t0;
  let bot1Connected = false;
  let bot2Connected = false;
  const sent = [];
  const cfg = {
    schema: 3,
    wakeupNotice: { enabled: true, thresholdMinutes: 60 },
    bots: [
      { id: 'bot1', appId: '12345', enabled: true, paused: false, sandbox: false, groups: [group('g1')] },
      { id: 'bot2', appId: '67890', enabled: true, paused: false, sandbox: false, groups: [group('g2')] },
    ],
  };

  const mgr = new WakeupNoticeManager({
    now: () => now,
    read: async () => (disk.has('wakeup-notice-state.json') ? JSON.parse(disk.get('wakeup-notice-state.json')) : null),
    write: async state => { disk.set('wakeup-notice-state.json', JSON.stringify(state)); },
    config: () => cfg,
    context: id => {
      const b = cfg.bots.find(x => x.id === id);
      const connected = id === 'bot1' ? bot1Connected : bot2Connected;
      return { botId: id, appId: b.appId, sandbox: false, enabled: true, connection: connected ? 'connected' : 'connecting', generation: 1, epoch: 'ep-' + id };
    },
    current: ctx => ctx.connection === 'connected',
    send: async params => { sent.push(params); return { sent: true, messageId: 'msg-' + sent.length }; },
  });

  await mgr.init(cfg);
  await mgr.dispatchConnected();
  assert.equal(sent.length, 0);

  // bot1 connects 5 minutes later -> sends to g1
  now = t0 + 5 * MINUTE;
  bot1Connected = true;
  await mgr.dispatchConnected('bot1');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].groupId, 'g1');

  // bot2 connects 16 minutes after boot (expired) -> does NOT send stale notice, archives cycle
  now = t0 + WAKEUP_PENDING_WINDOW_MS + MINUTE;
  bot2Connected = true;
  await mgr.dispatchConnected('bot2');
  assert.equal(sent.length, 1);
  assert.equal(mgr.pendingCycle, null);
  assert.equal(mgr.recentCycles.length, 1);
  assert.equal(mgr.recentCycles[0].sentCount, 1);
});

test('crash mid-send converts sending intent to uncertain on restart and never resends to that group', async () => {
  const t0 = 1_767_000_000_000;
  const disk = new Map([[
    'wakeup-notice-state.json',
    JSON.stringify({
      schema: 1,
      lastAliveAt: t0 - 10_000,
      lastMessageIndex: 0,
      pendingCycle: {
        id: 'wk_prev_1',
        detectedAt: t0 - 10_000,
        expiresAt: t0 + 10 * MINUTE,
        lastAliveAt: t0 - 2 * HOUR,
        downtimeMs: 2 * HOUR,
        reason: 'restart',
        targets: {
          'bot1:12345:0:group': {
            botId: 'bot1',
            appId: '12345',
            sandbox: false,
            groupId: 'group',
            workerId: 'wk_prev_1_g1',
            state: 'sending',
            text: '中途崩溃未确认的消息',
            templateIndex: 0,
            createdAt: t0 - 9_000,
          },
        },
      },
      recentCycles: [],
    }),
  ]]);

  const h = await runtime({ disk, now: t0 });
  const sends = wakeupSends(h);
  // bot1:group was left 'sending' -> marked 'uncertain' and NOT resent; bot1:group2 and bot2:group still get sent!
  assert.deepEqual(
    sends.map(c => `${c.req.params.botId}:${c.req.params.groupId}`).sort(),
    ['bot1:group2', 'bot2:group'],
  );
  const persisted = JSON.parse(h.disk.get('wakeup-notice-state.json'));
  assert.equal(persisted.pendingCycle.targets['bot1:12345:0:group'].state, 'uncertain');
  assert.equal(persisted.pendingCycle.targets['bot1:12345:0:group'].code, 'QQ_SEND_UNCERTAIN');
});

test('QQ_NOT_CONNECTED defers safely while quota 40034100 and uncertain errors are terminal', async () => {
  const t0 = 1_767_000_000_000;
  const disk = new Map([[
    'wakeup-notice-state.json',
    JSON.stringify({ schema: 1, lastAliveAt: t0 - 2 * HOUR, lastMessageIndex: -1, pendingCycle: null, recentCycles: [] }),
  ]]);
  let attemptsG1 = 0, attemptsG2 = 0, attemptsG3 = 0;
  const cfg = {
    schema: 3,
    wakeupNotice: { enabled: true, thresholdMinutes: 60 },
    bots: [{
      id: 'bot1',
      appId: '12345',
      enabled: true,
      paused: false,
      sandbox: false,
      groups: [group('g1'), group('g2'), group('g3')],
    }],
  };
  const mgr = new WakeupNoticeManager({
    now: () => t0,
    read: async () => JSON.parse(disk.get('wakeup-notice-state.json')),
    write: async state => { disk.set('wakeup-notice-state.json', JSON.stringify(state)); },
    config: () => cfg,
    context: () => ({ botId: 'bot1', appId: '12345', sandbox: false, enabled: true, connection: 'connected', generation: 1, epoch: 'ep1' }),
    current: () => true,
    send: async params => {
      if (params.groupId === 'g1') {
        attemptsG1++;
        if (attemptsG1 === 1) throw Object.assign(new Error('not connected'), { code: 'QQ_NOT_CONNECTED' });
        return { sent: true, messageId: 'ok-g1' };
      }
      if (params.groupId === 'g2') {
        attemptsG2++;
        throw Object.assign(new Error('quota'), { code: 'QQ_API_40034100' });
      }
      attemptsG3++;
      throw Object.assign(new Error('timeout'), { code: 'QQ_SEND_UNCERTAIN' });
    },
  });

  await mgr.init(cfg);
  await mgr.dispatchConnected('bot1');
  assert.equal(attemptsG1, 1);
  assert.equal(attemptsG2, 1);
  assert.equal(attemptsG3, 1);

  // Second dispatch: g1 retries and succeeds; g2 (failed) and g3 (uncertain) are NOT retried
  await mgr.dispatchConnected('bot1');
  assert.equal(attemptsG1, 2);
  assert.equal(attemptsG2, 1);
  assert.equal(attemptsG3, 1);
  assert.equal(mgr.pendingCycle.targets['bot1:12345:0:g1'].state, 'sent');
  assert.equal(mgr.pendingCycle.targets['bot1:12345:0:g2'].state, 'failed');
  assert.equal(mgr.pendingCycle.targets['bot1:12345:0:g2'].code, 'QQ_API_40034100');
  assert.equal(mgr.pendingCycle.targets['bot1:12345:0:g3'].state, 'uncertain');
});

test('corrupt wakeup state fails closed without overwriting file or blocking normal QQ Q&A', async () => {
  const disk = new Map([['wakeup-notice-state.json', '{"schema":999,"broken":true}']]);
  const h = await runtime({ disk });
  assert.equal(wakeupSends(h).length, 0);
  assert.equal(h.first.result.bootError, null);
  assert.equal(h.first.result.wakeupError.code, 'WAKEUP_STATE_INVALID');
  assert.equal(disk.get('wakeup-notice-state.json'), '{"schema":999,"broken":true}');

  // Normal QQ Q&A continues working unaffected
  const job = await h.receive('m-corrupt-ok', '正常提问');
  assert.equal(job.state, 'waiting');
});

test('global toggle, custom threshold, get_status scoping, and update_group_settings allow_wakeup_notice', async () => {
  const t0 = 1_767_000_000_000;
  const cfgDisabled = {
    ...structuredClone(configuration),
    wakeupNotice: { enabled: false, thresholdMinutes: 60 },
  };
  const d1 = new Map([[
    'wakeup-notice-state.json',
    JSON.stringify({ schema: 1, lastAliveAt: t0 - 5 * HOUR, lastMessageIndex: -1, pendingCycle: null, recentCycles: [] }),
  ]]);
  const hDisabled = await runtime({ config: cfgDisabled, disk: d1, now: t0 });
  assert.equal(wakeupSends(hDisabled).length, 0);

  // Custom threshold: 120 minutes -> 90m does not trigger, 120m triggers
  const cfg120 = {
    ...structuredClone(configuration),
    wakeupNotice: { enabled: true, thresholdMinutes: 120 },
  };
  const d90 = new Map([[
    'wakeup-notice-state.json',
    JSON.stringify({ schema: 1, lastAliveAt: t0 - 90 * MINUTE, lastMessageIndex: -1, pendingCycle: null, recentCycles: [] }),
  ]]);
  const h90 = await runtime({ config: cfg120, disk: d90, now: t0 });
  assert.equal(wakeupSends(h90).length, 0);

  const d120 = new Map([[
    'wakeup-notice-state.json',
    JSON.stringify({ schema: 1, lastAliveAt: t0 - 120 * MINUTE, lastMessageIndex: -1, pendingCycle: null, recentCycles: [] }),
  ]]);
  const h120 = await runtime({ config: cfg120, disk: d120, now: t0 });
  assert.equal(wakeupSends(h120).length, 3);

  // Scoping: owner sees all, group task sees none, private admin sees own bot only
  const cfgAdmin = structuredClone(configuration);
  cfgAdmin.bots[0].privateChat = { enabled: true, projectId: 'C:/project', route, adminOpenids: [OWNER_PRIVATE_OPENID] };
  const dScope = new Map([[
    'wakeup-notice-state.json',
    JSON.stringify({ schema: 1, lastAliveAt: t0 - 2 * HOUR, lastMessageIndex: -1, pendingCycle: null, recentCycles: [] }),
  ]]);
  const hScope = await runtime({ config: cfgAdmin, disk: dScope, now: t0 });
  const ownerStatus = await hScope.tool('get_status', { session_context: { session_id: 'owner' } });
  assert.equal(ownerStatus.result.wakeupNotice.pendingCycle.targets.length, 3);

  const grpJob = await hScope.receive('m-scope', 'hello');
  const grpStatus = await hScope.tool('get_status', { session_context: { session_id: grpJob.taskId } });
  assert.equal(grpStatus.result.wakeupNotice, undefined);
  assert.equal(grpStatus.result.wakeupError, undefined);

  await hScope.notify('qq/message', {
    botId: 'bot1',
    appId: '12345',
    kind: 'c2c',
    rawEventType: 'C2C_MESSAGE_CREATE',
    messageId: 'dm-wakeup',
    senderId: OWNER_PRIVATE_OPENID,
    timestamp: new Date(hScope.clock.now).toISOString(),
    text: '查看状态',
  });
  const dmJob = (await hScope.tool('get_status', { session_context: { session_id: 'owner' } }))
    .result.bots[0].jobs.find(j => j.chatType === 'c2c');
  const adminStatus = await hScope.tool('get_status', { session_context: { session_id: dmJob.taskId } });
  assert.ok(adminStatus.result.wakeupNotice.pendingCycle.targets.every(t => t.botId === 'bot1'));
  assert.equal(adminStatus.result.wakeupNotice.pendingCycle.targets.length, 2);

  // update_group_settings allow_wakeup_notice
  const ownerToggle = await hScope.tool('update_group_settings', {
    bot_id: 'bot1',
    group_openid: 'group',
    allow_wakeup_notice: false,
    session_context: { session_id: 'owner' },
  });
  assert.equal(ownerToggle.ok, true);
  assert.equal(ownerToggle.result.allow_wakeup_notice, false);

  const adminToggle = await hScope.tool('update_group_settings', {
    bot_id: 'bot1',
    group_openid: 'group',
    allow_wakeup_notice: true,
    session_context: { session_id: dmJob.taskId },
  });
  assert.equal(adminToggle.ok, true);
  assert.equal(adminToggle.result.allow_wakeup_notice, true);

  const grpToggle = await hScope.tool('update_group_settings', {
    bot_id: 'bot1',
    group_openid: 'group',
    allow_wakeup_notice: false,
    session_context: { session_id: grpJob.taskId },
  });
  assert.equal(grpToggle.ok, false);
});
