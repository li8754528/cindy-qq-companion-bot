import test from 'node:test';
import assert from 'node:assert/strict';
import { runtime, configuration } from './runtime-fixture.mjs';
import { QQClientBridge } from '../src/qq-client.mjs';

const privateRoute = { agentKind: 'codex', providerId: 'local', model: 'private-model', effort: 'low', fastMode: false };
const privateConfig = (patch = {}) => {
  const cfg = structuredClone(configuration);
  cfg.bots[0].groups[0].label = '玩家一服';
  cfg.bots[0].groups[1].label = '二服交流';
  cfg.bots[0].privateChat = { enabled: true, projectId: 'C:/private', route: privateRoute, allowSendImages: true, allowSendFiles: true, adminOpenids: [], ...patch };
  return cfg;
};
const submissions = h => h.calls.filter(c => c.kind === 'project' || c.kind === 'target-task' || c.kind === 'task' || c.kind === 'create');
const commandReplies = h => h.calls.filter(c => c.kind === 'node' && c.req.method === 'qq/command-reply').map(c => c.req.params);
const dm = (h, messageId, text, extra = {}) => h.notify('qq/message', {
  botId: 'bot1', appId: '12345', kind: 'c2c', rawEventType: 'C2C_MESSAGE_CREATE',
  messageId, senderId: 'admin-1', timestamp: new Date(h.clock.now).toISOString(), text, ...extra,
});

test('group member /usage shows only own daily, monthly and total tokens with zero AI calls and zero model/provider/harness leakage', async () => {
  const start = new Date(2026, 11, 18, 10, 0, 0).getTime();
  const h = await runtime({ now: start, config: privateConfig() });

  const aliceJob = await h.receive('q-alice-1', '你好', { senderId: 'alice', senderName: '爱丽丝' });
  const bobJob = await h.receive('q-bob-1', '你好', { senderId: 'bob' });
  assert.equal(submissions(h).length, 2);

  // Main turn + subagent usage (with duplicate usageId and includedInTurnTotal:true that must NOT double count)
  await h.event('did-turn-end', {
    sessionId: aliceJob.taskId,
    agent: 'codex',
    model: 'model-one',
    durationMs: 1200,
    endReason: 'completed',
    usage: {
      inputTokens: 1000,
      outputTokens: 200,
      cacheReadTokens: 300,
      cacheCreationTokens: 50,
      requests: [
        { inputTokens: 1000, outputTokens: 200, includedInTurnTotal: true, usageId: 'u-main' },
        { inputTokens: 400, outputTokens: 100, includedInTurnTotal: false, usageId: 'u-extra-1', complete: true },
        { inputTokens: 400, outputTokens: 100, includedInTurnTotal: false, usageId: 'u-extra-1', complete: true },
      ],
    },
  });
  await h.event('did-subagent-usage', {
    sessionId: aliceJob.taskId,
    agent: 'codex',
    requests: [
      { inputTokens: 250, outputTokens: 50, includedInTurnTotal: false, usageId: 'u-sub-1', complete: true },
      { inputTokens: 250, outputTokens: 50, includedInTurnTotal: false, usageId: 'u-sub-1', complete: true },
      { inputTokens: 999, outputTokens: 1, includedInTurnTotal: true, usageId: 'u-sub-ignored', complete: true },
    ],
  });
  // Error terminal turn also counts actual consumed usage
  await h.event('did-turn-end', {
    sessionId: bobJob.taskId,
    agent: 'claude-code',
    model: 'claude-secret-model',
    durationMs: 500,
    endReason: 'error',
    usage: { inputTokens: 5000, outputTokens: 500 },
  });
  // Unrelated non-QQ session is ignored
  await h.event('did-turn-end', {
    sessionId: 'local-desktop-session',
    agent: 'codex',
    usage: { inputTokens: 999999, outputTokens: 1 },
  });

  // Alice queries her own usage via /usage (zero AI)
  await h.receive('cmd-alice-usage', '<@!12345> /usage', { senderId: 'alice', msgIdx: 'ref-usage-1' });
  assert.equal(submissions(h).length, 2, '/usage must not create or send any AI task');
  assert.equal(h.calls.filter(c => c.req?.method === 'qq/ack' && c.req.params.messageId === 'cmd-alice-usage').length, 0);
  const replies = commandReplies(h);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].chatType, 'group');
  assert.equal(replies[0].groupId, 'group');
  assert.equal(replies[0].senderId, 'alice');
  assert.equal(replies[0].msgIdx, 'ref-usage-1');
  // Expected Alice total: 1000+200+300+50 + 400+100 + 250+50 = 2350
  assert.match(replies[0].text, /成员：爱丽丝/);
  assert.match(replies[0].text, /今日（2026-12-18）：2,350 tokens/);
  assert.match(replies[0].text, /本月（2026-12）：2,350 tokens/);
  assert.match(replies[0].text, /累计：2,350 tokens/);
  // Must NOT leak Bob's usage, model, provider, or harness
  for (const forbidden of ['bob', '5,500', 'model-one', 'codex', 'claude', 'local', 'harness', 'provider']) {
    assert.ok(!replies[0].text.toLowerCase().includes(forbidden.toLowerCase()), `reply must not contain ${forbidden}`);
  }

  // Duplicate messageId must not double-reply
  await h.receive('cmd-alice-usage', '<@!12345> /usage', { senderId: 'alice', msgIdx: 'ref-usage-1' });
  assert.equal(commandReplies(h).length, 1);

  // Day rollover: next day resets today_tokens while preserving month & total
  h.clock.now = new Date(2026, 11, 19, 9, 0, 0).getTime();
  await h.event('did-turn-end', {
    sessionId: aliceJob.taskId,
    agent: 'codex',
    endReason: 'completed',
    usage: { inputTokens: 100, outputTokens: 50 },
  });
  await h.receive('cmd-alice-day2', '/用量', { senderId: 'alice' });
  const day2 = commandReplies(h).at(-1).text;
  assert.match(day2, /今日（2026-12-19）：150 tokens/);
  assert.match(day2, /本月（2026-12）：2,500 tokens/);
  assert.match(day2, /累计：2,500 tokens/);

  // Month rollover + /new session + deleting old task from Cindy still aggregates into same member
  h.clock.now = new Date(2027, 0, 2, 11, 0, 0).getTime();
  h.tasks.delete(aliceJob.taskId);
  const aliceNewJob = await h.receive('q-alice-new', '/new 新一年问题', { senderId: 'alice' });
  assert.notEqual(aliceNewJob.taskId, aliceJob.taskId);
  await h.event('did-turn-end', {
    sessionId: aliceNewJob.taskId,
    agent: 'codex',
    endReason: 'completed',
    usage: { inputTokens: 300, outputTokens: 200 },
  });
  await h.receive('cmd-alice-jan', '/tokens', { senderId: 'alice' });
  const jan = commandReplies(h).at(-1).text;
  assert.match(jan, /今日（2027-01-02）：500 tokens/);
  assert.match(jan, /本月（2027-01）：500 tokens/);
  assert.match(jan, /累计：3,000 tokens/);
  assert.equal(submissions(h).length, 3);
});

