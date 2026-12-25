import { fault } from "./controller.mjs";
import { imageMetadata, downloadImages } from "./images.mjs";
import { isUrlRejected, rejectedMessage } from './delivery-policy.mjs';
import { HANDOFF_REF_RE, outboundCatalog } from './attachments.mjs';
import { deleteHandoffCopies, HandoffInFlight, hostStorage, prepareOutboundMedia, sweepHandoffCopies } from './outbound-media.mjs';
import { createHash } from 'node:crypto';
import { GatewayDiagnostics } from './gateway-diagnostics.mjs';
import { GATEWAY_OBSERVER } from './gateway-watchdog.mjs';
function createSdkLogger(bridge, isCurrent) {
  return {
    [GATEWAY_OBSERVER](event) {
      if (!isCurrent() || !event) return;
      switch (event.kind) {
        case 'hello':
          bridge.gateway.recordHello(event);
          bridge.emitGateway();
          break;
        case 'heartbeat_sent':
          bridge.gateway.recordHeartbeatSent(event);
          break;
        case 'heartbeat_ack':
          bridge.gateway.recordHeartbeatAck(event);
          break;
        case 'heartbeat_timeout':
          bridge.gateway.recordHeartbeatTimeout(event);
          bridge.emitGateway();
          break;
        case 'heartbeat_send_error':
          bridge.gateway.recordHeartbeatSendError(event);
          bridge.emitGateway();
          break;
        case 'hello_timeout':
          bridge.gateway.recordHelloTimeout(event);
          bridge.emitGateway();
          break;
        case 'gateway_reconnect':
          bridge.gateway.recordGatewayReconnect();
          bridge.emitGateway();
          break;
        case 'invalid_session':
          bridge.gateway.recordInvalidSession(event);
          bridge.emitGateway();
          break;
      }
    },
    info(msg) {
      if (!isCurrent() || typeof msg !== 'string') return;
      if (msg.includes('WebSocket connected')) {
        bridge.gateway.recordWsOpen();
        bridge.emitGateway();
      } else if (msg.includes('Invalid token (4004)')) {
        bridge.gateway.recordSimple('token_invalid', { code: 4004 });
        bridge.emitGateway();
      } else if (msg.includes('Rate limited (4008)')) {
        bridge.gateway.recordSimple('rate_limited', { code: 4008 });
        bridge.emitGateway();
      } else {
        const match = /(?:Error|Internal error) \(?(\d{4})\)?.*will re-identify/.exec(msg);
        if (match) {
          bridge.gateway.recordSessionReset(Number(match[1]));
          bridge.emitGateway();
        }
      }
    },
    warn() {},
    error(msg) {
      if (!isCurrent() || typeof msg !== 'string') return;
      if (msg.includes('Message parse error')) {
        bridge.gateway.recordParseError();
        bridge.emitGateway();
      } else if (msg.includes('Max reconnect attempts reached')) {
        bridge.gateway.recordSimple('retry_exhausted');
        bridge.emitGateway();
      } else if (msg.includes('Too many quick disconnects')) {
        bridge.gateway.recordSimple('quick_disconnect_limit');
        bridge.emitGateway();
      } else if (msg.includes('Bot is offline/sandbox-only')) {
        bridge.gateway.recordSimple('fatal_close', { reason: 'insufficient_intents' });
        bridge.emitGateway();
      } else if (msg.includes('Bot is banned')) {
        bridge.gateway.recordSimple('fatal_close', { reason: 'disallowed_intents' });
        bridge.emitGateway();
      } else if (msg.includes('handler threw') || msg.includes('middleware chain threw')) {
        bridge.gateway.recordSimple('handler_error');
        bridge.emitGateway();
      } else if (msg.includes('Background refresh failed') || msg.includes('Background refresh crashed')) {
        bridge.gateway.recordSimple('token_refresh_error');
        bridge.emitGateway();
      }
    },
    debug(msg) {
      if (!isCurrent() || typeof msg !== 'string') return;
      if (msg.includes('inbound message has no reply target')) {
        bridge.gateway.recordInboundFiltered('UNKNOWN', 'no_reply_target');
        bridge.emitGateway();
        return;
      }
      const reconnectMatch = /Reconnecting in (\d+)ms \(attempt (\d+)\)/.exec(msg);
      if (reconnectMatch) {
        bridge.gateway.recordReconnectScheduled({ delayMs: Number(reconnectMatch[1]), attempt: Number(reconnectMatch[2]) });
        bridge.emitGateway();
        return;
      }
      const quickMatch = /Quick disconnect detected \((\d+)ms\), count: (\d+)/.exec(msg);
      if (quickMatch) {
        bridge.gateway.recordQuickDisconnect({ durationMs: Number(quickMatch[1]), count: Number(quickMatch[2]) });
        bridge.emitGateway();
      }
    },
  };
}
const GROUP_ID_RE = /^[A-Za-z0-9_-]{1,160}$/;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const MESSAGE_ID_MAX = 512;
const validMessageId = value => typeof value === 'string' && value.trim().length > 0 && value.length <= MESSAGE_ID_MAX;
const QQ_AT_TAG_RE = /<\/?qqbot-at-[a-z0-9_-]*\b/i;
const cleanMentionName = value => typeof value === 'string'
  ? value.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30)
  : '';
