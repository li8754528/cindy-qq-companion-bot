import test from 'node:test';
import assert from 'node:assert/strict';
import { configuration, runtime } from './runtime-fixture.mjs';

const HASH = 'a'.repeat(64);
const OTHER = 'c'.repeat(64);
const HANDOFF = { ref: 'handoff:123e4567-e89b-42d3-a456-426614174000', name: '报告.pdf', mimeType: 'application/pdf', size: 1234, sha256: 'b'.repeat(64), createdAt: 1, expiresAt: 2 };
const plain = value => JSON.parse(JSON.stringify(value));
const configured = ({ images = false, files = false } = {}) => {
  const config = structuredClone(configuration);
  for (const bot of config.bots) for (const group of bot.groups) { group.allowSendImages = images; group.allowSendFiles = files; }
  return config;
};
const nodeCalls = (h, method) => h.calls.filter(call => call.req?.method === method);
const jobOf = async (h, id) => (await h.tool('get_status', { session_context: { session_id: 'owner' } })).result.bots[0].jobs.find(job => job.id === id);
// Route only the requested methods to a custom result while keeping health
// probes healthy regardless of when the boot self-check interleaves.
const stubNode = (h, handler) => {
  const epochs = new Map(h.calls.filter(call => call.req?.method?.startsWith('qq/connect')).map(call => [call.req.params.botId, call.req.params.epoch]));
  const apps = new Map([['bot1', '12345'], ['bot2', '67890']]);
  h.failures.node = req => {
    const custom = handler(req);
    if (custom) return custom;
    if (req.method === 'qq/status') return { ok: true, result: { state: 'connected', appId: apps.get(req.params.botId), epoch: epochs.get(req.params.botId) } };
    return { ok: true, result: { sent: true, messageId: 'answer-' + h.calls.length } };
  };
};

test('reply_to_qq sends an image-only answer through prepare then msg_type 7 data', async () => {
  const h = await runtime({ config: configured({ images: true }) });
  const job = await h.receive('image-only', 'question');
  const result = await h.tool('reply_to_qq', { request_id: job.id, attachments: [HASH], session_context: { session_id: job.taskId } });
  assert.equal(result.ok, true);
  const prepare = nodeCalls(h, 'qq/prepare-media');
  assert.equal(prepare.length, 1);
  assert.deepEqual(plain(prepare[0].req.params.attachments), [HASH]);
  assert.deepEqual(plain(prepare[0].req.params.cindy_handoff_files), []);
  assert.equal(prepare[0].req.params.allowImages, true);
  assert.equal(prepare[0].req.params.allowFiles, false);
  const reply = nodeCalls(h, 'qq/reply');
  assert.equal(reply.length, 1);
  assert.equal(reply[0].req.params.text, '');
  assert.equal(reply[0].req.params.replySeq, 1);
  assert.equal(reply[0].req.params.fromIndex, 0);
  assert.equal(reply[0].req.params.media.length, 1);
  assert.equal(reply[0].req.params.media[0].kind, 'image');
  assert.equal(typeof result.result.message_id, 'string');
});

test('reply_to_qq sends a handoff file only and keeps text optional', async () => {
  const h = await runtime({ config: configured({ files: true }) });
  const job = await h.receive('file-only', 'question');
  const result = await h.tool('reply_to_qq', { request_id: job.id, cindy_handoff_files: [HANDOFF], session_context: { session_id: job.taskId } });
  assert.equal(result.ok, true);
  const prepare = nodeCalls(h, 'qq/prepare-media');
  assert.equal(prepare[0].req.params.cindy_handoff_files[0].ref, HANDOFF.ref);
  assert.equal(prepare[0].req.params.cindy_handoff_files[0].name, '报告.pdf');
  const reply = nodeCalls(h, 'qq/reply');
  assert.equal(reply[0].req.params.text, '');
  assert.deepEqual(plain(reply[0].req.params.media.map(item => item.kind)), ['file']);
});

test('mixed text + image + file uses three consecutive msg_seq and continuation continues after them', async () => {
  const h = await runtime({ config: configured({ images: true, files: true }) });
  const job = await h.receive('mixed', 'question');
  const result = await h.tool('reply_to_qq', { request_id: job.id, text: '答案', attachments: [HASH], cindy_handoff_files: [HANDOFF], session_context: { session_id: job.taskId } });
  assert.equal(result.ok, true);
  const first = nodeCalls(h, 'qq/reply')[0].req.params;
  assert.equal(first.text, '答案');
  assert.deepEqual(plain(first.media.map(item => item.kind)), ['image', 'file']);
  const next = await h.reply(job, '第二条');
  assert.equal(next.ok, true);
  const sends = nodeCalls(h, 'qq/reply');
  assert.equal(sends.at(-1).req.params.replySeq, 4);
  assert.equal(sends.at(-1).req.params.text, '第二条');
});