test('group members ignore trailing args on /usage, are denied /rank, and /name sets own alias only with zero AI', async () => {
  const start = new Date(2026, 11, 18, 10, 0, 0).getTime();
  const h = await runtime({ now: start, config: privateConfig() });
  const aliceJob = await h.receive('q-alice', 'hi', { senderId: 'alice' });
  const bobJob = await h.receive('q-bob', 'hi', { senderId: 'bob' });
  await h.event('did-turn-end', { sessionId: aliceJob.taskId, endReason: 'completed', usage: { inputTokens: 200, outputTokens: 50 } });
  await h.event('did-turn-end', { sessionId: bobJob.taskId, endReason: 'completed', usage: { inputTokens: 4000, outputTokens: 1000 } });

  // /usage with arbitrary trailing args ignores args and returns ONLY sender's own usage
  for (const [idx, text] of ['/usage rank', '/usage all', '/usage bob', '<@!12345> /usage 123 abc', '/tokens anything'].entries()) {
    await h.receive(`usage-arg-${idx}`, text, { senderId: 'alice' });
    const last = commandReplies(h).at(-1);
    assert.match(last.text, /今日（2026-12-18）：250 tokens/);
    assert.match(last.text, /累计：250 tokens/);
    assert.ok(!last.text.includes('bob'));
    assert.ok(!last.text.includes('5,000'));
  }

  // Ranking commands remain strictly admin-only
  for (const [idx, text] of ['/rank', '/排行', '/stats', '/统计'].entries()) {
    await h.receive(`deny-${idx}`, text, { senderId: 'alice' });
    const last = commandReplies(h).at(-1);
    assert.match(last.text, /仅限管理员/);
    assert.ok(!last.text.includes('bob'));
    assert.ok(!last.text.includes('5,000'));
  }
  assert.equal(submissions(h).length, 2);

  // Member sets own display name (XSS/tag stripped), then clears it
  await h.receive('name-set', '/name <qqbot-at-user> 小明', { senderId: 'alice' });
  assert.match(commandReplies(h).at(-1).text, /已将你在本群的统计名称设为：qqbot-at-user 小明/);
  await h.receive('usage-after-name', '/usage', { senderId: 'alice' });
  assert.match(commandReplies(h).at(-1).text, /成员：qqbot-at-user 小明/);
  await h.receive('name-clear', '/name -', { senderId: 'alice' });
  assert.match(commandReplies(h).at(-1).text, /已清除/);

  // Normal question containing /usage in the middle goes to AI normally
  const normal = await h.receive('normal-q', '请问 /usage 是什么指令', { senderId: 'alice' });
  assert.ok(normal.taskId);
  assert.equal(submissions(h).length, 3);

  // Unconfigured group does not bypass GROUP_CONFIG_REQUIRED
  await h.receive('unconfigured-usage', '/usage', { groupId: 'unconfigured', senderId: 'alice' });
  assert.equal(submissions(h).length, 3);
});