const cleanMentionId = value => {
  if (typeof value !== 'string' && !(Number.isSafeInteger(value) && value > 0)) return '';
  const id = String(value).trim();
  return GROUP_ID_RE.test(id) ? id : '';
};
// Keep only the fields controller needs for structured @ resolution. Never pass raw SDK data through.
export function projectMentions(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value.slice(0, 20)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const memberOpenid = cleanMentionId(item.member_openid ?? item.memberOpenid);
    const id = cleanMentionId(item.id);
    const name = cleanMentionName(item.nickname) || cleanMentionName(item.username) || cleanMentionName(item.name);
    if (!memberOpenid && !id && !name) continue;
    out.push({
      ...(memberOpenid ? { memberOpenid } : {}),
      ...(id ? { id } : {}),
      ...(name ? { name } : {}),
      isBot: item.bot === true || item.isBot === true,
      isYou: item.is_you === true || item.isYou === true,
    });
  }
  return out;
}
const normalizeMedia = (value, code) => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 4) throw fault(code, '附件数量无效，未发送。');
  return value.map(item => {
    if (!item || (item.kind !== 'image' && item.kind !== 'file')
      || typeof item.fileInfo !== 'string' || !item.fileInfo || item.fileInfo.length > 4096
      || typeof item.fileName !== 'string' || !item.fileName || item.fileName.length > 160
      || typeof item.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(item.sha256)) throw fault(code, '附件信息不完整，未发送。');
    return { kind: item.kind, fileInfo: item.fileInfo, fileName: item.fileName, sha256: item.sha256 };
  });
};
const sentDescriptor = (kind, result) => ({ kind, messageId: result.id, ...(typeof result.timestamp === 'string' ? { timestamp: result.timestamp } : {}) });
export class QQClientBridge {
  constructor(makeBot, notify, loadImages = downloadImages, storage, inFlightHandoffRefs) { this.makeBot = makeBot; this.notify = notify; this.loadImages = loadImages; this.storage = storage; this.client = null; this.appId = ""; this.generation = 0; this.sent = new Map(); this.sending = new Map(); this.epoch = null; this.inboundImages = new Map(); this.imageTransfer = null; this.imageFlight = null; this.transferSequence = 0; this.inFlightHandoffRefs = inFlightHandoffRefs ?? new HandoffInFlight(); this.gateway = new GatewayDiagnostics(); this.lastGatewayAppId = ""; }
  gatewaySnapshot() { return this.gateway.snapshot(); }
  emitGateway() { this.notify("qq/gateway", { epoch: this.epoch, gateway: this.gateway.snapshot() }); }
  status(state, code = "") { this.connectionState = state; this.connectionCode = code; this.notify("qq/status", { state, ...(code ? { code } : {}), epoch: this.epoch }); }
  disconnect() { const old = this.client; this.client = null; this.appId = ""; this.generation++; this.inboundImages.clear(); this.imageTransfer = null; if (this.gateway) this.gateway.missedHeartbeatAcks = 0; old?.stop(); this.status("idle"); return { disconnected: true }; }
  connect(params, secret) {
    this.disconnect();
    if (!/^\d{4,30}$/.test(params.appId) || typeof secret !== "string" || !secret) throw fault("QQ_SECRET_REQUIRED", "请在插件设置里保存 AppID 和 AppSecret。");
    const generation = this.generation;
    this.epoch = params.epoch;
    this.sandbox = params.sandbox === true;
    this.botId = params.botId || 'bot1';
    if (this.lastGatewayAppId && this.lastGatewayAppId !== params.appId) this.gateway = new GatewayDiagnostics();
    this.lastGatewayAppId = params.appId;
    this.gateway.recordConnectStarted(this.sandbox);
    let bot = null;
    const logger = createSdkLogger(this, () => (bot === null || this.client === bot) && generation === this.generation);
    bot = this.makeBot({ appId: params.appId, appSecret: secret, intents: 1 << 25, markdownSupport: false, logger, ...(params.sandbox ? { baseUrl: "https://sandbox.api.sgroup.qq.com" } : {}) });
    this.client = bot; this.appId = params.appId;
    const current = () => this.client === bot && generation === this.generation;
    bot.on("ready", () => { if (current()) { this.gateway.recordReady(); this.emitGateway(); this.status("connected"); } });
    bot.on("resumed", () => { if (current()) { this.gateway.recordResumed(); this.emitGateway(); this.status("connected"); } });
    bot.on("disconnected", event => { if (current()) { this.gateway.recordDisconnected(event); this.emitGateway(); this.status("connecting", "QQ_RECONNECTING"); } });
    bot.on("error", err => { if (current()) { this.gateway.recordError(err); this.emitGateway(); this.status("error", "QQ_CONNECTION_FAILED"); } });
    bot.on("rawEvent", ctx => { if (current()) { this.gateway.recordRawEvent(ctx?.eventType); this.emitGateway(); } });
    bot.on("interaction", () => { if (current()) { this.gateway.recordInboundFiltered("INTERACTION_CREATE", "interaction_ignored"); this.emitGateway(); } });
    bot.on("message", (_ctx, msg) => {
      if (!current()) return;
      if (!msg || typeof msg !== "object") { this.gateway.recordInboundFiltered("UNKNOWN", "malformed_message"); this.emitGateway(); return; }
      if (msg.senderIsBot) { this.gateway.recordInboundFiltered(msg.rawEventType, "sender_is_bot", msg.kind); this.emitGateway(); return; }
      const chatType = msg.kind === "c2c" ? "c2c" : msg.kind === "group" ? "group" : "";
      if (!chatType) { this.gateway.recordInboundFiltered(msg.rawEventType, "non_group", msg.kind); this.emitGateway(); return; }
      if (chatType === "group" && msg.rawEventType !== "GROUP_AT_MESSAGE_CREATE") { this.gateway.recordInboundFiltered(msg.rawEventType, "unsupported_event_type", msg.kind); this.emitGateway(); return; }
      if (chatType === "c2c" && msg.rawEventType !== "C2C_MESSAGE_CREATE") { this.gateway.recordInboundFiltered(msg.rawEventType, "unsupported_event_type", msg.kind); this.emitGateway(); return; }
      this.gateway.recordInboundForwarded(msg.rawEventType);
      const hasAttachments = Array.isArray(msg.attachments) && msg.attachments.length > 0;
      const targetId = chatType === "c2c" ? msg.senderId : msg.groupOpenid;
      let images = [], attachmentCode = "";
      if (hasAttachments) {
        try { images = imageMetadata(msg.attachments); } catch (error) { attachmentCode = error.code || "IMAGE_FORMAT_UNSUPPORTED"; }
      }
      if (images.length && validMessageId(msg.messageId) && [targetId, msg.senderId].every(x => typeof x === "string" && x.length > 0 && x.length <= 160)) {
        const id = chatType === 'group' ? JSON.stringify([params.appId,targetId,msg.messageId]) : JSON.stringify([params.appId,'c2c',targetId,msg.messageId]);
        const requestId='qq:'+createHash('sha256').update(JSON.stringify(chatType === 'group' ? [this.botId,params.appId,this.sandbox,targetId,msg.messageId] : [this.botId,params.appId,this.sandbox,'c2c',targetId,msg.messageId])).digest('hex');
        if (!this.inboundImages.has(id)) this.inboundImages.set(id, { images, requestId, chatType, targetId, groupId: chatType === "group" ? msg.groupOpenid : undefined, senderId: msg.senderId, messageId: msg.messageId, at: Date.now() });
        if (this.inboundImages.size > 200) this.inboundImages.delete(this.inboundImages.keys().next().value);
      }
      const rawName = typeof msg.senderName === 'string' && msg.senderName.trim()
        ? msg.senderName
        : (typeof msg.raw?.author?.member_nickname === 'string' && msg.raw.author.member_nickname.trim()
          ? msg.raw.author.member_nickname
          : (typeof msg.raw?.author?.username === 'string' ? msg.raw.author.username : ''));
      const senderName = rawName.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
      this.notify("qq/message", { appId: params.appId, sandbox: this.sandbox, epoch: this.epoch, kind: chatType, chatType, rawEventType: msg.rawEventType, senderIsBot: false, ...(chatType === "group" ? { groupId: msg.groupOpenid } : {}), senderId: msg.senderId, ...(senderName ? { senderName } : {}), ...(chatType === "group" ? { mentions: projectMentions(msg.mentions) } : {}), messageId: msg.messageId, timestamp: msg.timestamp, msgIdx: typeof msg.msgIdx === 'string' && msg.msgIdx.trim() && msg.msgIdx.length <= 256 ? msg.msgIdx : undefined, text: msg.content, hasAttachments, imageCount: images.length, attachmentCode });
    });
    this.emitGateway();
    this.status("connecting");
    Promise.resolve().then(() => { if (current()) return bot.start(); }).catch(err => { bot.stop(); if (current()) { this.gateway.recordError(err); this.emitGateway(); this.status("error", "QQ_CONNECTION_FAILED"); } });
    return { connecting: true };
  }
  async prepareImages(params) {
    this.pruneInbound();
    const chatType=params.chatType==='c2c'?'c2c':'group';
    const targetId=chatType==='c2c'?params.senderId:params.groupId;
    const cacheKey=chatType === 'c2c' ? JSON.stringify([params.appId,'c2c',targetId,params.messageId]) : JSON.stringify([params.appId,targetId,params.messageId]);
    const source = this.inboundImages.get(cacheKey);
    if (!this.client || params.appId !== this.appId || !source || source.requestId !== params.requestId || source.chatType !== undefined && source.chatType !== chatType || source.targetId !== undefined && source.targetId !== targetId || source.messageId !== params.messageId || params.epoch !== this.epoch || Date.now() - source.at > 600000) throw fault("IMAGE_EXPIRED", chatType === 'c2c' ? "图片消息已过期或连接已更换，请在私聊重新发送图片。" : "图片消息已过期或连接已更换，请在群里发新的图片提问。");
    if (this.imageTransfer) { if (this.imageTransfer.requestId === params.requestId) return this.imageDescriptor(); throw fault("IMAGE_BUSY", "正在处理另一条图片消息。"); }
    if (this.imageFlight) { if (this.imageFlight.requestId === params.requestId) return this.imageFlight.promise; throw fault("IMAGE_BUSY", "正在下载另一条图片消息。"); }
    const generation = this.generation, flight = { requestId: params.requestId };
    flight.promise = (async () => {
      const images = await this.loadImages(source.images);
      if (generation !== this.generation || !this.client) throw fault("IMAGE_EXPIRED", "连接已更换，请发送新的图片提问。");
      this.imageTransfer = { id: generation + ":" + (++this.transferSequence), requestId: params.requestId, cacheKey, images };
      return this.imageDescriptor();
    })();
    this.imageFlight = flight;
    try { return await flight.promise; } finally { if (this.imageFlight === flight) this.imageFlight = null; }
  }
  imageDescriptor() { const t = this.imageTransfer; return { transferId: t.id, images: t.images.map(i => ({ name: i.name, bytes: i.buffer.length })) }; }
  imageChunk(params) {
    const t = this.imageTransfer, i = t?.images[params.index];
    if (!t || t.id !== params.transferId || !i || !Number.isInteger(params.index) || !Number.isInteger(params.offset) || params.offset < 0 || params.offset >= i.buffer.length || params.offset % (192 * 1024) !== 0) throw fault("IMAGE_TRANSFER_INVALID", "图片传输参数无效或已失效。");
    const end = Math.min(params.offset + 192 * 1024, i.buffer.length);
    return { offset: params.offset, nextOffset: end, base64: i.buffer.subarray(params.offset, end).toString("base64"), done: end === i.buffer.length };
  }
  releaseImages(params) { if (this.imageTransfer?.id === params.transferId) { this.inboundImages.delete(this.imageTransfer.cacheKey); this.imageTransfer = null; } return { released: true }; }
  // Inbound image metadata is only useful for a few minutes; never let the
  // cache grow across a long resident worker session.
  pruneInbound(now = Date.now()) {
    for (const [key, entry] of this.inboundImages) if (now - entry.at > 10 * 60 * 1000) this.inboundImages.delete(key);
  }
  storageCall() {
    if (this.storage !== undefined) return typeof this.storage === 'function' ? this.storage() : this.storage;
    return hostStorage();
  }
  // Prepare-time uploads are side-effect free (srvSendMsg:false). The one-shot
  // handoff copies are always reclaimed here, whether the call succeeds, fails
  // or is blocked by a per-group switch.
  async prepareMedia(params) {
    const handoffs = Array.isArray(params?.cindy_handoff_files) ? params.cindy_handoff_files : [];
    const refs = handoffs.map(file => file?.ref).filter(ref => typeof ref === 'string' && HANDOFF_REF_RE.test(ref));
    for (const ref of refs) this.inFlightHandoffRefs.add(ref);
    const storage = this.storageCall();
    try {
      if (!this.client || params.appId !== this.appId || this.connectionState !== 'connected' || params.epoch !== this.epoch || !!params.sandbox !== !!this.sandbox) throw fault('QQ_NOT_CONNECTED', 'QQ 连接不可用或已更换，未发送。');
      const scope=params.scope==='c2c'?'c2c':'group';
      const targetId=scope==='c2c'?params.senderId:params.groupId;
      if (typeof targetId !== 'string' || !GROUP_ID_RE.test(targetId)) throw fault('INVALID_MEDIA', scope === 'c2c' ? '私聊用户标识无效，未发送。' : '目标群标识无效，未发送。');
      if (!storage) throw fault('STORAGE_UNSUPPORTED', '当前 Cindy 宿主不支持存储读取，未发送图片或文件。');
      const catalog = outboundCatalog({ attachments: params.attachments, cindy_handoff_files: handoffs });
      if (!catalog.count) throw fault('INVALID_MEDIA', '没有可发送的图片或文件。');
      const requestId = typeof params.requestId === 'string' && params.requestId.length <= 160 ? params.requestId : '';
      const { items } = await prepareOutboundMedia({ bot: this.client, scope, targetId, ...(scope === 'group' ? { groupId: params.groupId } : {}), catalog,
        allowImages: params.allowImages === true, allowFiles: params.allowFiles === true, call: storage,
        notify: event => this.notify('qq/progress', { appId: this.appId, requestId, ...event }) });
      return { items };
    } finally {
      await deleteHandoffCopies(storage, refs);
      for (const ref of refs) this.inFlightHandoffRefs.delete(ref);
    }
  }
  async cleanupHandoff(params) {
    const refs = Array.isArray(params?.refs) ? params.refs.filter(ref => typeof ref === 'string' && HANDOFF_REF_RE.test(ref)).slice(0, 16) : [];
    for (const ref of refs) this.inFlightHandoffRefs.add(ref);
    try { return { cleaned: await deleteHandoffCopies(this.storageCall(), refs) }; }
    finally { for (const ref of refs) this.inFlightHandoffRefs.delete(ref); }
  }
  async sweepHandoff(params = {}) {
    this.pruneInbound();
    const maxAgeMs = Number.isSafeInteger(params.maxAgeMs) && params.maxAgeMs >= 10 * 60 * 1000 && params.maxAgeMs <= 86400000 ? params.maxAgeMs : 60 * 60 * 1000;
    return sweepHandoffCopies(this.storageCall(), { inflight: this.inFlightHandoffRefs, now: Date.now(), maxAgeMs });
  }
  async sendGroup(params) {
    if (!this.client || this.appId !== params.appId || this.connectionState !== "connected" || params.epoch !== this.epoch
      || (params.sandbox !== undefined && !!params.sandbox !== !!this.sandbox)) throw fault("QQ_NOT_CONNECTED", "QQ 连接不可用或已更换。");
    if (typeof params.groupId !== "string" || !GROUP_ID_RE.test(params.groupId)
      || typeof params.requestId !== "string" || !REQUEST_ID_RE.test(params.requestId)
      || params.text !== undefined && typeof params.text !== "string") throw fault("INVALID_GROUP_MESSAGE", "主动消息参数不正确。");
    const mentionAll = params.mentionAll === undefined ? false : params.mentionAll;
    if (typeof mentionAll !== "boolean") throw fault("INVALID_GROUP_MESSAGE", "主动消息 @ 参数不正确。");
    const mentionOpenids = [];
    if (params.mentionOpenids !== undefined) {
      if (!Array.isArray(params.mentionOpenids) || params.mentionOpenids.length > 5) throw fault("INVALID_GROUP_MESSAGE", "主动消息 @ 成员数量不能超过 5 人。");
      const seen = new Set();
      for (const raw of params.mentionOpenids) {
        if (typeof raw !== "string" || !GROUP_ID_RE.test(raw)) throw fault("INVALID_GROUP_MESSAGE", "主动消息 @ 成员标识无效。");
        if (!seen.has(raw)) { seen.add(raw); mentionOpenids.push(raw); }
      }
    }
    const hasMentions = mentionAll || mentionOpenids.length > 0;
    const text = params.text ?? "";
    if (text.length > 1800) throw fault("INVALID_GROUP_MESSAGE", "主动消息参数不正确。");
    if (QQ_AT_TAG_RE.test(text)) throw fault("INVALID_GROUP_MESSAGE", "请勿在 text 中直接书写 <qqbot-at-*> 标签。");
    if (hasMentions && !text.trim()) throw fault("INVALID_GROUP_MESSAGE", "@ 群成员或 @全体成员 需同时提供文字内容。");
    const media = normalizeMedia(params.media, "INVALID_GROUP_MESSAGE");
    const items = [...(text.trim() ? [{ kind: "text", text }] : []), ...media];
    if (!items.length) throw fault("INVALID_GROUP_MESSAGE", "请提供文字或至少一个图片/文件。");
    this.proactiveInFlight ??= new Map();
    this.proactiveSends ??= new Map();
    const sandbox = !!this.sandbox;
    const identity = JSON.stringify([text, media.map(item => [item.kind, item.sha256, item.fileName]), ...(hasMentions ? [{ mentionAll, mentionOpenids }] : [])]);
    const live = this.proactiveInFlight.get(params.requestId);
    if (live) {
      if (live.appId !== params.appId || live.sandbox !== sandbox || live.groupId !== params.groupId || live.identity !== identity) throw fault("GROUP_MESSAGE_CONFLICT", "同一主动消息请求已有不同内容。");
      throw fault("QQ_SEND_UNCERTAIN", "主动消息正在发送或结果不确定，请查看目标群。");
    }
    const old = this.proactiveSends.get(params.requestId);
    if (old) {
      if (old.appId !== params.appId || old.sandbox !== sandbox || old.groupId !== params.groupId || old.identity !== identity) throw fault("GROUP_MESSAGE_CONFLICT", "同一主动消息请求已有不同内容。");
      if (old.result) return old.result;
      throw fault("QQ_SEND_UNCERTAIN", "主动消息正在发送或结果不确定，请查看目标群。");
    }
    const bot = this.client, generation = this.generation;
    const record = { appId: params.appId, sandbox, groupId: params.groupId, identity };
    this.proactiveInFlight.set(params.requestId, record);
    const sentItems = [];
    let mentionsApplied, mentionFallback;
    try {
      for (let index = 0; index < items.length; index++) {
        const item = items[index], seq = index + 1;
        // Omitting msgId selects the SDK's POST /v2/groups/{group_openid}/messages
        // proactive path. Plain text keeps sendText for byte-compatible behaviour;
        // mentions use Markdown (msg_type 2) with a single 40054010 plain-text
        // fallback; media uses msg_type 7 with a unique msg_seq per item.
        let result;
        if (item.kind === "text") {
          if (hasMentions) {
            const mentionTags = [
              ...(mentionAll ? ['<qqbot-at-everyone />'] : []),
              ...mentionOpenids.map(id => `<qqbot-at-user id="${id}" />`),
            ];
            const markdownContent = `${mentionTags.join(' ')} ${item.text}`;
            const targetPath = '/v2/groups/' + params.groupId + '/messages';
            try {
              result = await bot.send({
                target: { scope: "group", targetId: params.groupId },
                msgType: 2,
                markdown: { content: markdownContent },
                extra: { msg_seq: seq },
              });
              mentionsApplied = true;
            } catch (textError) {
              if (this.client === bot && generation === this.generation && isUrlRejected(textError, targetPath)) {
                // Markdown channel rejected URL (40054010); retry once as plain text (msg_type=0)
                // without @ because the 4xx markdown attempt was not delivered.
                result = await bot.sendText({ scope: "group", targetId: params.groupId }, item.text);
                mentionsApplied = false;
                mentionFallback = "plain_text_url_rejected";
              } else {
                throw textError;
              }
            }
          } else {
            result = await bot.sendText({ scope: "group", targetId: params.groupId }, item.text);
          }
        } else {
          result = await bot.send({ target: { scope: "group", targetId: params.groupId }, msgType: 7, media: { file_info: item.fileInfo }, extra: { msg_seq: seq } });
        }
        if (this.client !== bot || generation !== this.generation || typeof result?.id !== "string" || !result.id || result.id.length > 512) throw fault("QQ_SEND_UNCERTAIN", "QQ 未确认主动消息发送。");
        sentItems.push(sentDescriptor(item.kind, result));
      }
      record.result = { sent: true, messageId: sentItems[0].messageId,
        ...(sentItems.length > 1 ? { messageIds: sentItems.map(item => item.messageId) } : {}),
        sentItems,
        ...(hasMentions ? { mentionsApplied: mentionsApplied !== false, ...(mentionFallback ? { mentionFallback } : {}) } : {}),
        ...(typeof sentItems[0].timestamp === "string" ? { timestamp: sentItems[0].timestamp } : {}) };
      return record.result;
    } catch (error) {
      // Never forward SDK messages/bodies: they can contain credentials and private request details.
      // Only a rejection of the first item proves nothing was delivered; once a
      // prefix is sent, a later failure must stay uncertain (no duplicate resend).
      const explicit = Number.isInteger(error?.httpStatus) && error.httpStatus >= 400 && error.httpStatus < 500;
      if (sentItems.length === 0 && explicit && this.client === bot && generation === this.generation) {
        const code = Number.isSafeInteger(error.bizCode) && error.bizCode > 0 && error.bizCode < 1e10 ? "QQ_API_" + error.bizCode : "QQ_HTTP_" + error.httpStatus;
        throw fault(code, "QQ 拒绝主动消息，请检查机器人权限、群成员资格和发送配额。");
      }
      throw fault("QQ_SEND_UNCERTAIN", "主动消息发送结果不确定，请查看目标群；不要自动重发。");
    } finally {
      // In-flight entries stay in proactiveInFlight until completion and are never evicted.
      // Only completed records enter the bounded proactiveSends cache.
      this.proactiveInFlight.delete(params.requestId);
      this.proactiveSends.set(params.requestId, record);
      if (this.proactiveSends.size > 200) this.proactiveSends.delete(this.proactiveSends.keys().next().value);
    }
  }

