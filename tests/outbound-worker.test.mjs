import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { QQClientBridge } from '../src/qq-client.mjs';
import { QQBotFleet } from '../src/qq-fleet.mjs';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const hash = letter => letter.repeat(64);
const handoffRef = 'handoff:123e4567-e89b-42d3-a456-426614174000';
const envelope = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const pngHash = sha256(png);

function storage(files = new Map(), { list = [] } = {}) {
  const calls = [];
  const call = async payload => {
    calls.push(payload);
    if (payload.op !== 'call' || !['media', 'handoff'].includes(payload.provider)) return envelope({ ok: false, errorCode: 'UNSUPPORTED_PROVIDER' });
    const request = payload.request || {};
    if (request.op === 'list') return envelope({ ok: true, files: list });
    if (request.op === 'delete') return envelope({ ok: true, deleted: files.delete(request.ref) });
    if (request.op === 'read') {
      const buffer = files.get(request.ref);
      if (!buffer) return envelope({ ok: false, errorCode: payload.provider === 'media' ? 'MEDIA_UNAVAILABLE' : 'HANDOFF_UNAVAILABLE' });
      return envelope({ ok: true, size: buffer.length, mimeType: 'application/octet-stream', sha256: sha256(buffer), base64: buffer.toString('base64'), nextOffset: null });
    }
    return envelope({ ok: false, errorCode: 'INVALID_REQUEST' });
  };
  return { call, calls, files };
}
const image = { kind: 'image', fileInfo: 'FI-image', fileName: 'media-a.png', sha256: hash('a') };
const file = { kind: 'file', fileInfo: 'FI-file', fileName: 'report.pdf', sha256: hash('b') };

function fixture({ uploadMedia, send, sendText } = {}) {
  const notifications = [], uploads = [], sends = [], texts = [];
  let sendCount = 0, textCount = 0;
  const bot = {
    on() {}, start() {}, stop() {},
    async uploadMedia(options) { uploads.push(options); options.onProgress?.(1, 2); return uploadMedia ? uploadMedia(options) : { file_info: 'FI-' + uploads.length }; },
    async send(options) { sends.push(options); sendCount++; return send ? send(options, sendCount) : { id: 'm' + sendCount, timestamp: 'time' }; },
    async sendText(target, text) { texts.push({ target, text }); textCount++; return sendText ? sendText(target, text, textCount) : { id: 't' + textCount }; },
  };
  const store = storage(new Map([[`cindy-media://blobs/${pngHash}.png`, png]]));
  const bridge = new QQClientBridge(() => bot, (method, params) => notifications.push({ method, params }), undefined, () => store.call);
  bridge.connect({ appId: '12345', sandbox: false, epoch: 'epoch' }, 'fake-secret');
  bridge.status('connected');
  return { bot, bridge, notifications, uploads, sends, texts, store };
}
const prepare = (bridge, extra = {}) => bridge.prepareMedia({ appId: '12345', sandbox: false, epoch: 'epoch', groupId: 'group', requestId: 'request', allowImages: true, allowFiles: true, attachments: [pngHash], cindy_handoff_files: [], ...extra });
const finalParams = (extra = {}) => ({ appId: '12345', sandbox: false, epoch: 'epoch', groupId: 'group', messageId: 'ROBOT-in', senderId: 'member', msgIdx: 'REF0', requestId: 'request', replySeq: 1, text: 'final', media: [], ...extra });

test('prepare-media uploads with srvSendMsg=false, emits progress and reclaims handoff copies', async () => {
  const h = fixture();
  const handoffBytes = Buffer.from('PDF');
  h.store.files.set(handoffRef, handoffBytes);
  const { items } = await prepare(h.bridge, { cindy_handoff_files: [{ ref: handoffRef, name: '报告.pdf', mimeType: 'application/pdf', size: handoffBytes.length, sha256: sha256(handoffBytes) }] });
  assert.equal(items.length, 2);
  assert.deepEqual(items.map(item => item.kind), ['image', 'file']);
  assert.equal(items[0].fileInfo, 'FI-1');
  assert.equal(h.uploads[0].srvSendMsg, false);
  assert.equal(h.uploads[0].fileType, 1);
  assert.equal(h.uploads[1].fileType, 4);
  assert.equal(h.store.files.has(handoffRef), false);
  assert.ok(h.notifications.some(event => event.method === 'qq/progress' && event.params.stage === 'read'));
  assert.ok(h.notifications.some(event => event.method === 'qq/progress' && event.params.stage === 'upload'));
  assert.ok(h.notifications.filter(event => event.method === 'qq/progress' && event.params.stage === 'upload').length >= 2);
});

test('prepare-media still reclaims handoff copies after a connection or switch failure', async () => {
  const h = fixture();
  const bytes = Buffer.from('PDF');
  h.store.files.set(handoffRef, bytes);
  const handoff = { ref: handoffRef, name: 'a.pdf', mimeType: 'application/pdf', size: bytes.length, sha256: sha256(bytes) };
  await assert.rejects(prepare(h.bridge, { epoch: 'stale', cindy_handoff_files: [handoff] }), { code: 'QQ_NOT_CONNECTED' });
  assert.equal(h.store.files.has(handoffRef), false);
  h.store.files.set(handoffRef, bytes);
  await assert.rejects(prepare(h.bridge, { allowFiles: false, attachments: [], cindy_handoff_files: [handoff] }), { code: 'GROUP_FILE_SEND_DISABLED' });
  assert.equal(h.store.files.has(handoffRef), false);
  assert.equal(h.uploads.length, 0);
});