test('private chat admin /rank and /name run zero-AI, stay scoped to own bot, and block unauthorized C2C users', async () => {
  const start = new Date(2026, 11, 18, 12, 0, 0).getTime();
  const h = await runtime({ now: start, config: privateConfig({ adminOpenids: ['admin-1'] }) });

  const g1Alice = await h.receive('m1', 'q', { senderId: 'alice', groupId: 'group' });
  const g2Bob = await h.receive('m2', 'q', { senderId: 'bob', groupId: 'group2' });
  const bot2Carol = await h.receive('m3', 'q', { botId: 'bot2', senderId: 'carol', groupId: 'group' });
  await h.event('did-turn-end', { sessionId: g1Alice.taskId, endReason: 'completed', usage: { inputTokens: 1000 } });
  await h.event('did-turn-end', { sessionId: g2Bob.taskId, endReason: 'completed', usage: { inputTokens: 3000 } });
  await h.event('did-turn-end', { sessionId: bot2Carol.taskId, endReason: 'completed', usage: { inputTokens: 9000 } });
  const beforeSubs = submissions(h).length;

  // Non-whitelisted C2C user gets nothing
  await dm(h, 'dm-denied', '/rank', { senderId: 'intruder' });
  assert.equal(commandReplies(h).length, 0);
  assert.equal(submissions(h).length, beforeSubs);

  // Authorized admin checks ranking in C2C with zero AI
  await dm(h, 'dm-rank-all', '/rank');
  assert.equal(submissions(h).length, beforeSubs, 'admin /rank must not trigger AI');
  const allText = commandReplies(h).at(-1).text;
  assert.match(allText, /本机器人全部群 Token 排行/);
  assert.match(allText, /1\. \[二服交流\] bob：今 3,000 \/ 月 3,000 \/ 累 3,000/);
  assert.match(allText, /2\. \[玩家一服\] alice：今 1,000 \/ 月 1,000 \/ 累 1,000/);
  assert.ok(!allText.includes('carol'), 'must not leak bot2 members');
  assert.ok(!allText.includes('model-one'));

  // Filter by group label and period
  await dm(h, 'dm-rank-g1', '/rank day 玩家一服');
  const g1Text = commandReplies(h).at(-1).text;
  assert.match(g1Text, /群「玩家一服」 Token 排行（按今日（2026-12-18）排序）/);
  assert.match(g1Text, /alice/);
  assert.ok(!g1Text.includes('bob'));

  // Admin sets member alias in C2C with zero AI
  await dm(h, 'dm-alias-ok', '/name group alice 群友A');
  assert.match(commandReplies(h).at(-1).text, /已设置成员统计名称：群友A/);
  await dm(h, 'dm-alias-bad', '/name unknown-group alice 越权');
  assert.match(commandReplies(h).at(-1).text, /不属于当前机器人/);
  assert.equal(submissions(h).length, beforeSubs);
});

