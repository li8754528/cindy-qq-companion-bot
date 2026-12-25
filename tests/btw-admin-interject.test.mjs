import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { runtime, configuration, route } from './runtime-fixture.mjs';
import { groupsFrom, groupBtwAdmin, fleetConfig } from '../src/config.mjs';
import { resolveBtwCommand, BTW_COMMAND_RE } from '../src/controller.mjs';
import { projectMentions, QQClientBridge } from '../src/qq-client.mjs';

const plain = value => JSON.parse(JSON.stringify(value));
const privateRoute = { agentKind: 'codex', providerId: 'local', model: 'private-model', effort: 'low', fastMode: false };
const btwConfig = (admins = ['ADMIN_B'], patch = null) => {
  const cfg = structuredClone(configuration);
  cfg.bots[0].groups[0].btwAdminOpenids = [...admins];
  if (patch) patch(cfg);
  return cfg;
};
const groupMsgParams = (h, id, text = '', extra = {}) => {
  const { botId = 'bot1', appId = botId === 'bot2' ? '67890' : '12345', ...rest } = extra;
  return {
    botId, appId, kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE',
    groupId: 'group', senderId: 'ADMIN_B', messageId: id,
    timestamp: new Date(h.clock.now).toISOString(), text, ...rest,
  };
};
const sendGroup = (h, id, text = '', extra = {}) => h.notify('qq/message', groupMsgParams(h, id, text, extra));
const submissions = h => h.calls.filter(c => ['project', 'target-task', 'task'].includes(c.kind));
const nodeCalls = (h, method) => h.calls.filter(c => c.req?.method === method && c.kind === 'node');
const ownerBots = async h => (await h.tool('get_status', { session_context: { session_id: 'owner' } })).result.bots;
const botJobs = async h => (await ownerBots(h)).find(b => b.id === 'bot1').jobs;
const findJob = async (h, requestId) => (await botJobs(h)).find(j => j.id === requestId);
const lastNode = (h, method) => nodeCalls(h, method).at(-1)?.req?.params;
async function startTarget(h, { id = 'a-q1', senderId = 'ALICE', senderName = '爱丽丝', text = 'A 的原始问题', msgIdx = 'REF_A', ...extra } = {}) {
  await sendGroup(h, id, text, { senderId, senderName, ...(msgIdx ? { msgIdx } : {}), ...extra });
  const call = h.calls.filter(c => c.kind === 'project' && c.req.target.id === 'C:/project').at(-1);
  const receipt = h.receipts.get(call.req.requestKey);
  return { requestKey: call.req.requestKey, taskId: receipt?.taskId || h.tasks.get([...h.tasks.keys()].at(-1))?.taskId, call };
}
async function btw(h, id, text, extra = {}) {
  const before = submissions(h).length;
  const beforeReplies = nodeCalls(h, 'qq/command-reply').length;
  await sendGroup(h, id, text, { senderId: 'ADMIN_B', senderName: '群管理员B', ...extra });
  return {
    submissions: submissions(h).slice(before),
    commandReplies: nodeCalls(h, 'qq/command-reply').slice(beforeReplies),
    job: await findJob(h, h.calls.filter(c => ['project', 'target-task', 'task'].includes(c.kind)).at(-1)?.req?.requestKey),
  };
}
const apiRejection = (path, bizCode) => Object.assign(new Error('private upstream detail'), { name: 'ApiError', path, httpStatus: 400, bizCode });
async function sdkBridge(handler) {
  const bot = new EventEmitter(), calls = [];
  bot.start = async () => bot.emit('ready'); bot.stop = () => {};
  bot.send = async payload => { calls.push(payload); return handler(payload, calls.length); };
  const bridge = new QQClientBridge(() => bot, () => {});
  bridge.connect({ appId: '12345', sandbox: false, epoch: 'epoch' }, 'secret');
  await Promise.resolve(); await Promise.resolve();
  return { bridge, bot, calls };
}
const finalParams = over => ({ appId: '12345', sandbox: false, epoch: 'epoch', groupId: 'G1', messageId: 'B_MSG', senderId: 'ALICE', msgIdx: 'REF_B', requestId: 'btw-req', replySeq: 2, text: '下载 http://example.com/file', ...over });
async function attachRuntimeBridge(h, handler) {
  const bot = new EventEmitter(), sent = [];
  bot.start = async () => bot.emit('ready'); bot.stop = () => {};
  bot.send = async payload => { sent.push(payload); return handler(payload, sent.length); };
  const bridge = new QQClientBridge(() => bot, () => {});
  const epoch = h.calls.findLast(c => c.kind === 'node' && c.req.method.startsWith('qq/connect') && c.req.params.botId === 'bot1').req.params.epoch;
  bridge.connect({ botId: 'bot1', appId: '12345', epoch, sandbox: false }, 'secret');
  await Promise.resolve(); await Promise.resolve();
  return { bridge, sent };
}

test('config validates per-group btwAdminOpenids with schema 3 compatibility and fail-closed authorization', () => {
  const legacy = fleetConfig({ schema: 3, bots: [{ id: 'bot1', appId: '12345', enabled: true, groups: [{ groupOpenid: 'g1', projectId: 'C:/p', route }] }] });
  assert.deepEqual(legacy.bots[0].groups[0].btwAdminOpenids, []);
  assert.equal(groupBtwAdmin(legacy.bots[0].groups[0], 'ANY_MEMBER'), false);
  assert.equal(groupBtwAdmin(undefined, 'ANY_MEMBER'), false);
  assert.equal(groupBtwAdmin({ btwAdminOpenids: [] }, 'ANY_MEMBER'), false);
  const parsed = groupsFrom([{ groupOpenid: 'g1', projectId: 'C:/p', route, btwAdminOpenids: ['  ADMIN_A ', 'ADMIN_B', 'ADMIN_A'] }]);
  assert.deepEqual(parsed[0].btwAdminOpenids, ['ADMIN_A', 'ADMIN_B']);
  assert.equal(groupBtwAdmin(parsed[0], 'ADMIN_A'), true);
  assert.equal(groupBtwAdmin(parsed[0], 'ADMIN_C'), false);
  assert.equal(groupBtwAdmin(parsed[0], ''), false);
  assert.equal(groupBtwAdmin(parsed[0], 'bad id'), false);
  for (const bad of ['ADMIN_A', [123], ['bad id'], ['x'.repeat(161)], Array.from({ length: 41 }, (_, i) => `M${i}`)]) {
    assert.throws(() => groupsFrom([{ groupOpenid: 'g1', projectId: 'C:/p', route, btwAdminOpenids: bad }]), e => e.code === 'BOT_CONFIG_INVALID');
  }
});