  async sendPrivateNotice(params) {
    if (!this.client || this.appId !== params.appId || this.connectionState !== "connected" || params.epoch !== this.epoch || !!params.sandbox !== !!this.sandbox) {
      throw fault("QQ_NOT_CONNECTED", "所选机器人连接不可用，未发送私聊提醒。");
    }
    if (![params.userId, params.requestId].every(x => typeof x === "string" && x.length > 0 && x.length <= 160) || typeof params.text !== "string") {
      throw fault("INVALID_ADMIN_NOTICE", "私聊提醒参数无效。");
    }
    const text = params.text.trim();
    if (!text || text.length > 600 || QQ_AT_TAG_RE.test(text)) {
      throw fault("INVALID_ADMIN_NOTICE", "私聊提醒正文须为 1 到 600 字纯文本，且不能包含 @ 标签。");
    }
    this.privateNoticeInFlight ??= new Map();
    this.privateNoticeSends ??= new Map();
    const sandbox = !!this.sandbox;
    const live = this.privateNoticeInFlight.get(params.requestId);
    if (live) {
      if (live.appId !== params.appId || live.sandbox !== sandbox || live.userId !== params.userId || live.text !== text) {
        throw fault("ADMIN_NOTICE_CONFLICT", "同一私聊提醒编号已有不同内容。");
      }
      throw fault("QQ_SEND_UNCERTAIN", "私聊提醒正在发送或结果不确定，请核实后再决定。");
    }
    const old = this.privateNoticeSends.get(params.requestId);
    if (old) {
      if (old.appId !== params.appId || old.sandbox !== sandbox || old.userId !== params.userId || old.text !== text) {
        throw fault("ADMIN_NOTICE_CONFLICT", "同一私聊提醒编号已有不同内容。");
      }
      if (old.result) return old.result;
      if (old.rejectedCode) throw fault(old.rejectedCode, "QQ 拒绝私聊主动提醒，请检查配额或机器人权限。");
      throw fault("QQ_SEND_UNCERTAIN", "私聊提醒结果不确定，请核实，不要换编号重发。");
    }
    if (this.privateNoticeSends.size + this.privateNoticeInFlight.size >= 200) {
      for (const [k, v] of this.privateNoticeSends) {
        if (v.result || v.rejectedCode) {
          this.privateNoticeSends.delete(k);
          if (this.privateNoticeSends.size + this.privateNoticeInFlight.size < 200) break;
        }
      }
      if (this.privateNoticeSends.size + this.privateNoticeInFlight.size >= 200) {
        throw fault("ADMIN_NOTICE_INBOX_FULL", "私聊提醒状态缓存已满，未淘汰未决记录，已停止发送。");
      }
    }
    const bot = this.client, generation = this.generation;
    const record = { appId: params.appId, sandbox, userId: params.userId, text };
    this.privateNoticeInFlight.set(params.requestId, record);
    try {
      const result = await bot.sendText({ scope: "c2c", targetId: params.userId }, text);
      if (this.client !== bot || generation !== this.generation || typeof result?.id !== "string" || !result.id || result.id.length > 512) {
        throw fault("QQ_SEND_UNCERTAIN", "QQ 未确认私聊提醒发送。");
      }
      record.result = {
        sent: true,
        messageId: result.id,
        ...(typeof result.timestamp === "string" ? { timestamp: result.timestamp } : {}),
      };
      return record.result;
    } catch (error) {
      if (error?.code === "QQ_SEND_UNCERTAIN") throw error;
      const explicit = Number.isInteger(error?.httpStatus) && error.httpStatus >= 400 && error.httpStatus < 500;
      if (explicit && this.client === bot && generation === this.generation) {
        const code = Number.isSafeInteger(error.bizCode) && error.bizCode > 0 && error.bizCode < 1e10
          ? "QQ_API_" + error.bizCode
          : "QQ_HTTP_" + error.httpStatus;
        record.rejectedCode = code;
        throw fault(code, "QQ 拒绝私聊主动提醒，请检查配额或机器人权限。");
      }
      throw fault("QQ_SEND_UNCERTAIN", "私聊提醒发送结果不确定，请查看私聊，不要自动重发。");
    } finally {
      this.privateNoticeInFlight.delete(params.requestId);
      this.privateNoticeSends.set(params.requestId, record);
    }
  }