test('both switches default to closed and do not touch the waiting request', async () => {
  const h = await runtime();
  const job = await h.receive('default-off', 'question');
  const denied = await h.tool('reply_to_qq', { request_id: job.id, attachments: [HASH], session_context: { session_id: job.taskId } });
  assert.equal(denied.ok, false);
  assert.equal(denied.errorCode, 'GROUP_IMAGE_SEND_DISABLED');
  assert.equal(nodeCalls(h, 'qq/prepare-media').length, 0);
  assert.equal(nodeCalls(h, 'qq/reply').length, 0);
  const saved = await jobOf(h, job.id);
  assert.equal(saved.state, 'waiting');
  assert.equal(saved.finalEligible, true);
  assert.equal((await h.reply(job, '文字仍然可发')).ok, true);
});

test('a default-closed file handoff is rejected and its copy reclaimed before upload', async () => {
  const h = await runtime();
  const job = await h.receive('file-off', 'question');
  const denied = await h.tool('reply_to_qq', { request_id: job.id, cindy_handoff_files: [HANDOFF], session_context: { session_id: job.taskId } });
  assert.equal(denied.errorCode, 'GROUP_FILE_SEND_DISABLED');
  assert.equal(nodeCalls(h, 'qq/prepare-media').length, 0);
  assert.deepEqual(plain(nodeCalls(h, 'qq/cleanup-handoff')[0].req.params.refs), [HANDOFF.ref]);
  const saved = await jobOf(h, job.id);
  assert.equal(saved.state, 'waiting');
  assert.equal((await h.tool('get_question', { request_id: job.id, session_context: { session_id: job.taskId } })).result.allow_send_files, false);
});

test('images-only switch still lets the worker enforce the file decision after probing', async () => {
  const h = await runtime({ config: configured({ images: true }) });
  const job = await h.receive('probe-gate', 'question');
  h.failures.prepareMedia = () => ({ ok: false, message: 'GROUP_FILE_SEND_DISABLED' });
  const result = await h.tool('reply_to_qq', { request_id: job.id, attachments: [HASH], session_context: { session_id: job.taskId } });
  assert.equal(result.errorCode, 'GROUP_FILE_SEND_DISABLED');
  assert.equal(nodeCalls(h, 'qq/reply').length, 0);
  const saved = await jobOf(h, job.id);
  assert.equal(saved.state, 'waiting');
  assert.equal(saved.finalEligible, true);
});

test('a failed prepare never writes a send intent, never consumes the request, and can be retried', async () => {
  const h = await runtime({ config: configured({ images: true }) });
  const job = await h.receive('prepare-fail', 'question');
  h.failures.prepareMedia = () => ({ ok: false, message: 'MEDIA_UNAVAILABLE' });
  const failed = await h.tool('reply_to_qq', { request_id: job.id, attachments: [HASH], session_context: { session_id: job.taskId } });
  assert.equal(failed.errorCode, 'MEDIA_UNAVAILABLE');
  assert.equal(nodeCalls(h, 'qq/reply').length, 0);
  const saved = await jobOf(h, job.id);
  assert.equal(saved.state, 'waiting');
  assert.equal(saved.finalEligible, true);
  h.failures.prepareMedia = null;
  assert.equal((await h.tool('reply_to_qq', { request_id: job.id, attachments: [HASH], session_context: { session_id: job.taskId } })).ok, true);
});

test('media prepare is routed to the explicitly selected bot', async () => {
  const h = await runtime({ config: configured({ images: true }) });
  const job = await h.receive('bot2-image', 'question', { botId: 'bot2' });
  const result = await h.tool('reply_to_qq', { request_id: job.id, attachments: [HASH], session_context: { session_id: job.taskId } });
  assert.equal(result.ok, true);
  const prepare = nodeCalls(h, 'qq/prepare-media').at(-1);
  assert.equal(prepare.req.params.botId, 'bot2');
  assert.equal(prepare.req.params.appId, '67890');
  const reply = nodeCalls(h, 'qq/reply').at(-1);
  assert.equal(reply.req.params.appId, '67890');
});

