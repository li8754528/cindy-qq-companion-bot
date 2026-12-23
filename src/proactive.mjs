import { fault } from "./controller.mjs";
import { BOT_IDS } from "./config.mjs";
import { MAX_OUTBOUND_ITEMS, mediaErrorMessage, outboundCatalog, preparedItems } from "./attachments.mjs";
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_RECORDS = 10000;
const MAX_MENTIONS = 5;
const MENTION_ID_RE = /^[A-Za-z0-9_-]{1,160}$/;
const HEX64_RE = /^[a-f0-9]{64}$/;
const QQ_AT_TAG_RE = /<\/?qqbot-at-[a-z0-9_-]*\b/i;
const MENTION_UNCERTAIN_WARNING = "QQ 已确认消息发送，但工作进程未返回 @ 提醒状态，请查看目标群确认是否已触发 @；不要更换请求编号重发。";
// One text item plus the maximum number of attachments is five messages.
const MAX_SENT_ITEMS = MAX_OUTBOUND_ITEMS + 1;
const MEDIA_FAILURES = ["GROUP_IMAGE_SEND_DISABLED", "GROUP_FILE_SEND_DISABLED", "STORAGE_UNSUPPORTED", "MEDIA_UNAVAILABLE", "HANDOFF_UNAVAILABLE", "MEDIA_TOO_LARGE", "INVALID_MEDIA"];
export function normalizeMentions(args) {
  const mentionAll = args?.mention_all === undefined ? false : args.mention_all;
  if (typeof mentionAll !== "boolean") throw fault("INVALID_GROUP_MESSAGE", "mention_all 必须是布尔值。");
  const mentionOpenids = [];
  if (args?.mention_openids !== undefined) {
    if (!Array.isArray(args.mention_openids) || args.mention_openids.length > MAX_MENTIONS) {
      throw fault("INVALID_GROUP_MESSAGE", "mention_openids 须为最多 5 个有效 member_openid 的数组。");
    }
    const seen = new Set();
    for (const raw of args.mention_openids) {
      if (typeof raw !== "string" || !MENTION_ID_RE.test(raw)) {
        throw fault("INVALID_GROUP_MESSAGE", "mention_openids 包含无效的 member_openid。");
      }
      if (!seen.has(raw)) { seen.add(raw); mentionOpenids.push(raw); }
    }
  }
  return { mentionAll, mentionOpenids, hasMentions: mentionAll || mentionOpenids.length > 0 };
}
function validCatalogKey(record) {
  const hasMentions = record.mentionAll === true || (Number.isSafeInteger(record.mentionCount) && record.mentionCount > 0);
  const hasMedia = Number.isSafeInteger(record.mediaCount) && record.mediaCount > 0;
  if (record.catalogKey === undefined) return !hasMentions && !hasMedia;
  if (typeof record.catalogKey !== "string" || record.catalogKey.length > 65536) return false;
  let parsed;
  try { parsed = JSON.parse(record.catalogKey); } catch { return false; }
  if (!Array.isArray(parsed) || (parsed.length !== 6 && parsed.length !== 7)) return false;
  if (parsed[0] !== record.botId || parsed[1] !== record.appId || parsed[2] !== record.sandbox || parsed[3] !== record.groupId) return false;
  if (typeof parsed[4] !== "string" || !HEX64_RE.test(parsed[4]) || typeof parsed[5] !== "string" || !HEX64_RE.test(parsed[5])) return false;
  if (parsed.length === 7) return hasMentions && typeof parsed[6] === "string" && HEX64_RE.test(parsed[6]);
  return !hasMentions;
}
function projectRecord(r) {
  const out = {
    requestKey: r.requestKey,
    workerId: r.workerId,
    fingerprint: r.fingerprint,
    botId: r.botId,
    appId: r.appId,
    sandbox: r.sandbox,
    groupId: r.groupId,
    createdAt: r.createdAt,
    state: r.state,
  };
  if (r.catalogKey !== undefined) out.catalogKey = r.catalogKey;
  if (r.mediaCount !== undefined) out.mediaCount = r.mediaCount;
  if (r.mentionCount !== undefined) out.mentionCount = r.mentionCount;
  if (r.mentionAll !== undefined) out.mentionAll = r.mentionAll;
  if (r.mentionsApplied !== undefined) out.mentionsApplied = r.mentionsApplied;
  if (r.mentionsUncertain !== undefined) out.mentionsUncertain = r.mentionsUncertain;
  if (r.mentionFallback !== undefined) out.mentionFallback = r.mentionFallback;
  if (r.messageId !== undefined) out.messageId = r.messageId;
  if (r.messageIds !== undefined) out.messageIds = [...r.messageIds];
  if (r.sentItems !== undefined) out.sentItems = r.sentItems.map(item => ({ kind: item.kind, messageId: item.messageId }));
  if (r.timestamp !== undefined) out.timestamp = r.timestamp;
  if (r.code !== undefined) out.code = r.code;
  return out;
}
function snapshotRecord(r) {
  const out = {
    requestKey: r.requestKey,
    botId: r.botId,
    appId: r.appId,
    sandbox: r.sandbox,
    groupId: r.groupId,
    createdAt: r.createdAt,
    state: r.state,
  };
  if (r.mediaCount !== undefined) out.mediaCount = r.mediaCount;
  if (r.mentionCount !== undefined) out.mentionCount = r.mentionCount;
  if (r.mentionAll !== undefined) out.mentionAll = r.mentionAll;
  if (r.mentionsApplied !== undefined) out.mentionsApplied = r.mentionsApplied;
  if (r.mentionsUncertain !== undefined) out.mentionsUncertain = r.mentionsUncertain;
  if (r.mentionFallback !== undefined) out.mentionFallback = r.mentionFallback;
  if (r.messageId !== undefined) out.messageId = r.messageId;
  if (r.messageIds !== undefined) out.messageIds = [...r.messageIds];
  if (r.sentItems !== undefined) out.sentItems = r.sentItems.map(item => ({ kind: item.kind, messageId: item.messageId }));
  if (r.timestamp !== undefined) out.timestamp = r.timestamp;
  if (r.code !== undefined) out.code = r.code;
  return out;
}
export function sendErrorMessage(code) {
  if (code === "QQ_NOT_CONNECTED") return "所选机器人连接不可用或已更换，请在插件设置中恢复连接后使用新的请求编号发送。";
  if (code === "PERMISSION_DENIED") return "Cindy 未批准此机器人的连接权限，请检查插件权限后使用新的请求编号发送。";
  if (code === "CONFIG_CHANGED") return "机器人配置已变化，消息未发送，请核对机器人和群后使用新的请求编号发送。";
  if (code === "PROACTIVE_FORBIDDEN") return "主动消息须由主人在 Cindy 任务中发起；群内问答任务只能使用 reply_to_qq 回复原问题。";
  if (code === "PRIVATE_ADMIN_FORBIDDEN") return "私聊 Admin 授权已撤销、机器人配置已变化，或目标群不在本机器人已配置群中，消息未发送。";
  if (code === "PROACTIVE_STATE_WRITE_FAILED") return "发送前无法保存主动消息状态，消息未发出，请恢复插件数据写入后使用新的请求编号发送。";
  if (MEDIA_FAILURES.includes(code)) return mediaErrorMessage(code);
  if (code === "QQ_UPLOAD_FAILED" || code === "QQ_UPLOAD_DAILY_LIMIT") return mediaErrorMessage(code);
  if (code === "QQ_API_40054010") return "QQ 拦截了消息中的链接（QQ_API_40054010），消息未发出；请检查链接或改用无链接文本后使用新的请求编号发送。";
  if (["QQ_API_40034100", "QQ_HTTP_429"].includes(code)) return "QQ 主动消息频率或配额已达上限，请等待配额恢复后使用新的请求编号发送。";
  if (["QQ_API_40034101", "QQ_API_40054003"].includes(code)) return "机器人不是该群成员，请将所选机器人加入目标群。";
  if (["QQ_API_40034105", "QQ_HTTP_401", "QQ_HTTP_403"].includes(code)) return "QQ 拒绝主动消息，请检查所选机器人的凭证和主动消息权限。";
  if (code === "QQ_API_40054002") return "机器人被禁言，请等待解禁。";
  if (/^QQ_(API_\d+|HTTP_4\d\d)$/.test(code)) return "QQ 拒绝主动消息（" + code + "），请检查内容、@ 成员/全体成员权限、群成员资格和机器人权限。";
  return "主动消息发送结果不确定，请查看目标群；不要更换请求编号重发。";
}
async function digestText(value) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, "0")).join("");
}
export class ProactiveSender {
  constructor(host) { this.host = host; this.records = []; this.writeChain = Promise.resolve(); this.preparing = Promise.resolve(); }
  now() { return this.host.now?.() ?? Date.now(); }
  snapshot() { return this.records.filter(r => r.createdAt > this.now() - RETENTION_MS).slice(-24).reverse().map(snapshotRecord); }
  allowsSession(sessionId) { return typeof sessionId === "string" && !!sessionId && !this.host.isQQSession(sessionId); }
  save() {
    const data = JSON.parse(JSON.stringify({ schema: 1, records: this.records.map(projectRecord) }));
    const write = this.writeChain.then(() => this.host.write(data));
    // Each operation still awaits its own successful intent write; a transient error cannot poison later operations.
    this.writeChain = write.catch(() => {});
    return write;
  }
  async init() {
    const data = await this.host.read();
    if (data === null || data === undefined) return;
    if (typeof data !== "object" || Array.isArray(data) || data.schema !== 1 || !Array.isArray(data.records) || data.records.length > MAX_RECORDS
      || new Set(data.records.map(r => r?.requestKey)).size !== data.records.length
      || data.records.some(r => {
        if (!r || typeof r !== "object" || Array.isArray(r)) return true;
        if (typeof r.requestKey !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(r.requestKey)
          || typeof r.fingerprint !== "string" || !HEX64_RE.test(r.fingerprint) || typeof r.workerId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(r.workerId)
          || !BOT_IDS.includes(r.botId) || typeof r.appId !== "string" || !/^\d{4,30}$/.test(r.appId) || typeof r.sandbox !== "boolean"
          || typeof r.groupId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(r.groupId) || !Number.isFinite(r.createdAt)
          || !["sending", "sent", "failed", "uncertain"].includes(r.state)
          || r.messageId !== undefined && (r.state !== "sent" || typeof r.messageId !== "string" || !r.messageId || r.messageId.length > 512)
          || r.state === "sent" && (typeof r.messageId !== "string" || !r.messageId || r.messageId.length > 512)
          || r.code !== undefined && (!["failed", "uncertain"].includes(r.state) || typeof r.code !== "string" || !r.code || r.code.length > 80)
          || r.state === "failed" && (typeof r.code !== "string" || !r.code || r.code.length > 80)
          || r.timestamp !== undefined && (r.state !== "sent" || typeof r.timestamp !== "string" || !r.timestamp || r.timestamp.length > 128)
          || r.mediaCount !== undefined && (!Number.isSafeInteger(r.mediaCount) || r.mediaCount < 0 || r.mediaCount > 4)
          || r.mentionCount !== undefined && (!Number.isSafeInteger(r.mentionCount) || r.mentionCount < 0 || r.mentionCount > MAX_MENTIONS)
          || r.mentionAll !== undefined && typeof r.mentionAll !== "boolean"
          || r.mentionsApplied !== undefined && (r.state !== "sent" || typeof r.mentionsApplied !== "boolean")
          || r.mentionsUncertain !== undefined && (r.state !== "sent" || r.mentionsUncertain !== true)
          || r.mentionFallback !== undefined && (r.state !== "sent" || r.mentionFallback !== "plain_text_url_rejected")
          || r.messageIds !== undefined && (r.state !== "sent" || !Array.isArray(r.messageIds) || r.messageIds.length > MAX_SENT_ITEMS || r.messageIds.some(id => typeof id !== "string" || !id || id.length > 512))
          || r.sentItems !== undefined && (r.state !== "sent" || !Array.isArray(r.sentItems) || r.sentItems.length > MAX_SENT_ITEMS || r.sentItems.some(item => !item || !["text", "image", "file"].includes(item.kind) || typeof item.messageId !== "string" || !item.messageId || item.messageId.length > 512))) return true;
        if (!validCatalogKey(r)) return true;
        const hasMentions = r.mentionAll === true || (Number.isSafeInteger(r.mentionCount) && r.mentionCount > 0);
        if (!hasMentions && (r.mentionsApplied !== undefined || r.mentionsUncertain !== undefined || r.mentionFallback !== undefined)) return true;
        if (r.state === "sent" && hasMentions && r.mentionsApplied === undefined && r.mentionsUncertain !== true) return true;
        if (r.mentionsUncertain === true && (r.mentionsApplied !== undefined || r.mentionFallback !== undefined)) return true;
        if (r.mentionFallback !== undefined && r.mentionsApplied !== false) return true;
        return false;
      })) throw fault("PROACTIVE_STATE_INVALID", "主动消息记录损坏，请保留插件数据并联系作者。");
    this.records = data.records.filter(r => r.createdAt > this.now() - RETENTION_MS).map(projectRecord);
    for (const record of this.records) if (record.state === "sending") { record.state = "uncertain"; record.code = "QQ_SEND_UNCERTAIN"; }
    await this.save();
  }
  async prune() {
    const before = this.records.length;
    this.records = this.records.filter(r => r.createdAt > this.now() - RETENTION_MS);
    if (this.records.length !== before) await this.save().catch(() => {});
  }
  validate(args, sessionId) {
    if (!BOT_IDS.includes(args.bot_id) || typeof args.group_openid !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(args.group_openid)
      || args.text !== undefined && typeof args.text !== "string" || typeof args.text === "string" && args.text.length > 1800
      || typeof args.request_key !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(args.request_key)) throw fault("INVALID_GROUP_MESSAGE", "请指定机器人、有效的 group_openid、最多 1800 字符的文字和 1–80 位请求编号。");
    if (typeof args.text === "string" && QQ_AT_TAG_RE.test(args.text)) {
      throw fault("INVALID_GROUP_MESSAGE", "请勿在 text 中直接书写 <qqbot-at-*> 标签，请使用 mention_openids 或 mention_all 参数指定 @ 目标。");
    }
    const mentions = normalizeMentions(args);
    const catalog = outboundCatalog(args);
    if (!(args.text ?? "").trim() && !catalog.count) throw fault("INVALID_GROUP_MESSAGE", "请提供文字，或通过 attachments 交接至少一个图片或文件。");
    if (mentions.hasMentions && !(args.text ?? "").trim()) throw fault("INVALID_GROUP_MESSAGE", "@ 群成员或 @全体成员 需同时提供文字内容 text。");
    if (!this.allowsSession(sessionId)) throw fault("PROACTIVE_FORBIDDEN", "主动消息须由主人在 Cindy 任务中发起；群内问答任务只能使用 reply_to_qq 回复原问题。");
    return { catalog, mentions };
  }
  receipt(record) {
    return { sent: true, bot_id: record.botId, app_id: record.appId, sandbox: record.sandbox, group_openid: record.groupId,
      request_key: record.requestKey, message_id: record.messageId,
      ...(record.mediaCount ? { media_count: record.mediaCount } : {}),
      ...(record.mentionCount ? { mention_count: record.mentionCount } : {}),
      ...(record.mentionAll ? { mention_all: true } : {}),
      ...(record.mentionsApplied !== undefined ? { mentions_applied: record.mentionsApplied } : {}),
      ...(record.mentionsUncertain ? { mentions_applied: null, mentions_uncertain: true, warning: MENTION_UNCERTAIN_WARNING } : {}),
      ...(record.mentionFallback ? { mention_fallback: record.mentionFallback } : {}),
      ...(Array.isArray(record.messageIds) && record.messageIds.length > 1 ? { message_ids: record.messageIds } : {}),
      ...(Array.isArray(record.sentItems) && record.sentItems.length ? { sent_items: record.sentItems.map(item => ({ kind: item.kind, message_id: item.messageId })) } : {}),
      ...(record.timestamp ? { timestamp: record.timestamp } : {}) };
  }
  async cleanupHandoff(catalog) {
    if (typeof this.host.cleanupHandoff !== "function" || !catalog?.handoffs?.length) return;
    try { await this.host.cleanupHandoff(catalog.handoffs.map(file => file.ref)); } catch { /* one-shot copies expire on their own */ }
  }
  async authorize(args, sessionId) {
    if (typeof this.host.authorize === "function") await this.host.authorize(args, sessionId);
    else if (!this.allowsSession(sessionId)) throw fault("PROACTIVE_FORBIDDEN", "主动消息须由主人在 Cindy 任务中发起；群内问答任务只能使用 reply_to_qq 回复原问题。");
  }
  async send(args, sessionId, callId) {
    const { catalog, mentions } = this.validate(args, sessionId);
    try { await this.authorize(args, sessionId); } catch (error) { await this.cleanupHandoff(catalog); throw error; }
    const text = (args.text ?? "").trim();
    // Serialize intent creation, not network sends. A second identical call can never dispatch a second write.
    const prepare = this.preparing.then(async () => {
      try { await this.authorize(args, sessionId); } catch (error) { await this.cleanupHandoff(catalog); throw error; }
      const context = this.host.context(args.bot_id);
      if (!context) { await this.cleanupHandoff(catalog); throw fault("BOT_CONFIG_INVALID", "所选机器人没有配置。"); }
      const mentionDigest = mentions.hasMentions
        ? await digestText(JSON.stringify({ mentionAll: mentions.mentionAll, mentionOpenids: mentions.mentionOpenids }))
        : null;
      const catalogKey = JSON.stringify(mentions.hasMentions
        ? [args.bot_id, context.appId, context.sandbox, args.group_openid,
          await digestText(args.text ?? ""), await digestText(JSON.stringify(catalog.identity)), mentionDigest]
        : [args.bot_id, context.appId, context.sandbox, args.group_openid,
          await digestText(args.text ?? ""), await digestText(JSON.stringify(catalog.identity))]);
      this.records = this.records.filter(r => r.createdAt > this.now() - RETENTION_MS);
      const old = this.records.find(r => r.requestKey === args.request_key);
      if (old) {
        await this.cleanupHandoff(catalog);
        // Legacy 1.8 records only have the text-only fingerprint; never reuse a
        // text request key for media or mentions (or the reverse).
        const matches = old.catalogKey !== undefined
          ? old.catalogKey === catalogKey
          : !catalog.count && !mentions.hasMentions && old.fingerprint === await digestText(JSON.stringify([args.bot_id, context.appId, context.sandbox, args.group_openid, args.text]));
        if (!matches) throw fault("GROUP_MESSAGE_CONFLICT", "同一请求编号已用于不同的机器人、群或内容，请检查原发送记录。");
        if (old.state === "sent") return { receipt: this.receipt(old) };
        if (old.state === "failed") throw fault(old.code, sendErrorMessage(old.code));
        throw fault("QQ_SEND_UNCERTAIN", sendErrorMessage("QQ_SEND_UNCERTAIN"));
      }
      if (!context.enabled || context.connection !== "connected") { await this.cleanupHandoff(catalog); throw fault("QQ_NOT_CONNECTED", "所选机器人尚未连接或已暂停，请在插件设置中恢复连接。"); }
      if (!this.host.current(context)) { await this.cleanupHandoff(catalog); throw fault("CONFIG_CHANGED", "机器人配置已变化，请检查目标后重新调用。"); }
      if (this.records.length >= MAX_RECORDS) { await this.cleanupHandoff(catalog); throw fault("PROACTIVE_OUTBOX_FULL", "主动消息记录已满，请等待七天记录过期后再发送。"); }
      const policy = this.host.groupPolicy?.(args.bot_id, args.group_openid) ?? { allowImages: false, allowFiles: false };
      if (catalog.count) {
        // Cheap pre-gate: handoff copies are known files, media hashes are
        // probed later in the worker for an exact image/file decision.
        const denied = catalog.handoffs.length && !policy.allowFiles ? "GROUP_FILE_SEND_DISABLED"
          : catalog.media.length && !policy.allowImages && !policy.allowFiles ? "GROUP_IMAGE_SEND_DISABLED" : "";
        if (denied) { await this.cleanupHandoff(catalog); throw fault(denied, mediaErrorMessage(denied)); }
      }
      const workerId = crypto.randomUUID();
      let prepared = [];
      if (catalog.count) {
        // Upload happens before the durable intent: a rejected prepare must not
        // consume the request key or leave a sending tombstone behind. An IPC
        // failure never reaches the worker's own cleanup, so reclaim here too.
        let result;
        try {
          result = await this.host.prepare({ botId: args.bot_id, appId: context.appId, sandbox: context.sandbox, epoch: context.epoch, groupId: args.group_openid,
            requestId: workerId, allowImages: policy.allowImages, allowFiles: policy.allowFiles,
            attachments: catalog.media, cindy_handoff_files: catalog.handoffs }, callId);
        } catch (error) {
          await this.cleanupHandoff(catalog);
          throw error;
        }
        prepared = preparedItems(result?.items, catalog.count);
      }
      // Re-verify caller authorization and bot config after async media prepare.
      await this.authorize(args, sessionId);
      if (!this.host.current(context)) throw fault("CONFIG_CHANGED", "机器人配置已变化，请检查目标后重新调用。");
      const fingerprint = await digestText(JSON.stringify(prepared.length
        ? [args.bot_id, context.appId, context.sandbox, args.group_openid, text, prepared.map(item => [item.kind, item.sha256, item.fileName]), ...(mentionDigest ? [mentionDigest] : [])]
        : (mentionDigest
          ? [args.bot_id, context.appId, context.sandbox, args.group_openid, args.text, mentionDigest]
          : [args.bot_id, context.appId, context.sandbox, args.group_openid, args.text])));
      const record = { requestKey: args.request_key, workerId, fingerprint, catalogKey, mediaCount: prepared.length,
        ...(mentions.mentionOpenids.length ? { mentionCount: mentions.mentionOpenids.length } : {}),
        ...(mentions.mentionAll ? { mentionAll: true } : {}),
        botId: args.bot_id, appId: context.appId, sandbox: context.sandbox, groupId: args.group_openid, createdAt: this.now(), state: "sending" };
      this.records.push(record);
      try { await this.save(); } catch {
        record.state = "failed"; record.code = "PROACTIVE_STATE_WRITE_FAILED";
        await this.cleanupHandoff(catalog);
        throw fault(record.code, sendErrorMessage(record.code));
      }
      return { record, context, prepared };
    });
    this.preparing = prepare.then(() => {}, () => {});
    const prepared = await prepare;
    if (prepared.receipt) return prepared.receipt;
    const { record, context, prepared: media } = prepared;
    try {
      await this.authorize(args, sessionId);
      if (!this.host.current(context)) throw fault("CONFIG_CHANGED", "机器人配置已变化，消息未发送。");
      const result = await this.host.send({ botId: record.botId, appId: record.appId, sandbox: record.sandbox, epoch: context.epoch, groupId: record.groupId,
        requestId: record.workerId, text, media,
        ...(mentions.mentionOpenids.length ? { mentionOpenids: mentions.mentionOpenids } : {}),
        ...(mentions.mentionAll ? { mentionAll: true } : {}) }, callId);
      if (!this.host.current(context) || result?.sent !== true || typeof result.messageId !== "string" || !result.messageId || result.messageId.length > 512) throw fault("QQ_SEND_UNCERTAIN", sendErrorMessage("QQ_SEND_UNCERTAIN"));
      record.messageId = result.messageId;
      if (Array.isArray(result.messageIds) && result.messageIds.length > 1 && result.messageIds.length <= MAX_SENT_ITEMS
        && result.messageIds.every(id => typeof id === "string" && id && id.length <= 512)) {
        record.messageIds = [...result.messageIds];
      }
      if (Array.isArray(result.sentItems) && result.sentItems.length && result.sentItems.length <= MAX_SENT_ITEMS
        && result.sentItems.every(item => item && ["text", "image", "file"].includes(item.kind) && typeof item.messageId === "string" && item.messageId && item.messageId.length <= 512)) {
        record.sentItems = result.sentItems.map(item => ({ kind: item.kind, messageId: item.messageId }));
      }
      if (typeof result.timestamp === "string" && result.timestamp && result.timestamp.length <= 128) record.timestamp = result.timestamp;
      if (mentions.hasMentions) {
        const validAppliedTrue = result.mentionsApplied === true && result.mentionFallback === undefined;
        const validAppliedFalse = result.mentionsApplied === false
          && (result.mentionFallback === undefined || result.mentionFallback === "plain_text_url_rejected");
        if (validAppliedTrue) {
          record.mentionsApplied = true;
        } else if (validAppliedFalse) {
          record.mentionsApplied = false;
          if (result.mentionFallback === "plain_text_url_rejected") record.mentionFallback = result.mentionFallback;
        } else {
          record.mentionsUncertain = true;
        }
      }
      record.state = "sent";
    } catch (error) {
      // Only explicit platform rejections and local preflight failures are confirmed failures.
      const code = error.code || "QQ_SEND_UNCERTAIN";
      const rejected = /^(QQ_API_\d{3,10}|QQ_HTTP_4\d\d)$/.test(code) || ["CONFIG_CHANGED", "QQ_NOT_CONNECTED", "PERMISSION_DENIED", "BOT_CONFIG_INVALID", "INVALID_GROUP_MESSAGE", "PROACTIVE_FORBIDDEN", "PRIVATE_ADMIN_FORBIDDEN", ...MEDIA_FAILURES, "QQ_UPLOAD_FAILED", "QQ_UPLOAD_DAILY_LIMIT"].includes(code);
      record.state = rejected ? "failed" : "uncertain"; record.code = rejected ? code : "QQ_SEND_UNCERTAIN";
      // Retain the durable sending tombstone if the terminal write fails; never hide the delivery outcome.
      await this.save().catch(() => {});
      throw fault(record.code, rejected && !/^QQ_(API|HTTP)_/.test(code) ? error.message : sendErrorMessage(record.code));
    }
    try { await this.save(); } catch {
      const base = this.receipt(record);
      const saveWarn = "QQ 已确认消息发送，但回执保存失败。请检查目标群，不要更换请求编号重发；插件重启后此记录可能显示为结果不确定。";
      return { ...base, state_saved: false, warning: base.warning ? `${base.warning} ${saveWarn}` : saveWarn };
    }
    return this.receipt(record);
  }
}
