import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HANDOFF_REF_RE, MAX_FILE_BYTES, mediaErrorCode, mediaErrorMessage,
  outboundCatalog, outboundPolicy, preparedItems, sanitizeFileName,
} from '../src/attachments.mjs';

const hash = letter => letter.repeat(64);
const ref = 'handoff:123e4567-e89b-42d3-a456-426614174000';
const file = (patch = {}) => ({ ref, name: '报告.pdf', mimeType: 'application/pdf', size: 1234, sha256: hash('b'), createdAt: 1, expiresAt: 2, ...patch });

test('catalog accepts up to four mixed attachments and keeps a stable content identity', () => {
  const catalog = outboundCatalog({ attachments: [hash('a'), hash('c')], cindy_handoff_files: [file()] });
  assert.equal(catalog.count, 3);
  assert.deepEqual(catalog.media, [hash('a'), hash('c')]);
  assert.equal(catalog.handoffs[0].name, '报告.pdf');
  assert.deepEqual(catalog.identity, [['media', hash('a')], ['media', hash('c')], ['file', hash('b'), '报告.pdf']]);
  assert.deepEqual(outboundCatalog({}), { media: [], handoffs: [], count: 0, identity: [] });
});

test('catalog rejects forged, oversized and malformed attachment lists', () => {
  for (const input of [
    { attachments: 'x' }, { cindy_handoff_files: {} },
    { attachments: ['not-a-hash'] }, { attachments: [hash('a').toUpperCase()] },
    { attachments: [hash('1'), hash('2'), hash('3'), hash('4'), hash('5')] },
    { attachments: [hash('1'), hash('2')], cindy_handoff_files: [file(), file({ ref: 'handoff:other' }), file({ ref: 'handoff:123e4567-e89b-42d3-a456-426614174001' })] },
  ]) assert.throws(() => outboundCatalog(input), error => error.code === 'INVALID_MEDIA');
  for (const bad of [{ ref: 'handoff:not-a-uuid' }, { ref: 'handoff:123e4567-e89b-42d3-a456-426614174000', sha256: 'nope', size: 1 }, { ref, sha256: hash('b'), size: 0 }, { ref, sha256: hash('b'), size: 1.5 }]) {
    assert.throws(() => outboundCatalog({ cindy_handoff_files: [bad] }), error => error.code === 'INVALID_MEDIA');
  }
  assert.throws(() => outboundCatalog({ cindy_handoff_files: [file({ size: MAX_FILE_BYTES + 1 })] }), error => error.code === 'MEDIA_TOO_LARGE');
  assert.equal(HANDOFF_REF_RE.test(ref), true);
});

test('handoff names are display-only and never host paths', () => {
  assert.equal(sanitizeFileName('C:\\Users\\secret\\report.pdf'), 'C:Userssecretreport.pdf');
  assert.equal(sanitizeFileName('/etc/passwd'), 'etcpasswd');
  assert.equal(sanitizeFileName('\u0000\u0007'), 'file');
  assert.equal(sanitizeFileName(''), 'file');
  assert.equal(sanitizeFileName('  报告.pdf  '), '报告.pdf');
  assert.equal(sanitizeFileName('a'.repeat(400)).length, 120);
  assert.equal(sanitizeFileName(42), 'file');
});

test('prepared descriptors are bounded and carry no bytes', () => {
  const item = { kind: 'image', fileInfo: 'FI', fileName: 'media-abc.png', sha256: hash('a'), bytes: 12 };
  assert.deepEqual(preparedItems([item], 1), [item]);
  for (const bad of [
    undefined, [item, item],
    [{ ...item, kind: 'text' }], [{ ...item, fileInfo: '' }], [{ ...item, sha256: 'x' }],
    [{ ...item, bytes: 0 }], [{ ...item, bytes: MAX_FILE_BYTES + 1 }], [{ ...item, fileName: '' }],
  ]) assert.throws(() => preparedItems(bad, 1), error => error.code === 'QQ_UPLOAD_FAILED');
});

test('group switches are closed unless explicitly true', () => {
  assert.deepEqual(outboundPolicy(undefined), { allowImages: false, allowFiles: false });
  assert.deepEqual(outboundPolicy({ allowSendImages: true }), { allowImages: true, allowFiles: false });
  assert.deepEqual(outboundPolicy({ allowSendImages: 'true', allowSendFiles: 1 }), { allowImages: false, allowFiles: false });
});

test('error code narrowing is a whitelist and messages never echo host details', () => {
  for (const code of ['GROUP_IMAGE_SEND_DISABLED', 'GROUP_FILE_SEND_DISABLED', 'STORAGE_UNSUPPORTED', 'MEDIA_UNAVAILABLE', 'HANDOFF_UNAVAILABLE', 'MEDIA_TOO_LARGE', 'INVALID_MEDIA', 'QQ_UPLOAD_FAILED', 'QQ_UPLOAD_DAILY_LIMIT', 'QQ_API_40034105', 'QQ_HTTP_413', 'PERMISSION_DENIED', 'QQ_NOT_CONNECTED']) assert.equal(mediaErrorCode(code), code);
  for (const value of ['C:\\secret\\file.pdf', 'Error: fake-secret', 'handoff:123', undefined, 42]) assert.equal(mediaErrorCode(value), 'QQ_UPLOAD_FAILED');
  for (const code of ['GROUP_IMAGE_SEND_DISABLED', 'GROUP_FILE_SEND_DISABLED', 'MEDIA_TOO_LARGE', 'INVALID_MEDIA', 'QQ_UPLOAD_DAILY_LIMIT', 'QQ_UPLOAD_FAILED']) {
    const message = mediaErrorMessage(code);
    assert.ok(message.length > 0);
    assert.ok(!message.includes('C:\\') && !message.includes('handoff:') && !message.includes('file_info'));
  }
});