test('cleanup-handoff deletes only valid refs and sweep prunes stale inbound metadata', async () => {
  const h = fixture();
  const bytes = Buffer.from('x');
  h.store.files.set(handoffRef, bytes);
  assert.deepEqual(await h.bridge.cleanupHandoff({ refs: [handoffRef, 'handoff:bad'] }), { cleaned: 1 });
  assert.equal(h.store.files.has(handoffRef), false);

  const now = Date.now();
  h.bridge.inboundImages.set('old', { at: now - 11 * 60 * 1000 });
  h.bridge.inboundImages.set('fresh', { at: now });
  const orphan = 'handoff:123e4567-e89b-42d3-a456-426614174009';
  h.store.files.set(orphan, Buffer.from('y'));
  const store = storage(h.store.files, { list: [{ ref: orphan, createdAt: now - 2 * 60 * 60 * 1000, size: 1 }] });
  h.bridge.storage = () => store.call;
  assert.deepEqual(await h.bridge.sweepHandoff({}), { swept: 1 });
  assert.equal(h.bridge.inboundImages.has('old'), false);
  assert.equal(h.bridge.inboundImages.has('fresh'), true);
});

test('reply sends text then media with consecutive msg_seq and no rich-media reference', async () => {
  const h = fixture();
  const result = await h.bridge.reply(finalParams({ media: [image, file] }));
  assert.equal(result.sent, true);
  assert.deepEqual(h.sends.map(call => call.extra.msg_seq), [1, 2, 3]);
  assert.equal(h.sends[0].target.msgId, 'ROBOT-in');
  assert.equal(h.sends[0].msgType, 2);
  assert.deepEqual(h.sends[0].messageReference, { message_id: 'REF0' });
  for (const mediaCall of h.sends.slice(1)) {
    assert.equal(mediaCall.msgType, 7);
    assert.equal(mediaCall.messageReference, undefined);
    assert.equal(mediaCall.target.msgId, 'ROBOT-in');
    assert.equal(mediaCall.target.targetId, 'group');
  }
  assert.deepEqual(h.sends.slice(1).map(call => call.media.file_info), ['FI-image', 'FI-file']);
  assert.deepEqual(result.messageIds, ['m1', 'm2', 'm3']);
  assert.deepEqual(result.sentItems.map(item => item.kind), ['text', 'image', 'file']);
});

test('media-only reply sends msg_type 7 without text or reference', async () => {
  const h = fixture();
  const result = await h.bridge.reply(finalParams({ text: '', media: [image] }));
  assert.equal(result.sent, true);
  assert.equal(h.sends.length, 1);
  assert.equal(h.sends[0].msgType, 7);
  assert.equal(h.sends[0].messageReference, undefined);
  assert.equal(h.sends[0].extra.msg_seq, 1);
  assert.equal(result.messageId, 'm1');
});

test('a passive rejection after the text only retries the remaining media actively', async () => {
  const h = fixture({ send(options, count) {
    if (count === 2) throw Object.assign(new Error('platform body'), { name: 'ApiError', httpStatus: 400, path: '/v2/groups/group/messages', bizCode: 40034005 });
    return { id: 'id' + count };
  } });
  const params = finalParams({ media: [image, file] });
  const first = await h.bridge.reply(params);
  assert.equal(first.outcome, 'rejected');
  assert.deepEqual(first.sentItems.map(item => item.kind), ['text']);
  assert.equal(first.remainingFrom, 1);
  const second = await h.bridge.finalActive({ ...params, fromIndex: 1 });
  assert.equal(second.sent, true);
  assert.deepEqual(h.sends.slice(2).map(call => call.extra.msg_seq), [2, 3]);
  assert.ok(h.sends.slice(1).every(call => call.msgType === 7 && call.messageReference === undefined));
  assert.equal(h.sends.length, 4);
  assert.equal(h.sends[2].media.file_info, 'FI-image');
  assert.equal(h.sends[3].media.file_info, 'FI-file');
});

test('an uncertain item stops immediately and never invokes active fallback', async () => {
  const h = fixture({ send(options, count) { if (count === 2) throw new Error('network'); return { id: 'id' + count }; } });
  const params = finalParams({ media: [image] });
  const result = await h.bridge.reply(params);
  assert.equal(result.outcome, 'uncertain');
  assert.deepEqual(result.sentItems.map(item => item.kind), ['text']);
  await assert.rejects(h.bridge.finalActive({ ...params, fromIndex: 1 }), { code: 'FINAL_STATE_REQUIRED' });
  const retry = await h.bridge.reply(params);
  assert.equal(retry.outcome, 'uncertain');
  assert.equal(h.sends.length, 2);
});