test('a passive rejection mid-way actively retries only the remaining items', async () => {
  const h = await runtime({ config: configured({ images: true, files: true }) });
  const job = await h.receive('partial', 'question');
  h.failures.node = req => {
    if (req.method === 'qq/reply') return { ok: true, result: { sent: false, outcome: 'rejected', code: 'QQ_API_40034005', sentItems: [{ kind: 'text', messageId: 'T0' }], remainingFrom: 1 } };
    if (req.method === 'qq/final-active') return { ok: true, result: { sent: true, messageId: 'A1', messageIds: ['A1', 'A2'], sentItems: [{ kind: 'image', messageId: 'A1' }, { kind: 'file', messageId: 'A2' }] } };
    return { ok: true, result: {} };
  };
  const result = await h.tool('reply_to_qq', { request_id: job.id, text: '答案', attachments: [HASH], cindy_handoff_files: [HANDOFF], session_context: { session_id: job.taskId } });
  assert.equal(result.ok, true);
  assert.equal(nodeCalls(h, 'qq/reply').length, 1);
  const active = nodeCalls(h, 'qq/final-active');
  assert.equal(active.length, 1);
  assert.equal(active[0].req.params.fromIndex, 1);
  assert.equal(active[0].req.params.text, '答案');
  assert.equal(active[0].req.params.replySeq, 1);
  assert.deepEqual(plain(active[0].req.params.media.map(item => item.kind)), ['image', 'file']);
  assert.deepEqual(plain(result.result.message_ids), ['T0', 'A1', 'A2']);
  assert.equal(result.result.message_id, 'T0');
});

test('an uncertain item stops immediately without an active retry', async () => {
  const h = await runtime({ config: configured({ images: true, files: true }) });
  const job = await h.receive('uncertain-mid', 'question');
  h.failures.node = req => req.method === 'qq/reply' ? { ok: true, result: { sent: false, outcome: 'uncertain', code: 'QQ_SEND_UNCERTAIN', sentItems: [{ kind: 'text', messageId: 'T0' }] } } : { ok: true, result: {} };
  const result = await h.tool('reply_to_qq', { request_id: job.id, text: '答案', attachments: [HASH], session_context: { session_id: job.taskId } });
  assert.equal(result.ok, false);
  assert.equal(result.errorCode, 'QQ_SEND_UNCERTAIN');
  assert.equal(nodeCalls(h, 'qq/final-active').length, 0);
  const saved = await jobOf(h, job.id);
  assert.equal(saved.state, 'uncertain');
  assert.equal(saved.finalEligible, false);
});

test('forged or oversized attachment catalogs are rejected before any node request', async () => {
  const h = await runtime({ config: configured({ images: true, files: true }) });
  const job = await h.receive('bad-catalog', 'question');
  for (const extra of [{ attachments: ['not-a-hash'] }, { attachments: [HASH, OTHER, HASH, OTHER, HASH] }, { cindy_handoff_files: [{ ...HANDOFF, ref: 'handoff:not-a-uuid' }] }]) {
    const result = await h.tool('reply_to_qq', { request_id: job.id, session_context: { session_id: job.taskId }, ...extra });
    assert.equal(result.ok, false);
    assert.equal(result.errorCode, 'INVALID_MEDIA');
  }
  assert.equal(nodeCalls(h, 'qq/prepare-media').length, 0);
  assert.equal((await jobOf(h, job.id)).state, 'waiting');
});

test('group tasks cannot call send_group_message even with attachments', async () => {
  const h = await runtime({ config: configured({ images: true, files: true }) });
  const job = await h.receive('group-cannot-send', 'question');
  const result = await h.tool('send_group_message', { bot_id: 'bot1', group_openid: 'group', request_key: 'forbidden-1', attachments: [HASH], session_context: { session_id: job.taskId } });
  assert.equal(result.errorCode, 'PROACTIVE_FORBIDDEN');
  assert.equal(nodeCalls(h, 'qq/prepare-media').length, 0);
  assert.equal(nodeCalls(h, 'qq/send-group').length, 0);
});