test('resolveBtwCommand parses explicit markers, structured mentions, nicknames, quotes and preserves later @ text', () => {
  assert.equal(BTW_COMMAND_RE.test('/btw @A hi'), true);
  assert.equal(BTW_COMMAND_RE.test('/BTW hi'), true);
  assert.equal(BTW_COMMAND_RE.test('/btwx hi'), false);
  const members = [
    { member_openid: 'A_ID', alias: '张 三', observed_name: '爱丽丝', name: '张 三' },
    { member_openid: 'B_ID', alias: '张', observed_name: '小张' },
    { member_openid: 'C_ID', alias: '小明', observed_name: '明明' },
    { member_openid: 'D_ID', alias: '小明', observed_name: '明明二号' },
  ];
  const mentions = [{ memberOpenid: 'A_ID', id: 'A_ID', name: '张三', isBot: false, isYou: false }];
  const ok = (commandText, hasImage = false) => resolveBtwCommand({ commandText, mentions, members, eventAppId: '12345', hasImage });

  let r = ok('/btw <@!A_ID> 你好');
  assert.equal(r.ok, true); assert.equal(r.target.member_openid, 'A_ID'); assert.equal(r.body, '你好');
  r = ok('/btw <@A_ID>: 你好');
  assert.equal(r.ok, true); assert.equal(r.body, '你好');
  assert.equal(ok('/btw <@!12345> 你好').code, 'BTW_TARGET_NOT_FOUND');
  r = ok('/btw @张三 请通知 @小明 明天开会');
  assert.equal(r.ok, true); assert.equal(r.target.member_openid, 'A_ID'); assert.equal(r.body, '请通知 @小明 明天开会');
  r = resolveBtwCommand({ commandText: '/btw @爱丽丝 问题', mentions: [], members, eventAppId: '12345' });
  assert.equal(r.ok, true); assert.equal(r.target.member_openid, 'A_ID'); assert.equal(r.body, '问题');
  r = resolveBtwCommand({ commandText: '/btw @爱丽丝：问题里的 @别人 保留', mentions: [], members, eventAppId: '12345' });
  assert.equal(r.ok, true); assert.equal(r.body, '问题里的 @别人 保留');
  r = ok('/btw 张 三 你好');
  assert.equal(r.ok, true); assert.equal(r.target.member_openid, 'A_ID'); assert.equal(r.body, '你好');
  r = ok('/btw "张 三": 带空格昵称');
  assert.equal(r.ok, true); assert.equal(r.target.member_openid, 'A_ID'); assert.equal(r.body, '带空格昵称');
  r = ok("/btw '@爱丽丝'：单引号");
  assert.equal(r.ok, true); assert.equal(r.target.member_openid, 'A_ID'); assert.equal(r.body, '单引号');
  assert.equal(ok('/btw "张 三 未闭合 内容').code, 'BTW_INVALID');
  assert.equal(ok('/btw 小明 你好').code, 'BTW_TARGET_AMBIGUOUS');
  const ambiguous = ok('/btw 小明 你好');
  assert.deepEqual(ambiguous.candidates.map(c => c.member_openid).sort(), ['C_ID', 'D_ID']);
  assert.match(ambiguous.message, /小明/); assert.match(ambiguous.message, /C_ID/); assert.match(ambiguous.message, /D_ID/);
  assert.equal(ok('/btw 不存在的人 你好').code, 'BTW_TARGET_NOT_FOUND');
  assert.equal(ok('/btw').code, 'BTW_INVALID');
  assert.equal(ok('/btw @张三').code, 'BTW_INVALID');
  r = ok('/btw @张三', true);
  assert.equal(r.ok, true); assert.equal(r.target.member_openid, 'A_ID'); assert.equal(r.body, '');

  // Priority: alias beats observed_name at the same length when both match identically.
  const priority = resolveBtwCommand({ commandText: '/btw 重名 你好', members: [
    { member_openid: 'ALIAS_ID', alias: '重名', observed_name: '' },
    { member_openid: 'OBS_ID', alias: '', observed_name: '重名' },
  ], eventAppId: '12345' });
  assert.equal(priority.ok, true); assert.equal(priority.target.member_openid, 'ALIAS_ID');
  // member_openid exact beats alias.
  const exact = resolveBtwCommand({ commandText: '/btw OBS_ID 你好', members: [
    { member_openid: 'OBS_ID', alias: '其他', observed_name: '' },
    { member_openid: 'X_ID', alias: 'OBS_ID', observed_name: '' },
  ], eventAppId: '12345' });
  assert.equal(exact.ok, true); assert.equal(exact.target.member_openid, 'OBS_ID');
  // Longest known name prefix wins.
  const longest = resolveBtwCommand({ commandText: '/btw 张三 你好', members: [
    { member_openid: 'SHORT', alias: '张', observed_name: '' },
    { member_openid: 'LONG', alias: '张三', observed_name: '' },
  ], eventAppId: '12345' });
  assert.equal(longest.ok, true); assert.equal(longest.target.member_openid, 'LONG');
});

