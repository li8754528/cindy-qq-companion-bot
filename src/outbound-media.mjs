// Node-only outbound media pipeline: read bytes through Cindy's storage
// bridge, upload them to QQ, and reclaim one-shot handoff copies. Nothing in
// this module persists bytes, file_info or host paths.
import { createHash } from "node:crypto";
import { MediaFileType } from "@tencent-connect/qqbot-nodejs";
import { fault } from "./controller.mjs";
import {
  HANDOFF_REF_RE, IMAGE_EXTENSIONS, MEDIA_FILE_EXTENSIONS, MAX_FILE_BYTES, MAX_IMAGE_BYTES,
  sanitizeFileName,
} from "./attachments.mjs";

export const HANDOFF_MAX_AGE_MS = 60 * 60 * 1000;
export const CHUNK_BYTES = 64 * 1024;

/**
 * Reference-counted in-flight refs shared by every bot bridge. A plain Set
 * would drop the mark when one of two concurrent preparations finishes first.
 */
export class HandoffInFlight {
  constructor() { this.counts = new Map(); }
  add(ref) { this.counts.set(ref, (this.counts.get(ref) || 0) + 1); }
  delete(ref) {
    const count = this.counts.get(ref);
    if (count === undefined) return;
    if (count <= 1) this.counts.delete(ref); else this.counts.set(ref, count - 1);
  }
  has(ref) { return this.counts.has(ref); }
}

/** The host mints cindy.host.call only when the plugin declares storage. */
export function hostStorage() {
  const call = globalThis.cindy?.host?.call;
  return typeof call === "function" ? payload => call("cindy_helper", "storage_request", payload) : null;
}

const sha256 = buffer => createHash("sha256").update(buffer).digest("hex");

export async function storageValue(call, payload) {
  if (typeof call !== "function") throw fault("STORAGE_UNSUPPORTED", "当前 Cindy 宿主不支持存储读取，未发送图片或文件。");
  let result;
  try { result = await call(payload); }
  catch { throw fault("STORAGE_UNSUPPORTED", "宿主存储通道不可用，未发送图片或文件。"); }
  const text = Array.isArray(result?.content) ? result.content.find(item => item && item.type === "text")?.text : undefined;
  let value;
  try { value = JSON.parse(text); } catch { throw fault("STORAGE_UNSUPPORTED", "宿主存储通道返回异常，未发送图片或文件。"); }
  if (result.isError === true || value?.ok !== true) {
    const code = typeof value?.errorCode === "string" ? value.errorCode : "";
    if (code === "MEDIA_UNAVAILABLE" || code === "HANDOFF_UNAVAILABLE" || code === "INVALID_REQUEST") {
      throw fault(code === "INVALID_REQUEST" ? "INVALID_MEDIA" : code,
        code === "INVALID_REQUEST" ? "图片或文件交接信息无效，请重新发送。" : "交接的图片或文件已不可读取，请重新发送。");
    }
    if (code === "PERMISSION_DENIED") throw fault("PERMISSION_DENIED", "Cindy 未批准此机器人的存储读取权限，未发送。");
    // UNSUPPORTED_PROVIDER and any unknown provider failure stop here.
    throw fault("STORAGE_UNSUPPORTED", "宿主存储接口不可用，未发送图片或文件。");
  }
  return value;
}

/** Read one storage ref in bounded chunks, enforcing the total byte budget. */
async function readChunks(call, provider, ref, maxBytes, onChunk) {
  const chunks = [];
  let offset = 0, total = null, received = 0;
  for (let guard = 0; guard <= 4096; guard++) {
    const value = await storageValue(call, { op: "call", provider, request: { op: "read", ref, offset } });
    if (total === null) {
      if (!Number.isSafeInteger(value.size) || value.size < 1) throw fault("INVALID_MEDIA", "图片或文件内容为空或大小无效，请重新发送。");
      if (value.size > maxBytes) throw fault("MEDIA_TOO_LARGE", provider === "media" ? "图片或文件超出大小上限（图片 20 MiB、文件 64 MiB）。" : "文件不能超过 64 MiB。");
      total = value.size;
    }
    if (typeof value.base64 !== "string" || (value.base64 && !/^[A-Za-z0-9+/]+={0,2}$/.test(value.base64))) throw fault("INVALID_MEDIA", "图片或文件分块内容无效，请重新发送。");
    const chunk = Buffer.from(value.base64, "base64");
    if (chunk.length === 0) throw fault("INVALID_MEDIA", "图片或文件分块内容为空，请重新发送。");
    if (chunk.length > CHUNK_BYTES) throw fault("INVALID_MEDIA", "图片或文件分块大小异常，请重新发送。");
    chunks.push(chunk);
    received += chunk.length;
    if (received > total || received > maxBytes) throw fault("MEDIA_TOO_LARGE", "图片或文件超出大小上限，未发送。");
    if (typeof onChunk === "function") onChunk();
    const next = value.nextOffset;
    if (next === null || next === undefined) break;
    // A next offset must move past the bytes just delivered; otherwise the
    // loop could silently re-read or drop content and still pass the size check.
    if (!Number.isSafeInteger(next) || next <= offset || next < offset + chunk.length) throw fault("INVALID_MEDIA", "图片或文件分块顺序异常，请重新发送。");
    offset = next;
  }
  if (received !== total) throw fault("INVALID_MEDIA", "图片或文件读取不完整，请重新发送。");
  return Buffer.concat(chunks, received);
}

