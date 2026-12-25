import { QQClientBridge } from "./qq-client.mjs";
import { BOT_IDS, connectMethod, secretKey } from "./config.mjs";
import { fault } from "./controller.mjs";
import { HANDOFF_REF_RE, outboundCatalog } from "./attachments.mjs";
import { deleteHandoffCopies, HandoffInFlight, hostStorage } from "./outbound-media.mjs";
import { LanFileServer } from "./lan-server.mjs";
import { readProposalsFromProjects } from "./doc-status.mjs";
export class QQBotFleet {
  constructor(makeBot, notify, loadImages, storage, lanOptions) {
    // Storage is plugin-wide, so in-flight handoff refs must be shared across
    // every bot bridge or a sweep through bot1 could delete bot2's live copy.
    this.notify = notify;
    this.storage = storage;
    this.inFlightHandoffRefs = new HandoffInFlight();
    this.lanServer = new LanFileServer(lanOptions);
    this.bridges = new Map(BOT_IDS.map(id => [id, new QQClientBridge(makeBot, (method, params) => notify(method, { ...params, botId: id }), loadImages, storage, this.inFlightHandoffRefs)]));
  }
  storageCall() {
    if (this.storage !== undefined) return typeof this.storage === "function" ? this.storage() : this.storage;
    return hostStorage();
  }
  async publishLanFiles(params = {}) {
    const handoffs = Array.isArray(params?.cindy_handoff_files) ? params.cindy_handoff_files : [];
    const refs = handoffs.map(file => file?.ref).filter(ref => typeof ref === "string" && HANDOFF_REF_RE.test(ref));
    for (const ref of refs) this.inFlightHandoffRefs.add(ref);
    const storage = this.storageCall();
    try {
      if (!storage) throw fault("STORAGE_UNSUPPORTED", "当前 Cindy 宿主不支持存储读取，未能发布内网下载文件。");
      const catalog = outboundCatalog({ attachments: params.attachments, cindy_handoff_files: handoffs });
      if (!catalog.count) throw fault("INVALID_MEDIA", "没有可发布的文件。");
      const requestId = typeof params.requestId === "string" && params.requestId.length <= 160 ? params.requestId : "";
      return await this.lanServer.publishFromCatalog({
        botId: params.botId,
        groupOpenid: params.groupId,
        groupLabel: typeof params.groupLabel === "string" ? params.groupLabel : "",
        catalog,
        call: storage,
        notify: event => this.notify?.("qq/progress", { requestId, ...event }),
        note: params.note,
        retentionDays: params.retentionDays,
        requestId,
        uploadedBy: params.uploadedBy,
      });
    } finally {
      await deleteHandoffCopies(storage, refs);
      for (const ref of refs) this.inFlightHandoffRefs.delete(ref);
    }
  }
  async request(method, params = {}, secrets = {}) {
    // Sweeps cover every bridge's caches, LAN server expirations and the shared in-flight set.
    if (method === "qq/sweep-handoff") return this.sweepHandoff(params);
    if (method === "lan/configure") return this.lanServer.configure(params);
    if (method === "lan/status") return this.lanServer.statusSnapshot();
    if (method === "lan/publish") return this.publishLanFiles(params);
    if (method === "lan/list") return this.lanServer.listGroupFiles(params);
    if (method === "lan/delete") return this.lanServer.deleteFile(params);
    if (method === "lan/clear-group") return this.lanServer.clearGroupFiles(params);
    if (method === "lan/rotate-token") return this.lanServer.rotateGroupToken(params);
    if (method === "doc/list") return readProposalsFromProjects(params);
    const connectId = BOT_IDS.find(id => connectMethod(id) === method);
    const id = connectId || params.botId || "bot1", b = this.bridges.get(id);
    if (!b || (connectId && params.botId && params.botId !== connectId)) throw fault("BOT_CONFIG_INVALID", "机器人编号无效。");
    if (connectId) {
      if ([...this.bridges.entries()].some(([other, client]) => other !== id && client.appId && client.appId === params.appId)) throw fault("BOT_APP_DUPLICATE", "同一机器人已连接。");
      return b.connect(params, secrets[secretKey(id)]);
    }
    if (method === "qq/disconnect") return b.disconnect();
    if (method === "qq/ack") return b.acknowledge(params);
    if (method === "qq/command-reply") return b.commandReply(params);
    if (method === "qq/reply") return b.reply(params);
    if (method === 'qq/final-active') return b.finalActive(params);
    if (method === "qq/send-group") return b.sendGroup(params);
    if (method === "qq/send-private-notice") return b.sendPrivateNotice(params);
    if (method === "qq/images") return b.prepareImages(params);
    if (method === "qq/image-chunk") return b.imageChunk(params);
    if (method === "qq/images-release") return b.releaseImages(params);
    // Storage maintenance is plugin-wide; it works without an active bot
    // connection so startup sweeps never depend on QQ connectivity.
    if (method === "qq/prepare-media") return b.prepareMedia(params);
    if (method === "qq/cleanup-handoff") return b.cleanupHandoff(params);
    if (method === "qq/status") return { connected: b.client !== null, appId: b.appId, ...(params.health ? { state: b.connectionState || "idle", code: b.connectionCode || "", epoch: b.epoch, gateway: b.gatewaySnapshot() } : {}) };
    throw fault("METHOD_NOT_FOUND", "不支持的方法。");
  }
  gatewaySnapshots() {
    const bots = {};
    for (const [id, b] of this.bridges) {
      if (b.client !== null || b.lastGatewayAppId) {
        bots[id] = { epoch: b.epoch, gateway: b.gatewaySnapshot() };
      }
    }
    return bots;
  }
  async sweepHandoff(params = {}) {
    for (const bridge of this.bridges.values()) bridge.pruneInbound();
    try { this.lanServer.sweep(); } catch {}
    const bridge = this.bridges.get("bot1");
    return bridge ? bridge.sweepHandoff(params) : { swept: 0 };
  }
  disconnect() {
    for (const b of this.bridges.values()) b.disconnect();
    void this.lanServer.close().catch(() => {});
  }
}
