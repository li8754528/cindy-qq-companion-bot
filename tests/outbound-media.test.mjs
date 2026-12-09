import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { outboundCatalog } from '../src/attachments.mjs';
import {
  deleteHandoffCopies, prepareOutboundMedia, storageValue, sweepHandoffCopies,
} from '../src/outbound-media.mjs';

const sha256 = value => createHash('sha256').update(value).digest('hex');
const ref = 'handoff:123e4567-e89b-42d3-a456-426614174000';
const envelope = value => ({ content: [{ type: 'text', text: JSON.stringify(value) }] });

/** In-memory storage faithful to the host's 64 KiB chunk protocol. */
function storage(files = new Map(), { chunk = 5, list = [], fail } = {}) {
  const calls = [];
  const call = async payload => {
    calls.push(payload);
    if (fail) return envelope(fail(payload));
    if (payload.op !== 'call' || !['media', 'handoff'].includes(payload.provider)) return envelope({ ok: false, errorCode: 'UNSUPPORTED_PROVIDER' });
    const request = payload.request || {};
    if (request.op === 'list') return envelope({ ok: true, files: typeof list === 'function' ? list() : list });
    if (request.op === 'delete') {
      const existed = files.delete(request.ref);
      return envelope({ ok: true, deleted: existed });
    }
    if (request.op === 'read') {
      const buffer = files.get(request.ref);
      if (!buffer) return envelope({ ok: false, errorCode: payload.provider === 'media' ? 'MEDIA_UNAVAILABLE' : 'HANDOFF_UNAVAILABLE' });
      const offset = request.offset || 0;
      const slice = buffer.subarray(offset, offset + chunk);
      return envelope({ ok: true, size: buffer.length, mimeType: 'application/octet-stream', sha256: sha256(buffer), base64: slice.toString('base64'), nextOffset: offset + slice.length < buffer.length ? offset + slice.length : null });
    }
    return envelope({ ok: false, errorCode: 'INVALID_REQUEST' });
  };
  return { call, calls };
}
function bot() {
  return { calls: [], async uploadMedia(options) { this.calls.push(options); return { file_info: 'FI-' + this.calls.length, file_uuid: 'uuid', ttl: 600 }; } };
}
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const mp4 = Buffer.from('00000018667479706d70343200000000', 'hex');
function mediaFile(ext, bytes) { const hash = sha256(bytes); return { hash, ref: `cindy-media://blobs/${hash}${ext}`, bytes }; }
function handoffFile(bytes, name = '报告.pdf', patch = {}) {
  return { ref, name, mimeType: 'application/pdf', size: bytes.length, sha256: sha256(bytes), createdAt: 1, expiresAt: 2, ...patch };
}

test('media hash probing prefers image extensions and falls through only on MEDIA_UNAVAILABLE', async () => {
  const media = mediaFile('.webp', png);
  const store = storage(new Map([[media.ref, media.bytes]]));
  const target = bot();
  const catalog = outboundCatalog({ attachments: [media.hash] });
  const { items } = await prepareOutboundMedia({ bot: target, groupId: 'group', catalog, allowImages: true, allowFiles: true, call: store.call });
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, 'image');
  assert.equal(items[0].fileName, `media-${media.hash.slice(0, 8)}.webp`);
  assert.equal(items[0].bytes, png.length);
  assert.equal(items[0].sha256, media.hash);
  assert.deepEqual(target.calls.map(call => call.fileType), [1]);
  assert.equal(target.calls[0].srvSendMsg, false);
  assert.equal(target.calls[0].target.targetId, 'group');
  // .png and .jpg were probed first and were unavailable.
  const reads = store.calls.filter(call => call.request?.op === 'read').map(call => call.request.ref);
  assert.deepEqual(reads.slice(0, 3), [
    `cindy-media://blobs/${media.hash}.png`, `cindy-media://blobs/${media.hash}.jpg`, media.ref,
  ]);
});