  async acknowledge(params) {
    const {appId,sandbox,epoch,groupId,messageId,msgIdx,senderId}=params;
    if(!this.client||this.appId!==appId||this.connectionState!=='connected'||epoch!==this.epoch||!!sandbox!==!!this.sandbox)
      throw fault('QQ_NOT_CONNECTED','原机器人连接已失效，未发送。');
    if(!validMessageId(messageId)||![groupId,senderId].every(x=>typeof x==='string'&&x.length>0&&x.length<=160)
      ||(msgIdx!==undefined&&(typeof msgIdx!=='string'||!msgIdx.trim()||msgIdx.length>256))
      ||(!msgIdx&&!/^[a-zA-Z0-9_-]+$/.test(senderId)))throw fault('INVALID_REPLY','回执目标无效。');
    if(params.text!==undefined&&(typeof params.text!=='string'||params.text.trim().length>1800))throw fault('INVALID_REPLY','回执文案无效。');
    const content=typeof params.text==='string'&&params.text.trim()?params.text.trim():'收到啦，正在处理 👀';
    const result=await this.client.send({
      target:{scope:'group',targetId:groupId,msgId:messageId},
      ...(msgIdx?{msgType:0,content,messageReference:{message_id:msgIdx}}
        :{msgType:2,markdown:{content:`<qqbot-at-user id="${senderId}" /> ${content}`}}),
      extra:{msg_seq:1}
    });
    return {sent:typeof result?.id==='string'&&!!result.id.trim()};
  }

