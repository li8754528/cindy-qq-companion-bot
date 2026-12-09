import { fault } from "./controller.mjs";
import { imageMetadata, downloadImages } from "./images.mjs";
import { rejectedMessage } from './delivery-policy.mjs';
import { HANDOFF_REF_RE, outboundCatalog } from './attachments.mjs';
import { deleteHandoffCopies, HandoffInFlight, hostStorage, prepareOutboundMedia, sweepHandoffCopies } from './outbound-media.mjs';
import { createHash } from 'node:crypto';
const quietLogger = { info() {}, error() {}, warn() {}, debug() {} };
const GROUP_ID_RE = /^[A-Za-z0-9_-]{1,160}$/;
const REQUEST_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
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
  constructor(makeBot, notify, loadImages = downloadImages, storage, inFlightHandoffRefs) { this.makeBot = makeBot; this.notify = notify; this.loadImages = loadImages; this.storage = storage; this.client = null; this.appId = ""; this.generation = 0; this.sent = new Map(); this.sending = new Map(); this.epoch = null; this.inboundImages = new Map(); this.imageTransfer = null; this.imageFlight = null; this.transferSequence = 0; this.inFlightHandoffRefs = inFlightHandoffRefs ?? new HandoffInFlight(); }
  status(state, code = "") { this.connectionState = state; this.connectionCode = code; this.notify("qq/status", { state, ...(code ? { code } : {}), epoch: this.epoch }); }
  disconnect() { const old = this.client; this.client = null; this.appId = ""; this.generation++; this.inboundImages.clear(); this.imageTransfer = null; old?.stop(); this.status("idle"); return { disconnected: true }; }
  connect(params, secret) {
    this.disconnect();
    if (!/^\d{4,30}$/.test(params.appId) || typeof secret !== "string" || !secret) throw fault("QQ_SECRET_REQUIRED", "请在插件设置里保存 AppID 和 AppSecret。");
    const generation = this.generation;
    this.epoch = params.epoch;
    this.sandbox = params.sandbox === true;
    this.botId = params.botId || 'bot1';
    const bot = this.makeBot({ appId: params.appId, appSecret: secret, intents: 1 << 25, markdownSupport: false, logger: quietLogger, ...(params.sandbox ? { baseUrl: "https://sandbox.api.sgroup.qq.com" } : {}) });
    this.client = bot; this.appId = params.appId;
    const current = () => this.client === bot && generation === this.generation;
    bot.on("ready", () => { if (current()) this.status("connected"); });
    bot.on("resumed", () => { if (current()) this.status("connected"); });
    bot.on("disconnected", () => { if (current()) this.status("connecting", "QQ_RECONNECTING"); });
    bot.on("error", () => { if (current()) this.status("error", "QQ_CONNECTION_FAILED"); });
    bot.on("message", (_ctx, msg) => {
      if (!current() || msg.kind !== "group" || msg.rawEventType !== "GROUP_AT_MESSAGE_CREATE" || msg.senderIsBot) return;
      const hasAttachments = Array.isArray(msg.attachments) && msg.attachments.length > 0;
      let images = [], attachmentCode = "";
      if (hasAttachments) {
        try { images = imageMetadata(msg.attachments); } catch (error) { attachmentCode = error.code || "IMAGE_FORMAT_UNSUPPORTED"; }
      }
      if (images.length && [msg.messageId, msg.groupOpenid, msg.senderId].every(x => typeof x === "string" && x.length > 0 && x.length <= 160)) {
        const id = JSON.stringify([params.appId,msg.groupOpenid,msg.messageId]);
        const requestId='qq:'+createHash('sha256').update(JSON.stringify([this.botId,params.appId,this.sandbox,msg.groupOpenid,msg.messageId])).digest('hex');
        if (!this.inboundImages.has(id)) this.inboundImages.set(id, { images, requestId, groupId: msg.groupOpenid, messageId: msg.messageId, at: Date.now() });
        if (this.inboundImages.size > 200) this.inboundImages.delete(this.inboundImages.keys().next().value);
      }
      this.notify("qq/message", { appId: params.appId, kind: "group", rawEventType: msg.rawEventType, senderIsBot: false, groupId: msg.groupOpenid, senderId: msg.senderId, messageId: msg.messageId, timestamp: msg.timestamp, msgIdx: typeof msg.msgIdx === 'string' && msg.msgIdx.trim() && msg.msgIdx.length <= 256 ? msg.msgIdx : undefined, text: msg.content, hasAttachments, imageCount: images.length, attachmentCode });
    });
    this.status("connecting");
    Promise.resolve().then(() => { if (current()) return bot.start(); }).catch(() => { bot.stop(); if (current()) this.status("error", "QQ_CONNECTION_FAILED"); });
    return { connecting: true };
  }
  async prepareImages(params) {
    this.pruneInbound();
    const cacheKey=JSON.stringify([params.appId,params.groupId,params.messageId]);
    const source = this.inboundImages.get(cacheKey);
    if (!this.client || params.appId !== this.appId || !source || source.requestId !== params.requestId || source.groupId !== params.groupId || source.messageId !== params.messageId || params.epoch !== this.epoch || Date.now() - source.at > 600000) throw fault("IMAGE_EXPIRED", "图片消息已过期或连接已更换，请在群里发新的图片提问。");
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
      if (typeof params.groupId !== 'string' || !GROUP_ID_RE.test(params.groupId)) throw fault('INVALID_MEDIA', '目标群标识无效，未发送。');
      if (!storage) throw fault('STORAGE_UNSUPPORTED', '当前 Cindy 宿主不支持存储读取，未发送图片或文件。');
      const catalog = outboundCatalog({ attachments: params.attachments, cindy_handoff_files: handoffs });
      if (!catalog.count) throw fault('INVALID_MEDIA', '没有可发送的图片或文件。');
      const requestId = typeof params.requestId === 'string' && params.requestId.length <= 160 ? params.requestId : '';
      const { items } = await prepareOutboundMedia({ bot: this.client, groupId: params.groupId, catalog,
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
    if (!this.client || this.appId !== params.appId || this.connectionState !== "connected" || params.epoch !== this.epoch) throw fault("QQ_NOT_CONNECTED", "QQ 连接不可用或已更换。");
    if (typeof params.groupId !== "string" || !GROUP_ID_RE.test(params.groupId)
      || typeof params.requestId !== "string" || !REQUEST_ID_RE.test(params.requestId)
      || params.text !== undefined && typeof params.text !== "string") throw fault("INVALID_GROUP_MESSAGE", "主动消息参数不正确。");
    const text = params.text ?? "";
    if (text.length > 1800) throw fault("INVALID_GROUP_MESSAGE", "主动消息参数不正确。");
    const media = normalizeMedia(params.media, "INVALID_GROUP_MESSAGE");
    const items = [...(text.trim() ? [{ kind: "text", text }] : []), ...media];
    if (!items.length) throw fault("INVALID_GROUP_MESSAGE", "请提供文字或至少一个图片/文件。");
    this.proactiveSends ??= new Map();
    const identity = JSON.stringify([text, media.map(item => [item.kind, item.sha256, item.fileName])]);
    const old = this.proactiveSends.get(params.requestId);
    if (old) {
      if (old.appId !== params.appId || old.groupId !== params.groupId || old.identity !== identity) throw fault("GROUP_MESSAGE_CONFLICT", "同一主动消息请求已有不同内容。");
      if (old.result) return old.result;
      throw fault("QQ_SEND_UNCERTAIN", "主动消息正在发送或结果不确定，请查看目标群。");
    }
    const bot = this.client, generation = this.generation;
    const record = { appId: params.appId, groupId: params.groupId, identity };
    this.proactiveSends.set(params.requestId, record);
    const sentItems = [];
    try {
      for (let index = 0; index < items.length; index++) {
        const item = items[index], seq = index + 1;
        // Omitting msgId selects the SDK's POST /v2/groups/{group_openid}/messages
        // proactive path. Text keeps sendText for byte-compatible behaviour;
        // media uses msg_type 7 with a unique msg_seq per item.
        const result = item.kind === "text"
          ? await bot.sendText({ scope: "group", targetId: params.groupId }, item.text)
          : await bot.send({ target: { scope: "group", targetId: params.groupId }, msgType: 7, media: { file_info: item.fileInfo }, extra: { msg_seq: seq } });
        if (this.client !== bot || generation !== this.generation || typeof result?.id !== "string" || !result.id || result.id.length > 512) throw fault("QQ_SEND_UNCERTAIN", "QQ 未确认主动消息发送。");
        sentItems.push(sentDescriptor(item.kind, result));
      }
      record.result = { sent: true, messageId: sentItems[0].messageId, ...(sentItems.length > 1 ? { messageIds: sentItems.map(item => item.messageId) } : {}), sentItems, ...(typeof sentItems[0].timestamp === "string" ? { timestamp: sentItems[0].timestamp } : {}) };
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
      // Payloads stay in memory only. Durable deduplication lives in the separate proactive outbox.
      if (this.proactiveSends.size > 200) this.proactiveSends.delete(this.proactiveSends.keys().next().value);
    }
  }

  reply(params) {return this.sendFinal(params,'reply');}
  finalActive(params) {return this.sendFinal(params,'active');}
  async sendFinal(params,stage) {
    if(!this.client||this.appId!==params.appId||this.connectionState!=='connected'||params.epoch!==this.epoch||!!params.sandbox!==!!this.sandbox)throw fault('QQ_NOT_CONNECTED','原机器人连接已失效，未发送。');
    if(![params.groupId,params.messageId,params.requestId].every(x=>typeof x==='string'&&x.length>0&&x.length<=160)||params.text!==undefined&&typeof params.text!=='string'||(params.text??'').length>1800||params.msgIdx!==undefined&&(typeof params.msgIdx!=='string'||!params.msgIdx||params.msgIdx.length>256))throw fault('INVALID_REPLY','原请求或最终答案无效。');
    const text=params.text??'';
    const media=normalizeMedia(params.media,'INVALID_REPLY');
    const items=[...(text.trim()?[{kind:'text',text}]:[]),...media];
    if(!items.length)throw fault('INVALID_REPLY','原请求或最终答案无效。');
    const fromIndex=params.fromIndex===undefined?0:params.fromIndex;
    if(!Number.isSafeInteger(fromIndex)||fromIndex<0||fromIndex>=items.length)throw fault('INVALID_REPLY','原请求或最终答案无效。');
    this.finalRecords??=new Map();
    // The signature covers the whole logical message set, not just the items
    // still pending after a passive rejection, so both stages stay one record.
    const signature=JSON.stringify([params.appId,!!params.sandbox,params.groupId,params.messageId,text,params.msgIdx,params.senderId,media.map(item=>[item.kind,item.sha256,item.fileName])]);
    const recordKey=JSON.stringify([params.requestId,params.replySeq||1]);
    let record=this.finalRecords.get(recordKey);
    if(record&&record.signature!==signature)throw fault('FINAL_CONFLICT','同一请求已有不同最终答案。');
    if(!record){
      if(stage!=='reply')throw fault('FINAL_STATE_REQUIRED','没有本次明确被动失败记录，未主动发送。');
      // Durable main-process intents remain the authority across cache eviction
      // and process restart. Only confirmed terminal records leave this cache;
      // in-flight/unknown or passive-only rejected records stay claimed.
      if(this.finalRecords.size>=200)for(const [key,old]of this.finalRecords)if(old.reply?.sent||old.active?.sent||old.active?.outcome==='rejected'){this.finalRecords.delete(key);if(this.finalRecords.size<200)break;}
      if(this.finalRecords.size>=200)throw fault('FINAL_INBOX_FULL','发送记录已满，未删除未知回执。');
      record={signature};this.finalRecords.set(recordKey,record);
    }
    if(stage==='active'&&record.reply?.outcome!=='rejected')throw fault('FINAL_STATE_REQUIRED','被动结果未明确拒绝，未主动补发。');
    if(record[stage])return record[stage];
    record[stage]={sent:false,outcome:'uncertain',code:'QQ_SEND_UNCERTAIN'};
    const bot=this.client,generation=this.generation,startSeq=params.replySeq||1,sentItems=[];
    const settleUncertain=()=>{record[stage]={sent:false,outcome:'uncertain',code:'QQ_SEND_UNCERTAIN',sentItems};return record[stage];};
    try {
      for(let index=fromIndex;index<items.length;index++){
        const item=items[index],seq=startSeq+index;
        let result;
        if(item.kind==='text'){
          result=await bot.send({target:{scope:'group',targetId:params.groupId,...(stage==='reply'?{msgId:params.messageId}:{})},...(params.senderId?{msgType:2,markdown:{content:`<qqbot-at-user id="${params.senderId}" /> ${item.text}`}}:{msgType:0,content:item.text}),...(params.msgIdx && (stage==="reply" || !params.senderId)?{messageReference:{message_id:params.msgIdx}}:{}),extra:{msg_seq:seq}});
        } else {
          // Rich media intentionally omits message_reference; QQ may reject it.
          result=await bot.send({target:{scope:'group',targetId:params.groupId,...(stage==='reply'?{msgId:params.messageId}:{})},msgType:7,media:{file_info:item.fileInfo},extra:{msg_seq:seq}});
        }
        if(this.client!==bot||generation!==this.generation||typeof result?.id!=='string'||!result.id.trim()||result.id.length>512)return settleUncertain();
        const refIdx=item.kind==='text'?result.ext_info?.ref_idx:undefined;
        sentItems.push({kind:item.kind,messageId:result.id,...(typeof refIdx==='string'&&refIdx.trim()&&refIdx.length<=256?{refIdx}:{}),...(typeof result.timestamp==='string'?{timestamp:result.timestamp}:{})});
      }
      const lastRef=sentItems.map(item=>item.refIdx).filter(Boolean).at(-1);
      record[stage]={sent:true,messageId:sentItems[0].messageId,...(sentItems.length>1?{messageIds:sentItems.map(item=>item.messageId)}:{}),sentItems,...(lastRef?{refIdx:lastRef}:{})};return record[stage];
    } catch(error) {
      if(this.client!==bot||generation!==this.generation)return settleUncertain();
      const outcome=rejectedMessage(error,'/v2/groups/'+params.groupId+'/messages');
      // A trusted rejection stops at the failed index; only items still
      // unsent (remainingFrom) may be retried proactively by the caller.
      if(outcome.outcome==='rejected'){record[stage]={sent:false,outcome:'rejected',code:outcome.code,sentItems,remainingFrom:fromIndex+sentItems.length};return record[stage];}
      return settleUncertain();
    }
  }
}