test('non-image media falls back to FILE with the default media name', async () => {
  const media = mediaFile('.mp4', mp4);
  const store = storage(new Map([[media.ref, media.bytes]]));
  const target = bot();
  const catalog = outboundCatalog({ attachments: [media.hash] });
  const { items } = await prepareOutboundMedia({ bot: target, groupId: 'g', catalog, allowImages: false, allowFiles: true, call: store.call });
  assert.equal(items[0].kind, 'file');
  assert.equal(items[0].fileName, `media-${media.hash.slice(0, 8)}.mp4`);
  assert.deepEqual(target.calls.map(call => call.fileType), [4]);
});

test('missing media, provider denial and hash mismatch fail with controlled codes', async () => {
  const missing = mediaFile('.png', png);
  const store = storage(new Map());
  await assert.rejects(prepareOutboundMedia({ bot: bot(), groupId: 'g', catalog: outboundCatalog({ attachments: [missing.hash] }), allowImages: true, allowFiles: true, call: store.call }), { code: 'MEDIA_UNAVAILABLE' });
  assert.equal(store.calls.filter(call => call.request?.op === 'read').length, 12);

  const denied = { call: async () => envelope({ ok: false, errorCode: 'PERMISSION_DENIED' }), calls: [] };
  await assert.rejects(prepareOutboundMedia({ bot: bot(), groupId: 'g', catalog: outboundCatalog({ attachments: [missing.hash] }), allowImages: true, allowFiles: true, call: denied.call }), { code: 'PERMISSION_DENIED' });

  const unsupported = { call: async () => envelope({ ok: false, errorCode: 'UNSUPPORTED_PROVIDER' }), calls: [] };
  await assert.rejects(prepareOutboundMedia({ bot: bot(), groupId: 'g', catalog: outboundCatalog({ attachments: [missing.hash] }), allowImages: true, allowFiles: true, call: unsupported.call }), { code: 'STORAGE_UNSUPPORTED' });

  // Content-addressed ref whose bytes do not match: nothing is uploaded.
  const wrong = mediaFile('.png', png);
  const swap = storage(new Map([[wrong.ref, mp4]]));
  const target = bot();
  await assert.rejects(prepareOutboundMedia({ bot: target, groupId: 'g', catalog: outboundCatalog({ attachments: [wrong.hash] }), allowImages: true, allowFiles: true, call: swap.call }), { code: 'INVALID_MEDIA' });
  assert.equal(target.calls.length, 0);
});

test('size limits stop before reading payloads or uploading', async () => {
  for (const [ext, size] of [['.png', 20 * 1024 * 1024 + 1], ['.mp4', 64 * 1024 * 1024 + 1]]) {
    const hash = 'a'.repeat(64);
    const store = { calls: [], call: async payload => envelope({ ok: true, size, mimeType: 'x', base64: '', nextOffset: null }) };
    const target = bot();
    await assert.rejects(prepareOutboundMedia({ bot: target, groupId: 'g', catalog: outboundCatalog({ attachments: [hash] }), allowImages: true, allowFiles: true, call: store.call }), error => error.code === 'MEDIA_TOO_LARGE');
    assert.equal(target.calls.length, 0);
  }
});

test('handoff files verify SHA-256, sanitize the name and upload as FILE', async () => {
  const bytes = Buffer.from('PDF-CONTENT-0123456789');
  const file = handoffFile(bytes, 'C:\\private\\报告.pdf');
  const store = storage(new Map([[file.ref, bytes]]));
  const target = bot();
  const catalog = outboundCatalog({ cindy_handoff_files: [{ ...file, ref }] });
  const { items } = await prepareOutboundMedia({ bot: target, groupId: 'g', catalog, allowImages: false, allowFiles: true, call: store.call });
  assert.equal(items[0].kind, 'file');
  assert.equal(items[0].fileName, 'C:private报告.pdf');
  assert.equal(items[0].sha256, sha256(bytes));
  assert.deepEqual(target.calls.map(call => call.fileType), [4]);
  assert.equal(target.calls[0].buffer.toString(), bytes.toString());

  const tampered = storage(new Map([[ref, Buffer.from('different')]]));
  await assert.rejects(prepareOutboundMedia({ bot: bot(), groupId: 'g', catalog, allowImages: false, allowFiles: true, call: tampered.call }), { code: 'INVALID_MEDIA' });
});