test('conflicting media content for the same reply record is rejected before sending', async () => {
  const h = fixture();
  const params = finalParams({ media: [image] });
  await h.bridge.reply(params);
  await assert.rejects(h.bridge.reply({ ...params, media: [{ ...image, sha256: hash('c') }] }), { code: 'FINAL_CONFLICT' });
  assert.equal(h.sends.length, 2);
});

test('group send uses sendText first, then msg_type 7 media with unique msg_seq', async () => {
  const h = fixture();
  const result = await h.bridge.sendGroup({ appId: '12345', epoch: 'epoch', groupId: 'group', requestId: 'group-1', text: '公告', media: [image, file] });
  assert.equal(h.texts.length, 1);
  assert.equal(h.sends.length, 2);
  assert.deepEqual(h.sends.map(call => call.extra.msg_seq), [2, 3]);
  assert.ok(h.sends.every(call => call.msgType === 7 && call.target.msgId === undefined));
  assert.deepEqual(result.messageIds, ['t1', 'm1', 'm2']);
  assert.deepEqual(result.sentItems.map(item => item.kind), ['text', 'image', 'file']);
  assert.deepEqual(await h.bridge.sendGroup({ appId: '12345', epoch: 'epoch', groupId: 'group', requestId: 'group-1', text: '公告', media: [image, file] }), result);
  assert.equal(h.sends.length, 2);
});

test('group media-only send skips sendText and starts at msg_seq 1', async () => {
  const h = fixture();
  const result = await h.bridge.sendGroup({ appId: '12345', epoch: 'epoch', groupId: 'group', requestId: 'group-2', media: [image] });
  assert.equal(h.texts.length, 0);
  assert.equal(h.sends.length, 1);
  assert.equal(h.sends[0].extra.msg_seq, 1);
  assert.equal(h.sends[0].msgType, 7);
  assert.equal(result.messageId, 'm1');
});

test('group send marks only a first-item 4xx as failed; later failures are uncertain', async () => {
  const first = fixture({ sendText() { throw Object.assign(new Error('body'), { httpStatus: 400, bizCode: 40034105 }); } });
  await assert.rejects(first.bridge.sendGroup({ appId: '12345', epoch: 'epoch', groupId: 'group', requestId: 'g1', text: 'text', media: [image] }), { code: 'QQ_API_40034105' });
  assert.equal(first.sends.length, 0);

  const later = fixture({ send() { throw Object.assign(new Error('body'), { httpStatus: 400, bizCode: 40034105 }); } });
  await assert.rejects(later.bridge.sendGroup({ appId: '12345', epoch: 'epoch', groupId: 'group', requestId: 'g2', text: 'text', media: [image] }), { code: 'QQ_SEND_UNCERTAIN' });
  assert.equal(later.texts.length, 1);
  assert.equal(later.sends.length, 1);
});

test('group send rejects a reused request key with different media', async () => {
  const h = fixture();
  const args = { appId: '12345', epoch: 'epoch', groupId: 'group', requestId: 'g3', text: 'x', media: [image] };
  await h.bridge.sendGroup(args);
  await assert.rejects(h.bridge.sendGroup({ ...args, media: [{ ...image, sha256: hash('d') }] }), { code: 'GROUP_MESSAGE_CONFLICT' });
  assert.equal(h.sends.length, 1);
});

test('fleet-wide sweep shares in-flight refs across bots and prunes every inbound cache', async () => {
  const now = Date.now();
  const inflight = 'handoff:123e4567-e89b-42d3-a456-426614174020';
  const orphan = 'handoff:123e4567-e89b-42d3-a456-426614174021';
  const files = new Map([[inflight, Buffer.from('a')], [orphan, Buffer.from('b')]]);
  const store = storage(files, { list: [
    { ref: inflight, createdAt: now - 2 * 60 * 60 * 1000, size: 1 },
    { ref: orphan, createdAt: now - 2 * 60 * 60 * 1000, size: 1 },
  ] });
  const fleet = new QQBotFleet(() => ({ on() {}, start() {}, stop() {}, async uploadMedia() { return { file_info: 'FI' }; }, async send() { return { id: 'm' }; }, async sendText() { return { id: 't' }; } }), () => {}, undefined, () => store.call);
  const bot2 = fleet.bridges.get('bot2');
  assert.equal(bot2.inFlightHandoffRefs, fleet.inFlightHandoffRefs);
  bot2.inboundImages.set('old', { at: now - 11 * 60 * 1000 });
  bot2.inboundImages.set('fresh', { at: now });
  // Two concurrent preparations of the same ref must survive one completion.
  fleet.inFlightHandoffRefs.add(inflight);
  fleet.inFlightHandoffRefs.add(inflight);
  fleet.inFlightHandoffRefs.delete(inflight);
  assert.equal(fleet.inFlightHandoffRefs.has(inflight), true);
  const result = await fleet.request('qq/sweep-handoff', {});
  assert.deepEqual(result, { swept: 1 });
  assert.equal(files.has(inflight), true);
  assert.equal(files.has(orphan), false);
  assert.equal(bot2.inboundImages.has('old'), false);
  assert.equal(bot2.inboundImages.has('fresh'), true);
});