async function readMedia(call, hash, onChunk) {
  // Only MEDIA_UNAVAILABLE means "try another extension"; any other provider
  // failure (permission, unsupported) is terminal.
  for (const kind of ["image", "file"]) {
    const extensions = kind === "image" ? IMAGE_EXTENSIONS : MEDIA_FILE_EXTENSIONS;
    const maxBytes = kind === "image" ? MAX_IMAGE_BYTES : MAX_FILE_BYTES;
    for (const extension of extensions) {
      const ref = `cindy-media://blobs/${hash}${extension}`;
      let buffer;
      try { buffer = await readChunks(call, "media", ref, maxBytes, onChunk); }
      catch (error) {
        if (error?.code === "MEDIA_UNAVAILABLE") continue;
        throw error;
      }
      const digest = sha256(buffer);
      if (digest !== hash) throw fault("INVALID_MEDIA", "图片或文件内容校验失败，请重新发送。");
      return { kind, buffer, sha256: digest, fileName: `media-${hash.slice(0, 8)}${extension}` };
    }
  }
  throw fault("MEDIA_UNAVAILABLE", "交接的图片或文件已不可读取，请重新发送。");
}

async function readHandoff(call, file, onChunk) {
  const buffer = await readChunks(call, "handoff", file.ref, MAX_FILE_BYTES, onChunk);
  const digest = sha256(buffer);
  if (file.sha256 && digest !== file.sha256) throw fault("INVALID_MEDIA", "交接文件内容校验失败，请重新发送。");
  return { kind: "file", buffer, sha256: digest, fileName: sanitizeFileName(file.name), mimeType: file.mimeType || "" };
}

/**
 * Read every catalog entry serially and pass each verified buffer to `visit`,
 * releasing the buffer immediately after `visit` finishes so peak memory stays
 * bounded to a single file.
 */
export async function readCatalogItems({ catalog, call, notify, visit }) {
  const entries = [
    ...catalog.media.map(hash => ({ type: "media", hash })),
    ...catalog.handoffs.map(file => ({ type: "handoff", file })),
  ];
  const results = [];
  for (const [index, entry] of entries.entries()) {
    notify?.({ stage: "read", index, total: entries.length });
    let chunks = 0;
    const onChunk = () => { if (++chunks % 8 === 0) notify?.({ stage: "read", index, total: entries.length }); };
    const source = entry.type === "media"
      ? await readMedia(call, entry.hash, onChunk)
      : await readHandoff(call, entry.file, onChunk);
    try {
      results.push(await visit(source, index, entries.length));
    } finally {
      source.buffer = null;
    }
  }
  return results;
}

function uploadError(error) {
  // Never forward SDK messages: they can contain response bodies or credentials.
  if (error?.name === "UploadDailyLimitExceededError") return fault("QQ_UPLOAD_DAILY_LIMIT", "QQ 今日上传额度已用完，请明天再试。");
  const status = error?.httpStatus;
  if (Number.isInteger(status) && status >= 400 && status < 500) {
    const biz = error?.bizCode;
    const code = Number.isSafeInteger(biz) && biz > 0 && biz < 1e10 ? "QQ_API_" + biz : "QQ_HTTP_" + status;
    return fault(code, "QQ 拒绝上传文件（" + code + "），未发送。");
  }
  return fault("QQ_UPLOAD_FAILED", "QQ 上传未完成，消息未发送；请稍后重新发送。");
}

async function uploadItem(bot, scope, targetId, item, onProgress) {
  const fileType = item.kind === "image" ? MediaFileType.IMAGE : MediaFileType.FILE;
  let result;
  try {
    // srvSendMsg stays false: prepare-time upload must never post to the chat.
    result = await bot.uploadMedia({ target: { scope, targetId }, fileType, buffer: item.buffer, fileName: item.fileName, srvSendMsg: false,
      ...(typeof onProgress === "function" ? { onProgress: () => onProgress() } : {}) });
  } catch (error) { throw uploadError(error); }
  if (!result || typeof result.file_info !== "string" || !result.file_info || result.file_info.length > 4096) throw fault("QQ_UPLOAD_FAILED", "QQ 上传回执无效，未发送。");
  return result.file_info;
}