test('owner proactive send supports image-only, deduplicates and rejects changed media', async () => {
  const h = await runtime({ config: configured({ images: true }) });
  const args = { bot_id: 'bot1', group_openid: 'group', request_key: 'owner-image', attachments: [HASH], session_context: { session_id: 'owner' } };
  const result = await h.tool('send_group_message', args);
  assert.equal(result.ok, true);
  assert.equal(result.result.media_count, 1);
  assert.equal(typeof result.result.message_id, 'string');
  const prepare = nodeCalls(h, 'qq/prepare-media');
  assert.equal(prepare.length, 1);
  const send = nodeCalls(h, 'qq/send-group');
  assert.equal(send.length, 1);
  assert.equal(send[0].req.params.text, '');
  assert.equal(send[0].req.params.media.length, 1);
  assert.deepEqual(plain((await h.tool('send_group_message', args)).result), plain(result.result));
  assert.equal(nodeCalls(h, 'qq/send-group').length, 1);
  assert.equal(nodeCalls(h, 'qq/prepare-media').length, 1);
  const conflict = await h.tool('send_group_message', { ...args, attachments: [OTHER] });
  assert.equal(conflict.errorCode, 'GROUP_MESSAGE_CONFLICT');
});

test('owner proactive send supports file-only and mixed text + image + file', async () => {
  const h = await runtime({ config: configured({ images: true, files: true }) });
  const fileOnly = await h.tool('send_group_message', { bot_id: 'bot1', group_openid: 'group', request_key: 'owner-file-only', cindy_handoff_files: [HANDOFF], session_context: { session_id: 'owner' } });
  assert.equal(fileOnly.ok, true);
  assert.equal(fileOnly.result.media_count, 1);
  let send = nodeCalls(h, 'qq/send-group').at(-1).req.params;
  assert.equal(send.text, '');
  assert.deepEqual(plain(send.media.map(item => item.kind)), ['file']);
  const mixed = await h.tool('send_group_message', { bot_id: 'bot1', group_openid: 'group', request_key: 'owner-mixed', text: '通知', attachments: [HASH], cindy_handoff_files: [HANDOFF], session_context: { session_id: 'owner' } });
  assert.equal(mixed.ok, true);
  assert.equal(mixed.result.media_count, 2);
  send = nodeCalls(h, 'qq/send-group').at(-1).req.params;
  assert.equal(send.text, '通知');
  assert.deepEqual(plain(send.media.map(item => item.kind)), ['image', 'file']);
});

test('owner prepare failure writes no outbox record and leaves the request key reusable', async () => {
  const h = await runtime({ config: configured({ images: true }) });
  const args = { bot_id: 'bot1', group_openid: 'group', request_key: 'owner-prepare-fail', attachments: [HASH], session_context: { session_id: 'owner' } };
  h.failures.prepareMedia = () => ({ ok: false, message: 'MEDIA_UNAVAILABLE' });
  const failed = await h.tool('send_group_message', args);
  assert.equal(failed.errorCode, 'MEDIA_UNAVAILABLE');
  assert.equal(h.disk.has('proactive-state.json'), false);
  assert.equal(nodeCalls(h, 'qq/send-group').length, 0);
  h.failures.prepareMedia = null;
  assert.equal((await h.tool('send_group_message', args)).ok, true);
  assert.equal(nodeCalls(h, 'qq/send-group').length, 1);
});

test('owner proactive file send is closed by default, reclaims the copy and does not consume the request key', async () => {
  const h = await runtime();
  const args = { bot_id: 'bot1', group_openid: 'group', request_key: 'owner-file', cindy_handoff_files: [HANDOFF], session_context: { session_id: 'owner' } };
  const denied = await h.tool('send_group_message', args);
  assert.equal(denied.errorCode, 'GROUP_FILE_SEND_DISABLED');
  assert.equal(h.disk.has('proactive-state.json'), false);
  assert.deepEqual(plain(nodeCalls(h, 'qq/cleanup-handoff')[0].req.params.refs), [HANDOFF.ref]);
  assert.equal(nodeCalls(h, 'qq/prepare-media').length, 0);
  assert.equal(nodeCalls(h, 'qq/send-group').length, 0);
  h.setConfig(configured({ files: true }));
  await h.ui('reload');
  const accepted = await h.tool('send_group_message', args);
  assert.equal(accepted.ok, true);
  assert.equal(nodeCalls(h, 'qq/send-group').length, 1);
});

