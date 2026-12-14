import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { QQBot } from '@tencent-connect/qqbot-nodejs';
import { QQClientBridge } from '../src/qq-client.mjs';

const sha256 = buffer => createHash('sha256').update(buffer).digest('hex');
const envelope = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

function storageFor(files) {
  return async payload => {
    if (payload.op !== 'call') return envelope({ ok: false, errorCode: 'UNSUPPORTED_PROVIDER' });
    const request = payload.request || {};
    if (request.op === 'delete') return envelope({ ok: true, deleted: files.delete(request.ref) });
    if (request.op === 'read') {
      const buffer = files.get(request.ref);
      if (!buffer) return envelope({ ok: false, errorCode: payload.provider === 'media' ? 'MEDIA_UNAVAILABLE' : 'HANDOFF_UNAVAILABLE' });
      const offset = request.offset || 0;
      const slice = buffer.subarray(offset, offset + 65536);
      return envelope({ ok: true, size: buffer.length, mimeType: 'application/octet-stream', sha256: sha256(buffer), base64: slice.toString('base64'), nextOffset: offset + slice.length < buffer.length ? offset + slice.length : null });
    }
    return envelope({ ok: false, errorCode: 'INVALID_REQUEST' });
  };
}
async function sdkServer() {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    const body = text ? JSON.parse(text) : {};
    requests.push({ method: req.method, path: req.url, body });
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/app/getAppAccessToken') { res.end(JSON.stringify({ access_token: 'local-token', expires_in: 7200 })); return; }
    if (/\/upload_prepare$/.test(req.url)) { res.end(JSON.stringify({ upload_id: 'upload-1', block_size: 8 * 1024 * 1024, parts: [], concurrency: 1 })); return; }
    if (/\/files$/.test(req.url)) {
      res.end(JSON.stringify(body.upload_id ? { file_uuid: 'u2', file_info: 'FI-chunked', ttl: 600 } : { file_uuid: 'u1', file_info: 'FI-direct', ttl: 600 }));
      return;
    }
    if (/\/messages$/.test(req.url)) { res.end(JSON.stringify({ id: 'msg-' + requests.length, timestamp: 'time', ext_info: { ref_idx: 'REF-' + requests.length } })); return; }
    res.statusCode = 404; res.end('{}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { server, requests, base: 'http://127.0.0.1:' + server.address().port };
}
function bridgeFor(api, files) {
  const bot = { on() {}, start() {}, stop() {}, uploadMedia: options => api.uploadMedia(options), send: options => api.send(options), sendText: (target, text) => api.sendText(target, text) };
  const bridge = new QQClientBridge(() => bot, () => {}, undefined, () => storageFor(files));
  bridge.connect({ appId: '12345', sandbox: false, epoch: 'epoch' }, 'local-test-secret');
  bridge.status('connected');
  return bridge;
}
const mediaBody = (body) => { const { msg_id, ...rest } = body; return { msgId: msg_id, ...rest }; };

test('pinned SDK uploads <5 MiB directly and sends msg_type 7 without a reference', async () => {
  const { server, requests, base } = await sdkServer();
  try {
    const api = new QQBot({ appId: '12345', appSecret: 'local-test-secret', markdownSupport: false, baseUrl: base, tokenBaseUrl: base });
    const hash = sha256(png);
    const files = new Map([[`cindy-media://blobs/${hash}.png`, png]]);
    const bridge = bridgeFor(api, files);
    const { items } = await bridge.prepareMedia({ appId: '12345', sandbox: false, epoch: 'epoch', groupId: 'g1', requestId: 'r1', allowImages: true, allowFiles: true, attachments: [hash] });
    assert.equal(items.length, 1);
    assert.equal(items[0].kind, 'image');
    assert.equal(items[0].fileInfo, 'FI-direct');

    const upload = requests.find(request => request.path === '/v2/groups/g1/files');
    assert.deepEqual({ file_type: upload.body.file_type, srv_send_msg: upload.body.srv_send_msg }, { file_type: 1, srv_send_msg: false });
    assert.equal(upload.body.file_data, png.toString('base64'));

    const sent = await bridge.sendFinal({ appId: '12345', sandbox: false, epoch: 'epoch', groupId: 'g1', messageId: 'ROBOT-in', requestId: 'r1', replySeq: 1, text: '', media: [items[0]] }, 'reply');
    assert.equal(sent.sent, true);
    assert.equal(sent.messageId, 'msg-3');
    const messages = requests.filter(request => request.path === '/v2/groups/g1/messages');
    assert.equal(messages.length, 1);
    assert.deepEqual(mediaBody(messages[0].body), { msgId: 'ROBOT-in', msg_type: 7, media: { file_info: 'FI-direct' }, msg_seq: 1 });
    assert.equal(messages[0].body.message_reference, undefined);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('pinned SDK text plus media keeps markdown/reference on the text and unique msg_seq on media', async () => {
  const { server, requests, base } = await sdkServer();
  try {
    const api = new QQBot({ appId: '12345', appSecret: 'local-test-secret', markdownSupport: false, baseUrl: base, tokenBaseUrl: base });
    const bridge = bridgeFor(api, new Map());
    const media = { kind: 'file', fileInfo: 'FI-file', fileName: 'report.pdf', sha256: 'b'.repeat(64) };
    const sent = await bridge.sendFinal({ appId: '12345', sandbox: false, epoch: 'epoch', groupId: 'g1', messageId: 'ROBOT-in', senderId: 'member', msgIdx: 'REF0', requestId: 'r2', replySeq: 1, text: 'hi', media: [media] }, 'reply');
    assert.equal(sent.sent, true);
    const messages = requests.filter(request => request.path === '/v2/groups/g1/messages');
    assert.equal(messages.length, 2);
    assert.deepEqual(mediaBody(messages[0].body), { msgId: 'ROBOT-in', msg_type: 2, markdown: { content: '<qqbot-at-user id="member" /> hi' }, message_reference: { message_id: 'REF0' }, msg_seq: 1 });
    assert.deepEqual(mediaBody(messages[1].body), { msgId: 'ROBOT-in', msg_type: 7, media: { file_info: 'FI-file' }, msg_seq: 2 });
    assert.equal(messages[1].body.message_reference, undefined);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('pinned SDK dispatches >=5 MiB media through upload_prepare + complete upload', async () => {
  const { server, requests, base } = await sdkServer();
  try {
    const api = new QQBot({ appId: '12345', appSecret: 'local-test-secret', markdownSupport: false, baseUrl: base, tokenBaseUrl: base });
    const big = Buffer.alloc(5 * 1024 * 1024 + 1, 7);
    const hash = sha256(big);
    const files = new Map([[`cindy-media://blobs/${hash}.mp4`, big]]);
    const bridge = bridgeFor(api, files);
    const { items } = await bridge.prepareMedia({ appId: '12345', sandbox: false, epoch: 'epoch', groupId: 'g2', requestId: 'r3', allowImages: false, allowFiles: true, attachments: [hash] });
    assert.equal(items[0].kind, 'file');
    assert.equal(items[0].fileInfo, 'FI-chunked');
    const prepare = requests.find(request => request.path === '/v2/groups/g2/upload_prepare');
    assert.equal(prepare.body.file_type, 4);
    assert.equal(prepare.body.file_size, big.length);
    const complete = requests.find(request => request.path === '/v2/groups/g2/files');
    assert.deepEqual(complete.body, { upload_id: 'upload-1' });
    assert.ok(!requests.some(request => request.path === '/v2/groups/g2/files' && request.body.file_data));
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('pinned SDK sends a quoted passive receipt then answers the same original with a fresh sequence',async()=>{
  const {server,requests,base}=await sdkServer();
  try {
    const bridge=bridgeFor(new QQBot({appId:'12345',appSecret:'local-test-secret',markdownSupport:false,baseUrl:base,tokenBaseUrl:base}),new Map());
    const params={appId:'12345',sandbox:false,epoch:'epoch',groupId:'g1',messageId:'ROBOT-in',senderId:'member',msgIdx:'REF0'};
    await bridge.acknowledge(params);
    await bridge.reply({...params,requestId:'q',replySeq:2,text:'answer'});
    const bodies=requests.filter(r=>r.path==='/v2/groups/g1/messages').map(r=>r.body);
    assert.deepEqual(bodies.map(b=>[b.msg_id,b.msg_seq,b.message_reference?.message_id]),[['ROBOT-in',1,'REF0'],['ROBOT-in',2,'REF0']]);
    assert.equal(bodies[0].content,'收到啦，正在处理 👀');
    assert.equal(bodies[0].markdown,undefined);
    assert.equal(bodies[1].markdown.content,'<qqbot-at-user id="member" /> answer');
  } finally {await new Promise(resolve=>server.close(resolve));}
});

test('pinned SDK sends C2C text and media to the user path without any group target', async () => {
  const { server, requests, base } = await sdkServer();
  try {
    const api = new QQBot({ appId: '12345', appSecret: 'local-test-secret', markdownSupport: false, baseUrl: base, tokenBaseUrl: base });
    const hash = sha256(png);
    const files = new Map([['cindy-media://blobs/' + hash + '.png', png]]);
    const bridge = bridgeFor(api, files);
    const { items } = await bridge.prepareMedia({ appId: '12345', sandbox: false, epoch: 'epoch', scope: 'c2c', targetId: 'user-1', senderId: 'user-1', requestId: 'r-c2c', allowImages: true, allowFiles: true, attachments: [hash] });
    assert.equal(items[0].kind, 'image');
    const upload = requests.find(request => request.path === '/v2/users/user-1/files');
    assert.ok(upload);
    assert.deepEqual({ file_type: upload.body.file_type, srv_send_msg: upload.body.srv_send_msg }, { file_type: 1, srv_send_msg: false });
    const media = { kind: 'image', fileInfo: 'FI-c2c', fileName: 'x.png', sha256: 'a'.repeat(64) };
    const sent = await bridge.sendFinal({ appId: '12345', sandbox: false, epoch: 'epoch', chatType: 'c2c', scope: 'c2c', senderId: 'user-1', messageId: 'ROBOT-in', msgIdx: 'REF0', requestId: 'r-c2c', replySeq: 1, text: 'hi', media: [media] }, 'reply');
    assert.equal(sent.sent, true);
    const messages = requests.filter(request => request.path === '/v2/users/user-1/messages');
    assert.equal(messages.length, 2);
    assert.deepEqual(mediaBody(messages[0].body), { msgId: 'ROBOT-in', msg_type: 0, content: 'hi', message_reference: { message_id: 'REF0' }, msg_seq: 1 });
    assert.equal(messages[0].body.markdown, undefined);
    assert.deepEqual(mediaBody(messages[1].body), { msgId: 'ROBOT-in', msg_type: 7, media: { file_info: 'FI-c2c' }, msg_seq: 2 });
    assert.ok(!requests.some(request => request.path.startsWith('/v2/groups/')));
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('C2C platform rejection is trusted and allows exactly one proactive fallback', async () => {
  const calls = [];
  const bot = { on() {}, start() {}, stop() {}, uploadMedia: async () => ({ file_info: 'FI' }), send: async options => { calls.push(options); if (calls.length === 1) throw Object.assign(new Error('private detail'), { name: 'ApiError', httpStatus: 400, path: '/v2/users/user-1/messages', bizCode: 40034005 }); return { id: 'active-id' }; } };
  const bridge = new QQClientBridge(() => bot, () => {});
  bridge.connect({ appId: '12345', sandbox: false, epoch: 'epoch' }, 'local-test-secret');
  bridge.status('connected');
  const params = { appId: '12345', sandbox: false, epoch: 'epoch', chatType: 'c2c', scope: 'c2c', senderId: 'user-1', messageId: 'ROBOT-in', msgIdx: 'REF0', requestId: 'r-c2c-reject', replySeq: 1, text: 'same', media: [] };
  const rejected = await bridge.reply(params);
  assert.equal(rejected.outcome, 'rejected');
  const active = await bridge.finalActive(params);
  assert.equal(active.sent, true);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].target, { scope: 'c2c', targetId: 'user-1', msgId: 'ROBOT-in' });
  assert.deepEqual(calls[1].target, { scope: 'c2c', targetId: 'user-1' });
  assert.equal(calls[0].content, 'same');
  assert.equal(calls[1].content, 'same');
});