test('QQClientBridge safely projects mentions and supports custom acknowledge text', async () => {
  const bot = new EventEmitter(), calls = [], events = [];
  bot.start = async () => bot.emit('ready'); bot.stop = () => {};
  bot.send = async value => { calls.push(value); return { id: 'ack-' + calls.length }; };
  const bridge = new QQClientBridge(() => bot, (method, params) => events.push({ method, params }));
  bridge.connect({ appId: '12345', sandbox: false, epoch: 'epoch' }, 'secret');
  await Promise.resolve();
  const mentions = Array.from({ length: 25 }, (_, i) => ({
    member_openid: `M_${i}`, id: `ID_${i}`, nickname: ` 名字<b>${i}</b> `, username: `user${i}`,
    bot: i === 0, is_you: i === 1, scope: 'single', raw_secret: 'DO_NOT_LEAK',
  }));
  bot.emit('message', {}, { kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE', groupOpenid: 'G1', senderId: 'U1', senderName: '发送者', messageId: 'M1', content: '/btw', timestamp: new Date().toISOString(), mentions, raw: { private: 'DO_NOT_LEAK' } });
  const notice = events.find(e => e.method === 'qq/message').params;
  assert.equal(notice.mentions.length, 20);
  for (const m of notice.mentions) assert.ok(Object.keys(m).every(k => ['memberOpenid', 'id', 'name', 'isBot', 'isYou'].includes(k)));
  assert.equal(notice.mentions[0].memberOpenid, 'M_0');
  assert.equal(notice.mentions[0].name, '名字b0/b');
  assert.equal(notice.mentions[0].isBot, true);
  assert.equal(notice.mentions[1].isYou, true);
  assert.equal(notice.mentions[2].isBot, false);
  assert.ok(!JSON.stringify(events).includes('DO_NOT_LEAK'));
  assert.deepEqual(projectMentions('not-array'), []);

  const base = { appId: '12345', sandbox: false, epoch: 'epoch', groupId: 'G1', messageId: 'M1', senderId: 'ADMIN_B', msgIdx: 'REF_B' };
  await bridge.acknowledge({ ...base, text: '已切入目标成员会话，正在处理 👀' });
  assert.equal(calls[0].msgType, 0);
  assert.equal(calls[0].content, '已切入目标成员会话，正在处理 👀');
  assert.deepEqual(calls[0].messageReference, { message_id: 'REF_B' });
  await bridge.acknowledge({ ...base, msgIdx: undefined, text: '已切入目标成员会话，正在处理 👀' });
  assert.equal(calls[1].msgType, 2);
  assert.equal(calls[1].markdown.content, '<qqbot-at-user id="ADMIN_B" /> 已切入目标成员会话，正在处理 👀');
  await bridge.acknowledge({ ...base, text: undefined });
  assert.equal(calls[2].content, '收到啦，正在处理 👀');
  await assert.rejects(bridge.acknowledge({ ...base, text: 'x'.repeat(1801) }), { code: 'INVALID_REPLY' });
});

test('unauthorized /btw is rejected with zero AI and zero attachment probing, even with images and unknown target', async () => {
  const h = await runtime({ config: btwConfig(['OTHER_ADMIN']) });
  await sendGroup(h, 'u1', '<@!12345> /btw @不存在的人 秘密任务', { senderId: 'INTRUDER', senderName: '路人' });
  assert.equal(submissions(h).length, 0);
  assert.equal(nodeCalls(h, 'qq/command-reply').length, 1);
  assert.match(lastNode(h, 'qq/command-reply').text, /无权|不在本群/);
  assert.equal(lastNode(h, 'qq/command-reply').senderId, 'INTRUDER');
  assert.equal((await botJobs(h)).filter(j => j.code === 'BTW_FORBIDDEN')[0].state, 'replied');
  // Unauthorized with an image attachment must still be rejected before attachment validation or AI.
  await sendGroup(h, 'u2', '/btw @不存在的人', { senderId: 'INTRUDER', hasAttachments: true, imageCount: 1 });
  assert.equal(submissions(h).length, 0);
  assert.equal(nodeCalls(h, 'qq/images').length, 0);
  assert.equal(nodeCalls(h, 'qq/command-reply').length, 2);
  assert.equal((await botJobs(h)).filter(j => j.code === 'BTW_FORBIDDEN').length, 2);
  // Actual speaker B was observed even on rejected attempts.
  const members = await h.ui('group-members', { botId: 'bot1', groupId: 'group' });
  assert.equal(members.ok, true);
  assert.ok(members.data.members.some(m => m.member_openid === 'INTRUDER' && m.observed_name === '路人'));
});

test('authorized /btw injects into A active session, acks B, preserves attribution and replies @A', async () => {
  const h = await runtime({ config: btwConfig() });
  const a = await startTarget(h);
  const firstPayload = JSON.parse(a.call.req.text);
  assert.deepEqual(firstPayload, { request_id: a.requestKey, question: 'A 的原始问题' });
  const beforeSubs = submissions(h).length;
  await sendGroup(h, 'b-btw-1', '<@!12345> /btw <@!ALICE> 请帮我解释一下', {
    senderId: 'ADMIN_B', senderName: '群管理员B', msgIdx: 'REF_B',
    mentions: [{ memberOpenid: 'ALICE', id: 'ALICE', name: '爱丽丝', isBot: false, isYou: false }, { memberOpenid: '12345', name: '机器人', isBot: true }],
  });
  const subs = submissions(h).slice(beforeSubs);
  assert.equal(subs.length, 1);
  const req = subs[0].req;
  assert.equal(subs[0].kind, 'target-task');
  assert.equal(req.target.id, a.taskId);
  assert.equal(req.delivery, 'steer');
  assert.notEqual(req.requestKey, a.requestKey);
  const payload = JSON.parse(req.text);
  assert.equal(payload.request_id, req.requestKey);
  assert.equal(payload.question, '请帮我解释一下');
  assert.equal(payload.btw, true);
  assert.equal(payload.interjected_by, '群管理员B');
  assert.equal(payload.reply_target, '爱丽丝');
  assert.match(payload.note, /管理员|btw/);
  assert.equal(payload.channel, undefined);
  const btwJobId = req.requestKey;
  const job = await findJob(h, btwJobId);
  assert.equal(job.btw, true);
  assert.equal(job.actorSenderId, 'ADMIN_B');
  assert.equal(job.senderId, 'ALICE');
  assert.equal(job.state, 'waiting');
  const ack = nodeCalls(h, 'qq/ack').at(-1).req.params;
  assert.equal(ack.senderId, 'ADMIN_B');
  assert.equal(ack.messageId, 'b-btw-1');
  assert.equal(ack.msgIdx, 'REF_B');
  assert.match(ack.text, /已切入目标成员会话，正在处理/);
  const q = await h.tool('get_question', { request_id: btwJobId, session_context: { session_id: a.taskId } });
  assert.equal(q.ok, true);
  assert.equal(q.result.btw, true);
  assert.equal(q.result.actor_sender_id, 'ADMIN_B');
  assert.equal(q.result.sender_id, 'ALICE');
  assert.equal(q.result.group_id, 'group');
  // Token usage stays attributed to A, never overwritten by B.
  await h.event('did-turn-end', { sessionId: a.taskId, endReason: 'completed', usage: { inputTokens: 123, outputTokens: 45 } });
  const stats = await h.tool('get_usage_stats', { bot_id: 'bot1', period: 'total', session_context: { session_id: 'owner' } });
  assert.equal(stats.ok, true);
  const ranked = stats.result.members;
  const alice = ranked.find(m => m.member_openid === 'ALICE');
  assert.equal(alice.total_tokens, 168);
  assert.ok(!ranked.some(m => m.member_openid === 'ADMIN_B' && m.total_tokens > 0));
  // Reply uses B's passive message window but @s A.
  const reply1 = await h.tool('reply_to_qq', { request_id: btwJobId, text: '给 A 的答复', session_context: { session_id: a.taskId } });
  assert.equal(reply1.ok, true);
  const sent1 = lastNode(h, 'qq/reply');
  assert.equal(sent1.groupId, 'group');
  assert.equal(sent1.senderId, 'ALICE');
  assert.equal(sent1.messageId, 'b-btw-1');
  assert.equal(sent1.msgIdx, 'REF_B');
  assert.equal(sent1.replySeq, 2);
  assert.equal(sent1.requireTargetMention, true);
  assert.equal(sent1.text, '给 A 的答复');
  const reply2 = await h.tool('reply_to_qq', { request_id: btwJobId, text: '补充答复', session_context: { session_id: a.taskId } });
  assert.equal(reply2.ok, true);
  const sent2 = lastNode(h, 'qq/reply');
  assert.equal(sent2.senderId, 'ALICE');
  assert.equal(sent2.messageId, 'b-btw-1');
  assert.equal(sent2.replySeq, 3);
  // A's own follow-up continues the same task (and was not reset by the admin list config).
  const beforeFollow = submissions(h).length;
  await sendGroup(h, 'a-q2', 'A 的后续问题', { senderId: 'ALICE', senderName: '爱丽丝' });
  const follow = submissions(h).slice(beforeFollow);
  assert.equal(follow.length, 1);
  assert.equal(follow[0].kind, 'target-task');
  assert.equal(follow[0].req.target.id, a.taskId);
  assert.deepEqual(JSON.parse(follow[0].req.text), { request_id: follow[0].req.requestKey, question: 'A 的后续问题' });
});

test('target resolution supports quotes/aliases/@ and image-only /btw; second @ in body is preserved', async () => {
  const h = await runtime({ config: btwConfig() });
  const a = await startTarget(h);
  await sendGroup(h, 'a-name', '/name 张 三', { senderId: 'ALICE', senderName: '爱丽丝' });
  let before = submissions(h).length;
  await sendGroup(h, 'b-1', '/btw "张 三": 请通知 @小明 明天开会', { senderId: 'ADMIN_B', senderName: '群管理员B' });
  let subs = submissions(h).slice(before);
  assert.equal(subs.length, 1);
  assert.equal(JSON.parse(subs[0].req.text).question, '请通知 @小明 明天开会');
  assert.equal(subs[0].req.target.id, a.taskId);
  before = submissions(h).length;
  await sendGroup(h, 'b-2', '/btw @爱丽丝 仅图片问题', { senderId: 'ADMIN_B', hasAttachments: true, imageCount: 1 });
  subs = submissions(h).slice(before);
  assert.equal(subs.length, 1);
  assert.equal(subs[0].req.attachments.length, 1);
  assert.equal(JSON.parse(subs[0].req.text).question, '仅图片问题');
  before = submissions(h).length;
  await sendGroup(h, 'b-3', '/btw @爱丽丝', { senderId: 'ADMIN_B', hasAttachments: true, imageCount: 1 });
  subs = submissions(h).slice(before);
  assert.equal(subs.length, 1);
  assert.equal(JSON.parse(subs[0].req.text).question, '');
  assert.equal(subs[0].req.attachments.length, 1);
  // Invalid attachment after passing authorization is rejected as a command reply, no AI.
  before = submissions(h).length;
  const replies = nodeCalls(h, 'qq/command-reply').length;
  await sendGroup(h, 'b-4', '/btw @爱丽丝 图片坏了', { senderId: 'ADMIN_B', hasAttachments: true, imageCount: 0, attachmentCode: 'IMAGE_FORMAT_UNSUPPORTED' });
  assert.equal(submissions(h).length, before);
  assert.equal(nodeCalls(h, 'qq/command-reply').length, replies + 1);
  assert.ok((await botJobs(h)).some(j => j.code === 'IMAGE_FORMAT_UNSUPPORTED' && j.state === 'replied'));
  // Non-word-boundary /btwx is an ordinary message for B's own session.
  before = submissions(h).length;
  await sendGroup(h, 'b-5', '/btwx 普通问题', { senderId: 'ADMIN_B', senderName: '群管理员B' });
  subs = submissions(h).slice(before);
  assert.equal(subs.length, 1);
  assert.equal(subs[0].kind, 'project');
  assert.deepEqual(JSON.parse(subs[0].req.text), { request_id: subs[0].req.requestKey, question: '/btwx 普通问题' });
});

test('ambiguity, missing target and missing body are rejected without AI or guessing', async () => {
  const h = await runtime({ config: btwConfig() });
  await sendGroup(h, 'm1', '问题1', { senderId: 'MEMBER_1', senderName: '同名' });
  await sendGroup(h, 'm2', '问题2', { senderId: 'MEMBER_2', senderName: '同名' });
  const before = submissions(h).length;
  const repliesBefore = nodeCalls(h, 'qq/command-reply').length;
  await sendGroup(h, 'b-amb', '/btw 同名 请回答', { senderId: 'ADMIN_B', senderName: '群管理员B' });
  assert.equal(submissions(h).length, before);
  let reply = lastNode(h, 'qq/command-reply');
  assert.equal(nodeCalls(h, 'qq/command-reply').length, repliesBefore + 1);
  assert.match(reply.text, /MEMBER_1/); assert.match(reply.text, /MEMBER_2/);
  assert.equal((await botJobs(h)).find(j => j.code === 'BTW_TARGET_AMBIGUOUS')?.state, 'replied');
  await sendGroup(h, 'b-missing', '/btw 不存在的人 请回答', { senderId: 'ADMIN_B' });
  assert.equal(submissions(h).length, before);
  assert.equal(nodeCalls(h, 'qq/command-reply').length, repliesBefore + 2);
  assert.equal((await botJobs(h)).find(j => j.code === 'BTW_TARGET_NOT_FOUND')?.state, 'replied');
  await sendGroup(h, 'b-invalid', '/btw @MEMBER_1', { senderId: 'ADMIN_B' });
  assert.equal(submissions(h).length, before);
  assert.equal(nodeCalls(h, 'qq/command-reply').length, repliesBefore + 3);
  assert.equal((await botJobs(h)).find(j => j.code === 'BTW_INVALID')?.state, 'replied');
});

test('alert path is reported honestly: unauthorized message is not marked as delivered to AI', async () => {
  const h = await runtime({ config: btwConfig(['OTHER']) });
  await sendGroup(h, 'x1', '/btw @ALICE 你好', { senderId: 'ADMIN_B' });
  const jobs = await botJobs(h);
  assert.equal(jobs.filter(j => j.btw).length, 0);
  assert.equal(jobs.find(j => j.code === 'BTW_FORBIDDEN')?.state, 'replied');
  assert.equal(submissions(h).length, 0);
});

test('active session boundaries: missing, expired, /new reset, and deleted host task never create a new session', async () => {
  // No active session at all: structured mention resolves target but no session exists.
  {
    const h = await runtime({ config: btwConfig() });
    await sendGroup(h, 'b1', '/btw @爱丽丝 你好', { senderId: 'ADMIN_B', mentions: [{ memberOpenid: 'ALICE', name: '爱丽丝' }] });
    assert.equal(submissions(h).length, 0);
    assert.equal(nodeCalls(h, 'qq/command-reply').length, 1);
    assert.ok((await botJobs(h)).some(j => j.code === 'BTW_NO_ACTIVE_SESSION' && j.state === 'replied'));
    assert.equal(h.tasks.size, 0);
  }
  // Expired session (after A's previous answer settled).
  {
    const h = await runtime({ config: btwConfig() });
    const a = await startTarget(h);
    const settled = await h.tool('reply_to_qq', { request_id: a.requestKey, text: 'A 的答复', session_context: { session_id: a.taskId } });
    assert.equal(settled.ok, true);
    h.clock.now += 120 * 60000 + 1;
    await sendGroup(h, 'b2', '/btw @爱丽丝 过期后再问', { senderId: 'ADMIN_B' });
    assert.equal(submissions(h).length, 1);
    assert.equal(nodeCalls(h, 'qq/command-reply').length, 1);
    assert.ok((await botJobs(h)).some(j => j.code === 'BTW_NO_ACTIVE_SESSION' && j.state === 'replied'));
    assert.ok(h.tasks.has(a.taskId));
    assert.equal(h.tasks.size, 1);
  }
  // Explicit /new ends the routing session.
  {
    const h = await runtime({ config: btwConfig() });
    const a = await startTarget(h);
    await sendGroup(h, 'a-reset', '/new', { senderId: 'ALICE' });
    const before = submissions(h).length;
    await sendGroup(h, 'b3', '/btw @爱丽丝 /new 之后', { senderId: 'ADMIN_B' });
    assert.equal(submissions(h).length, before);
    assert.equal(nodeCalls(h, 'qq/command-reply').length, 1);
    assert.ok((await botJobs(h)).some(j => j.code === 'BTW_NO_ACTIVE_SESSION' && j.state === 'replied'));
    assert.equal(h.tasks.size, 1);
    assert.ok(h.tasks.has(a.taskId));
  }
  // Host task deleted/archived: acceptance sees active history, pump preflight refuses and notifies B.
  for (const mode of ['deleted', 'archived']) {
    const h = await runtime({ config: btwConfig() });
    const a = await startTarget(h);
    if (mode === 'deleted') h.tasks.delete(a.taskId); else h.tasks.get(a.taskId).status = 'archived';
    await sendGroup(h, 'b4-' + mode, '/btw @爱丽丝 任务已删除', { senderId: 'ADMIN_B' });
    assert.equal(submissions(h).length, 1, 'no new AI submission is created');
    assert.equal(nodeCalls(h, 'qq/task').length + h.calls.filter(c => c.kind === 'task').length, 0);
    const job = (await botJobs(h)).find(j => j.btw);
    assert.equal(job.state, 'failed');
    assert.equal(job.code, 'BTW_NO_ACTIVE_SESSION');
    assert.equal(nodeCalls(h, 'qq/command-reply').length, 1);
    assert.match(lastNode(h, 'qq/command-reply').text, /会话已失效|没有活跃会话/);
    assert.equal(lastNode(h, 'qq/command-reply').senderId, 'ADMIN_B');
    assert.equal(mode === 'deleted' ? h.tasks.size : h.tasks.get(a.taskId).status, mode === 'deleted' ? 0 : 'archived');
  }
});

test('queued in-flight A session accepts /btw in FIFO order, while a queued bare /new blocks it', async () => {
  {
    const h = await runtime({ config: btwConfig() });
    await h.notify('qq/status', { botId: 'bot1', state: 'error', code: 'NODE_STOPPED' });
    await sendGroup(h, 'q-a', 'A 排队问题', { senderId: 'ALICE', senderName: '爱丽丝' });
    assert.equal(submissions(h).length, 0);
    await sendGroup(h, 'q-b', '/btw @爱丽丝 排队切入', { senderId: 'ADMIN_B', senderName: '群管理员B' });
    assert.equal(submissions(h).length, 0);
    const jobs = await botJobs(h);
    assert.ok(jobs.some(j => j.btw && j.state === 'queued'));
    await h.notify('qq/status', { botId: 'bot1', state: 'connected' });
    const subs = submissions(h);
    assert.deepEqual(subs.map(c => c.kind), ['project', 'target-task']);
    const aTaskId = h.receipts.get(subs[0].req.requestKey).taskId;
    assert.equal(subs[1].req.target.id, aTaskId);
    assert.equal(subs[1].req.delivery, 'steer');
    assert.equal(JSON.parse(subs[1].req.text).question, '排队切入');
    assert.equal(JSON.parse(subs[0].req.text).question, 'A 排队问题');
    assert.equal(nodeCalls(h, 'qq/ack').filter(c => c.req.params.senderId === 'ADMIN_B').length, 1);
  }
  {
    const h = await runtime({ config: btwConfig() });
    await startTarget(h);
    await h.notify('qq/status', { botId: 'bot1', state: 'error', code: 'NODE_STOPPED' });
    await sendGroup(h, 'q-reset', '/new', { senderId: 'ALICE' });
    const before = submissions(h).length;
    await sendGroup(h, 'q-btw', '/btw @爱丽丝 重置后切入', { senderId: 'ADMIN_B' });
    assert.equal(submissions(h).length, before);
    assert.equal(nodeCalls(h, 'qq/command-reply').length, 0);
    assert.ok((await botJobs(h)).some(j => j.code === 'BTW_NO_ACTIVE_SESSION' && j.state === 'failed'));
  }
});

test('revocation immediately cancels queued/waiting /btw jobs and rejects late replies', async () => {
  {
    const h = await runtime({ config: btwConfig() });
    const a = await startTarget(h);
    await sendGroup(h, 'b-wait', '/btw @爱丽丝 等待期间撤权前', { senderId: 'ADMIN_B' });
    const btwReq = submissions(h).at(-1).req.requestKey;
    const update = await h.tool('update_group_settings', {
      bot_id: 'bot1', group_openid: 'group', btw_admin_openids: [],
      session_context: { session_id: 'owner' },
    });
    assert.equal(update.ok, true);
    assert.deepEqual(plain(update.result.btw_admin_openids), []);
    const job = await findJob(h, btwReq);
    assert.equal(job.state, 'cancelled');
    assert.equal(job.code, 'BTW_ADMIN_REVOKED');
    const reply = await h.tool('reply_to_qq', { request_id: btwReq, text: '不应发送', session_context: { session_id: a.taskId } });
    assert.equal(reply.ok, false);
    assert.equal(reply.errorCode, 'BTW_ADMIN_REVOKED');
    assert.equal(nodeCalls(h, 'qq/reply').length, 0);
  }
  {
    const h = await runtime({ config: btwConfig() });
    await startTarget(h);
    await h.notify('qq/status', { botId: 'bot1', state: 'error', code: 'NODE_STOPPED' });
    await sendGroup(h, 'b-queued', '/btw @爱丽丝 排队撤回', { senderId: 'ADMIN_B' });
    assert.equal(submissions(h).length, 1);
    const update = await h.tool('update_group_settings', {
      bot_id: 'bot1', group_openid: 'group', btw_admin_openids: ['SOMEONE_ELSE'],
      session_context: { session_id: 'owner' },
    });
    assert.equal(update.ok, true);
    const job = (await botJobs(h)).find(j => j.btw);
    assert.equal(job.state, 'cancelled');
    assert.equal(job.code, 'BTW_ADMIN_REVOKED');
    await h.notify('qq/status', { botId: 'bot1', state: 'connected' });
    assert.equal(submissions(h).length, 1);
  }
});

test('changing the /btw admin list does not reset existing member conversations', async () => {
  const h = await runtime({ config: btwConfig(['ADMIN_B']) });
  const a = await startTarget(h);
  const updated = await h.tool('update_group_settings', {
    bot_id: 'bot1', group_openid: 'group', btw_admin_openids: ['  ADMIN_B ', 'ADMIN_C', 'ADMIN_B'],
    session_context: { session_id: 'owner' },
  });
  assert.equal(updated.ok, true);
  assert.deepEqual(plain(updated.result.btw_admin_openids), ['ADMIN_B', 'ADMIN_C']);
  const before = submissions(h).length;
  await sendGroup(h, 'a-after', '撤改名单后的普通消息', { senderId: 'ALICE' });
  const subs = submissions(h).slice(before);
  assert.equal(subs.length, 1);
  assert.equal(subs[0].kind, 'target-task');
  assert.equal(subs[0].req.target.id, a.taskId);
});

test('update_group_settings btw_admin_openids validates and enforces owner/private-admin/qq-request scopes', async () => {
  const h = await runtime();
  const ownerUpdate = await h.tool('update_group_settings', {
    bot_id: 'bot1', group_openid: 'group', btw_admin_openids: [' ADMIN_A ', 'ADMIN_B', 'ADMIN_A'],
    session_context: { session_id: 'owner' },
  });
  assert.equal(ownerUpdate.ok, true);
  assert.deepEqual(plain(ownerUpdate.result.btw_admin_openids), ['ADMIN_A', 'ADMIN_B']);
  for (const bad of ['ADMIN_A', [123], ['bad id'], ['x'.repeat(161)], Array.from({ length: 41 }, (_, i) => `M${i}`)]) {
    const res = await h.tool('update_group_settings', { bot_id: 'bot1', group_openid: 'group', btw_admin_openids: bad, session_context: { session_id: 'owner' } });
    assert.equal(res.ok, false);
    assert.equal(res.errorCode, 'INVALID_GROUP_SETTINGS');
  }
  const unknown = await h.tool('update_group_settings', { bot_id: 'bot1', group_openid: 'no-such-group', btw_admin_openids: ['ADMIN_A'], session_context: { session_id: 'owner' } });
  assert.equal(unknown.errorCode, 'GROUP_NOT_FOUND');
  // Group-origin task is forbidden.
  const a = await startTarget(h);
  const groupAttempt = await h.tool('update_group_settings', { bot_id: 'bot1', group_openid: 'group', btw_admin_openids: ['HACK'], session_context: { session_id: a.taskId } });
  assert.equal(groupAttempt.ok, false);
  assert.equal(groupAttempt.errorCode, 'PROACTIVE_FORBIDDEN');

  // Private admin can update its own bot's configured group and sees btw_admin_openids in scoped status.
  const cfg = btwConfig(['ADMIN_B'], c => { c.bots[0].privateChat = { enabled: true, projectId: 'C:/private', route: privateRoute, allowSendImages: true, allowSendFiles: true, adminOpenids: [] }; });
  const p = await runtime({ config: cfg });
  await p.notify('qq/message', { botId: 'bot1', appId: '12345', kind: 'c2c', rawEventType: 'C2C_MESSAGE_CREATE', messageId: 'dm-1', senderId: '772942C8F9863DACC365E4C47F32DAE7', timestamp: new Date(p.clock.now).toISOString(), text: '私聊管理员' });
  const adminJob = (await botJobs(p)).find(j => j.chatType === 'c2c');
  const adminUpdate = await p.tool('update_group_settings', { bot_id: 'bot1', group_openid: 'group', btw_admin_openids: ['ADMIN_X'], session_context: { session_id: adminJob.taskId } });
  assert.equal(adminUpdate.ok, true);
  assert.deepEqual(plain(adminUpdate.result.btw_admin_openids), ['ADMIN_X']);
  const scoped = await p.tool('get_status', { session_context: { session_id: adminJob.taskId } });
  assert.equal(scoped.ok, true);
  const scopedGroup = scoped.result.bots[0].groups.find(g => g.group_openid === 'group');
  assert.deepEqual(plain(scopedGroup.btw_admin_openids), ['ADMIN_X']);
  const otherBot = await p.tool('update_group_settings', { bot_id: 'bot2', group_openid: 'group', btw_admin_openids: ['ADMIN_X'], session_context: { session_id: adminJob.taskId } });
  assert.equal(otherBot.errorCode, 'PRIVATE_ADMIN_FORBIDDEN');
  await p.notify('qq/message', { botId: 'bot1', appId: '12345', kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE', messageId: 'obs-1', groupId: 'observed_unconfigured', senderId: 'MEMBER_1', timestamp: new Date(p.clock.now).toISOString(), text: '观察群' });
  const unconfigured = await p.tool('update_group_settings', { bot_id: 'bot1', group_openid: 'observed_unconfigured', btw_admin_openids: ['ADMIN_X'], session_context: { session_id: adminJob.taskId } });
  assert.equal(unconfigured.errorCode, 'PRIVATE_ADMIN_FORBIDDEN');
});

test('group-members UI action returns known members and rejects unknown groups', async () => {
  const h = await runtime({ config: btwConfig() });
  await startTarget(h);
  const res = await h.ui('group-members', { botId: 'bot1', groupId: 'group' });
  assert.equal(res.ok, true);
  assert.equal(res.data.bot_id, 'bot1');
  assert.ok(res.data.members.some(m => m.member_openid === 'ALICE' && m.observed_name === '爱丽丝'));
  const bad = await h.ui('group-members', { botId: 'bot1', groupId: 'missing-group' });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, 'GROUP_NOT_FOUND');
});

test('waiting /btw jobs restart safely without temporary display names and keep A attribution', async () => {
  const h = await runtime({ config: btwConfig() });
  const a = await startTarget(h);
  await sendGroup(h, 'b-persist', '/btw @爱丽丝 重启前插话', { senderId: 'ADMIN_B', senderName: '群管理员B' });
  const btwReq = submissions(h).at(-1).req.requestKey;
  const stored = h.disk.get('member-state-bot1.a.json');
  assert.ok(stored);
  const payload = JSON.parse(stored).payload;
  const storedJob = payload.jobs.find(j => j.id === btwReq);
  assert.equal(storedJob.btw, true);
  assert.equal(storedJob.actorSenderId, 'ADMIN_B');
  assert.equal(storedJob.senderId, 'ALICE');
  assert.equal(storedJob.actorDisplayName, undefined);
  assert.equal(storedJob.targetDisplayName, undefined);
  assert.equal(storedJob.text, undefined);
  const reboot = await runtime({ disk: h.disk, tasks: h.tasks, receipts: h.receipts, runs: h.runs, config: btwConfig(), now: h.clock.now + 100 });
  const job = await findJob(reboot, btwReq);
  assert.equal(job.btw, true);
  assert.equal(job.state, 'waiting');
  const reply = await reboot.tool('reply_to_qq', { request_id: btwReq, text: '重启后答复', session_context: { session_id: a.taskId } });
  assert.equal(reply.ok, true);
  const sent = nodeCalls(reboot, 'qq/reply').at(-1).req.params;
  assert.equal(sent.senderId, 'ALICE');
  assert.equal(sent.messageId, 'b-persist');
  assert.equal(sent.text, '重启后答复');
});

test('/btw respects the shared 12-item pending submission queue limit', async () => {
  const h = await runtime({ config: btwConfig() });
  await startTarget(h);
  await h.notify('qq/status', { botId: 'bot1', state: 'error', code: 'NODE_STOPPED' });
  for (let i = 0; i < 12; i++) await sendGroup(h, 'fill-' + i, '排队 ' + i, { senderId: 'MEMBER_' + i });
  const before = submissions(h).length;
  await sendGroup(h, 'b-full', '/btw @爱丽丝 队列已满', { senderId: 'ADMIN_B' });
  assert.equal(submissions(h).length, before);
  assert.ok((await botJobs(h)).some(j => j.code === 'QUEUE_FULL' && j.state === 'failed'));
  assert.equal(nodeCalls(h, 'qq/command-reply').length, 0);
});

test('QQClientBridge.sendFinal fails closed on 40054010 when requireTargetMention is set while ordinary replies keep fallback', async () => {
  const groupPath = '/v2/groups/G1/messages';
  {
    const { bridge, calls } = await sdkBridge(payload => payload.msgType === 2 ? Promise.reject(apiRejection(groupPath, 40054010)) : { id: 'plain-must-not-send' });
    const res = await bridge.reply(finalParams({ requireTargetMention: true }));
    assert.deepEqual({ sent: res.sent, outcome: res.outcome, code: res.code, terminal: res.terminal }, { sent: false, outcome: 'rejected', code: 'QQ_API_40054010', terminal: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].msgType, 2);
    assert.equal(calls.some(c => c.msgType === 0), false);
  }
  {
    let attempt = 0;
    const { bridge, calls } = await sdkBridge(() => { attempt++; return Promise.reject(attempt === 1 ? apiRejection(groupPath, 40034005) : apiRejection(groupPath, 40054010)); });
    const first = await bridge.reply(finalParams({ requestId: 'btw-active', requireTargetMention: true }));
    assert.equal(first.outcome, 'rejected'); assert.equal(first.code, 'QQ_API_40034005'); assert.equal(first.terminal, undefined);
    const active = await bridge.finalActive(finalParams({ requestId: 'btw-active', requireTargetMention: true, fromIndex: 0 }));
    assert.deepEqual({ sent: active.sent, outcome: active.outcome, code: active.code, terminal: active.terminal }, { sent: false, outcome: 'rejected', code: 'QQ_API_40054010', terminal: true });
    assert.deepEqual(calls.map(c => c.msgType), [2, 2]);
    assert.equal(calls.some(c => c.msgType === 0), false);
  }
  {
    const { bridge, calls } = await sdkBridge(payload => payload.msgType === 2 ? Promise.reject(apiRejection(groupPath, 40054010)) : { id: 'plain-ok' });
    const res = await bridge.reply(finalParams({ requestId: 'normal-req' }));
    assert.equal(res.sent, true);
    assert.equal(res.messageId, 'plain-ok');
    assert.equal(res.mentionsApplied, false);
    assert.deepEqual(calls.map(c => c.msgType), [2, 0]);
    assert.equal(calls[1].content, '下载 http://example.com/file');
    assert.equal(calls[1].markdown, undefined);
  }
  {
    const { bridge, calls } = await sdkBridge(() => ({ id: 'md-ok' }));
    const res = await bridge.reply(finalParams({ requestId: 'normal-md' }));
    assert.equal(res.sent, true);
    assert.equal(res.mentionsApplied, true);
    assert.deepEqual(calls.map(c => c.msgType), [2]);
  }
  {
    const { bridge, calls } = await sdkBridge(() => ({ id: 'never' }));
    const media = { kind: 'image', fileInfo: 'FI-1', fileName: 'a.png', sha256: 'a'.repeat(64) };
    await assert.rejects(
      bridge.sendFinal(finalParams({ text: '', media: [media], requireTargetMention: true }), 'reply'),
      e => e.code === 'INVALID_REPLY' && /文字/.test(e.message),
    );
    await assert.rejects(
      bridge.sendFinal(finalParams({ senderId: 'bad id', requireTargetMention: true }), 'reply'),
      e => e.code === 'INVALID_REPLY',
    );
    assert.equal(calls.length, 0);
  }
});

test('controller rejects /btw replies whose receipt explicitly reports mentionsApplied:false', async () => {
  const h = await runtime({ config: btwConfig() });
  const a = await startTarget(h);
  await sendGroup(h, 'b-mention', '/btw @爱丽丝 请测试', { senderId: 'ADMIN_B' });
  const btwReq = submissions(h).at(-1).req.requestKey;
  h.failures.node = req => req.method === 'qq/reply' ? { ok: true, result: { sent: true, messageId: 'no-mention', mentionsApplied: false } } : { ok: true, result: {} };
  const result = await h.tool('reply_to_qq', { request_id: btwReq, text: '答复', session_context: { session_id: a.taskId } });
  assert.equal(result.ok, false);
  const job = await findJob(h, btwReq);
  assert.notEqual(job.state, 'replied');
  assert.equal(job.state, 'uncertain');
  assert.equal(job.code, 'QQ_SEND_UNCERTAIN');
});

test('end-to-end /btw reply hitting 40054010 fails closed as QQ_API_40054010 without plain-text downgrade or proactive retry', async () => {
  const h = await runtime({ config: btwConfig(['ADMIN_B'], c => { c.bots[0].groups[0].allowSendImages = true; c.bots[0].groups[0].allowSendFiles = true; }) });
  const a = await startTarget(h);
  await sendGroup(h, 'b-400', '/btw @爱丽丝 请回复下载链接', { senderId: 'ADMIN_B', senderName: '群管理员B', msgIdx: 'REF_B' });
  const btwReq = submissions(h).at(-1).req.requestKey;
  const { bridge, sent } = await attachRuntimeBridge(h, () => Promise.reject(apiRejection('/v2/groups/group/messages', 40054010)));
  h.failures.node = async req => {
    if (req.method === 'qq/reply') return { ok: true, result: await bridge.reply(req.params) };
    if (req.method === 'qq/final-active') return { ok: true, result: await bridge.finalActive(req.params) };
    if (req.method === 'qq/command-reply') return { ok: true, result: await bridge.commandReply(req.params) };
    return { ok: true, result: { sent: true, messageId: 'other' } };
  };
  const result = await h.tool('reply_to_qq', { request_id: btwReq, text: '下载 http://10.0.0.8/file', session_context: { session_id: a.taskId } });
  assert.equal(result.ok, false);
  assert.equal(result.errorCode, 'QQ_API_40054010');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].msgType, 2);
  assert.equal(sent[0].markdown.content, '<qqbot-at-user id="ALICE" /> 下载 http://10.0.0.8/file');
  assert.equal(sent[0].target.msgId, 'b-400');
  assert.deepEqual(sent[0].messageReference, { message_id: 'REF_B' });
  assert.equal(sent.some(p => p.msgType === 0), false);
  assert.equal(nodeCalls(h, 'qq/final-active').length, 0);
  const job = await findJob(h, btwReq);
  assert.equal(job.state, 'failed');
  assert.equal(job.code, 'QQ_API_40054010');
  const retry = await h.tool('reply_to_qq', { request_id: btwReq, text: '提取码 ABCD', session_context: { session_id: a.taskId } });
  assert.equal(retry.ok, false);
  assert.equal(retry.errorCode, 'QUESTION_NOT_WAITING');
  assert.equal(sent.length, 1);
});

test('end-to-end media-only /btw reply via QQClientBridge sends @A lead-in text then media and keeps replySeq/replyRef chaining', async () => {
  const h = await runtime({ config: btwConfig(['ADMIN_B'], c => { c.bots[0].groups[0].allowSendImages = true; c.bots[0].groups[0].allowSendFiles = true; }) });
  const a = await startTarget(h);
  await sendGroup(h, 'b-media', '/btw @爱丽丝 请发图片', { senderId: 'ADMIN_B', senderName: '群管理员B', msgIdx: 'REF_B' });
  const btwReq = submissions(h).at(-1).req.requestKey;
  let out = 0;
  const { bridge, sent } = await attachRuntimeBridge(h, () => { out++; return { id: 'out-' + out, ext_info: { ref_idx: 'REF_OUT_' + out } }; });
  h.failures.node = async req => {
    if (req.method === 'qq/reply') return { ok: true, result: await bridge.reply(req.params) };
    if (req.method === 'qq/final-active') return { ok: true, result: await bridge.finalActive(req.params) };
    if (req.method === 'qq/command-reply') return { ok: true, result: await bridge.commandReply(req.params) };
    return { ok: true, result: { sent: true, messageId: 'other' } };
  };
  const hash = 'a'.repeat(64);
  const result = await h.tool('reply_to_qq', { request_id: btwReq, attachments: [hash], session_context: { session_id: a.taskId } });
  assert.equal(result.ok, true);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].msgType, 2);
  assert.equal(sent[0].markdown.content, '<qqbot-at-user id="ALICE" /> 为你补充以下内容：');
  assert.equal(sent[0].extra.msg_seq, 2);
  assert.equal(sent[0].target.msgId, 'b-media');
  assert.deepEqual(sent[0].messageReference, { message_id: 'REF_B' });
  assert.equal(sent[1].msgType, 7);
  assert.equal(sent[1].extra.msg_seq, 3);
  assert.equal(sent[1].media.file_info, 'INFO-aaaaaaaa');
  const continuation = await h.tool('reply_to_qq', { request_id: btwReq, text: '补充说明', session_context: { session_id: a.taskId } });
  assert.equal(continuation.ok, true);
  assert.equal(sent.length, 3);
  assert.equal(sent[2].msgType, 2);
  assert.equal(sent[2].markdown.content, '<qqbot-at-user id="ALICE" /> 补充说明');
  assert.equal(sent[2].extra.msg_seq, 4);
  assert.deepEqual(sent[2].messageReference, { message_id: 'REF_OUT_1' });
});