test('get_question exposes both switches and toggling them keeps the member conversation', async () => {
  const h = await runtime({ config: configured({ images: true }) });
  const job = await h.receive('switches', 'question');
  const question = await h.tool('get_question', { request_id: job.id, session_context: { session_id: job.taskId } });
  assert.equal(question.result.allow_send_images, true);
  assert.equal(question.result.allow_send_files, false);
  const ownerStatus = await h.tool('get_status', { session_context: { session_id: 'owner' } });
  const ownerGroup = ownerStatus.result.bots[0].config.groups.find(group => group.groupOpenid === 'group');
  assert.equal(ownerGroup.allowSendImages, true);
  assert.equal(ownerGroup.allowSendFiles, false);
  assert.equal((await h.reply(job)).ok, true);
  h.setConfig(configured({ images: false, files: true }));
  await h.ui('reload');
  const next = await h.receive('switches-next', 'question');
  assert.equal(next.taskId, job.taskId);
  assert.equal((await h.tool('get_question', { request_id: next.id, session_context: { session_id: next.taskId } })).result.allow_send_files, true);
});

test('restart with a media send intent keeps an uncertain tombstone and never replays', async () => {
  const h = await runtime({ config: configured({ images: true }) });
  const job = await h.receive('restart-media', 'question');
  let disk;
  h.failures.node = req => {
    if (req.method === 'qq/reply') { disk = new Map(h.disk); return { ok: true, result: { sent: false, outcome: 'uncertain', code: 'QQ_SEND_UNCERTAIN' } }; }
    return { ok: true, result: {} };
  };
  const result = await h.tool('reply_to_qq', { request_id: job.id, attachments: [HASH], session_context: { session_id: job.taskId } });
  assert.equal(result.ok, false);
  const reboot = await runtime({ disk, tasks: h.tasks, receipts: h.receipts, config: configured({ images: true }) });
  assert.equal((await reboot.reply(job, 'again')).ok, false);
  assert.equal(nodeCalls(reboot, 'qq/reply').length, 0);
});

test('state files never contain media bytes, file_info, attachment hashes or file names', async () => {
  const h = await runtime({ config: configured({ images: true, files: true }) });
  const job = await h.receive('state-secret', 'question');
  assert.equal((await h.tool('reply_to_qq', { request_id: job.id, text: '答案', attachments: [HASH], cindy_handoff_files: [HANDOFF], session_context: { session_id: job.taskId } })).ok, true);
  assert.equal((await h.tool('send_group_message', { bot_id: 'bot1', group_openid: 'group', request_key: 'state-owner', attachments: [HASH], session_context: { session_id: 'owner' } })).ok, true);
  const state = [...h.disk.entries()].map(([name, value]) => name + value).join('\n');
  for (const marker of [HASH, 'INFO-', '报告.pdf', HANDOFF.sha256, '答案']) assert.equal(state.includes(marker), false, marker);
});

test('self-check sweeps handoff copies and prunes day-old terminal jobs and expired histories', async () => {
  const h = await runtime();
  await h.ui('self-check');
  assert.ok(nodeCalls(h, 'qq/sweep-handoff').length >= 1);
  const job = await h.receive('prune-me', 'question');
  await h.reply(job);
  h.clock.now += 25 * 60 * 60 * 1000;
  await h.ui('self-check');
  const status = await h.tool('get_status', { session_context: { session_id: 'owner' } });
  assert.equal(status.result.bots[0].jobs.length, 0);
  assert.equal(status.result.bots[0].conversationCount, 0);
});

test('a five-message proactive receipt reloads next to a legacy 1.8 record', async () => {
  const h = await runtime({ config: configured({ images: true }) });
  const attachments = ['1', '2', '3', '4'].map(letter => letter.repeat(64));
  const bulk = { bot_id: 'bot1', group_openid: 'group', request_key: 'bulk-receipt', text: '通知', attachments, session_context: { session_id: 'owner' } };
  const five = { ok: true, result: { sent: true, messageId: 'm0', messageIds: ['m0', 'm1', 'm2', 'm3', 'm4'], sentItems: [
    { kind: 'text', messageId: 'm0' }, { kind: 'image', messageId: 'm1' }, { kind: 'image', messageId: 'm2' }, { kind: 'image', messageId: 'm3' }, { kind: 'image', messageId: 'm4' },
  ] } };
  stubNode(h, req => req.method === 'qq/send-group' ? five : null);
  const sent = await h.tool('send_group_message', bulk);
  assert.equal(sent.ok, true);
  assert.equal(plain(sent.result.message_ids).length, 5);
  h.failures.node = null;
  const legacy = { bot_id: 'bot1', group_openid: 'group', request_key: 'legacy-receipt', text: '旧消息', session_context: { session_id: 'owner' } };
  assert.equal((await h.tool('send_group_message', legacy)).ok, true);
  const state = JSON.parse(h.disk.get('proactive-state.json'));
  const bulkRecord = state.records.find(record => record.requestKey === 'bulk-receipt');
  assert.equal(bulkRecord.messageIds.length, 5);
  assert.equal(bulkRecord.sentItems.length, 5);
  const legacyRecord = state.records.find(record => record.requestKey === 'legacy-receipt');
  delete legacyRecord.catalogKey; delete legacyRecord.mediaCount;
  h.disk.set('proactive-state.json', JSON.stringify(state));
  const reboot = await runtime({ disk: h.disk, tasks: h.tasks, receipts: h.receipts, config: configured({ images: true }) });
  assert.equal((await reboot.tool('get_status', { session_context: { session_id: 'owner' } })).result.proactiveError, null);
  const replay = await reboot.tool('send_group_message', bulk);
  assert.equal(replay.ok, true);
  assert.deepEqual(plain(replay.result.message_ids), ['m0', 'm1', 'm2', 'm3', 'm4']);
  const legacyReplay = await reboot.tool('send_group_message', legacy);
  assert.equal(legacyReplay.ok, true);
  assert.equal(legacyReplay.result.message_id, legacyRecord.messageId);
  assert.equal(nodeCalls(reboot, 'qq/send-group').length, 0);
  assert.equal(nodeCalls(reboot, 'qq/prepare-media').length, 0);
});