  async commandReply(params) {
    const c2c = params.chatType === 'c2c' || params.scope === 'c2c';
    const targetId = c2c ? params.senderId : params.groupId;
    const { appId, sandbox, epoch, messageId, msgIdx, senderId } = params;
    const text = typeof params.text === 'string' ? params.text.trim() : '';
    const fallbackText = typeof params.fallbackText === 'string' ? params.fallbackText.trim() : '';
    if (!this.client || this.appId !== appId || this.connectionState !== 'connected' || epoch !== this.epoch || !!sandbox !== !!this.sandbox) {
      throw fault('QQ_NOT_CONNECTED', '原机器人连接已失效，未发送。');
    }
    if (!validMessageId(messageId) || ![targetId, senderId].every(x => typeof x === 'string' && x.length > 0 && x.length <= 160)
      || !text || text.length > 1800 || fallbackText.length > 1800
      || (msgIdx !== undefined && (typeof msgIdx !== 'string' || !msgIdx.trim() || msgIdx.length > 256))
      || (!c2c && !msgIdx && !/^[a-zA-Z0-9_-]+$/.test(senderId))) {
      throw fault('INVALID_REPLY', '指令回复参数无效。');
    }
    const bot = this.client, generation = this.generation;
    const target = { scope: c2c ? 'c2c' : 'group', targetId, msgId: messageId };
    const targetPath = c2c ? '/v2/users/' + targetId + '/messages' : '/v2/groups/' + targetId + '/messages';
    const preferMarkdown = !c2c && !msgIdx;
    const sendCmd = (body, useMarkdown) => bot.send({
      target,
      ...(useMarkdown
        ? { msgType: 2, markdown: { content: `<qqbot-at-user id="${senderId}" /> ${body}` } }
        : { msgType: 0, content: body, ...(msgIdx ? { messageReference: { message_id: msgIdx } } : {}) }),
      extra: { msg_seq: 1 },
    });
    let result, usedFallback = false;
    try {
      try {
        result = await sendCmd(text, preferMarkdown);
      } catch (err1) {
        if (preferMarkdown && this.client === bot && generation === this.generation && isUrlRejected(err1, targetPath)) {
          result = await sendCmd(text, false);
        } else {
          throw err1;
        }
      }
    } catch (err2) {
      if (fallbackText && fallbackText !== text && this.client === bot && generation === this.generation && isUrlRejected(err2, targetPath)) {
        try {
          usedFallback = true;
          result = await sendCmd(fallbackText, false);
        } catch (err3) {
          if (this.client !== bot || generation !== this.generation) return { sent: false, outcome: 'uncertain', code: 'QQ_SEND_UNCERTAIN' };
          const out = rejectedMessage(err3, targetPath);
          return out.outcome === 'rejected' ? { sent: false, outcome: 'rejected', code: out.code } : { sent: false, outcome: 'uncertain', code: 'QQ_SEND_UNCERTAIN' };
        }
      } else {
        if (this.client !== bot || generation !== this.generation) return { sent: false, outcome: 'uncertain', code: 'QQ_SEND_UNCERTAIN' };
        const out = rejectedMessage(err2, targetPath);
        return out.outcome === 'rejected' ? { sent: false, outcome: 'rejected', code: out.code } : { sent: false, outcome: 'uncertain', code: 'QQ_SEND_UNCERTAIN' };
      }
    }
    if (this.client !== bot || generation !== this.generation || typeof result?.id !== 'string' || !result.id.trim() || result.id.length > 512) {
      return { sent: false, outcome: 'uncertain', code: 'QQ_SEND_UNCERTAIN' };
    }
    return { sent: true, messageId: result.id, ...(usedFallback ? { fallback: 'pickup_code' } : {}) };
  }