/**
 * Read, gate and upload every catalog entry serially. Each buffer is dropped
 * as soon as file_info is minted, so peak memory stays at one file.
 */
export async function prepareOutboundMedia({ bot, scope = "group", targetId, groupId, catalog, allowImages, allowFiles, call, notify }) {
  const chatScope = scope === "c2c" ? "c2c" : "group";
  const resolvedTarget = targetId || groupId;
  const imageDisabledCode = chatScope === "c2c" ? "C2C_IMAGE_SEND_DISABLED" : "GROUP_IMAGE_SEND_DISABLED";
  const fileDisabledCode = chatScope === "c2c" ? "C2C_FILE_SEND_DISABLED" : "GROUP_FILE_SEND_DISABLED";
  const entries = [
    ...catalog.media.map(hash => ({ type: "media", hash })),
    ...catalog.handoffs.map(file => ({ type: "handoff", file })),
  ];
  const items = [];
  for (const [index, entry] of entries.entries()) {
    notify?.({ stage: "read", index, total: entries.length });
    // Chunk reads can be numerous; a periodic progress notification keeps the
    // host's silence window alive without flooding stdio for large files.
    let chunks = 0;
    const onChunk = () => { if (++chunks % 8 === 0) notify?.({ stage: "read", index, total: entries.length }); };
    const source = entry.type === "media"
      ? await readMedia(call, entry.hash, onChunk)
      : await readHandoff(call, entry.file, onChunk);
    // Exact type is only known after probing; enforce the chat switch before
    // any QQ upload happens.
    if (source.kind === "image" && !allowImages) throw fault(imageDisabledCode, chatScope === "c2c" ? "私聊未开启图片发送，请在插件设置中为私聊勾选「允许私聊发送图片」。" : "目标群未开启图片发送，请在插件设置中为该群勾选「允许发送图片」。");
    if (source.kind === "file" && !allowFiles) throw fault(fileDisabledCode, chatScope === "c2c" ? "私聊未开启文件/文档发送，请在插件设置中为私聊勾选「允许私聊发送文件/文档」。" : "目标群未开启文件/文档发送，请在插件设置中为该群勾选「允许发送文件/文档」。");
    notify?.({ stage: "upload", index, total: entries.length });
    const fileInfo = await uploadItem(bot, chatScope, resolvedTarget, source, () => notify?.({ stage: "upload", index, total: entries.length }));
    items.push({ kind: source.kind, fileInfo, fileName: source.fileName, bytes: source.buffer.length, sha256: source.sha256 });
    source.buffer = null;
  }
  return { items };
}

/** Best-effort delete of the one-shot copies used by one prepare call. */
export async function deleteHandoffCopies(call, refs) {
  if (typeof call !== "function" || !Array.isArray(refs)) return 0;
  const valid = [...new Set(refs.filter(ref => typeof ref === "string" && HANDOFF_REF_RE.test(ref)))];
  let cleaned = 0;
  for (const ref of valid) {
    try { await storageValue(call, { op: "call", provider: "handoff", request: { op: "delete", ref } }); cleaned++; }
    catch { /* copies are one-shot; sweep or host TTL will finish the job */ }
  }
  return cleaned;
}

/**
 * Delete orphan handoff copies older than maxAgeMs. Refs currently being read
 * by a prepare/cleanup call are never touched.
 */
export async function sweepHandoffCopies(call, { inflight, now = Date.now(), maxAgeMs = HANDOFF_MAX_AGE_MS } = {}) {
  if (typeof call !== "function") return { swept: 0, unsupported: true };
  let files;
  try {
    const value = await storageValue(call, { op: "call", provider: "handoff", request: { op: "list" } });
    files = Array.isArray(value.files) ? value.files : [];
  } catch { return { swept: 0 }; }
  let swept = 0;
  for (const file of files.slice(0, 512)) {
    if (!file || typeof file.ref !== "string" || !HANDOFF_REF_RE.test(file.ref) || inflight?.has(file.ref)) continue;
    if (!Number.isFinite(file.createdAt) || now - file.createdAt < maxAgeMs) continue;
    try { await storageValue(call, { op: "call", provider: "handoff", request: { op: "delete", ref: file.ref } }); swept++; }
    catch { /* silent by design */ }
  }
  return { swept };
}