test('a storage bridge that throws or returns junk is STORAGE_UNSUPPORTED', async () => {
  const catalog = outboundCatalog({ attachments: ['a'.repeat(64)] });
  for (const call of [null, async () => { throw new Error('host down'); }, async () => ({ content: [{ type: 'text', text: 'not-json' }] }), async () => ({ isError: true, content: [] })]) {
    await assert.rejects(prepareOutboundMedia({ bot: bot(), groupId: 'g', catalog, allowImages: true, allowFiles: true, call }), { code: 'STORAGE_UNSUPPORTED' });
  }
  assert.equal((await storageValue(null, { op: 'call' }).catch(error => error.code)), 'STORAGE_UNSUPPORTED');
});

test('per-group switches are enforced after probing and before any QQ upload', async () => {
  const image = mediaFile('.png', png);
  const imageStore = storage(new Map([[image.ref, image.bytes]]));
  const imageBot = bot();
  await assert.rejects(prepareOutboundMedia({ bot: imageBot, groupId: 'g', catalog: outboundCatalog({ attachments: [image.hash] }), allowImages: false, allowFiles: true, call: imageStore.call }), { code: 'GROUP_IMAGE_SEND_DISABLED' });
  assert.equal(imageBot.calls.length, 0);
  assert.ok(imageStore.calls.some(call => call.request?.op === 'read'));

  const movie = mediaFile('.mp4', mp4);
  const movieStore = storage(new Map([[movie.ref, movie.bytes]]));
  const movieBot = bot();
  await assert.rejects(prepareOutboundMedia({ bot: movieBot, groupId: 'g', catalog: outboundCatalog({ attachments: [movie.hash] }), allowImages: true, allowFiles: false, call: movieStore.call }), { code: 'GROUP_FILE_SEND_DISABLED' });
  assert.equal(movieBot.calls.length, 0);

  const bytes = Buffer.from('file-bytes');
  const file = handoffFile(bytes);
  const fileStore = storage(new Map([[ref, bytes]]));
  const fileBot = bot();
  await assert.rejects(prepareOutboundMedia({ bot: fileBot, groupId: 'g', catalog: outboundCatalog({ cindy_handoff_files: [{ ...file }] }), allowImages: true, allowFiles: false, call: fileStore.call }), { code: 'GROUP_FILE_SEND_DISABLED' });
  assert.equal(fileBot.calls.length, 0);
});

test('upload failures map to controlled codes without leaking SDK payloads', async () => {
  const media = mediaFile('.png', png);
  const catalog = outboundCatalog({ attachments: [media.hash] });
  const cases = [
    [Object.assign(new Error('fake-secret body'), { name: 'UploadDailyLimitExceededError' }), 'QQ_UPLOAD_DAILY_LIMIT'],
    [Object.assign(new Error('fake-secret body'), { name: 'ApiError', httpStatus: 400, bizCode: 40034105 }), 'QQ_API_40034105'],
    [Object.assign(new Error('fake-secret body'), { httpStatus: 413 }), 'QQ_HTTP_413'],
    [Object.assign(new Error('fake-secret body'), { httpStatus: 503 }), 'QQ_UPLOAD_FAILED'],
    [new Error('fake-secret body'), 'QQ_UPLOAD_FAILED'],
  ];
  for (const [error, code] of cases) {
    const target = { calls: [], async uploadMedia() { throw error; } };
    const store = storage(new Map([[media.ref, media.bytes]]));
    await assert.rejects(prepareOutboundMedia({ bot: target, groupId: 'g', catalog, allowImages: true, allowFiles: true, call: store.call }), e => e.code === code && !e.message.includes('fake-secret'));
  }
  const empty = { calls: [], async uploadMedia() { return {}; } };
  await assert.rejects(prepareOutboundMedia({ bot: empty, groupId: 'g', catalog, allowImages: true, allowFiles: true, call: storage(new Map([[media.ref, media.bytes]])).call }), { code: 'QQ_UPLOAD_FAILED' });
});