test('explicit proactive preflight rejections stay failed instead of uncertain', async () => {
  for (const code of ['BOT_CONFIG_INVALID', 'INVALID_MEDIA']) {
    const h = await runtime({ config: configured() });
    stubNode(h, req => req.method === 'qq/send-group' ? { ok: false, message: code } : null);
    const result = await h.tool('send_group_message', { bot_id: 'bot1', group_openid: 'group', request_key: 'reject-' + code, text: 'hi', session_context: { session_id: 'owner' } });
    assert.equal(result.ok, false);
    assert.equal(result.errorCode, code);
    const state = JSON.parse(h.disk.get('proactive-state.json'));
    const record = state.records.find(item => item.requestKey === 'reject-' + code);
    assert.equal(record.state, 'failed');
    assert.equal(record.code, code);
  }
});

test('a duplicate media continuation is detected before a second upload', async () => {
  const h = await runtime({ config: configured({ images: true, files: true }) });
  const job = await h.receive('duplicate-media', 'question');
  const args = { request_id: job.id, cindy_handoff_files: [HANDOFF], attachments: [HASH], session_context: { session_id: job.taskId } };
  const first = await h.tool('reply_to_qq', args);
  assert.equal(first.ok, true);
  assert.equal(nodeCalls(h, 'qq/prepare-media').length, 1);
  const duplicate = await h.tool('reply_to_qq', { ...args, cindy_handoff_files: [HANDOFF] });
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.result.duplicate, true);
  assert.equal(nodeCalls(h, 'qq/prepare-media').length, 1);
  assert.equal(nodeCalls(h, 'qq/reply').length, 1);
  assert.deepEqual(plain(nodeCalls(h, 'qq/cleanup-handoff').at(-1).req.params.refs), [HANDOFF.ref]);
});

test('an IPC failure during prepare still reclaims handoff copies on both paths', async () => {
  const h = await runtime({ config: configured({ files: true }) });
  const job = await h.receive('ipc-fail', 'question');
  const failure = Object.assign(new Error('worker pipe closed'), { code: 'NODE_CRASHED' });
  h.failures.prepareIpc = failure;
  const reply = await h.tool('reply_to_qq', { request_id: job.id, cindy_handoff_files: [HANDOFF], session_context: { session_id: job.taskId } });
  assert.equal(reply.ok, false);
  assert.equal(reply.errorCode, 'NODE_CRASHED');
  assert.deepEqual(plain(nodeCalls(h, 'qq/cleanup-handoff').at(-1).req.params.refs), [HANDOFF.ref]);
  assert.equal((await jobOf(h, job.id)).state, 'waiting');
  const owner = await h.tool('send_group_message', { bot_id: 'bot1', group_openid: 'group', request_key: 'ipc-owner', cindy_handoff_files: [HANDOFF], session_context: { session_id: 'owner' } });
  assert.equal(owner.ok, false);
  assert.deepEqual(plain(nodeCalls(h, 'qq/cleanup-handoff').at(-1).req.params.refs), [HANDOFF.ref]);
  assert.equal(h.disk.has('proactive-state.json'), false);
  assert.equal(nodeCalls(h, 'qq/send-group').length, 0);
});