test('get_usage_stats tool and Settings UI enforce scope, persist across restart, and never expose model/provider/harness', async () => {
  const start = new Date(2026, 11, 18, 15, 0, 0).getTime();
  const h = await runtime({ now: start, config: privateConfig() });

  const g1Alice = await h.receive('g1-a', 'q', { senderId: 'alice', groupId: 'group' });
  const bot2Carol = await h.receive('b2-c', 'q', { botId: 'bot2', senderId: 'carol', groupId: 'group' });
  await dm(h, 'dm-open', '打开私聊管理员会话');
  const adminJob = (await h.tool('get_status', { session_context: { session_id: 'owner' } })).result.bots[0].jobs.find(j => j.chatType === 'c2c');

  await h.event('did-turn-end', { sessionId: g1Alice.taskId, agent: 'codex', model: 'secret-model', endReason: 'completed', usage: { inputTokens: 1200, outputTokens: 300 } });
  await h.event('did-turn-end', { sessionId: bot2Carol.taskId, agent: 'pi', model: 'secret-pi', endReason: 'completed', usage: { inputTokens: 700, outputTokens: 100 } });

  // Group task is strictly forbidden
  const denied = await h.tool('get_usage_stats', { session_context: { session_id: g1Alice.taskId } });
  assert.equal(denied.ok, false);
  assert.equal(denied.errorCode, 'USAGE_FORBIDDEN');

  // Private admin can view own bot only
  const adminOwn = await h.tool('get_usage_stats', { period: 'day', session_context: { session_id: adminJob.taskId } });
  assert.equal(adminOwn.ok, true);
  assert.equal(adminOwn.result.bot_id, 'bot1');
  assert.equal(adminOwn.result.members.length, 1);
  assert.equal(adminOwn.result.members[0].today_tokens, 1500);
  const adminOther = await h.tool('get_usage_stats', { bot_id: 'bot2', session_context: { session_id: adminJob.taskId } });
  assert.equal(adminOther.ok, false);
  assert.equal(adminOther.errorCode, 'PRIVATE_ADMIN_FORBIDDEN');

  // Owner can view all bots; payload has zero model/provider/harness keys
  const ownerAll = await h.tool('get_usage_stats', { session_context: { session_id: 'owner' } });
  assert.equal(ownerAll.ok, true);
  const serialized = JSON.stringify(ownerAll.result);
  for (const key of ['model', 'provider', 'agentKind', 'harness', 'secret-model', 'secret-pi']) {
    assert.ok(!serialized.includes(key), `usage tool output must not expose ${key}`);
  }

  // UI set-member-alias and restart persistence
  const uiAlias = await h.ui('set-member-alias', { botId: 'bot1', groupId: 'group', memberId: 'alice', alias: '主号爱丽丝', period: 'total' });
  assert.equal(uiAlias.ok, true);
  assert.equal(uiAlias.data.updated.alias, '主号爱丽丝');

  const reboot = await runtime({ disk: h.disk, tasks: h.tasks, receipts: h.receipts, runs: h.runs, now: start + 60000, config: privateConfig() });
  const uiStats = await reboot.ui('usage-stats', { botId: 'bot1', period: 'total' });
  assert.equal(uiStats.ok, true);
  assert.equal(uiStats.data.summary.total_tokens, 1500);
  assert.equal(uiStats.data.members[0].name, '主号爱丽丝');
});

test('QQClientBridge extracts senderName and sends passive commandReply for group and C2C', async () => {
  const notices = [];
  const sent = [];
  let messageHandler = null;
  const fakeBot = {
    on(event, fn) {
      if (event === 'ready') this._ready = fn;
      if (event === 'message') messageHandler = fn;
    },
    start() { this._ready?.(); },
    stop() {},
    async send(payload) { sent.push(payload); return { id: 'cmd-msg-' + sent.length }; },
  };
  const bridge = new QQClientBridge(() => fakeBot, (method, params) => notices.push({ method, params }));
  bridge.connect({ appId: '12345', sandbox: false, epoch: 'ep1', botId: 'bot1' }, 'secret');
  await new Promise(r => setTimeout(r, 0));

  messageHandler({}, {
    rawEventType: 'GROUP_AT_MESSAGE_CREATE',
    kind: 'group',
    groupOpenid: 'G1',
    senderId: 'U1',
    senderName: '',
    raw: { author: { member_openid: 'U1', member_nickname: ' 群名片<b>1</b> ' } },
    messageId: 'M1',
    timestamp: new Date().toISOString(),
    content: '/usage',
  });
  const msgNotice = notices.find(n => n.method === 'qq/message');
  assert.equal(msgNotice.params.senderName, '群名片b1/b');

  // Group commandReply with msgIdx uses msgType 0 + messageReference
  const r1 = await bridge.commandReply({ appId: '12345', sandbox: false, epoch: 'ep1', chatType: 'group', groupId: 'G1', senderId: 'U1', messageId: 'M1', msgIdx: 'REF1', text: '今日：100 tokens' });
  assert.equal(r1.sent, true);
  assert.equal(sent[0].msgType, 0);
  assert.equal(sent[0].messageReference.message_id, 'REF1');

  // Group commandReply without msgIdx uses markdown @ mention
  const r2 = await bridge.commandReply({ appId: '12345', sandbox: false, epoch: 'ep1', chatType: 'group', groupId: 'G1', senderId: 'U1', messageId: 'M2', text: '今日：100 tokens' });
  assert.equal(r2.sent, true);
  assert.equal(sent[1].msgType, 2);
  assert.match(sent[1].markdown.content, /<qqbot-at-user id="U1" \/> 今日：100 tokens/);

  // C2C commandReply uses plain text
  const r3 = await bridge.commandReply({ appId: '12345', sandbox: false, epoch: 'ep1', chatType: 'c2c', senderId: 'ADMIN1', messageId: 'M3', text: '排行' });
  assert.equal(r3.sent, true);
  assert.equal(sent[2].target.scope, 'c2c');
  assert.equal(sent[2].msgType, 0);
});