test('handoff copies are deleted best-effort and bounded to valid refs', async () => {
  const files = new Map([[ref, Buffer.from('x')]]);
  const store = storage(files);
  assert.equal(await deleteHandoffCopies(store.call, [ref, 'handoff:not-a-uuid', ref]), 1);
  // INVALID_REQUEST for the forged ref is mapped to INVALID_MEDIA and swallowed.
  assert.equal(files.has(ref), false);
  assert.equal(await deleteHandoffCopies(null, [ref]), 0);
  assert.equal(await deleteHandoffCopies(store.call, []), 0);
});

test('sweep removes only stale orphan handoff copies, never in-flight ones', async () => {
  const old = 'handoff:123e4567-e89b-42d3-a456-426614174010';
  const fresh = 'handoff:123e4567-e89b-42d3-a456-426614174011';
  const inflight = 'handoff:123e4567-e89b-42d3-a456-426614174012';
  const files = new Map([[old, Buffer.from('a')], [fresh, Buffer.from('b')], [inflight, Buffer.from('c')]]);
  const now = 10 * 60 * 60 * 1000;
  const store = storage(files, { list: [
    { ref: old, createdAt: now - 2 * 60 * 60 * 1000, size: 1 },
    { ref: fresh, createdAt: now - 60 * 1000, size: 1 },
    { ref: inflight, createdAt: now - 2 * 60 * 60 * 1000, size: 1 },
    { ref: 'broken', createdAt: 0, size: 1 },
  ] });
  const result = await sweepHandoffCopies(store.call, { inflight: new Set([inflight]), now, maxAgeMs: 60 * 60 * 1000 });
  assert.deepEqual(result, { swept: 1 });
  assert.equal(files.has(old), false);
  assert.equal(files.has(fresh), true);
  assert.equal(files.has(inflight), true);
  assert.deepEqual(await sweepHandoffCopies(null, {}), { swept: 0, unsupported: true });
  assert.deepEqual(await sweepHandoffCopies(async () => envelope({ ok: false, errorCode: 'UNSUPPORTED_PROVIDER' }), {}), { swept: 0 });
});

test('zero-size, empty-chunk and non-advancing responses are rejected', async () => {
  const hash = 'a'.repeat(64);
  const catalog = outboundCatalog({ attachments: [hash] });
  for (const response of [
    { ok: true, size: 0, base64: '', nextOffset: null },
    { ok: true, size: 10, base64: '', nextOffset: 10 },
    { ok: true, size: 10, base64: Buffer.from('12345').toString('base64'), nextOffset: 2 },
  ]) {
    const store = { calls: [], call: async () => envelope(response) };
    await assert.rejects(prepareOutboundMedia({ bot: bot(), groupId: 'g', catalog, allowImages: true, allowFiles: true, call: store.call }), { code: 'INVALID_MEDIA' });
  }
});

test('64 KiB and 128 KiB chunk-aligned media read with exact offsets', async () => {
  for (const size of [65536, 131072]) {
    const bytes = Buffer.alloc(size, 7);
    const hash = sha256(bytes);
    const ref = `cindy-media://blobs/${hash}.png`;
    const store = storage(new Map([[ref, bytes]]), { chunk: 65536 });
    const { items } = await prepareOutboundMedia({ bot: bot(), groupId: 'g', catalog: outboundCatalog({ attachments: [hash] }), allowImages: true, allowFiles: true, call: store.call });
    assert.equal(items[0].bytes, size);
    const reads = store.calls.filter(call => call.request?.op === 'read');
    assert.equal(reads.length, size / 65536);
    assert.equal(reads.at(-1).request.offset, size - 65536);
  }
});