test('/btw active fallback stage also fails closed on QQ_API_40054010 and marks the job failed', async () => {
  const h = await runtime({ config: btwConfig() });
  const a = await startTarget(h);
  await sendGroup(h, 'b-active', '/btw @爱丽丝 请测试主动阶段', { senderId: 'ADMIN_B' });
  const btwReq = submissions(h).at(-1).req.requestKey;
  h.failures.node = req => {
    if (req.method === 'qq/reply') return { ok: true, result: { sent: false, outcome: 'rejected', code: 'QQ_API_40034005' } };
    if (req.method === 'qq/final-active') return { ok: true, result: { sent: false, outcome: 'rejected', code: 'QQ_API_40054010', terminal: true } };
    return { ok: true, result: {} };
  };
  const result = await h.tool('reply_to_qq', { request_id: btwReq, text: '带链接 http://10.0.0.8/file 的答复', session_context: { session_id: a.taskId } });
  assert.equal(result.ok, false);
  assert.equal(result.errorCode, 'QQ_API_40054010');
  const activeCall = nodeCalls(h, 'qq/final-active').at(-1).req.params;
  assert.equal(activeCall.requireTargetMention, true);
  assert.equal(activeCall.senderId, 'ALICE');
  assert.equal(nodeCalls(h, 'qq/final-active').length, 1);
  const job = await findJob(h, btwReq);
  assert.equal(job.state, 'failed');
  assert.equal(job.code, 'QQ_API_40054010');
});

