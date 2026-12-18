import { QQClientBridge } from "./qq-client.mjs";
import { BOT_IDS, connectMethod, secretKey } from "./config.mjs";
import { fault } from "./controller.mjs";
import { HandoffInFlight } from "./outbound-media.mjs";
export class QQBotFleet {
  constructor(makeBot, notify, loadImages, storage) {
    // Storage is plugin-wide, so in-flight handoff refs must be shared across
    // every bot bridge or a sweep through bot1 could delete bot2's live copy.
    this.inFlightHandoffRefs = new HandoffInFlight();
    this.bridges = new Map(BOT_IDS.map(id => [id, new QQClientBridge(makeBot, (method, params) => notify(method, { ...params, botId: id }), loadImages, storage, this.inFlightHandoffRefs)]));
  }
  async request(method, params = {}, secrets = {}) {
    // Sweeps cover every bridge's caches and the shared in-flight set.
    if (method === "qq/sweep-handoff") return this.sweepHandoff(params);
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
    const bridge = this.bridges.get("bot1");
    return bridge ? bridge.sweepHandoff(params) : { swept: 0 };
  }
  disconnect() { for (const b of this.bridges.values()) b.disconnect(); }
}