  reply(params) {return this.sendFinal(params,'reply');}
  finalActive(params) {return this.sendFinal(params,'active');}
  async sendFinal(params,stage) {
    const c2c=params.chatType==='c2c'||params.scope==='c2c';
    const targetId=c2c?params.senderId:params.groupId;
    const requireTargetMention=params.requireTargetMention===true;
    if(!this.client||this.appId!==params.appId||this.connectionState!=='connected'||params.epoch!==this.epoch||!!params.sandbox!==!!this.sandbox)throw fault('QQ_NOT_CONNECTED','原机器人连接已失效，未发送。');
    if(!validMessageId(params.messageId)||![targetId,params.requestId].every(x=>typeof x==='string'&&x.length>0&&x.length<=160)||params.text!==undefined&&typeof params.text!=='string'||(params.text??'').length>1800||params.msgIdx!==undefined&&(typeof params.msgIdx!=='string'||!params.msgIdx||params.msgIdx.length>256))throw fault('INVALID_REPLY','原请求或最终答案无效。');
    if(requireTargetMention&&(typeof params.senderId!=='string'||params.senderId.length>160||!/^[a-zA-Z0-9_-]+$/.test(params.senderId)))throw fault('INVALID_REPLY','/btw 回复目标成员时缺少有效的目标成员标识，未发送。');
    const text=params.text??'';
    const media=normalizeMedia(params.media,'INVALID_REPLY');
    const items=[...(text.trim()?[{kind:'text',text}]:[]),...media];
    if(!items.length)throw fault('INVALID_REPLY','原请求或最终答案无效。');
    const fromIndex=params.fromIndex===undefined?0:params.fromIndex;
    if(!Number.isSafeInteger(fromIndex)||fromIndex<0||fromIndex>=items.length)throw fault('INVALID_REPLY','原请求或最终答案无效。');
    if(requireTargetMention&&fromIndex===0&&items[0]?.kind!=='text')throw fault('INVALID_REPLY','/btw 回复目标成员时必须包含文字以 @ 目标成员。');
    this.finalRecords??=new Map();
    // The signature covers the whole logical message set, not just the items
    // still pending after a passive rejection, so both stages stay one record.
    const signature=JSON.stringify([params.appId,!!params.sandbox,c2c?'c2c':'group',targetId,params.messageId,text,params.msgIdx,params.senderId,requireTargetMention,media.map(item=>[item.kind,item.sha256,item.fileName])]);
    const recordKey=JSON.stringify([params.requestId,params.replySeq||1]);
    let record=this.finalRecords.get(recordKey);
    if(record&&record.signature!==signature)throw fault('FINAL_CONFLICT','同一请求已有不同最终答案。');
    if(!record){
      if(stage!=='reply')throw fault('FINAL_STATE_REQUIRED','没有本次明确被动失败记录，未主动发送。');
      // Durable main-process intents remain the authority across cache eviction
      // and process restart. Only confirmed terminal records leave this cache;
      // in-flight/unknown or passive-only rejected records stay claimed.
      if(this.finalRecords.size>=200)for(const [key,old]of this.finalRecords)if(old.reply?.sent||old.reply?.terminal||old.active?.sent||old.active?.outcome==='rejected'){this.finalRecords.delete(key);if(this.finalRecords.size<200)break;}
      if(this.finalRecords.size>=200)throw fault('FINAL_INBOX_FULL','发送记录已满，未删除未知回执。');
      record={signature};this.finalRecords.set(recordKey,record);
    }
    if(stage==='active'&&(record.reply?.outcome!=='rejected'||record.reply?.terminal))throw fault('FINAL_STATE_REQUIRED','被动结果未明确拒绝或不可主动补发，未主动发送。');
    if(record[stage])return record[stage];
    record[stage]={sent:false,outcome:'uncertain',code:'QQ_SEND_UNCERTAIN'};
    const bot=this.client,generation=this.generation,startSeq=params.replySeq||1,sentItems=[];
    const target={scope:c2c?'c2c':'group',targetId,...(stage==='reply'?{msgId:params.messageId}:{})};
    const settleUncertain=()=>{record[stage]={sent:false,outcome:'uncertain',code:'QQ_SEND_UNCERTAIN',sentItems};return record[stage];};
    let markdownPath=false,usedPlainFallback=false;
    try {
      for(let index=fromIndex;index<items.length;index++){
        const item=items[index],seq=startSeq+index;
        let result;
        if(item.kind==='text'){
          const targetPath=c2c?'/v2/users/'+targetId+'/messages':'/v2/groups/'+params.groupId+'/messages';
          const preferMarkdown=!c2c&&!!params.senderId;
          if(preferMarkdown)markdownPath=true;
          const buildTextPayload=useMarkdown=>({target,...(useMarkdown?{msgType:2,markdown:{content:'<qqbot-at-user id="'+params.senderId+'" /> '+item.text}}:{msgType:0,content:item.text}),...(params.msgIdx&&(c2c?stage==='reply':stage==='reply'||!params.senderId)?{messageReference:{message_id:params.msgIdx}}:{}),extra:{msg_seq:seq}});
          try {
            result=await bot.send(buildTextPayload(preferMarkdown));
          } catch(textError) {
            if(preferMarkdown&&this.client===bot&&generation===this.generation&&isUrlRejected(textError,targetPath)){
              // /btw replies must always @ the target member; never downgrade to plain text for them.
              if(requireTargetMention)throw textError;
              // Markdown channel rejected URL (40054010); retry once as plain text (msg_type=0)
              // on the same msg_seq because the 4xx markdown attempt was not delivered.
              result=await bot.send(buildTextPayload(false));
              usedPlainFallback=true;
            } else {
              throw textError;
            }
          }
        } else {
          // Rich media intentionally omits message_reference; QQ may reject it.
          result=await bot.send({target,msgType:7,media:{file_info:item.fileInfo},extra:{msg_seq:seq}});
        }
        if(this.client!==bot||generation!==this.generation||typeof result?.id!=='string'||!result.id.trim()||result.id.length>512)return settleUncertain();
        const refIdx=item.kind==='text'?result.ext_info?.ref_idx:undefined;
        sentItems.push({kind:item.kind,messageId:result.id,...(typeof refIdx==='string'&&refIdx.trim()&&refIdx.length<=256?{refIdx}:{}),...(typeof result.timestamp==='string'?{timestamp:result.timestamp}:{})});
      }
      const lastRef=sentItems.map(item=>item.refIdx).filter(Boolean).at(-1);
      record[stage]={sent:true,messageId:sentItems[0].messageId,...(sentItems.length>1?{messageIds:sentItems.map(item=>item.messageId)}:{}),sentItems,...(markdownPath?{mentionsApplied:!usedPlainFallback}:{}),...(lastRef?{refIdx:lastRef}:{})};return record[stage];
    } catch(error) {
      if(this.client!==bot||generation!==this.generation)return settleUncertain();
      const outcome=rejectedMessage(error,c2c?'/v2/users/'+targetId+'/messages':'/v2/groups/'+params.groupId+'/messages');
      // A trusted rejection stops at the failed index; only items still
      // unsent (remainingFrom) may be retried proactively by the caller unless
      // the rejection itself is terminal (e.g. 40054010 URL block).
      if(outcome.outcome==='rejected'){record[stage]={sent:false,outcome:'rejected',code:outcome.code,...(outcome.terminal?{terminal:true}:{}),sentItems,remainingFrom:fromIndex+sentItems.length};return record[stage];}
      return settleUncertain();
    }
  }

}