test('/new with text followed by /btw keeps FIFO: creates the new task first then injects /btw into it', async () => {
  const h = await runtime({ config: btwConfig() });
  const old = await startTarget(h);
  await h.notify('qq/status', { botId: 'bot1', state: 'error', code: 'NODE_STOPPED' });
  await sendGroup(h, 'a-new', '/new 新问题', { senderId: 'ALICE', senderName: '爱丽丝' });
  await sendGroup(h, 'b-fifo', '/btw @爱丽丝 补充说明', { senderId: 'ADMIN_B', senderName: '群管理员B' });
  assert.equal(submissions(h).length, 1);
  assert.ok((await botJobs(h)).some(j => j.btw && j.state === 'queued'));
  await h.notify('qq/status', { botId: 'bot1', state: 'connected' });
  const subs = submissions(h);
  assert.deepEqual(subs.map(c => c.kind), ['project', 'project', 'target-task']);
  const newTaskId = h.receipts.get(subs[1].req.requestKey).taskId;
  assert.notEqual(newTaskId, old.taskId);
  assert.equal(sentGroupQuestion(subs[1].req), '新问题');
  assert.equal(subs[2].req.target.id, newTaskId);
  assert.notEqual(subs[2].req.target.id, old.taskId);
  assert.equal(subs[2].req.delivery, 'steer');
  assert.equal(sentGroupQuestion(subs[2].req), '补充说明');
  assert.equal(JSON.parse(subs[2].req.text).btw, true);
  assert.equal(h.tasks.size, 2);
});

const sentGroupQuestion = req => JSON.parse(req.text).question;