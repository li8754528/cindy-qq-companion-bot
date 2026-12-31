(() => {
  // src/config.mjs
  var BOT_IDS = ["bot1", "bot2", "bot3", "bot4"];
  var DEFAULT_LAN_PORT = 18765;
  var DEFAULT_LAN_RETENTION_DAYS = 7;
  var DEFAULT_WAKEUP_THRESHOLD_MINUTES = 60;
  var secretKey = (id) => id === "bot1" ? "qq_app_secret" : "qq_app_secret_" + id.slice(3);
  var connectMethod = (id) => id === "bot1" ? "qq/connect" : "qq/connect/" + id.slice(3);
  var invalid = (message) => {
    throw Object.assign(new Error(message), { code: "BOT_CONFIG_INVALID" });
  };
  function wakeupNoticeFrom(raw) {
    if (raw == null) return { enabled: true, thresholdMinutes: DEFAULT_WAKEUP_THRESHOLD_MINUTES };
    if (typeof raw !== "object" || Array.isArray(raw)) invalid("\u505C\u673A\u5524\u9192\u64AD\u62A5\u914D\u7F6E\u65E0\u6548\u3002");
    if (raw.enabled !== void 0 && typeof raw.enabled !== "boolean") invalid("\u505C\u673A\u5524\u9192\u64AD\u62A5\u603B\u5F00\u5173\u65E0\u6548\u3002");
    const thresholdMinutes = raw.thresholdMinutes === void 0 ? DEFAULT_WAKEUP_THRESHOLD_MINUTES : raw.thresholdMinutes;
    if (!Number.isInteger(thresholdMinutes) || thresholdMinutes < 10 || thresholdMinutes > 1440) {
      invalid("\u505C\u673A\u5524\u9192\u95F4\u9694\u987B\u4E3A 10 \u5230 1440 \u4E4B\u95F4\u7684\u6574\u6570\u5206\u949F\u3002");
    }
    return {
      enabled: raw.enabled !== false,
      thresholdMinutes
    };
  }
  function lanDownloadFrom(raw) {
    if (raw == null) return { enabled: true, port: DEFAULT_LAN_PORT, publicHost: "", retentionDays: DEFAULT_LAN_RETENTION_DAYS };
    if (typeof raw !== "object" || Array.isArray(raw)) invalid("\u5185\u7F51\u4E0B\u8F7D\u914D\u7F6E\u65E0\u6548\u3002");
    if (raw.enabled !== void 0 && typeof raw.enabled !== "boolean") invalid("\u5185\u7F51\u4E0B\u8F7D\u603B\u5F00\u5173\u65E0\u6548\u3002");
    const port = raw.port === void 0 ? DEFAULT_LAN_PORT : raw.port;
    if (!Number.isInteger(port) || port < 1024 || port > 65535) invalid("\u5185\u7F51\u4E0B\u8F7D\u7AEF\u53E3\u987B\u4E3A 1024 \u5230 65535 \u4E4B\u95F4\u7684\u6574\u6570\u3002");
    const retentionDays = raw.retentionDays === void 0 ? DEFAULT_LAN_RETENTION_DAYS : raw.retentionDays;
    if (!Number.isInteger(retentionDays) || retentionDays < 0 || retentionDays > 30) invalid("\u6587\u4EF6\u4FDD\u7559\u5929\u6570\u987B\u4E3A 0 \u5230 30 \u4E4B\u95F4\u7684\u6574\u6570\uFF080 \u8868\u793A\u6C38\u4E45\u6709\u6548\uFF09\u3002");
    if (raw.publicHost !== void 0 && typeof raw.publicHost !== "string") invalid("\u5BF9\u5916\u8BBF\u95EE\u5730\u5740\u65E0\u6548\u3002");
    const publicHost = typeof raw.publicHost === "string" ? raw.publicHost.trim() : "";
    if (publicHost.length > 253 || /[\s/\\?#@\u0000-\u001f\u007f]/.test(publicHost) || publicHost.includes(":") && !/^[0-9a-fA-F:]+$/.test(publicHost)) {
      invalid("\u5BF9\u5916\u8BBF\u95EE\u5730\u5740\u683C\u5F0F\u65E0\u6548\uFF0C\u8BF7\u4EC5\u586B\u5199 IP \u6216\u4E3B\u673A\u540D\uFF08\u4E0D\u542B\u534F\u8BAE\u548C\u7AEF\u53E3\uFF09\u3002");
    }
    return {
      enabled: raw.enabled !== false,
      port,
      publicHost,
      retentionDays
    };
  }
  function idleMinutesFrom(value = 120) {
    if (!Number.isInteger(value) || value < 5 || value > 1200) invalid("\u4F1A\u8BDD\u65F6\u957F\u987B\u4E3A 5 \u5230 1200 \u4E4B\u95F4\u7684\u6574\u6570\u5206\u949F\u3002");
    return value;
  }
  function waitAttentionMinutesFrom(value = 20) {
    if (!Number.isInteger(value) || value < 10 || value > 60) invalid("\u7B49\u5F85\u63D0\u9192\u65F6\u957F\u987B\u4E3A 10 \u5230 60 \u4E4B\u95F4\u7684\u6574\u6570\u5206\u949F\u3002");
    return value;
  }
  var ROUTE_KEYS = ["agentKind", "providerId", "model", "effort", "fastMode", "agentDeviceId", "modelGroup"];
  var OPENID_RE = /^[A-Za-z0-9_-]{1,160}$/;
  var OWNER_PRIVATE_OPENID = "772942C8F9863DACC365E4C47F32DAE7";
  var DEFAULT_LOCKED_PRIVATE_ADMIN_OPENIDS = Object.freeze([OWNER_PRIVATE_OPENID]);
  function effectivePrivateAdminOpenids(privateChat) {
    if (privateChat?.enabled !== true) return [];
    return [OWNER_PRIVATE_OPENID];
  }
  function privateAdmin(privateChat, senderId) {
    if (privateChat?.enabled !== true || typeof senderId !== "string") return false;
    return senderId === OWNER_PRIVATE_OPENID;
  }
  function routeFrom(value) {
    if (value == null) return null;
    if (typeof value !== "object" || Array.isArray(value)) invalid("\u8BF7\u9009\u62E9\u53EF\u7528\u7684\u5B8C\u6574\u6A21\u578B\u4E0E\u63A8\u7406\u5F3A\u5EA6\u3002");
    if (Object.keys(value).some((k) => !ROUTE_KEYS.includes(k))) invalid("\u6A21\u578B\u914D\u7F6E\u5305\u542B\u4E0D\u652F\u6301\u7684\u5B57\u6BB5\u3002");
    const text = (k, max) => typeof value[k] === "string" && value[k].trim().length > 0 && value[k].length <= max;
    const acpValid = value.agentKind !== "acp" || typeof value.providerId === "string" && value.providerId.startsWith("acp-plugin:") && value.fastMode === false;
    if (!["cc", "codex", "pi", "acp"].includes(value.agentKind) || !acpValid || !text("providerId", 128) || !text("model", 256) || typeof value.effort !== "string" || value.effort.length > 32 || ![true, false, "ultrafast"].includes(value.fastMode) || value.agentDeviceId !== void 0 && (!text("agentDeviceId", 128) || value.agentDeviceId === "local") || value.modelGroup !== void 0 && !text("modelGroup", 128)) invalid("\u8BF7\u9009\u62E9\u53EF\u7528\u7684\u5B8C\u6574\u6A21\u578B\u4E0E\u63A8\u7406\u5F3A\u5EA6\u3002");
    return {
      agentKind: value.agentKind,
      providerId: value.providerId,
      model: value.model,
      effort: value.effort,
      fastMode: value.fastMode,
      ...value.agentDeviceId !== void 0 ? { agentDeviceId: value.agentDeviceId } : {},
      ...value.modelGroup !== void 0 ? { modelGroup: value.modelGroup } : {}
    };
  }
  function privateChatFrom(raw) {
    if (raw == null) return { enabled: false, projectId: "", route: null, allowSendImages: true, allowSendFiles: true, quiet: false, quietPermission: "follow", adminOpenids: [] };
    if (typeof raw !== "object" || Array.isArray(raw)) invalid("\u79C1\u804A\u914D\u7F6E\u65E0\u6548\u3002");
    const projectId = raw.projectId || "";
    if (typeof projectId !== "string" || projectId.length > 4096 || projectId.includes("\0")) invalid("\u79C1\u804A\u9879\u76EE\u6807\u8BC6\u65E0\u6548\u3002");
    if (raw.enabled !== void 0 && typeof raw.enabled !== "boolean") invalid("\u79C1\u804A\u5F00\u5173\u65E0\u6548\u3002");
    if (raw.allowSendImages !== void 0 && typeof raw.allowSendImages !== "boolean") invalid("\u79C1\u804A\u56FE\u7247\u53D1\u9001\u5F00\u5173\u65E0\u6548\u3002");
    if (raw.allowSendFiles !== void 0 && typeof raw.allowSendFiles !== "boolean") invalid("\u79C1\u804A\u6587\u4EF6\u53D1\u9001\u5F00\u5173\u65E0\u6548\u3002");
    if (raw.quiet !== void 0 && typeof raw.quiet !== "boolean") invalid("\u79C1\u804A\u9759\u9ED8\u8FD0\u884C\u8BBE\u7F6E\u65E0\u6548\u3002");
    if (raw.quietPermission !== void 0 && !["follow", "ask", "auto", "bypassPermissions"].includes(raw.quietPermission)) invalid("\u79C1\u804A\u9759\u9ED8\u4EFB\u52A1\u6743\u9650\u65E0\u6548\u3002");
    if (raw.quietGrant !== void 0 && (typeof raw.quietGrant !== "string" || !/^[A-Za-z0-9-]{1,128}$/.test(raw.quietGrant))) invalid("\u79C1\u804A\u9759\u9ED8\u4EFB\u52A1\u6388\u6743\u65E0\u6548\u3002");
    const rawAdmins = raw.adminOpenids === void 0 ? [] : raw.adminOpenids;
    if (!Array.isArray(rawAdmins) || rawAdmins.length > 40) invalid("\u79C1\u804A\u7BA1\u7406\u5458\u767D\u540D\u5355\u6700\u591A 40 \u4E2A\u3002");
    const seen = /* @__PURE__ */ new Set(), adminOpenids = [];
    for (const item of rawAdmins) {
      if (typeof item !== "string") invalid("\u79C1\u804A\u7BA1\u7406\u5458 user_openid \u65E0\u6548\u3002");
      const id = item.trim();
      if (!OPENID_RE.test(id)) invalid("\u79C1\u804A\u7BA1\u7406\u5458 user_openid \u683C\u5F0F\u65E0\u6548\u3002");
      if (!seen.has(id)) {
        seen.add(id);
        adminOpenids.push(id);
      }
    }
    return {
      enabled: raw.enabled === true,
      projectId,
      route: routeFrom(raw.route),
      allowSendImages: raw.allowSendImages !== false,
      allowSendFiles: raw.allowSendFiles !== false,
      quiet: raw.quiet === true,
      quietPermission: raw.quietPermission || "follow",
      ...raw.quietGrant ? { quietGrant: raw.quietGrant } : {},
      adminOpenids
    };
  }
  function groupBtwAdmin(group, senderId) {
    if (!group || typeof senderId !== "string" || !OPENID_RE.test(senderId)) return false;
    const admins = Array.isArray(group.btwAdminOpenids) ? group.btwAdminOpenids : [];
    return admins.length > 0 && admins.includes(senderId);
  }
  function groupsFrom(raw) {
    const groups = Array.isArray(raw) ? raw : [];
    if (groups.length > 40) invalid("\u6BCF\u4E2A\u673A\u5668\u4EBA\u6700\u591A\u914D\u7F6E 40 \u4E2A\u7FA4\u3002");
    const seen = /* @__PURE__ */ new Set();
    return groups.map((g) => {
      if (!g || typeof g.groupOpenid !== "string" || !OPENID_RE.test(g.groupOpenid) || seen.has(g.groupOpenid)) invalid("\u7FA4\u6807\u8BC6\u65E0\u6548\u6216\u91CD\u590D\u3002");
      seen.add(g.groupOpenid);
      const projectId = g.projectId || "";
      if (typeof projectId !== "string" || projectId.length > 4096 || projectId.includes("\0")) invalid("\u9879\u76EE\u6807\u8BC6\u65E0\u6548\u3002");
      if (g.allowLanDownload !== void 0 && typeof g.allowLanDownload !== "boolean") invalid("\u7FA4\u5185\u7F51\u4E0B\u8F7D\u5F00\u5173\u65E0\u6548\u3002");
      if (g.allowWakeupNotice !== void 0 && typeof g.allowWakeupNotice !== "boolean") invalid("\u7FA4\u505C\u673A\u5524\u9192\u64AD\u62A5\u5F00\u5173\u65E0\u6548\u3002");
      if (g.requireRealName !== void 0 && typeof g.requireRealName !== "boolean") invalid("\u7FA4\u5B9E\u540D\u51C6\u5165\u5F00\u5173\u65E0\u6548\u3002");
      if (g.allowProdAggregateStats !== void 0 && typeof g.allowProdAggregateStats !== "boolean") invalid("\u7FA4\u6B63\u5F0F\u670D\u805A\u5408\u7EDF\u8BA1\u5F00\u5173\u65E0\u6548\u3002");
      if (g.quiet !== void 0 && typeof g.quiet !== "boolean") invalid("\u9759\u9ED8\u8FD0\u884C\u8BBE\u7F6E\u65E0\u6548\u3002");
      if (g.quietPermission !== void 0 && !["follow", "ask", "auto", "bypassPermissions"].includes(g.quietPermission)) invalid("\u9759\u9ED8\u4EFB\u52A1\u6743\u9650\u65E0\u6548\u3002");
      if (g.quietGrant !== void 0 && (typeof g.quietGrant !== "string" || !/^[A-Za-z0-9-]{1,128}$/.test(g.quietGrant))) invalid("\u9759\u9ED8\u4EFB\u52A1\u6388\u6743\u65E0\u6548\u3002");
      const rawBtwAdmins = g.btwAdminOpenids === void 0 ? [] : g.btwAdminOpenids;
      if (!Array.isArray(rawBtwAdmins) || rawBtwAdmins.length > 40) invalid("\u7FA4 /btw \u7BA1\u7406\u5458\u767D\u540D\u5355\u6700\u591A 40 \u4E2A\u3002");
      const btwSeen = /* @__PURE__ */ new Set(), btwAdminOpenids = [];
      for (const item of rawBtwAdmins) {
        if (typeof item !== "string") invalid("\u7FA4 /btw \u7BA1\u7406\u5458 member_openid \u65E0\u6548\u3002");
        const id = item.trim();
        if (!OPENID_RE.test(id)) invalid("\u7FA4 /btw \u7BA1\u7406\u5458 member_openid \u683C\u5F0F\u65E0\u6548\u3002");
        if (!btwSeen.has(id)) {
          btwSeen.add(id);
          btwAdminOpenids.push(id);
        }
      }
      return { groupOpenid: g.groupOpenid, label: typeof g.label === "string" ? g.label.slice(0, 60) : "", projectId, route: routeFrom(g.route), allowSendImages: g.allowSendImages === true, allowSendFiles: g.allowSendFiles === true, allowLanDownload: g.allowLanDownload !== false, allowWakeupNotice: g.allowWakeupNotice !== false, requireRealName: g.requireRealName !== false, allowProdAggregateStats: g.allowProdAggregateStats === true, quiet: g.quiet === true, quietPermission: g.quietPermission || "follow", ...g.quietGrant ? { quietGrant: g.quietGrant } : {}, btwAdminOpenids };
    });
  }
  function fleetConfig(raw = {}, options = {}) {
    if (raw.schema !== void 0 && ![1, 2, 3].includes(raw.schema)) throw Object.assign(new Error("\u7FA4\u914D\u7F6E\u6765\u81EA\u4E0D\u517C\u5BB9\u7248\u672C\uFF0C\u5DF2\u4FDD\u7559\u539F\u914D\u7F6E\uFF0C\u672A\u964D\u7EA7\u8986\u76D6\u3002"), { code: "CONFIG_UNSUPPORTED" });
    const input = Array.isArray(raw.bots) ? raw.bots : [{ ...raw, id: "bot1", name: "\u673A\u5668\u4EBA 1" }];
    if (input.length > 4) throw Object.assign(new Error("\u6700\u591A\u914D\u7F6E 4 \u4E2A\u673A\u5668\u4EBA\u3002"), { code: "BOT_LIMIT" });
    const ids = /* @__PURE__ */ new Set(), apps = /* @__PURE__ */ new Set();
    const bots = input.map((b, index) => {
      if (!b || !BOT_IDS.includes(b.id) || ids.has(b.id)) invalid("\u673A\u5668\u4EBA\u7F16\u53F7\u65E0\u6548\u6216\u91CD\u590D\u3002");
      ids.add(b.id);
      const appId = typeof b.appId === "string" ? b.appId.trim() : "";
      if (appId && apps.has(appId)) throw Object.assign(new Error("\u540C\u4E00\u4E2A AppID \u53EA\u80FD\u914D\u7F6E\u4E00\u6B21\u3002"), { code: "BOT_APP_DUPLICATE" });
      if (appId) apps.add(appId);
      const paused = b.paused === true || b.paused !== false && b.enabled === false && !!appId && !!b.targetId;
      const privateChat = raw.schema === 3 && b.privateChat !== void 0 ? privateChatFrom(b.privateChat) : void 0;
      return { id: b.id, idleMinutes: idleMinutesFrom(b.idleMinutes), waitAttentionMinutes: waitAttentionMinutesFrom(b.waitAttentionMinutes), name: typeof b.name === "string" && b.name.trim() ? b.name.trim().slice(0, 60) : "\u673A\u5668\u4EBA " + (index + 1), appId, enabled: b.enabled === true && !paused, paused, sandbox: b.sandbox === true, groupMode: "all", groups: raw.schema === 3 ? groupsFrom(b.groups) : [], ...privateChat ? { privateChat } : {} };
    });
    const lanDownload = lanDownloadFrom(raw.lanDownload);
    const wakeupNotice2 = wakeupNoticeFrom(raw.wakeupNotice);
    const config = { schema: 3, bots, lanDownload, wakeupNotice: wakeupNotice2 };
    if (options.enforceSizeLimit !== false && new TextEncoder().encode(JSON.stringify(config)).length > 64e3) invalid("\u7FA4\u914D\u7F6E\u8D85\u8FC7\u5B58\u50A8\u4E0A\u9650\uFF0C\u8BF7\u51CF\u5C11\u914D\u7F6E\u540E\u4FDD\u5B58\uFF1B\u539F\u914D\u7F6E\u672A\u8986\u76D6\u3002");
    return config;
  }

  // src/attachments.mjs
  var MAX_OUTBOUND_ITEMS = 4;
  var MAX_IMAGE_BYTES = 20 * 1024 * 1024;
  var MAX_FILE_BYTES = 64 * 1024 * 1024;
  var MAX_FILE_NAME_LENGTH = 120;
  var MEDIA_HASH_RE = /^[a-f0-9]{64}$/;
  var HANDOFF_REF_RE = /^handoff:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  function fault(code, message) {
    return Object.assign(new Error(message), { code });
  }
  function sanitizeFileName(value) {
    if (typeof value !== "string") return "file";
    const cleaned = value.replace(/[\u0000-\u001f\u007f/\\]/g, "").trim().slice(0, MAX_FILE_NAME_LENGTH);
    return !cleaned || cleaned === "." || cleaned === ".." ? "file" : cleaned;
  }
  function outboundCatalog(raw = {}) {
    const attachments = raw?.attachments;
    if (attachments !== void 0 && !Array.isArray(attachments)) throw fault("INVALID_MEDIA", "\u9644\u4EF6\u6E05\u5355\u683C\u5F0F\u4E0D\u6B63\u786E\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
    const handoffInput = raw?.cindy_handoff_files;
    if (handoffInput !== void 0 && !Array.isArray(handoffInput)) throw fault("INVALID_MEDIA", "\u6587\u4EF6\u4EA4\u63A5\u6E05\u5355\u683C\u5F0F\u4E0D\u6B63\u786E\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
    const media = [];
    for (const hash2 of attachments || []) {
      if (typeof hash2 !== "string" || !MEDIA_HASH_RE.test(hash2)) throw fault("INVALID_MEDIA", "\u56FE\u7247\u6216\u6587\u4EF6\u4EA4\u63A5\u4FE1\u606F\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
      media.push(hash2);
    }
    const handoffs = [];
    for (const file of handoffInput || []) handoffs.push(normalizeHandoff(file));
    if (media.length + handoffs.length > MAX_OUTBOUND_ITEMS) throw fault("INVALID_MEDIA", "\u5355\u6B21\u6700\u591A\u53D1\u9001 4 \u4E2A\u56FE\u7247\u6216\u6587\u4EF6\uFF0C\u8BF7\u5206\u6279\u53D1\u9001\u3002");
    return {
      media,
      handoffs,
      count: media.length + handoffs.length,
      identity: [...media.map((hash2) => ["media", hash2]), ...handoffs.map((file) => ["file", file.sha256, file.name])]
    };
  }
  function normalizeHandoff(file) {
    if (!file || typeof file !== "object" || typeof file.ref !== "string" || !HANDOFF_REF_RE.test(file.ref)) {
      throw fault("INVALID_MEDIA", "\u6587\u4EF6\u4EA4\u63A5\u5F15\u7528\u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u6587\u4EF6\u3002");
    }
    const size = file.size;
    if (!Number.isSafeInteger(size) || size < 1) throw fault("INVALID_MEDIA", "\u6587\u4EF6\u4EA4\u63A5\u4FE1\u606F\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
    if (size > MAX_FILE_BYTES) throw fault("MEDIA_TOO_LARGE", "\u5355\u4E2A\u6587\u4EF6\u4E0D\u80FD\u8D85\u8FC7 64 MiB\u3002");
    const sha256 = typeof file.sha256 === "string" ? file.sha256.toLowerCase() : "";
    if (!MEDIA_HASH_RE.test(sha256)) throw fault("INVALID_MEDIA", "\u6587\u4EF6\u6821\u9A8C\u4FE1\u606F\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002");
    return {
      ref: file.ref,
      name: sanitizeFileName(file.name),
      mimeType: typeof file.mimeType === "string" && file.mimeType.length <= 255 ? file.mimeType : "",
      size,
      sha256
    };
  }
  function preparedItems(value, expected) {
    if (!Array.isArray(value) || value.length !== expected) throw fault("QQ_UPLOAD_FAILED", "\u56FE\u7247\u6216\u6587\u4EF6\u51C6\u5907\u7ED3\u679C\u4E0D\u5B8C\u6574\uFF0C\u672A\u53D1\u9001\u3002");
    return value.map((item) => {
      if (!item || typeof item !== "object" || item.kind !== "image" && item.kind !== "file" || typeof item.fileInfo !== "string" || !item.fileInfo || item.fileInfo.length > 4096 || typeof item.fileName !== "string" || !item.fileName || item.fileName.length > MAX_FILE_NAME_LENGTH || typeof item.sha256 !== "string" || !MEDIA_HASH_RE.test(item.sha256) || !Number.isSafeInteger(item.bytes) || item.bytes < 1 || item.bytes > MAX_FILE_BYTES) {
        throw fault("QQ_UPLOAD_FAILED", "\u56FE\u7247\u6216\u6587\u4EF6\u51C6\u5907\u7ED3\u679C\u4E0D\u5B8C\u6574\uFF0C\u672A\u53D1\u9001\u3002");
      }
      return { kind: item.kind, fileInfo: item.fileInfo, fileName: item.fileName, sha256: item.sha256, bytes: item.bytes };
    });
  }
  function outboundPolicy(group) {
    return { allowImages: group?.allowSendImages === true, allowFiles: group?.allowSendFiles === true };
  }
  function lanDownloadAllowed(group) {
    return group?.allowLanDownload !== false;
  }
  function privateOutboundPolicy(privateChat) {
    return { allowImages: privateChat?.allowSendImages !== false, allowFiles: privateChat?.allowSendFiles !== false };
  }
  var MEDIA_CODES = /* @__PURE__ */ new Set([
    "GROUP_IMAGE_SEND_DISABLED",
    "GROUP_FILE_SEND_DISABLED",
    "C2C_IMAGE_SEND_DISABLED",
    "C2C_FILE_SEND_DISABLED",
    "LAN_DOWNLOAD_DISABLED",
    "GROUP_LAN_DOWNLOAD_DISABLED",
    "LAN_SERVER_UNAVAILABLE",
    "LAN_PORT_IN_USE",
    "LAN_PORT_FORBIDDEN",
    "LAN_FILE_NOT_FOUND",
    "LAN_STORAGE_ERROR",
    "LAN_QUOTA_EXCEEDED",
    "STORAGE_UNSUPPORTED",
    "MEDIA_UNAVAILABLE",
    "HANDOFF_UNAVAILABLE",
    "MEDIA_TOO_LARGE",
    "INVALID_MEDIA",
    "QQ_UPLOAD_FAILED",
    "QQ_UPLOAD_DAILY_LIMIT",
    "PERMISSION_DENIED",
    "QQ_NOT_CONNECTED"
  ]);
  function mediaErrorCode(value) {
    if (typeof value !== "string") return "QQ_UPLOAD_FAILED";
    if (MEDIA_CODES.has(value)) return value;
    if (/^QQ_(?:API_\d{3,10}|HTTP_4\d\d|UPLOAD_[A-Z_]+)$/.test(value)) return value;
    return "QQ_UPLOAD_FAILED";
  }
  function mediaErrorMessage(code) {
    switch (code) {
      case "GROUP_IMAGE_SEND_DISABLED":
        return "\u76EE\u6807\u7FA4\u672A\u5F00\u542F\u56FE\u7247\u53D1\u9001\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u4E3A\u8BE5\u7FA4\u52FE\u9009\u300C\u5141\u8BB8\u53D1\u9001\u56FE\u7247\u300D\u3002";
      case "GROUP_FILE_SEND_DISABLED":
        return "\u76EE\u6807\u7FA4\u672A\u5F00\u542F\u76F4\u63A5\u53D1\u9001\u6587\u4EF6/\u6587\u6863\u5230\u7FA4\uFF1B\u5982\u9700\u8BA9\u73A9\u5BB6\u81EA\u884C\u4E0B\u8F7D\uFF0C\u8BF7\u6539\u7528 publish_lan_file \u53D1\u5E03\u5230\u672C\u7FA4\u5185\u7F51\u4E0B\u8F7D\u533A\uFF0C\u6216\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u4E3A\u8BE5\u7FA4\u52FE\u9009\u300C\u5141\u8BB8\u53D1\u9001\u6587\u4EF6/\u6587\u6863\u300D\u3002";
      case "C2C_IMAGE_SEND_DISABLED":
        return "\u79C1\u804A\u672A\u5F00\u542F\u56FE\u7247\u53D1\u9001\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u4E3A\u79C1\u804A\u52FE\u9009\u300C\u5141\u8BB8\u79C1\u804A\u53D1\u9001\u56FE\u7247\u300D\u3002";
      case "C2C_FILE_SEND_DISABLED":
        return "\u79C1\u804A\u672A\u5F00\u542F\u6587\u4EF6/\u6587\u6863\u53D1\u9001\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u4E3A\u79C1\u804A\u52FE\u9009\u300C\u5141\u8BB8\u79C1\u804A\u53D1\u9001\u6587\u4EF6/\u6587\u6863\u300D\u3002";
      case "LAN_DOWNLOAD_DISABLED":
        return "\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u670D\u52A1\u5DF2\u5173\u95ED\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u542F\u7528\u300C\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u670D\u52A1\u300D\u3002";
      case "GROUP_LAN_DOWNLOAD_DISABLED":
        return "\u76EE\u6807\u7FA4\u5DF2\u5173\u95ED\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u4E3A\u8BE5\u7FA4\u52FE\u9009\u300C\u5141\u8BB8\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\uFF08\u672C\u7FA4\u9694\u79BB\uFF09\u300D\u3002";
      case "LAN_SERVER_UNAVAILABLE":
        return "\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u670D\u52A1\u6682\u4E0D\u53EF\u7528\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u7684\u670D\u52A1\u72B6\u6001\u3002";
      case "LAN_PORT_IN_USE":
        return "\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u7AEF\u53E3\u5DF2\u88AB\u5360\u7528\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u66F4\u6362\u7AEF\u53E3\u3002";
      case "LAN_PORT_FORBIDDEN":
        return "\u65E0\u6743\u76D1\u542C\u8BE5\u5185\u7F51\u7AEF\u53E3\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u66F4\u6362\u4E3A 1024\u201365535 \u4E4B\u95F4\u7684\u7AEF\u53E3\u3002";
      case "LAN_FILE_NOT_FOUND":
        return "\u672A\u627E\u5230\u8BE5\u5185\u7F51\u4E0B\u8F7D\u6587\u4EF6\uFF0C\u53EF\u80FD\u5DF2\u8FC7\u671F\u3001\u5DF2\u5220\u9664\u6216\u4E0D\u5C5E\u4E8E\u76EE\u6807\u7FA4\u3002";
      case "LAN_STORAGE_ERROR":
        return "\u5185\u7F51\u4E0B\u8F7D\u6587\u4EF6\u5199\u5165\u6216\u8BFB\u53D6\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u672C\u673A\u78C1\u76D8\u7A7A\u95F4\u4E0E\u6743\u9650\u3002";
      case "LAN_QUOTA_EXCEEDED":
        return "\u672C\u7FA4\u6216\u5168\u5C40\u6C38\u4E45\u5185\u7F51\u4E0B\u8F7D\u6587\u4EF6\u5DF2\u8FBE\u5BB9\u91CF\u4E0A\u9650\uFF0C\u8BF7\u5148\u5220\u9664\u65E7\u6587\u4EF6\u540E\u518D\u53D1\u5E03\u3002";
      case "STORAGE_UNSUPPORTED":
        return "\u5F53\u524D Cindy \u5BBF\u4E3B\u4E0D\u652F\u6301\u5B58\u50A8\u8BFB\u53D6\uFF0C\u56FE\u7247\u6216\u6587\u4EF6\u672A\u53D1\u9001\u3002";
      case "MEDIA_UNAVAILABLE":
        return "\u4EA4\u63A5\u7684\u56FE\u7247\u6216\u6587\u4EF6\u5DF2\u4E0D\u53EF\u8BFB\u53D6\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002";
      case "HANDOFF_UNAVAILABLE":
        return "\u4EA4\u63A5\u7684\u6587\u4EF6\u5DF2\u8FC7\u671F\u6216\u5DF2\u6E05\u7406\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002";
      case "MEDIA_TOO_LARGE":
        return "\u5355\u4E2A\u56FE\u7247\u4E0D\u80FD\u8D85\u8FC7 20 MiB\u3001\u6587\u4EF6\u4E0D\u80FD\u8D85\u8FC7 64 MiB\uFF0C\u5355\u6B21\u6700\u591A 4 \u9879\u3002";
      case "INVALID_MEDIA":
        return "\u56FE\u7247\u6216\u6587\u4EF6\u4EA4\u63A5\u4FE1\u606F\u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002";
      case "QQ_UPLOAD_DAILY_LIMIT":
        return "QQ \u4ECA\u65E5\u4E0A\u4F20\u989D\u5EA6\u5DF2\u7528\u5B8C\uFF0C\u8BF7\u660E\u5929\u518D\u8BD5\u3002";
      case "QQ_UPLOAD_FAILED":
        return "QQ \u4E0A\u4F20\u672A\u5B8C\u6210\uFF0C\u6D88\u606F\u672A\u53D1\u9001\uFF1B\u8BF7\u7A0D\u540E\u91CD\u65B0\u53D1\u9001\u3002";
      case "PERMISSION_DENIED":
        return "Cindy \u672A\u6279\u51C6\u6B64\u673A\u5668\u4EBA\u7684\u5B58\u50A8\u8BFB\u53D6\u6743\u9650\uFF0C\u56FE\u7247\u6216\u6587\u4EF6\u672A\u53D1\u9001\u3002";
      case "QQ_NOT_CONNECTED":
        return "\u673A\u5668\u4EBA\u8FDE\u63A5\u4E0D\u53EF\u7528\u6216\u5DF2\u66F4\u6362\uFF0C\u56FE\u7247\u6216\u6587\u4EF6\u672A\u53D1\u9001\u3002";
      default:
        return "\u56FE\u7247\u6216\u6587\u4EF6\u672A\u80FD\u53D1\u9001\uFF0C\u8BF7\u68C0\u67E5\u7FA4\u5F00\u5173\u4E0E QQ \u6743\u9650\u3002";
    }
  }

  // src/gateway-diagnostics.mjs
  var MAX_RECENT_EVENTS = 20;
  var MAX_MAP_KEYS = 32;
  var ALLOWLISTED_EVENT_TYPE_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
  var ALLOWLISTED_REASON_RE = /^[a-z0-9_]{1,48}$/;
  function sanitizeEventType(value) {
    if (typeof value !== "string") return "UNKNOWN";
    const trimmed = value.trim();
    return ALLOWLISTED_EVENT_TYPE_RE.test(trimmed) ? trimmed : "UNKNOWN";
  }
  function sanitizeReason(value) {
    if (typeof value !== "string") return "unknown";
    const normalized = value.trim().toLowerCase();
    return ALLOWLISTED_REASON_RE.test(normalized) ? normalized : "unknown";
  }
  function bumpMap(map, key, maxKeys = MAX_MAP_KEYS, delta = 1) {
    if (!map || typeof map !== "object" || !Number.isInteger(delta) || delta <= 0) return;
    if (Object.hasOwn(map, key)) {
      map[key] += delta;
      return;
    }
    if (Object.keys(map).length >= maxKeys) {
      map.OTHER = (map.OTHER || 0) + delta;
      return;
    }
    map[key] = delta;
  }
  function emptyCounts() {
    return {
      ready: 0,
      resumed: 0,
      disconnected: 0,
      errors: 0,
      parseErrors: 0,
      heartbeatAcks: 0,
      heartbeatTimeouts: 0,
      helloTimeouts: 0,
      sessionResets: 0,
      inboundForwarded: 0,
      inboundByType: {},
      filteredByReason: {}
    };
  }
  function defaultSnapshot() {
    return {
      heartbeatIntervalMs: null,
      lastReadyAt: null,
      lastResumedAt: null,
      lastDisconnectedAt: null,
      lastDisconnectCode: null,
      lastDisconnectReason: null,
      lastHeartbeatSentAt: null,
      lastHeartbeatAckAt: null,
      lastHeartbeatRttMs: null,
      missedHeartbeatAcks: 0,
      lastInboundAt: null,
      counts: emptyCounts(),
      recentEvents: []
    };
  }
  function mergeGatewaySnapshots(workerSnap, localState) {
    const base = defaultSnapshot();
    if (workerSnap && typeof workerSnap === "object") {
      for (const field of [
        "heartbeatIntervalMs",
        "lastReadyAt",
        "lastResumedAt",
        "lastDisconnectedAt",
        "lastDisconnectCode",
        "lastDisconnectReason",
        "lastHeartbeatSentAt",
        "lastHeartbeatAckAt",
        "lastHeartbeatRttMs",
        "lastInboundAt"
      ]) {
        if (workerSnap[field] !== void 0) base[field] = workerSnap[field];
      }
      if (Number.isInteger(workerSnap.missedHeartbeatAcks) && workerSnap.missedHeartbeatAcks >= 0) {
        base.missedHeartbeatAcks = workerSnap.missedHeartbeatAcks;
      }
      if (workerSnap.counts && typeof workerSnap.counts === "object") {
        for (const field of [
          "ready",
          "resumed",
          "disconnected",
          "errors",
          "parseErrors",
          "heartbeatAcks",
          "heartbeatTimeouts",
          "helloTimeouts",
          "sessionResets",
          "inboundForwarded"
        ]) {
          if (Number.isInteger(workerSnap.counts[field]) && workerSnap.counts[field] >= 0) {
            base.counts[field] = workerSnap.counts[field];
          }
        }
        if (workerSnap.counts.inboundByType && typeof workerSnap.counts.inboundByType === "object") {
          for (const [k, v] of Object.entries(workerSnap.counts.inboundByType)) {
            if (Number.isInteger(v) && v > 0) bumpMap(base.counts.inboundByType, sanitizeEventType(k), MAX_MAP_KEYS, v);
          }
        }
        if (workerSnap.counts.filteredByReason && typeof workerSnap.counts.filteredByReason === "object") {
          for (const [k, v] of Object.entries(workerSnap.counts.filteredByReason)) {
            if (Number.isInteger(v) && v > 0) bumpMap(base.counts.filteredByReason, sanitizeReason(k), MAX_MAP_KEYS, v);
          }
        }
      }
      if (Array.isArray(workerSnap.recentEvents)) {
        base.recentEvents = workerSnap.recentEvents.map((ev) => JSON.parse(JSON.stringify(ev)));
      }
    }
    if (localState?.filteredByReason && typeof localState.filteredByReason === "object") {
      for (const [k, v] of Object.entries(localState.filteredByReason)) {
        if (Number.isInteger(v) && v > 0) bumpMap(base.counts.filteredByReason, sanitizeReason(k), MAX_MAP_KEYS, v);
      }
    }
    const localEvents = Array.isArray(localState?.recentEvents) ? localState.recentEvents.map((ev) => JSON.parse(JSON.stringify(ev))) : [];
    if (localEvents.length) {
      base.recentEvents = [...base.recentEvents, ...localEvents].sort((a, b) => (Number(a?.at) || 0) - (Number(b?.at) || 0)).slice(-MAX_RECENT_EVENTS);
    } else {
      base.recentEvents = base.recentEvents.slice(-MAX_RECENT_EVENTS);
    }
    return base;
  }

  // src/controller.mjs
  var PLUGIN_VERSION = "1.21.0";
  var TALK_IDLE_MS = 2 * 60 * 60 * 1e3;
  var BTW_COMMAND_RE = /^\/btw(?:\s|$)/i;
  var PERIOD_ALIASES = { day: "day", today: "day", "\u65E5": "day", "\u4ECA\u65E5": "day", month: "month", "\u6708": "month", "\u672C\u6708": "month", total: "total", all: "total", "\u7D2F\u8BA1": "total", "\u603B": "total", "\u603B\u8BA1": "total" };
  function parseGroupLocalCommand(commandText) {
    const text = typeof commandText === "string" ? commandText.trim() : "";
    if (!text) return null;
    if (/^\/(?:usage|tokens|用量)(?:\s|$)/i.test(text)) return { kind: "usage-self" };
    if (/^\/(?:rank|ranking|排行|排行榜|stats|统计)(?:\s+.*)?$/i.test(text)) return { kind: "usage-forbidden" };
    if (/^\/(?:files|downloads?|文件|下载)(?:\s+.*)?$/i.test(text)) return { kind: "lan-files" };
    const dm = /^\/(?:doc|docs|需求)(?:\s+(.*))?$/i.exec(text);
    if (dm) return { kind: "doc-list", query: (dm[1] || "").trim() };
    const m = /^\/(?:name|alias|昵称)(?:\s+(.*))?$/i.exec(text);
    if (m) return { kind: "set-self-name", rawName: (m[1] || "").trim() };
    return null;
  }
  function parseAdminLocalCommand(rawText) {
    const text = typeof rawText === "string" ? rawText.trim() : "";
    if (!text) return null;
    let m = /^\/(?:rank|ranking|排行|排行榜|usage|tokens|用量|stats|统计)(?:\s+(.*))?$/i.exec(text);
    if (m) {
      const rest = (m[1] || "").trim();
      if (!rest) return { kind: "rank", period: "total", groupQuery: "" };
      const parts = rest.split(/\s+/);
      const first = PERIOD_ALIASES[parts[0].toLowerCase()] || PERIOD_ALIASES[parts[0]];
      if (first) return { kind: "rank", period: first, groupQuery: parts.slice(1).join(" ").trim() };
      const last = PERIOD_ALIASES[parts[parts.length - 1].toLowerCase()] || PERIOD_ALIASES[parts[parts.length - 1]];
      if (last) return { kind: "rank", period: last, groupQuery: parts.slice(0, -1).join(" ").trim() };
      return { kind: "rank", period: "total", groupQuery: rest };
    }
    m = /^\/(?:doc|docs|需求)(?:\s+(.*))?$/i.exec(text);
    if (m) return { kind: "doc-list", query: (m[1] || "").trim() };
    m = /^\/(?:name|alias|昵称)(?:\s+(.*))?$/i.exec(text);
    if (m) return { kind: "set-member-name", rawArgs: (m[1] || "").trim() };
    return null;
  }
  var BTW_ID_RE = /^[A-Za-z0-9_-]{1,160}$/;
  var cleanBtwName = (value) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 30) : "";
  var btwBoundary = (text, index) => index >= text.length || /[\s:：]/.test(text[index]);
  var stripBtwSeparator = (text) => text.replace(/^\s*[:：]?\s*/, "").trim();
  function normalizeBtwMember(m) {
    if (!m || typeof m !== "object") return null;
    const id = typeof m.member_openid === "string" ? m.member_openid : typeof m.memberOpenid === "string" ? m.memberOpenid : "";
    if (!BTW_ID_RE.test(id)) return null;
    const alias = cleanBtwName(m.alias), observed = cleanBtwName(m.observed_name ?? m.observed), name = cleanBtwName(m.name) || alias || observed;
    return { member_openid: id, name, alias, observed_name: observed };
  }
  function btwAmbiguous(candidates) {
    const unique = [], seen = /* @__PURE__ */ new Set();
    for (const c of candidates) if (c && !seen.has(c.member_openid)) {
      seen.add(c.member_openid);
      unique.push(c);
    }
    const shown = unique.slice(0, 5).map((c) => `${c.name || c.alias || c.observed_name || c.member_openid}\uFF08${c.member_openid}\uFF09`).join("\u3001");
    return { ok: false, code: "BTW_TARGET_AMBIGUOUS", message: `\u76EE\u6807\u5339\u914D\u5230\u591A\u540D\u6210\u5458\uFF1A${shown}${unique.length > 5 ? ` \u7B49 ${unique.length} \u4EBA` : ""}\u3002\u8BF7\u4F7F\u7528\u5B8C\u6574 member_openid \u6216 @ \u6307\u5B9A\u3002`, candidates: unique.map((c) => ({ name: c.name || c.alias || c.observed_name || "", member_openid: c.member_openid })) };
  }
  function cleanBtwMentions(raw, eventAppId) {
    if (!Array.isArray(raw)) return [];
    const out = [];
    for (const item of raw.slice(0, 20)) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rawOpenid = typeof item.memberOpenid === "string" ? item.memberOpenid : typeof item.member_openid === "string" ? item.member_openid : "";
      const memberOpenid = BTW_ID_RE.test(rawOpenid) ? rawOpenid : "";
      const rawId = typeof item.id === "string" ? item.id : typeof item.id === "number" && Number.isSafeInteger(item.id) ? String(item.id) : "";
      const id = BTW_ID_RE.test(rawId) ? rawId : "";
      const name = cleanBtwName(item.name);
      const isBot = item.isBot === true || item.bot === true, isYou = item.isYou === true || item.is_you === true;
      if (isBot || isYou) continue;
      if (memberOpenid && memberOpenid === eventAppId || id && id === eventAppId) continue;
      if (!memberOpenid && !id && !name) continue;
      out.push({ ...memberOpenid ? { memberOpenid } : {}, ...id ? { id } : {}, ...name ? { name } : {}, isBot: false, isYou: false });
    }
    return out;
  }
  function resolveBtwExact(members, targetName) {
    const lower = targetName.toLowerCase();
    const levels = [
      (m) => m.member_openid === targetName,
      (m) => !!m.alias && m.alias.toLowerCase() === lower,
      (m) => !!m.observed_name && m.observed_name.toLowerCase() === lower
    ];
    for (const matches of levels) {
      const found = members.filter(matches);
      if (!found.length) continue;
      const unique = [], seen = /* @__PURE__ */ new Set();
      for (const m of found) if (!seen.has(m.member_openid)) {
        seen.add(m.member_openid);
        unique.push(m);
      }
      if (unique.length > 1) return btwAmbiguous(unique);
      return { ok: true, target: unique[0] };
    }
    return { ok: false, code: "BTW_TARGET_NOT_FOUND", message: `\u672A\u627E\u5230\u76EE\u6807\u6210\u5458\u300C${targetName.slice(0, 30)}\u300D\u3002\u8BF7\u4F7F\u7528 @ \u6216\u672C\u7FA4\u5DF2\u77E5\u6210\u5458\u6635\u79F0/\u5907\u6CE8\u3002` };
  }
  function resolveBtwPrefix(members, rest, offset) {
    const search = rest.slice(offset);
    let bestLen = 0;
    const matches = [];
    for (const m of members) {
      for (const [priority, value] of [[0, m.member_openid], [1, m.alias], [2, m.observed_name]]) {
        if (!value) continue;
        const len = value.length;
        if (!len || search.length < len || search.slice(0, len).toLowerCase() !== value.toLowerCase() || !btwBoundary(search, len)) continue;
        if (len > bestLen) {
          bestLen = len;
          matches.length = 0;
        }
        if (len === bestLen) matches.push({ priority, member: m });
      }
    }
    if (!bestLen) return null;
    const bestPriority = Math.min(...matches.map((x) => x.priority));
    const unique = [], seen = /* @__PURE__ */ new Set();
    for (const x of matches) if (x.priority === bestPriority && !seen.has(x.member.member_openid)) {
      seen.add(x.member.member_openid);
      unique.push(x.member);
    }
    if (unique.length > 1) return btwAmbiguous(unique);
    return { ok: true, target: unique[0], consumed: offset + bestLen };
  }
  function parseQuotedBtwTarget(rest) {
    let i = 0;
    if (rest[i] === "@") {
      i++;
      while (rest[i] === " ") i++;
    }
    const quote = rest[i];
    if (quote !== '"' && quote !== "'") return null;
    const end = rest.indexOf(quote, i + 1);
    if (end < 0) return { ok: false, code: "BTW_INVALID", message: '\u76EE\u6807\u6635\u79F0\u5F15\u53F7\u672A\u95ED\u5408\uFF1B\u7528\u6CD5\uFF1A/btw "\u6635\u79F0" \u5185\u5BB9\u3002' };
    let name = rest.slice(i + 1, end).trim();
    if (name.startsWith("@")) name = name.slice(1).trim();
    if (!name) return { ok: false, code: "BTW_INVALID", message: "\u8BF7\u63D0\u4F9B\u76EE\u6807\u6210\u5458\u6635\u79F0\u6216 member_openid\u3002" };
    if (!btwBoundary(rest, end + 1)) return { ok: false, code: "BTW_INVALID", message: "\u76EE\u6807\u6635\u79F0\u540E\u9700\u4F7F\u7528\u7A7A\u683C\u6216\u5192\u53F7\u5206\u9694\u6B63\u6587\u3002" };
    return { ok: true, targetName: name, body: stripBtwSeparator(rest.slice(end + 1)) };
  }
  function resolveBtwCommand({ commandText, mentions = [], members = [], eventAppId = "", hasImage = false } = {}) {
    if (typeof commandText !== "string" || !BTW_COMMAND_RE.test(commandText)) return { ok: false, code: "BTW_INVALID", message: "\u4E0D\u662F\u6709\u6548\u7684 /btw \u6307\u4EE4\u3002" };
    const rest = commandText.slice(4).trimStart();
    if (!rest || /^@\s*$/.test(rest)) return { ok: false, code: "BTW_INVALID", message: "\u7528\u6CD5\uFF1A/btw @\u6210\u5458 \u6216\u7FA4\u6635\u79F0 \u5185\u5BB9\uFF08\u53EF\u9644\u56FE\u7247\uFF09\u3002" };
    const cleanMembers = members.map(normalizeBtwMember).filter(Boolean);
    const cleanMentions = cleanBtwMentions(mentions, eventAppId);
    const notFound = (target) => ({ ok: false, code: "BTW_TARGET_NOT_FOUND", message: `\u672A\u627E\u5230\u76EE\u6807\u6210\u5458\u300C${(target.name || "").slice(0, 30)}\u300D\u3002\u8BF7\u4F7F\u7528 @ \u6216\u672C\u7FA4\u5DF2\u77E5\u6210\u5458\u6635\u79F0/\u5907\u6CE8\u3002` });
    const finish = (target, body) => {
      const trimmed = stripBtwSeparator(body).trim();
      if (!trimmed && !hasImage) return { ok: false, code: "BTW_INVALID", message: "/btw \u9700\u8981\u63D0\u4F9B\u6B63\u6587\u5185\u5BB9\u6216\u56FE\u7247\u3002" };
      return { ok: true, target, body: trimmed };
    };
    const marker = /^<@!?([A-Za-z0-9_-]{1,160})>/.exec(rest);
    if (marker) {
      const token = marker[1];
      if (token === eventAppId) return notFound({ name: token });
      const mention = cleanMentions.find((m) => m.memberOpenid === token || m.id === token);
      const row = cleanMembers.find((m) => m.member_openid === token) || mention && cleanMembers.find((m) => m.member_openid === (mention.memberOpenid || mention.id));
      if (!mention && !row) return notFound({ name: token });
      const target = row ? { ...row } : { member_openid: mention.memberOpenid || mention.id, name: mention.name || "", alias: "", observed_name: "" };
      if (!BTW_ID_RE.test(target.member_openid) || target.member_openid === eventAppId) return notFound({ name: token });
      return finish(target, rest.slice(marker[0].length));
    }
    if (rest.startsWith("@") && cleanMentions.length) {
      const matches = [];
      for (const mn of cleanMentions) {
        const targetId = mn.memberOpenid || mn.id;
        if (!targetId || targetId === eventAppId) continue;
        for (const token of new Set([mn.name, mn.memberOpenid, mn.id].filter(Boolean))) {
          const prefix2 = "@" + token;
          if (rest.length >= prefix2.length && rest.slice(0, prefix2.length).toLowerCase() === prefix2.toLowerCase() && btwBoundary(rest, prefix2.length)) matches.push({ len: token.length, prefixLen: prefix2.length, mention: mn, targetId });
        }
      }
      if (matches.length) {
        const maxLen = Math.max(...matches.map((x) => x.len));
        const best = matches.filter((x) => x.len === maxLen);
        const unique = [], seen = /* @__PURE__ */ new Set();
        for (const x of best) if (!seen.has(x.targetId)) {
          seen.add(x.targetId);
          unique.push(x);
        }
        if (unique.length > 1) return btwAmbiguous(unique.map((x) => {
          const row2 = cleanMembers.find((m) => m.member_openid === x.targetId);
          return row2 || { member_openid: x.targetId, name: x.mention.name || "", alias: "", observed_name: "" };
        }));
        const chosen = unique[0], row = cleanMembers.find((m) => m.member_openid === chosen.targetId);
        const target = row ? { ...row } : { member_openid: chosen.targetId, name: chosen.mention.name || "", alias: "", observed_name: "" };
        return finish(target, rest.slice(chosen.prefixLen));
      }
    }
    const quoted = parseQuotedBtwTarget(rest);
    if (quoted) {
      if (!quoted.ok) return quoted;
      const exact = resolveBtwExact(cleanMembers, quoted.targetName);
      if (!exact.ok) return exact;
      if (exact.target.member_openid === eventAppId) return notFound({ name: quoted.targetName });
      return finish(exact.target, quoted.body);
    }
    const offset = rest.startsWith("@") ? 1 : 0;
    const prefix = resolveBtwPrefix(cleanMembers, rest, offset);
    if (!prefix || !prefix.ok) return prefix || { ok: false, code: "BTW_TARGET_NOT_FOUND", message: `\u672A\u627E\u5230\u76EE\u6807\u6210\u5458\u300C${rest.slice(0, 30)}\u300D\u3002\u8BF7\u4F7F\u7528 @ \u6216\u672C\u7FA4\u5DF2\u77E5\u6210\u5458\u6635\u79F0/\u5907\u6CE8\u3002` };
    if (prefix.target.member_openid === eventAppId) return notFound({ name: prefix.target.member_openid });
    return finish(prefix.target, rest.slice(prefix.consumed));
  }
  var DONE = /* @__PURE__ */ new Set(["replied", "failed", "cancelled", "expired", "no_reply", "uncertain"]);
  var SEND_STATES = /* @__PURE__ */ new Set(["replying", "proactive_sending"]);
  var STATES = /* @__PURE__ */ new Set([...DONE, "queued", "sending", "waiting", "replying", "reply_rejected", "proactive_sending"]);
  var identifier = (x) => typeof x === "string" && x.length > 0 && x.length <= 256;
  var MESSAGE_ID_MAX = 512;
  var messageIdValid = (x) => typeof x === "string" && x.trim().length > 0 && x.length <= MESSAGE_ID_MAX;
  var CHAT_ID_RE = /^[A-Za-z0-9_-]{1,160}$/;
  var groupKey = (g) => JSON.stringify(g?.quiet ? [g.projectId, g.route, true, g.quietPermission, g.quietGrant || ""] : [g?.projectId, g?.route]);
  var privateKey = (p) => JSON.stringify([p?.enabled === true, p?.projectId || "", p?.route || null, p?.quiet === true, p?.quietPermission || "follow", p?.quietGrant || ""]);
  var sendContent = (j) => typeof j.finalText === "string" && j.finalText.trim().length > 0 || Number.isSafeInteger(j.finalMediaCount) && j.finalMediaCount > 0;
  function validateCurrentState(d) {
    if (!Array.isArray(d.histories) || d.histories.length > 80 || new Set(d.jobs.map((j) => j?.id)).size !== d.jobs.length) throw fault2("STATE_INVALID", "\u4F1A\u8BDD\u6216\u8BF7\u6C42\u8EAB\u4EFD\u635F\u574F\u3002");
    for (const j of d.jobs) {
      if (!j || !identifier(j.id) || !STATES.has(j.state) || !Number.isSafeInteger(j.createdAt) || j.createdAt < 0 || j.taskId !== void 0 && !identifier(j.taskId) || j.errorDetail !== void 0 && (typeof j.errorDetail !== "string" || j.errorDetail.length > 300) || j.finalFingerprint !== void 0 && !/^[a-f0-9]{64}$/.test(j.finalFingerprint) || j.finalCatalogKey !== void 0 && !/^[a-f0-9]{64}$/.test(j.finalCatalogKey) || j.finalText !== void 0 && (typeof j.finalText !== "string" || !j.finalText.trim() || j.finalText.length > 1800) || j.finalMediaCount !== void 0 && (!Number.isSafeInteger(j.finalMediaCount) || j.finalMediaCount < 0 || j.finalMediaCount > 4) || j.memberObserved !== void 0 && typeof j.memberObserved !== "boolean" || j.commandCommitted !== void 0 && typeof j.commandCommitted !== "boolean" || j.btw !== void 0 && typeof j.btw !== "boolean" || j.actorSenderId !== void 0 && !identifier(j.actorSenderId)) throw fault2("STATE_INVALID", "\u53D1\u9001\u72B6\u6001\u635F\u574F\uFF0C\u672A\u8986\u76D6\u6216\u91CD\u653E\u3002");
      if (j.btw === true && (j.chatType !== "group" || !identifier(j.actorSenderId))) throw fault2("STATE_INVALID", "\u8BF7\u6C42\u8EAB\u4EFD\u635F\u574F\uFF0C\u672A\u8986\u76D6\u6216\u91CD\u653E\u3002");
      if (!j.legacy && (!identifier(j.appId) || !["group", "c2c"].includes(j.chatType) || !identifier(j.senderId) || !messageIdValid(j.messageId) || j.chatType === "group" && !identifier(j.groupId) || j.chatType === "c2c" && j.groupId !== void 0 || typeof j.finalEligible !== "boolean" || j.finalEligible && (!identifier(j.taskId) || !identifier(j.talkId)))) throw fault2("STATE_INVALID", "\u539F\u8BF7\u6C42\u7ED1\u5B9A\u635F\u574F\u3002");
      if (SEND_STATES.has(j.state) && (!j.finalFingerprint || !sendContent(j))) throw fault2("STATE_INVALID", "\u53D1\u9001\u610F\u56FE\u4E0D\u5B8C\u6574\uFF0C\u672A\u91CD\u653E\u3002");
    }
    for (const h of d.histories) if (!identifier(h.id) || typeof h.key !== "string" || h.key.length > 16e3 || !Number.isSafeInteger(h.updatedAt) || h.updatedAt < 0 || h.taskId !== void 0 && !identifier(h.taskId) || h.chatType !== void 0 && !["group", "c2c"].includes(h.chatType) || h.chatType === "c2c" && !identifier(h.senderId) || h.chatType !== "c2c" && h.groupId !== void 0 && !identifier(h.groupId)) throw fault2("STATE_INVALID", "\u6210\u5458\u4F1A\u8BDD\u6620\u5C04\u635F\u574F\u3002");
  }
  function fault2(code, message) {
    return Object.assign(new Error(message), { code });
  }
  function sanitizeErrorDetail(value) {
    if (typeof value !== "string") return "";
    const text = value.slice(0, 512).replace(/\s+/g, " ").trim();
    const status = /^(API error: |HTTP )([45]\d\d)\b(?: (upstream unreachable|Bad Gateway|Gateway Timeout|Service Unavailable|Internal Server Error|Too Many Requests|Unauthorized|Forbidden|Not Found|Bad Request|Request Timeout)\b)?/i.exec(text);
    if (status) return status[0];
    return /^(?:TypeError: )?(?:fetch failed|network error|connection refused|request timed out|IPC closed|ECONNRESET|ETIMEDOUT|ECONNREFUSED|ENOTFOUND)\b/i.exec(text)?.[0] || "";
  }
  function deliveryCode(code, unknown) {
    const value = typeof code === "string" ? code.trim() : "";
    return /^[A-Z][A-Z0-9_]{0,79}$/.test(value) ? value : unknown ? "DELIVERY_UNCERTAIN" : "DELIVERY_FAILED";
  }
  function configFrom(raw = {}) {
    return { idleMinutes: idleMinutesFrom(raw.idleMinutes), waitAttentionMinutes: waitAttentionMinutesFrom(raw.waitAttentionMinutes), appId: typeof raw.appId === "string" ? raw.appId.trim() : "", enabled: raw.enabled === true, sandbox: raw.sandbox === true, groupMode: "all", groups: groupsFrom(raw.groups), privateChat: privateChatFrom(raw.privateChat) };
  }
  async function digest(value) {
    const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
    return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  var BridgeController = class {
    constructor(host) {
      this.host = host;
      this.cfg = configFrom();
      this.jobs = [];
      this.groups = [];
      this.histories = [];
      this.connection = "idle";
      this.connectionCode = "";
      this.writeChain = Promise.resolve();
      this.receiving = Promise.resolve();
      this.pumping = false;
      this.targetFlight = null;
      this.runtimeGeneration = 0;
      this.connectionEpoch = null;
      this.workerGateway = null;
      this.localGateway = { filteredByReason: {}, recentEvents: [] };
    }
    now() {
      return this.host.now?.() ?? Date.now();
    }
    updateGateway(gateway, epoch) {
      if (epoch !== void 0 && epoch !== this.connectionEpoch) return;
      if (!gateway || typeof gateway !== "object") return;
      this.workerGateway = gateway;
    }
    recordLocalFilter(rawEventType, reason) {
      const type = sanitizeEventType(rawEventType), safeReason = sanitizeReason(reason);
      bumpMap(this.localGateway.filteredByReason, safeReason);
      this.localGateway.recentEvents.push({ at: this.now(), type: "controller_filtered", rawEventType: type, reason: safeReason });
      if (this.localGateway.recentEvents.length > MAX_RECENT_EVENTS) this.localGateway.recentEvents = this.localGateway.recentEvents.slice(-MAX_RECENT_EVENTS);
    }
    recordDeliveryFailure(j) {
      const entry = { at: this.now(), type: "delivery_failed", chatType: this.chatType(j), code: j.code || "DELIVERY_FAILED", beforeSend: !j.nativeSubmissionUnknown, ...j.errorDetail ? { detail: j.errorDetail } : {} };
      this.localGateway.recentEvents.push(entry);
      if (this.localGateway.recentEvents.length > MAX_RECENT_EVENTS) this.localGateway.recentEvents = this.localGateway.recentEvents.slice(-MAX_RECENT_EVENTS);
      this.host.logError?.({ botId: this.host.botId || "bot1", requestId: j.id, state: j.state, ...entry });
    }
    snapshot() {
      return { version: PLUGIN_VERSION, connection: this.connection, connectionCode: this.connectionCode, config: this.cfg, groups: this.groups, conversationCount: this.histories.filter((h) => this.now() - h.updatedAt < this.cfg.idleMinutes * 6e4).length, gateway: mergeGatewaySnapshots(this.workerGateway, this.localGateway), jobs: this.jobs.filter((j) => j.finalEligible || j.state === "queued").concat(this.jobs.filter((j) => !j.finalEligible && j.state !== "queued").slice(-24)).reverse().map(({ id, chatType, groupId, senderId, imageCount, state, createdAt, code, errorDetail, slotReleased, finalEligible, taskId, runId, delivery, commandCommitted, btw, actorSenderId }) => {
        const type = chatType === "c2c" ? "c2c" : "group";
        return { id, chatType: type, groupId: type === "group" ? groupId : void 0, userId: type === "c2c" ? senderId : void 0, targetId: type === "c2c" ? senderId : groupId, senderId, imageCount, state, createdAt, code, ...errorDetail ? { errorDetail } : {}, ...commandCommitted === true ? { commandCommitted: true } : {}, ...btw === true ? { btw: true, actorSenderId } : {}, slotReleased, finalEligible, taskId, runId, delivery, mode: "member" };
      }) };
    }
    changed() {
      this.host.changed?.(this.snapshot());
    }
    save() {
      const jobs = this.jobs.map(({ text, preview, questionContent, preparedMedia, priorSentItems, claim, commandDispatched, actorDisplayName, targetDisplayName, ...j }) => j);
      const data = JSON.parse(JSON.stringify({ schema: 6, jobs, groups: this.groups, histories: this.histories }));
      const run = this.writeChain.then(() => this.host.write(data));
      this.writeChain = run.catch(() => {
      });
      return run;
    }
    async init() {
      const d = await this.host.read();
      if (!d) {
        this.changed();
        return;
      }
      if (![1, 2, 3, 5, 6].includes(d.schema) || !Array.isArray(d.jobs) || !Array.isArray(d.groups) || d.jobs.length > 200) throw fault2("STATE_UNSUPPORTED", "\u63D2\u4EF6\u6570\u636E\u4E0D\u517C\u5BB9\uFF0C\u672A\u8986\u76D6\u6216\u91CD\u653E\u3002");
      this.jobs = d.jobs;
      this.groups = d.groups.slice(-40);
      if (d.schema === 5 || d.schema === 6) {
        for (const j of this.jobs) if (j.chatType === void 0) j.chatType = "group";
        for (const h of d.histories || []) if (h.chatType === void 0) h.chatType = "group";
        validateCurrentState(d);
        this.histories = d.histories;
        for (const j of this.jobs) {
          if (j.errorDetail !== void 0) {
            const detail = sanitizeErrorDetail(j.errorDetail);
            if (detail) j.errorDetail = detail;
            else delete j.errorDetail;
            if (j.code) j.code = deliveryCode(j.code, j.nativeSubmissionUnknown);
          }
          if (SEND_STATES.has(j.state)) {
            j.state = "uncertain";
            j.code = "QQ_SEND_UNCERTAIN";
            j.finalEligible = false;
            delete j.finalText;
            delete j.finalMediaCount;
            delete j.finalCatalogKey;
          } else if (j.state === "sending") {
            j.state = "uncertain";
            j.code = "DELIVERY_UNCERTAIN";
            j.finalEligible = false;
            j.nativeSubmissionUnknown = true;
            j.blockMember = true;
            delete j.finalMediaCount;
            delete j.finalCatalogKey;
          } else if (j.state === "reply_rejected") {
            j.state = "failed";
            j.code = "HOST_RESTARTED_BEFORE_FALLBACK";
            j.finalEligible = false;
            delete j.finalText;
            delete j.finalMediaCount;
            delete j.finalCatalogKey;
          } else if (j.state === "queued") {
            j.state = "cancelled";
            j.code = "HOST_RESTARTED";
            j.finalEligible = false;
          } else if (j.state === "waiting") {
            j.slotReleased = true;
            j.blockMember = false;
            j.code = "HOST_RESTARTED_WAITING";
          }
        }
      } else {
        this.histories = [];
        for (const j of this.jobs) {
          j.chatType = "group";
          j.legacy = true;
          j.finalEligible = false;
          if (!DONE.has(j.state)) {
            j.state = "uncertain";
            j.code = "MIGRATED_LEGACY_REQUEST";
          }
          delete j.text;
          delete j.questionContent;
          delete j.preview;
          delete j.finalText;
        }
      }
      await this.save();
      this.changed();
    }
    allows() {
      return true;
    }
    matches(j) {
      if (!this.cfg.enabled || j.appId !== this.cfg.appId || !!j.sandbox !== this.cfg.sandbox) return false;
      if (this.chatType(j) === "c2c") return privateAdmin(this.cfg.privateChat, j.senderId);
      if (j.btw === true) return groupBtwAdmin(this.groupConfig(j.groupId), j.actorSenderId);
      return true;
    }
    privateRevoked(j) {
      return this.chatType(j) === "c2c" && (!this.cfg.privateChat.enabled || !privateAdmin(this.cfg.privateChat, j.senderId));
    }
    btwRevoked(j) {
      return j.btw === true && !groupBtwAdmin(this.groupConfig(j.groupId), j.actorSenderId);
    }
    revokedCode(j) {
      return this.btwRevoked(j) ? "BTW_ADMIN_REVOKED" : this.chatType(j) === "c2c" ? this.privateRevoked(j) ? "PRIVATE_ADMIN_REVOKED" : "CONFIG_CHANGED" : "CONFIG_CHANGED";
    }
    revokedMessage(j) {
      return this.btwRevoked(j) ? "\u7BA1\u7406\u5458 /btw \u6388\u6743\u5DF2\u64A4\u9500\uFF0C\u672A\u53D1\u9001\u3002" : this.chatType(j) === "c2c" ? this.privateRevoked(j) ? "\u79C1\u804A Admin \u6388\u6743\u5DF2\u64A4\u9500\uFF0C\u672A\u53D1\u9001\u3002" : "\u539F\u673A\u5668\u4EBA\u5DF2\u6682\u505C\u6216\u66F4\u6362\uFF0C\u672A\u53D1\u9001\u3002" : "\u539F\u673A\u5668\u4EBA\u914D\u7F6E\u5DF2\u6539\u53D8\uFF0C\u672A\u53D1\u9001\u3002";
    }
    groupConfig(id) {
      return this.cfg.groups.find((g) => g.groupOpenid === id);
    }
    chatType(j) {
      return j.chatType === "c2c" ? "c2c" : "group";
    }
    configKeyFor(j) {
      return this.chatType(j) === "c2c" ? privateKey(this.cfg.privateChat) : groupKey(this.groupConfig(j.groupId));
    }
    conversationKey(j) {
      return this.chatType(j) === "c2c" ? JSON.stringify([this.host.botId || "bot1", j.appId, !!j.sandbox, "c2c", j.senderId, j.configKey]) : JSON.stringify([this.host.botId || "bot1", j.appId, !!j.sandbox, j.groupId, j.senderId, j.configKey]);
    }
    bindTalk(j) {
      const key = this.conversationKey(j), now = this.now(), idleMs = this.cfg.idleMinutes * 6e4;
      let h = this.histories.findLast((h2) => h2.key === key);
      if (!h || now - h.updatedAt >= idleMs || this.jobs.some((x) => x.talkId === h.id && x.nativeSubmissionUnknown)) {
        const remaining = this.histories.filter((h2) => h2.key !== key && (now - h2.updatedAt < idleMs || this.jobs.some((j2) => j2.talkId === h2.id && j2.finalEligible)));
        if (remaining.length >= 80) throw fault2("SESSION_LIMIT", "\u8FDE\u7EED\u4F1A\u8BDD\u5DF2\u6EE1\uFF0C\u672A\u521B\u5EFA\u4EFB\u52A1\uFF1B\u8BF7\u7ED3\u675F\u95F2\u7F6E\u4F1A\u8BDD\u3002");
        h = { id: crypto.randomUUID(), key, chatType: this.chatType(j), appId: j.appId, sandbox: !!j.sandbox, groupId: this.chatType(j) === "group" ? j.groupId : void 0, senderId: j.senderId, updatedAt: now, accepted: false };
        this.histories = [...remaining, h];
      }
      j.talkId = h.id;
      return h;
    }
    activeBtwTargetTalk(j) {
      const key = this.conversationKey(j), now = this.now(), idleMs = this.cfg.idleMinutes * 6e4;
      const h = this.histories.findLast((h2) => h2.key === key && typeof h2.taskId === "string" && !!h2.taskId && !this.jobs.some((x) => x.talkId === h2.id && x.nativeSubmissionUnknown) && (now - h2.updatedAt < idleMs || this.jobs.some((x) => x.talkId === h2.id && x.finalEligible)));
      return h || null;
    }
    hasActiveTargetSession(j) {
      const sameTarget = (x) => x !== j && this.chatType(x) === "group" && x.appId === j.appId && !!x.sandbox === !!j.sandbox && x.groupId === j.groupId && x.senderId === j.senderId && x.configKey === j.configKey && ["queued", "sending"].includes(x.state);
      const pendingReset = this.jobs.some((x) => sameTarget(x) && x.newSession === true && !x.text && !x.imageCount);
      if (!pendingReset && this.activeBtwTargetTalk(j)) return true;
      return this.jobs.some((x) => sameTarget(x) && !(x.newSession === true && !x.text && !x.imageCount));
    }
    talkFor(j) {
      return this.histories.find((h) => h.id === j.talkId);
    }
    isPrivateAdmin(senderId) {
      return privateAdmin(this.cfg.privateChat, senderId);
    }
    historyIdentity(h) {
      if (h.appId !== void 0 && h.sandbox !== void 0) return { appId: h.appId, sandbox: !!h.sandbox };
      try {
        const key = JSON.parse(h.key);
        if (Array.isArray(key) && typeof key[1] === "string" && typeof key[2] === "boolean") return { appId: key[1], sandbox: key[2] };
      } catch {
      }
      return null;
    }
    taskScope(taskId) {
      if (!this.cfg.enabled) return null;
      const job = this.jobs.find((j) => j.taskId === taskId && j.chatType === "c2c");
      if (job && this.matches(job)) return { kind: "private-admin", botId: this.host.botId || "bot1", senderId: job.senderId, taskId };
      const hist = this.histories.find((h) => h.taskId === taskId && h.chatType === "c2c");
      if (hist) {
        const id = this.historyIdentity(hist);
        if (id && id.appId === this.cfg.appId && !!id.sandbox === !!this.cfg.sandbox && privateAdmin(this.cfg.privateChat, hist.senderId)) return { kind: "private-admin", botId: this.host.botId || "bot1", senderId: hist.senderId, taskId };
      }
      return null;
    }
    taskIdentity(taskId) {
      const job = this.jobs.find((j) => j.taskId === taskId && j.chatType === "c2c");
      if (job) return { appId: job.appId, sandbox: !!job.sandbox, senderId: job.senderId };
      const hist = this.histories.find((h) => h.taskId === taskId && h.chatType === "c2c");
      if (!hist) return null;
      const id = this.historyIdentity(hist);
      return id ? { ...id, senderId: hist.senderId } : null;
    }
    async endGroupSession(groupOpenid) {
      if (typeof groupOpenid !== "string" || !CHAT_ID_RE.test(groupOpenid)) throw fault2("INVALID_GROUP_MESSAGE", "\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
      const before = this.histories.length;
      this.histories = this.histories.filter((h) => h.chatType === "c2c" || h.groupId !== groupOpenid);
      let queued_failed = 0;
      for (const j of this.jobs) if (j.state === "queued" && j.chatType !== "c2c" && j.groupId === groupOpenid) {
        j.state = "failed";
        j.code = "SESSION_UNAVAILABLE";
        delete j.text;
        queued_failed++;
      }
      await this.save();
      this.changed();
      await this.pump();
      return { bot_id: this.host.botId || "bot1", group_openid: groupOpenid, ended: before - this.histories.length, queued_failed };
    }
    async configure(raw, reconnect = false) {
      const old = this.cfg;
      this.cfg = configFrom(raw);
      const generation = ++this.runtimeGeneration;
      for (const j of this.jobs) if (!this.matches(j) && !DONE.has(j.state) && !j.commandDispatched) {
        j.state = "cancelled";
        j.code = this.revokedCode(j);
        j.finalEligible = false;
        delete j.finalText;
        delete j.text;
        delete j.actorDisplayName;
        delete j.targetDisplayName;
      }
      await this.save();
      if (generation !== this.runtimeGeneration) return this.snapshot();
      if (!this.cfg.enabled || !/^[0-9]{4,30}$/.test(this.cfg.appId)) {
        try {
          if (old.enabled || this.connectionEpoch) await this.host.node("qq/disconnect", {});
          this.connectionEpoch = null;
          this.connection = this.cfg.enabled ? "needs_config" : "idle";
          this.connectionCode = this.cfg.enabled ? "CONFIG_REQUIRED" : "";
        } catch (e) {
          this.connection = "error";
          this.connectionCode = e.code || "NODE_REQUEST_FAILED";
        }
      } else if (reconnect || !old.enabled || old.appId !== this.cfg.appId || old.sandbox !== this.cfg.sandbox || this.connection !== "connected") {
        this.connection = "connecting";
        this.connectionCode = "";
        this.changed();
        try {
          await this.host.defaultSupport?.();
          if (generation !== this.runtimeGeneration) return this.snapshot();
          this.connectionEpoch = this.now() + ":" + generation;
          await this.host.node("qq/connect", { appId: this.cfg.appId, sandbox: this.cfg.sandbox, epoch: this.connectionEpoch });
        } catch (e) {
          if (generation === this.runtimeGeneration) {
            this.connection = ["QQ_SECRET_REQUIRED", "PERMISSION_DENIED", "HOST_UNSUPPORTED"].includes(e.code) ? "needs_config" : "error";
            this.connectionCode = e.code || "CONNECT_FAILED";
          }
        }
      }
      this.changed();
      await this.pump();
      return this.snapshot();
    }
    receive(m) {
      const run = this.receiving.then(() => this.accept(m));
      this.receiving = run.catch(() => {
      });
      return run;
    }
    async acceptGroupBtw(m, ctx) {
      const { cfg, id, messageAt, commandText, imageCount, eventAppId, eventSandbox, cmdEpoch, stillCurrent, recordObserved, eventRawType } = ctx;
      const groupStillConfigured = () => {
        const latest = this.groupConfig(m.groupId);
        return !!latest?.projectId && !!latest.route;
      };
      recordObserved();
      const msgIdx = typeof m.msgIdx === "string" && m.msgIdx.trim() && m.msgIdx.length <= 256 ? m.msgIdx : void 0;
      const reject = async (code, message) => {
        if (!stillCurrent() || !groupStillConfigured()) {
          this.recordLocalFilter(eventRawType, "config_changed_mid_accept");
          this.changed();
          return;
        }
        const j = { id, chatType: "group", appId: eventAppId, sandbox: eventSandbox, groupId: m.groupId, messageId: m.messageId, senderId: m.senderId, msgIdx, createdAt: messageAt, imageCount: 0, state: "failed", code, delivery: "passive", finalEligible: false, memberObserved: true };
        const text = typeof message === "string" ? message.trim().slice(0, 1800) : "";
        if (!text) {
          this.jobs.push(j);
          await this.save();
          this.changed();
          return;
        }
        if (this.connection !== "connected" || !this.matches(j)) {
          this.jobs.push(j);
          await this.save();
          this.changed();
          return;
        }
        j.state = "replying";
        j.finalText = text;
        j.finalFingerprint = await digest(text);
        if (!stillCurrent() || !groupStillConfigured()) {
          this.recordLocalFilter(eventRawType, "config_changed_mid_accept");
          this.changed();
          return;
        }
        this.jobs.push(j);
        await this.save();
        this.changed();
        if (!stillCurrent() || this.connection !== "connected" || !this.matches(j) || !groupStillConfigured()) {
          j.state = "failed";
          j.code = this.connection !== "connected" ? "QQ_NOT_CONNECTED" : "CONFIG_CHANGED";
          delete j.finalText;
          delete j.finalFingerprint;
          await this.save();
          this.changed();
          return;
        }
        j.commandDispatched = true;
        try {
          const res = await this.host.node("qq/command-reply", { appId: j.appId, sandbox: j.sandbox, epoch: cmdEpoch, chatType: "group", groupId: j.groupId, senderId: j.senderId, messageId: j.messageId, msgIdx: j.msgIdx, text: j.finalText });
          if (res?.sent === true) {
            j.state = "replied";
            if (typeof res.messageId === "string" && res.messageId) j.replyId = res.messageId;
          } else if (res?.outcome === "rejected") {
            j.state = "failed";
            j.code = res.code || "QQ_COMMAND_REJECTED";
          } else {
            j.state = "uncertain";
            j.code = res?.code || "QQ_SEND_UNCERTAIN";
          }
        } catch (e) {
          j.state = ["QQ_NOT_CONNECTED", "INVALID_REPLY"].includes(e?.code) ? "failed" : "uncertain";
          j.code = e?.code || "QQ_SEND_UNCERTAIN";
        } finally {
          delete j.commandDispatched;
        }
        delete j.finalText;
        delete j.finalFingerprint;
        await this.save();
        this.changed();
      };
      if (!groupBtwAdmin(cfg, m.senderId)) {
        await reject("BTW_FORBIDDEN", "\u4F60\u4E0D\u5728\u672C\u7FA4 /btw \u7BA1\u7406\u5458\u767D\u540D\u5355\u4E2D\uFF0C\u65E0\u6743\u5207\u5165\u5176\u4ED6\u6210\u5458\u4F1A\u8BDD\u3002");
        return;
      }
      if (m.hasAttachments && (!imageCount || m.attachmentCode)) {
        await reject(m.attachmentCode || "QUESTION_CONTENT_INVALID", "\u56FE\u7247\u9644\u4EF6\u65E0\u6548\u6216\u683C\u5F0F\u4E0D\u53D7\u652F\u6301\uFF0C/btw \u672A\u6267\u884C\u3002");
        return;
      }
      if (typeof m.text === "string" && m.text.length > 12e3) {
        await reject("BTW_INVALID", "/btw \u6D88\u606F\u8FC7\u957F\uFF0C\u672A\u6267\u884C\u3002");
        return;
      }
      let members = [];
      try {
        if (typeof this.host.btwMembers === "function") members = await this.host.btwMembers({ botId: this.host.botId || "bot1", groupId: m.groupId, appId: eventAppId, sandbox: eventSandbox }) || [];
      } catch {
        members = [];
      }
      if (!stillCurrent() || !groupStillConfigured()) {
        this.recordLocalFilter(eventRawType, "config_changed_mid_accept");
        this.changed();
        return;
      }
      const resolved = resolveBtwCommand({ commandText, mentions: Array.isArray(m.mentions) ? m.mentions : [], members, eventAppId, hasImage: imageCount > 0 });
      if (!resolved.ok) {
        await reject(resolved.code, resolved.message);
        return;
      }
      const target = resolved.target, targetDisplay = target.name || target.alias || target.observed_name || "";
      const actorRow = members.find((item) => item && item.member_openid === m.senderId);
      const actorDisplay = cleanBtwName(m.senderName) || cleanBtwName(actorRow?.name) || "";
      const job = { id, chatType: "group", appId: eventAppId, sandbox: eventSandbox, groupId: m.groupId, messageId: m.messageId, senderId: target.member_openid, msgIdx, createdAt: messageAt, imageCount, text: resolved.body, btw: true, actorSenderId: m.senderId, ...actorDisplay ? { actorDisplayName: actorDisplay } : {}, ...targetDisplay ? { targetDisplayName: targetDisplay } : {}, state: "queued", finalEligible: false, memberObserved: false, projectId: cfg.projectId, route: cfg.route, quiet: cfg.quiet, quietPermission: cfg.quietPermission, ...cfg.quietGrant ? { quietGrant: cfg.quietGrant } : {}, configKey: groupKey(cfg) };
      if (!this.hasActiveTargetSession(job)) {
        await reject("BTW_NO_ACTIVE_SESSION", "\u76EE\u6807\u6210\u5458\u5F53\u524D\u6CA1\u6709\u6D3B\u8DC3\u4F1A\u8BDD\uFF0C\u65E0\u6CD5\u5207\u5165\u3002");
        return;
      }
      if (this.jobs.filter((x) => ["queued", "sending"].includes(x.state)).length >= 12) {
        await reject("QUEUE_FULL", "\u5F53\u524D\u6392\u961F\u6D88\u606F\u8F83\u591A\uFF0C\u8BF7\u7A0D\u540E\u518D\u8BD5\u3002");
        return;
      }
      this.jobs.push(job);
      await this.save();
      this.changed();
      await this.pump();
    }
    async accept(m) {
      if (!this.cfg.enabled) {
        this.recordLocalFilter(m?.rawEventType, "bot_disabled");
        this.changed();
        return;
      }
      if (m.appId !== this.cfg.appId) {
        this.recordLocalFilter(m?.rawEventType, "app_id_mismatch");
        this.changed();
        return;
      }
      if (m.sandbox !== void 0 && !!m.sandbox !== !!this.cfg.sandbox) {
        this.recordLocalFilter(m?.rawEventType, "sandbox_mismatch");
        this.changed();
        return;
      }
      if (m.epoch !== void 0 && this.connectionEpoch !== null && m.epoch !== this.connectionEpoch) {
        this.recordLocalFilter(m?.rawEventType, "epoch_mismatch");
        this.changed();
        return;
      }
      if (m.senderIsBot) {
        this.recordLocalFilter(m?.rawEventType, "sender_is_bot");
        this.changed();
        return;
      }
      if (m.kind === "c2c") {
        await this.acceptPrivate(m);
        return;
      }
      if (m.kind !== "group") {
        this.recordLocalFilter(m?.rawEventType, "non_group");
        this.changed();
        return;
      }
      if (m.rawEventType !== "GROUP_AT_MESSAGE_CREATE") {
        this.recordLocalFilter(m?.rawEventType, "unsupported_event_type");
        this.changed();
        return;
      }
      if (!messageIdValid(m.messageId) || ![m.groupId, m.senderId].every((x) => typeof x === "string" && x.length > 0 && x.length <= 160)) {
        this.recordLocalFilter(m.rawEventType, "invalid_identifiers");
        this.changed();
        return;
      }
      const messageAt = Date.parse(m.timestamp);
      if (!Number.isFinite(messageAt) || messageAt < this.now() - 864e5 || messageAt > this.now() + 6e4) {
        this.recordLocalFilter(m.rawEventType, "event_time_invalid");
        this.connectionCode = "EVENT_TIME_INVALID";
        this.changed();
        return;
      }
      const eventAppId = m.appId, eventSandbox = m.sandbox !== void 0 ? !!m.sandbox : !!this.cfg.sandbox, eventEpoch = m.epoch, cmdEpoch = eventEpoch !== void 0 ? eventEpoch : this.connectionEpoch, runtimeGen = this.runtimeGeneration;
      const stillCurrent = () => this.cfg.enabled && this.runtimeGeneration === runtimeGen && this.cfg.appId === eventAppId && !!this.cfg.sandbox === eventSandbox && (cmdEpoch === null || this.connectionEpoch === cmdEpoch);
      this.jobs = this.jobs.filter((j2) => j2.finalEligible || j2.state === "uncertain" || !DONE.has(j2.state) || j2.createdAt >= this.now() - 864e5);
      const id = "qq:" + await digest([this.host.botId || "bot1", eventAppId, eventSandbox, m.groupId, m.messageId]);
      if (!stillCurrent()) {
        this.recordLocalFilter(m.rawEventType, "config_changed_mid_accept");
        this.changed();
        return;
      }
      if (this.jobs.some((j2) => j2.id === id) || this.jobs.some((j2) => j2.legacy && j2.appId === eventAppId && j2.messageId === m.messageId)) {
        this.recordLocalFilter(m.rawEventType, "duplicate_message");
        this.changed();
        return;
      }
      const recordObserved = () => {
        const isNewGroup = !this.groups.some((g) => g.id === m.groupId);
        if (isNewGroup) {
          this.groups.push({ id: m.groupId, firstSeenAt: this.now() });
          this.host.onGroupObserved?.(m.groupId);
        }
        this.groups = this.groups.slice(-40);
        if (typeof this.host.observeMember === "function") this.host.observeMember(m.groupId, m.senderId, typeof m.senderName === "string" ? m.senderName : "", messageAt, { appId: eventAppId, sandbox: eventSandbox });
        else if (typeof m.senderName === "string" && m.senderName.trim()) this.host.observeName?.(m.groupId, m.senderId, m.senderName);
      };
      if (this.jobs.length >= 200) {
        recordObserved();
        this.recordLocalFilter(m.rawEventType, "inbox_full");
        this.connectionCode = "INBOX_FULL";
        this.changed();
        await this.save();
        return;
      }
      const cfg = this.groupConfig(m.groupId), rawText = typeof m.text === "string" ? m.text.trim() : "";
      const mention = /^<@!?(\d+)>/.exec(rawText);
      const commandText = mention?.[1] === eventAppId ? rawText.slice(mention[0].length).trimStart() : rawText;
      const imageCount = Number.isInteger(m.imageCount) && m.imageCount > 0 && m.imageCount <= 4 ? m.imageCount : 0;
      const parsedGroupCmd = parseGroupLocalCommand(commandText);
      const isSelfNameCmd = parsedGroupCmd?.kind === "set-self-name";
      const isDocCmd = parsedGroupCmd?.kind === "doc-list";
      const isConfiguredForCommand = isSelfNameCmd || isDocCmd ? !!cfg?.projectId : !!cfg?.projectId && !!cfg.route;
      if (isConfiguredForCommand && !isSelfNameCmd && cfg.requireRealName !== false && typeof this.host.checkRealName === "function") {
        const gate = await this.host.checkRealName({ groupId: m.groupId, groupLabel: cfg.label || "", senderId: m.senderId, identity: { appId: eventAppId, sandbox: eventSandbox } });
        const groupStillReady = () => {
          const latest = this.groupConfig(m.groupId);
          return isDocCmd ? !!latest?.projectId : !!latest?.projectId && !!latest.route;
        };
        if (!stillCurrent() || !groupStillReady()) {
          this.recordLocalFilter(m.rawEventType, "config_changed_mid_accept");
          this.changed();
          return;
        }
        if (gate && gate.allowed === false) {
          recordObserved();
          const gateCode = typeof gate.code === "string" && /^[A-Z][A-Z0-9_]{0,79}$/.test(gate.code) ? gate.code : "REAL_NAME_REQUIRED";
          this.recordLocalFilter(m.rawEventType, gateCode.toLowerCase());
          const gateText = typeof gate.message === "string" ? gate.message.trim().slice(0, 1800) : "";
          const msgIdx = typeof m.msgIdx === "string" && m.msgIdx.trim() && m.msgIdx.length <= 256 ? m.msgIdx : void 0;
          const j2 = { id, chatType: "group", appId: eventAppId, sandbox: eventSandbox, groupId: m.groupId, messageId: m.messageId, senderId: m.senderId, msgIdx, createdAt: messageAt, imageCount: 0, state: "failed", code: gateCode, delivery: "passive", finalEligible: false, memberObserved: true };
          if (!gateText || this.connection !== "connected" || !this.matches(j2)) {
            if (gateText && this.connection !== "connected") j2.code = "QQ_NOT_CONNECTED";
            this.jobs.push(j2);
            await this.save();
            this.changed();
            return;
          }
          j2.state = "replying";
          j2.finalText = gateText;
          j2.finalFingerprint = await digest(gateText);
          if (!stillCurrent() || !groupStillReady()) {
            this.recordLocalFilter(m.rawEventType, "config_changed_mid_accept");
            this.changed();
            return;
          }
          this.jobs.push(j2);
          await this.save();
          this.changed();
          if (!stillCurrent() || this.connection !== "connected" || !this.matches(j2) || !groupStillReady()) {
            j2.state = "failed";
            j2.code = this.connection !== "connected" ? "QQ_NOT_CONNECTED" : "CONFIG_CHANGED";
            delete j2.finalText;
            delete j2.finalFingerprint;
            await this.save();
            this.changed();
            return;
          }
          j2.commandDispatched = true;
          try {
            const res = await this.host.node("qq/command-reply", { appId: j2.appId, sandbox: j2.sandbox, epoch: cmdEpoch, chatType: "group", groupId: j2.groupId, senderId: j2.senderId, messageId: j2.messageId, msgIdx: j2.msgIdx, text: j2.finalText });
            if (res?.sent === true) {
              j2.state = "replied";
              j2.code = gateCode;
              if (typeof res.messageId === "string" && res.messageId) j2.replyId = res.messageId;
            } else if (res?.outcome === "rejected") {
              j2.state = "failed";
              j2.code = res.code || "QQ_COMMAND_REJECTED";
            } else {
              j2.state = "uncertain";
              j2.code = res?.code || "QQ_SEND_UNCERTAIN";
            }
          } catch (e) {
            j2.state = ["QQ_NOT_CONNECTED", "INVALID_REPLY"].includes(e?.code) ? "failed" : "uncertain";
            j2.code = e?.code || "QQ_SEND_UNCERTAIN";
          } finally {
            delete j2.commandDispatched;
          }
          delete j2.finalText;
          delete j2.finalFingerprint;
          await this.save();
          this.changed();
          return;
        }
      }
      if (cfg?.projectId && cfg.route && BTW_COMMAND_RE.test(commandText)) {
        await this.acceptGroupBtw(m, { cfg, id, messageAt, commandText, imageCount, eventAppId, eventSandbox, cmdEpoch, stillCurrent, recordObserved, eventRawType: m.rawEventType });
        return;
      }
      const localCmd = isDocCmd ? cfg?.projectId ? m.hasAttachments || imageCount ? { kind: "doc-invalid-media" } : parsedGroupCmd : null : isSelfNameCmd ? cfg?.projectId ? m.hasAttachments || imageCount ? { kind: "set-self-name-invalid-media" } : parsedGroupCmd : null : cfg?.projectId && cfg.route && !m.hasAttachments && !imageCount ? parsedGroupCmd : null;
      if (localCmd && typeof this.host.handleGroupCommand === "function") {
        const code = localCmd.kind === "usage-forbidden" ? "USAGE_ADMIN_ONLY" : localCmd.kind === "set-self-name" || localCmd.kind === "set-self-name-invalid-media" ? "MEMBER_ALIAS_UPDATED" : localCmd.kind === "lan-files" ? "LAN_FILES_QUERY" : localCmd.kind === "doc-list" || localCmd.kind === "doc-invalid-media" ? "DOC_STATUS_QUERY" : "USAGE_QUERY";
        const replySpec = await this.host.handleGroupCommand(localCmd, { groupId: m.groupId, groupLabel: cfg.label || "", senderId: m.senderId, commandId: id, identity: { appId: eventAppId, sandbox: eventSandbox }, requireRealName: cfg.requireRealName !== false });
        const groupStillConfigured = () => {
          const latest = this.groupConfig(m.groupId);
          return localCmd.kind === "doc-list" || localCmd.kind === "doc-invalid-media" || localCmd.kind === "set-self-name" || localCmd.kind === "set-self-name-invalid-media" ? !!latest?.projectId : !!latest?.projectId && !!latest.route;
        };
        if (!stillCurrent() || !groupStillConfigured()) {
          this.recordLocalFilter(m.rawEventType, "config_changed_mid_accept");
          this.changed();
          return;
        }
        const replyText = typeof replySpec === "string" ? replySpec.trim() : typeof replySpec?.text === "string" ? replySpec.text.trim() : "";
        const fallbackText = typeof replySpec === "object" && typeof replySpec?.fallbackText === "string" ? replySpec.fallbackText.trim() : "";
        const commitFn = typeof replySpec === "object" && typeof replySpec?.commit === "function" ? replySpec.commit : null;
        const j2 = { id, chatType: "group", appId: eventAppId, sandbox: eventSandbox, groupId: m.groupId, messageId: m.messageId, senderId: m.senderId, msgIdx: typeof m.msgIdx === "string" && m.msgIdx.trim() && m.msgIdx.length <= 256 ? m.msgIdx : void 0, createdAt: messageAt, imageCount: 0, state: "failed", code, delivery: "passive", finalEligible: false, memberObserved: false };
        if (!replyText) {
          recordObserved();
          j2.memberObserved = true;
          this.jobs.push(j2);
          await this.save();
          this.changed();
          return;
        }
        if (this.connection !== "connected" || !this.matches(j2)) {
          j2.code = "QQ_NOT_CONNECTED";
          this.jobs.push(j2);
          await this.save();
          this.changed();
          return;
        }
        j2.state = "replying";
        j2.finalText = replyText.slice(0, 1800);
        j2.finalFingerprint = await digest(j2.finalText);
        if (!stillCurrent() || !groupStillConfigured()) {
          this.recordLocalFilter(m.rawEventType, "config_changed_mid_accept");
          this.changed();
          return;
        }
        this.jobs.push(j2);
        await this.save();
        this.changed();
        const applyCommit = async () => {
          if (!stillCurrent() || this.connection !== "connected" || !this.matches(j2) || !groupStillConfigured()) return false;
          if (commitFn) {
            await commitFn();
            j2.commandCommitted = true;
            if (!stillCurrent() || this.connection !== "connected" || !this.matches(j2) || !groupStillConfigured()) return true;
          }
          recordObserved();
          j2.memberObserved = true;
          return true;
        };
        const committed = await (typeof this.host.serializeWithConfig === "function" ? this.host.serializeWithConfig(applyCommit) : applyCommit());
        if (!committed) {
          j2.state = "cancelled";
          j2.code = "CONFIG_CHANGED";
          delete j2.finalText;
          delete j2.finalFingerprint;
          await this.save();
          this.changed();
          return;
        }
        if (!stillCurrent() || this.connection !== "connected" || !this.matches(j2) || !groupStillConfigured()) {
          j2.state = "failed";
          j2.code = this.connection !== "connected" ? "QQ_NOT_CONNECTED" : "CONFIG_CHANGED";
          delete j2.finalText;
          delete j2.finalFingerprint;
          await this.save();
          if (j2.commandCommitted) this.host.confirmCommittedCommand?.(j2.id);
          this.changed();
          return;
        }
        j2.commandDispatched = true;
        try {
          const res = await this.host.node("qq/command-reply", { appId: j2.appId, sandbox: j2.sandbox, epoch: cmdEpoch, chatType: "group", groupId: j2.groupId, senderId: j2.senderId, messageId: j2.messageId, msgIdx: j2.msgIdx, text: j2.finalText, ...fallbackText ? { fallbackText: fallbackText.slice(0, 1800) } : {} });
          if (res?.sent === true) {
            j2.state = "replied";
            j2.code = code;
            if (typeof res.messageId === "string" && res.messageId) j2.replyId = res.messageId;
          } else if (res?.outcome === "rejected") {
            j2.state = "failed";
            j2.code = res.code || "QQ_COMMAND_REJECTED";
          } else {
            j2.state = "uncertain";
            j2.code = res?.code || "QQ_SEND_UNCERTAIN";
          }
        } catch (e) {
          j2.state = ["QQ_NOT_CONNECTED", "INVALID_REPLY"].includes(e?.code) ? "failed" : "uncertain";
          j2.code = e?.code || "QQ_SEND_UNCERTAIN";
        } finally {
          delete j2.commandDispatched;
        }
        delete j2.finalText;
        delete j2.finalFingerprint;
        await this.save();
        if (j2.commandCommitted) this.host.confirmCommittedCommand?.(j2.id);
        this.changed();
        return;
      }
      recordObserved();
      const newSession = /^\/new(?:\s|$)/.test(commandText);
      const text = newSession ? commandText.slice(4).trim() : rawText;
      const j = { id, chatType: "group", appId: eventAppId, sandbox: eventSandbox, groupId: m.groupId, messageId: m.messageId, senderId: m.senderId, msgIdx: typeof m.msgIdx === "string" && m.msgIdx.trim() && m.msgIdx.length <= 256 ? m.msgIdx : void 0, createdAt: messageAt, imageCount, text, ...newSession ? { newSession } : {}, state: "queued", finalEligible: false, ...cfg ? { projectId: cfg.projectId, route: cfg.route, quiet: cfg.quiet, quietPermission: cfg.quietPermission, ...cfg.quietGrant ? { quietGrant: cfg.quietGrant } : {}, configKey: groupKey(cfg) } : {} };
      if (!cfg?.projectId || !cfg.route) {
        j.state = "failed";
        j.code = "GROUP_CONFIG_REQUIRED";
        this.recordLocalFilter(m.rawEventType, "group_config_required");
      } else if (!newSession && !text && !imageCount || rawText.length > 12e3 || m.hasAttachments && (!imageCount || m.attachmentCode)) {
        j.state = "failed";
        j.code = m.attachmentCode || "QUESTION_CONTENT_INVALID";
        this.recordLocalFilter(m.rawEventType, j.code.toLowerCase());
      } else if (this.jobs.filter((j2) => ["queued", "sending"].includes(j2.state)).length >= 12) {
        j.state = "failed";
        j.code = "QUEUE_FULL";
        this.recordLocalFilter(m.rawEventType, "queue_full");
      }
      this.jobs.push(j);
      await this.save();
      this.changed();
      await this.pump();
    }
    async acceptPrivate(m) {
      if (!this.cfg.enabled) {
        this.recordLocalFilter(m?.rawEventType, "bot_disabled");
        this.changed();
        return;
      }
      if (m.appId !== this.cfg.appId) {
        this.recordLocalFilter(m?.rawEventType, "app_id_mismatch");
        this.changed();
        return;
      }
      if (m.sandbox !== void 0 && !!m.sandbox !== !!this.cfg.sandbox) {
        this.recordLocalFilter(m?.rawEventType, "sandbox_mismatch");
        this.changed();
        return;
      }
      if (m.epoch !== void 0 && this.connectionEpoch !== null && m.epoch !== this.connectionEpoch) {
        this.recordLocalFilter(m?.rawEventType, "epoch_mismatch");
        this.changed();
        return;
      }
      if (m.senderIsBot) {
        this.recordLocalFilter(m?.rawEventType, "sender_is_bot");
        this.changed();
        return;
      }
      if (m.rawEventType !== "C2C_MESSAGE_CREATE") {
        this.recordLocalFilter(m?.rawEventType, "unsupported_event_type");
        this.changed();
        return;
      }
      if (!messageIdValid(m.messageId) || typeof m.senderId !== "string" || !CHAT_ID_RE.test(m.senderId)) {
        this.recordLocalFilter(m.rawEventType, "invalid_identifiers");
        this.changed();
        return;
      }
      if (!this.cfg.privateChat.enabled) {
        this.recordLocalFilter(m.rawEventType, "private_chat_disabled");
        this.changed();
        return;
      }
      if (!privateAdmin(this.cfg.privateChat, m.senderId)) {
        this.recordLocalFilter(m.rawEventType, "private_admin_denied");
        this.changed();
        return;
      }
      const messageAt = Date.parse(m.timestamp);
      if (!Number.isFinite(messageAt) || messageAt < this.now() - 864e5 || messageAt > this.now() + 6e4) {
        this.recordLocalFilter(m.rawEventType, "event_time_invalid");
        this.connectionCode = "EVENT_TIME_INVALID";
        this.changed();
        return;
      }
      const eventAppId = m.appId, eventSandbox = m.sandbox !== void 0 ? !!m.sandbox : !!this.cfg.sandbox, eventEpoch = m.epoch, cmdEpoch = eventEpoch !== void 0 ? eventEpoch : this.connectionEpoch, runtimeGen = this.runtimeGeneration;
      const stillCurrent = () => this.cfg.enabled && this.runtimeGeneration === runtimeGen && this.cfg.appId === eventAppId && !!this.cfg.sandbox === eventSandbox && this.cfg.privateChat.enabled && privateAdmin(this.cfg.privateChat, m.senderId) && (cmdEpoch === null || this.connectionEpoch === cmdEpoch);
      this.jobs = this.jobs.filter((j2) => j2.finalEligible || j2.state === "uncertain" || !DONE.has(j2.state) || j2.createdAt >= this.now() - 864e5);
      const id = "qq:" + await digest([this.host.botId || "bot1", eventAppId, eventSandbox, "c2c", m.senderId, m.messageId]);
      if (!stillCurrent()) {
        this.recordLocalFilter(m.rawEventType, "config_changed_mid_accept");
        this.changed();
        return;
      }
      if (this.jobs.some((j2) => j2.id === id)) {
        this.recordLocalFilter(m.rawEventType, "duplicate_message");
        this.changed();
        return;
      }
      if (this.jobs.length >= 200) {
        this.recordLocalFilter(m.rawEventType, "inbox_full");
        this.connectionCode = "INBOX_FULL";
        this.changed();
        await this.save();
        return;
      }
      const pc = this.cfg.privateChat, rawText = typeof m.text === "string" ? m.text.trim() : "";
      const imageCount = Number.isInteger(m.imageCount) && m.imageCount > 0 && m.imageCount <= 4 ? m.imageCount : 0;
      const parsedAdminCmd = parseAdminLocalCommand(rawText);
      const localCmd = parsedAdminCmd?.kind === "doc-list" ? m.hasAttachments || imageCount ? { kind: "doc-invalid-media" } : parsedAdminCmd : !m.hasAttachments && !imageCount ? parsedAdminCmd : null;
      if (localCmd && typeof this.host.handleAdminCommand === "function") {
        const code = localCmd.kind === "set-member-name" ? "MEMBER_ALIAS_UPDATED" : localCmd.kind === "doc-list" || localCmd.kind === "doc-invalid-media" ? "ADMIN_DOC_QUERY" : "ADMIN_USAGE_QUERY";
        const replySpec = await this.host.handleAdminCommand(localCmd, { senderId: m.senderId, commandId: id, identity: { appId: eventAppId, sandbox: eventSandbox } });
        if (!stillCurrent()) {
          this.recordLocalFilter(m.rawEventType, "config_changed_mid_accept");
          this.changed();
          return;
        }
        const replyText = typeof replySpec === "string" ? replySpec.trim() : typeof replySpec?.text === "string" ? replySpec.text.trim() : "";
        const commitFn = typeof replySpec === "object" && typeof replySpec?.commit === "function" ? replySpec.commit : null;
        const j2 = { id, chatType: "c2c", appId: eventAppId, sandbox: eventSandbox, senderId: m.senderId, messageId: m.messageId, msgIdx: typeof m.msgIdx === "string" && m.msgIdx.trim() && m.msgIdx.length <= 256 ? m.msgIdx : void 0, createdAt: messageAt, imageCount: 0, state: "failed", code, delivery: "passive", finalEligible: false, admin: true };
        if (!replyText) {
          this.jobs.push(j2);
          await this.save();
          this.changed();
          return;
        }
        if (this.connection !== "connected" || !this.matches(j2)) {
          j2.code = "QQ_NOT_CONNECTED";
          this.jobs.push(j2);
          await this.save();
          this.changed();
          return;
        }
        j2.state = "replying";
        j2.finalText = replyText.slice(0, 1800);
        j2.finalFingerprint = await digest(j2.finalText);
        if (!stillCurrent()) {
          this.recordLocalFilter(m.rawEventType, "config_changed_mid_accept");
          this.changed();
          return;
        }
        this.jobs.push(j2);
        await this.save();
        this.changed();
        const applyCommit = async () => {
          if (!stillCurrent() || this.connection !== "connected" || !this.matches(j2)) return false;
          if (commitFn) {
            await commitFn();
            j2.commandCommitted = true;
          }
          return true;
        };
        const committed = await (typeof this.host.serializeWithConfig === "function" ? this.host.serializeWithConfig(applyCommit) : applyCommit());
        if (!committed) {
          j2.state = "cancelled";
          j2.code = this.privateRevoked(j2) ? "PRIVATE_ADMIN_REVOKED" : "CONFIG_CHANGED";
          delete j2.finalText;
          delete j2.finalFingerprint;
          await this.save();
          this.changed();
          return;
        }
        if (!stillCurrent() || this.connection !== "connected" || !this.matches(j2)) {
          j2.state = "failed";
          j2.code = this.connection !== "connected" ? "QQ_NOT_CONNECTED" : this.privateRevoked(j2) ? "PRIVATE_ADMIN_REVOKED" : "CONFIG_CHANGED";
          delete j2.finalText;
          delete j2.finalFingerprint;
          await this.save();
          if (j2.commandCommitted) this.host.confirmCommittedCommand?.(j2.id);
          this.changed();
          return;
        }
        j2.commandDispatched = true;
        try {
          const res = await this.host.node("qq/command-reply", { appId: j2.appId, sandbox: j2.sandbox, epoch: cmdEpoch, chatType: "c2c", senderId: j2.senderId, messageId: j2.messageId, msgIdx: j2.msgIdx, text: j2.finalText });
          if (res?.sent === true) {
            j2.state = "replied";
            j2.code = code;
            if (typeof res.messageId === "string" && res.messageId) j2.replyId = res.messageId;
          } else if (res?.outcome === "rejected") {
            j2.state = "failed";
            j2.code = res.code || "QQ_COMMAND_REJECTED";
          } else {
            j2.state = "uncertain";
            j2.code = res?.code || "QQ_SEND_UNCERTAIN";
          }
        } catch (e) {
          j2.state = ["QQ_NOT_CONNECTED", "INVALID_REPLY"].includes(e?.code) ? "failed" : "uncertain";
          j2.code = e?.code || "QQ_SEND_UNCERTAIN";
        } finally {
          delete j2.commandDispatched;
        }
        delete j2.finalText;
        delete j2.finalFingerprint;
        await this.save();
        if (j2.commandCommitted) this.host.confirmCommittedCommand?.(j2.id);
        this.changed();
        return;
      }
      const newSession = /^\/new(?:\s|$)/.test(rawText);
      const text = newSession ? rawText.slice(4).trim() : rawText;
      const j = { id, chatType: "c2c", appId: eventAppId, sandbox: eventSandbox, senderId: m.senderId, messageId: m.messageId, msgIdx: typeof m.msgIdx === "string" && m.msgIdx.trim() && m.msgIdx.length <= 256 ? m.msgIdx : void 0, createdAt: messageAt, imageCount, text, ...newSession ? { newSession } : {}, state: "queued", finalEligible: false, admin: true, projectId: pc.projectId, route: pc.route, quiet: pc.quiet === true, quietPermission: pc.quietPermission || "follow", ...pc.quietGrant ? { quietGrant: pc.quietGrant } : {}, configKey: privateKey(pc) };
      if (!pc.projectId || !pc.route) {
        j.state = "failed";
        j.code = "PRIVATE_CHAT_CONFIG_REQUIRED";
        this.recordLocalFilter(m.rawEventType, "private_chat_config_required");
      } else if (!newSession && !text && !imageCount || rawText.length > 12e3 || m.hasAttachments && (!imageCount || m.attachmentCode)) {
        j.state = "failed";
        j.code = m.attachmentCode || "QUESTION_CONTENT_INVALID";
        this.recordLocalFilter(m.rawEventType, j.code.toLowerCase());
      } else if (this.jobs.filter((j2) => ["queued", "sending"].includes(j2.state)).length >= 12) {
        j.state = "failed";
        j.code = "QUEUE_FULL";
        this.recordLocalFilter(m.rawEventType, "queue_full");
      }
      this.jobs.push(j);
      await this.save();
      this.changed();
      await this.pump();
    }
    prompt(j) {
      if (this.chatType(j) === "c2c") return JSON.stringify({ request_id: j.id, question: j.text, channel: "c2c", bot_id: this.host.botId || "bot1", sender_id: j.senderId, admin: true });
      if (j.btw === true) return JSON.stringify({ request_id: j.id, question: j.text, btw: true, interjected_by: j.actorDisplayName || "\u7FA4\u7BA1\u7406\u5458", reply_target: j.targetDisplayName || "\u539F\u7528\u6237", note: "\u8FD9\u662F\u4E00\u6761\u7BA1\u7406\u5458\u901A\u8FC7 /btw \u5207\u5165\u7684\u63D2\u8BDD\uFF0C\u4E0D\u662F\u539F\u7528\u6237\u672C\u4EBA\u53D1\u9001\uFF1B\u8BF7\u7ED3\u5408\u5F53\u524D\u4F1A\u8BDD\u4E0A\u4E0B\u6587\u56DE\u7B54\uFF0C\u56DE\u590D\u4ECD\u7136\u76F4\u63A5\u9762\u5411\u539F\u7528\u6237\u3002" });
      return JSON.stringify({ request_id: j.id, question: j.text });
    }
    async pump() {
      if (this.pumping || !this.cfg.enabled || this.connection !== "connected") return;
      const j = this.jobs.find((j2) => j2.state === "queued");
      if (!j) return;
      this.pumping = true;
      const revoked = () => fault2(this.revokedCode(j), this.revokedMessage(j));
      const guard = () => {
        if (!this.jobs.includes(j) || j.state === "cancelled" || j.state === "failed") throw fault2("CONFIG_CHANGED", "\u539F\u673A\u5668\u4EBA\u914D\u7F6E\u5DF2\u6539\u53D8\uFF0C\u672A\u53D1\u9001\u3002");
        if (!this.matches(j)) throw revoked();
        if (this.configKeyFor(j) !== j.configKey) throw fault2(this.chatType(j) === "c2c" ? "PRIVATE_CHAT_CONFIG_CHANGED" : "GROUP_CONFIG_CHANGED", this.chatType(j) === "c2c" ? "\u79C1\u804A\u9879\u76EE\u3001\u6A21\u578B\u6216\u5F00\u5173\u5DF2\u6539\u53D8\u3002" : "\u7FA4\u9879\u76EE\u3001\u6A21\u578B\u6216\u9759\u9ED8\u8BBE\u7F6E\u5DF2\u6539\u53D8\u3002");
      };
      try {
        if (!this.matches(j)) throw revoked();
        const current = this.configKeyFor(j);
        if (current !== j.configKey) throw fault2(this.chatType(j) === "c2c" ? "PRIVATE_CHAT_CONFIG_CHANGED" : "GROUP_CONFIG_CHANGED", this.chatType(j) === "c2c" ? "\u79C1\u804A\u9879\u76EE\u3001\u6A21\u578B\u6216\u5F00\u5173\u5DF2\u6539\u53D8\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u3002" : "\u7FA4\u9879\u76EE\u3001\u6A21\u578B\u6216\u9759\u9ED8\u8BBE\u7F6E\u5DF2\u6539\u53D8\uFF0C\u8BF7\u91CD\u65B0 @\u3002");
        const isBtw = j.btw === true;
        const resetOnly = !isBtw && j.newSession === true && !j.text && !j.imageCount;
        if (!isBtw && j.newSession === true) {
          const key = this.conversationKey(j);
          this.histories = this.histories.filter((h) => h.key !== key);
          if (resetOnly) {
            j.state = "cancelled";
            j.code = "SESSION_RESET";
            delete j.text;
          }
          await this.save();
        }
        if (!resetOnly) {
          guard();
          await this.host.resolve(j.projectId);
          guard();
          let attachments;
          if (j.imageCount) {
            if (!await this.host.imageSupport?.()) throw fault2("IMAGE_HOST_UNSUPPORTED", "\u5BBF\u4E3B\u6CA1\u6709\u56FE\u7247\u6295\u9012\u80FD\u529B\u3002");
            guard();
            attachments = await this.host.images(j, this.connectionEpoch);
            guard();
            if (attachments?.length !== j.imageCount) throw fault2("IMAGE_TRANSFER_INVALID", "\u56FE\u7247\u672A\u5B8C\u6574\u83B7\u53D6\u3002");
          }
          let h;
          if (isBtw) {
            h = this.activeBtwTargetTalk(j);
            if (!h) throw fault2("BTW_NO_ACTIVE_SESSION", "\u76EE\u6807\u6210\u5458\u5F53\u524D\u6CA1\u6709\u6D3B\u8DC3\u4F1A\u8BDD\uFF0C\u672A\u521B\u5EFA\u65B0\u4F1A\u8BDD\u3002");
            j.talkId = h.id;
          } else {
            h = this.bindTalk(j);
          }
          j.state = "sending";
          j.sendKey = j.id;
          await this.save();
          guard();
          this.targetFlight = this.host.send({ taskId: h.taskId, projectId: j.projectId, route: j.route, quiet: j.quiet, quietPermission: j.quietPermission, quietGrant: j.quietGrant, requestKey: j.sendKey, text: this.prompt(j), botId: this.host.botId || "bot1", chatType: this.chatType(j), groupId: j.groupId, senderId: j.senderId, ...isBtw ? { requireExistingTask: true } : {}, ...attachments ? { attachments } : {} }, guard);
          const receipt = await this.targetFlight;
          guard();
          if (receipt.accepted !== true || typeof receipt.taskId !== "string" || !receipt.taskId) throw fault2("DELIVERY_UNCERTAIN", "\u95EE\u9898\u53D7\u7406\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u672A\u91CD\u53D1\u3002");
          h.taskId = receipt.taskId;
          h.updatedAt = this.now();
          h.accepted = true;
          j.taskId = receipt.taskId;
          if (receipt.runId) j.runId = receipt.runId;
          if (this.chatType(j) === "group") this.host.bindUsageSession?.(receipt.taskId, { groupId: j.groupId, senderId: j.senderId });
          j.state = "waiting";
          j.finalEligible = true;
          j.slotReleased = true;
          j.blockMember = false;
          delete j.text;
          if (isBtw) {
            delete j.actorDisplayName;
            delete j.targetDisplayName;
          }
          const epoch = this.connectionEpoch;
          j.ackReserved = j.chatType !== "c2c";
          await this.save();
          if (j.chatType !== "c2c" && j.state === "waiting" && !j.claim && this.matches(j) && this.connection === "connected" && this.connectionEpoch === epoch && this.configKeyFor(j) === j.configKey) {
            const ack = isBtw ? { appId: j.appId, sandbox: j.sandbox, epoch, groupId: j.groupId, messageId: j.messageId, msgIdx: j.msgIdx, senderId: j.actorSenderId, text: "\u5DF2\u5207\u5165\u76EE\u6807\u6210\u5458\u4F1A\u8BDD\uFF0C\u6B63\u5728\u5904\u7406 \u{1F440}" } : { appId: j.appId, sandbox: j.sandbox, epoch, groupId: j.groupId, messageId: j.messageId, msgIdx: j.msgIdx, senderId: j.senderId };
            void this.host.node("qq/ack", ack).catch(() => {
            });
          }
        }
      } catch (e) {
        if (j.code === "SESSION_RESET") throw e;
        if (j.state !== "cancelled" && j.state !== "failed") {
          const unknown = j.state === "sending" && !e?.beforeSend;
          j.nativeSubmissionUnknown = unknown;
          j.state = unknown ? "uncertain" : "failed";
          j.blockMember = !!unknown;
          j.code = deliveryCode(e?.code, unknown);
          const detail = sanitizeErrorDetail(e?.message);
          if (detail) j.errorDetail = detail;
          else delete j.errorDetail;
          j.finalEligible = false;
          delete j.text;
          delete j.actorDisplayName;
          delete j.targetDisplayName;
          await this.save();
          this.recordDeliveryFailure(j);
          if (j.btw === true && !unknown && ["BTW_NO_ACTIVE_SESSION", "BTW_ADMIN_REVOKED"].includes(j.code)) {
            const notice = j.code === "BTW_ADMIN_REVOKED" ? "\u7BA1\u7406\u5458 /btw \u6388\u6743\u5DF2\u64A4\u9500\uFF0C\u6D88\u606F\u672A\u53D1\u9001\u3002" : "\u76EE\u6807\u6210\u5458\u7684\u4F1A\u8BDD\u5DF2\u5931\u6548\uFF0C\u672A\u521B\u5EFA\u65B0\u4F1A\u8BDD\u3002";
            try {
              await this.host.node("qq/command-reply", { appId: j.appId, sandbox: j.sandbox, epoch: this.connectionEpoch, chatType: "group", groupId: j.groupId, senderId: j.actorSenderId, messageId: j.messageId, msgIdx: j.msgIdx, text: notice });
            } catch {
            }
          }
          if (unknown) {
            if (j.quiet) this.host.warnQuiet?.();
          } else if (!["SESSION_RESET", "PRIVATE_ADMIN_REVOKED", "BTW_ADMIN_REVOKED", "BTW_NO_ACTIVE_SESSION"].includes(j.code)) {
            this.host.notifyBeforeSendFailure?.({
              botId: this.host.botId || "bot1",
              chatType: this.chatType(j),
              groupId: j.groupId,
              groupLabel: this.chatType(j) === "group" ? this.groupConfig(j.groupId)?.label || "" : "",
              senderId: j.btw === true ? j.actorSenderId || j.senderId : j.senderId,
              requestId: j.id,
              code: j.code,
              detail: j.errorDetail || "",
              quiet: j.quiet === true
            });
          }
        }
      } finally {
        this.targetFlight = null;
        this.pumping = false;
        this.changed();
      }
      await this.pump();
    }
    async forCaller(id, session) {
      if (this.targetFlight) await this.targetFlight.catch(() => {
      });
      const j = this.jobs.find((j2) => j2.id === id);
      if (!j || j.legacy || !session || j.taskId !== session) throw fault2("QUESTION_FORBIDDEN", "\u4EC5\u63A5\u6536\u539F\u95EE\u9898\u7684\u4EFB\u52A1\u53EF\u5904\u7406\u672C\u8BF7\u6C42\u3002");
      if (j.btw === true && this.btwRevoked(j)) throw fault2("BTW_ADMIN_REVOKED", "\u7BA1\u7406\u5458 /btw \u6388\u6743\u5DF2\u64A4\u9500\uFF0C\u672A\u5904\u7406\u3002");
      if (!this.matches(j)) {
        if (this.chatType(j) === "c2c") throw fault2("PRIVATE_ADMIN_REVOKED", "\u79C1\u804A Admin \u6388\u6743\u5DF2\u64A4\u9500\u6216\u673A\u5668\u4EBA\u914D\u7F6E\u5DF2\u6539\u53D8\uFF0C\u672A\u5904\u7406\u3002");
        if (j.btw === true) throw fault2(this.revokedCode(j), this.revokedMessage(j));
      }
      return j;
    }
    async question(id, session) {
      const j = await this.forCaller(id, session);
      const policy = this.outboundPolicyFor(j);
      const isGroup = this.chatType(j) === "group";
      const groupCfg = isGroup ? this.groupConfig(j.groupId) : null;
      const allowLan = isGroup ? lanDownloadAllowed(groupCfg) : false;
      const allowProdAggregateStats = isGroup ? groupCfg?.allowProdAggregateStats === true : true;
      const requireRealName = isGroup ? groupCfg?.requireRealName !== false : false;
      const common = { request_id: j.id, chat_type: this.chatType(j), sender_id: j.senderId, state: j.state, code: j.code, ...j.errorDetail ? { error_detail: j.errorDetail } : {}, image_count: j.imageCount, allow_send_images: policy.allowImages, allow_send_files: policy.allowFiles, allow_lan_download: allowLan, allow_prod_aggregate_stats: allowProdAggregateStats, ...isGroup ? { require_real_name: requireRealName } : {}, ...isGroup && typeof this.host.lanEnabled === "function" ? { lan_download_enabled: allowLan && this.host.lanEnabled() } : {} };
      return this.chatType(j) === "c2c" ? { ...common, user_openid: j.senderId } : { ...common, group_id: j.groupId, ...j.btw === true ? { btw: true, actor_sender_id: j.actorSenderId } : {} };
    }
    outboundPolicyFor(j) {
      return this.chatType(j) === "c2c" ? privateOutboundPolicy(this.cfg.privateChat) : outboundPolicy(this.groupConfig(j.groupId));
    }
    async cleanupOutbound(catalog) {
      const refs = (catalog?.handoffs || []).map((f) => f.ref);
      if (!refs.length || typeof this.host.cleanupHandoff !== "function") return;
      try {
        await this.host.cleanupHandoff(refs);
      } catch {
      }
    }
    async assertOutboundAllowed(catalog, policy, j) {
      const c2c = this.chatType(j) === "c2c", fileCode = c2c ? "C2C_FILE_SEND_DISABLED" : "GROUP_FILE_SEND_DISABLED", imageCode = c2c ? "C2C_IMAGE_SEND_DISABLED" : "GROUP_IMAGE_SEND_DISABLED";
      if (catalog.handoffs.length && !policy.allowFiles) {
        await this.cleanupOutbound(catalog);
        throw fault2(fileCode, mediaErrorMessage(fileCode));
      }
      if (catalog.media.length && !policy.allowImages && !policy.allowFiles) {
        await this.cleanupOutbound(catalog);
        throw fault2(imageCode, mediaErrorMessage(imageCode));
      }
    }
    async prepareOutbound(j, catalog, policy) {
      if (typeof this.host.prepareMedia !== "function") throw fault2("STORAGE_UNSUPPORTED", mediaErrorMessage("STORAGE_UNSUPPORTED"));
      let result;
      const c2c = this.chatType(j) === "c2c";
      try {
        result = await this.host.prepareMedia({ appId: j.appId, sandbox: j.sandbox, epoch: this.connectionEpoch, ...c2c ? { scope: "c2c", targetId: j.senderId, senderId: j.senderId } : { groupId: j.groupId }, requestId: j.id, allowImages: policy.allowImages, allowFiles: policy.allowFiles, attachments: catalog.media, cindy_handoff_files: catalog.handoffs });
      } catch (error2) {
        await this.cleanupOutbound(catalog);
        throw error2;
      }
      return preparedItems(result?.items, catalog.count);
    }
    async reply(id, text, session, args) {
      const j = await this.forCaller(id, session);
      if (j.claim) throw fault2("QUESTION_NOT_WAITING", "\u6B64\u8BF7\u6C42\u4E0D\u80FD\u91CD\u590D\u53D1\u9001\uFF0C\u8BF7\u67E5\u770B\u539F\u72B6\u6001\u3002");
      j.claim = true;
      try {
        const rawFinal = typeof text === "string" ? text.trim() : "";
        const catalog = outboundCatalog(args || {});
        if (!rawFinal && !catalog.count) throw fault2("INVALID_REPLY", "\u8BF7\u63D0\u4F9B\u6587\u5B57\uFF0C\u6216\u901A\u8FC7 attachments \u4EA4\u63A5\u81F3\u5C11\u4E00\u4E2A\u56FE\u7247\u6216\u6587\u4EF6\u3002");
        const final = !rawFinal && j.btw === true && catalog.count > 0 ? "\u4E3A\u4F60\u8865\u5145\u4EE5\u4E0B\u5185\u5BB9\uFF1A" : rawFinal;
        if (final.length > 1800) throw fault2("REPLY_TOO_LONG", "\u8BF7\u5C06\u6700\u7EC8\u7B54\u6848\u7F29\u77ED\u52301800\u5B57\u7B26\u4EE5\u5185\u3002");
        const continuation = j.state === "replied";
        if (!continuation && (!j.finalEligible || j.state !== "waiting")) throw fault2("QUESTION_NOT_WAITING", "\u6B64\u8BF7\u6C42\u4E0D\u80FD\u91CD\u590D\u53D1\u9001\uFF0C\u8BF7\u67E5\u770B\u539F\u72B6\u6001\u3002");
        if (!this.matches(j)) throw fault2(this.revokedCode(j), this.revokedMessage(j));
        if (continuation && !catalog.count && j.finalFingerprint === await digest(final)) return { sent: true, duplicate: true, request_id: id, message_id: j.replyId, delivery: j.delivery };
        const catalogKey = catalog.count ? await digest([final, catalog.identity]) : void 0;
        if (continuation && catalogKey && j.finalCatalogKey === catalogKey) {
          await this.cleanupOutbound(catalog);
          return { sent: true, duplicate: true, request_id: id, message_id: j.replyId, delivery: j.delivery };
        }
        const policy = this.outboundPolicyFor(j);
        if (catalog.count) await this.assertOutboundAllowed(catalog, policy, j);
        const media = catalog.count ? await this.prepareOutbound(j, catalog, policy) : [];
        if (!this.matches(j)) throw fault2(this.revokedCode(j), this.revokedMessage(j));
        const fingerprint = media.length ? await digest([final, media.map((i) => [i.kind, i.sha256, i.fileName])]) : await digest(final);
        if (continuation && j.finalFingerprint === fingerprint) return { sent: true, duplicate: true, request_id: id, message_id: j.replyId, delivery: j.delivery };
        const startSeq = continuation ? (j.replySeq || 1) + 1 : j.ackReserved ? 2 : 1;
        j.replySeq = startSeq;
        j.state = "replying";
        j.finalFingerprint = fingerprint;
        j.finalMediaCount = media.length;
        if (catalogKey) j.finalCatalogKey = catalogKey;
        else delete j.finalCatalogKey;
        if (final) j.finalText = final;
        else delete j.finalText;
        j.preparedMedia = media;
        delete j.priorSentItems;
        try {
          await this.save();
          return await this.deliver(j, "reply");
        } catch (e) {
          if (!["replied", "failed", "uncertain", "cancelled"].includes(j.state)) {
            j.state = "uncertain";
            j.code = e.code || "STATE_WRITE_FAILED";
            j.finalEligible = false;
            delete j.finalMediaCount;
            delete j.finalCatalogKey;
          }
          throw e;
        }
      } finally {
        delete j.claim;
        delete j.preparedMedia;
        delete j.priorSentItems;
        this.changed();
        await this.pump();
      }
    }
    async deliver(j, stage, fromIndex = 0) {
      const guard = () => {
        if (!this.jobs.includes(j)) throw fault2("CONFIG_CHANGED", "\u539F\u673A\u5668\u4EBA\u5DF2\u6539\u53D8\uFF0C\u672A\u53D1\u9001\u3002");
        if (!this.matches(j)) throw fault2(this.revokedCode(j), this.revokedMessage(j));
      };
      const media = Array.isArray(j.preparedMedia) ? j.preparedMedia : [];
      const hasText = typeof j.finalText === "string" && j.finalText.length > 0;
      const count = (hasText ? 1 : 0) + media.length;
      const startSeq = j.replySeq || 1, c2c = this.chatType(j) === "c2c", requireTargetMention = j.btw === true;
      let result;
      try {
        guard();
        result = await this.host.node(stage === "reply" ? "qq/reply" : "qq/final-active", { appId: j.appId, sandbox: j.sandbox, epoch: this.connectionEpoch, requestId: j.id, chatType: this.chatType(j), scope: c2c ? "c2c" : "group", ...c2c ? { senderId: j.senderId } : { groupId: j.groupId }, messageId: j.messageId, senderId: j.senderId, replySeq: startSeq, msgIdx: j.replyId ? j.replyRef : j.msgIdx, text: hasText ? j.finalText : "", media, fromIndex, ...requireTargetMention ? { requireTargetMention: true } : {} });
      } catch (e) {
        if (j.state === "cancelled") throw e;
        j.state = ["CONFIG_CHANGED", "PRIVATE_ADMIN_REVOKED", "BTW_ADMIN_REVOKED", "PRIVATE_CHAT_CONFIG_CHANGED", "QQ_NOT_CONNECTED", "INVALID_REPLY", "INVALID_MEDIA", "GROUP_IMAGE_SEND_DISABLED", "GROUP_FILE_SEND_DISABLED", "C2C_IMAGE_SEND_DISABLED", "C2C_FILE_SEND_DISABLED", "FINAL_STATE_REQUIRED", "FINAL_INBOX_FULL", "PERMISSION_DENIED"].includes(e.code) ? "failed" : "uncertain";
        j.code = e.code || "QQ_SEND_UNCERTAIN";
        j.finalEligible = false;
        delete j.finalText;
        delete j.finalMediaCount;
        delete j.finalCatalogKey;
        await this.save();
        throw fault2(j.code, "\u6700\u7EC8\u53D1\u9001\u672A\u786E\u8BA4\uFF0C\u8BF7\u67E5\u770B\u63D2\u4EF6\u72B6\u6001\u4E0E\u539F\u4F1A\u8BDD\uFF1B\u4E0D\u4F1A\u91CD\u53D1\u3002");
      }
      const targetMentionAccepted = !requireTargetMention || result?.mentionsApplied !== false;
      if (result?.sent === true && targetMentionAccepted && typeof result.messageId === "string" && result.messageId.trim() && result.messageId.length <= 512) {
        const sentItems = [...Array.isArray(j.priorSentItems) ? j.priorSentItems : [], ...Array.isArray(result.sentItems) ? result.sentItems : []];
        const lastRef = sentItems.map((i) => i.refIdx).filter(Boolean).at(-1) ?? (typeof result.refIdx === "string" && result.refIdx ? result.refIdx : void 0);
        j.state = "replied";
        j.delivery = stage === "reply" ? "passive" : "proactive";
        j.replyId = sentItems[0]?.messageId || result.messageId;
        j.replyRef = lastRef;
        j.replySeq = startSeq + count - 1;
        j.sentAt = this.now();
        j.finalEligible = false;
        delete j.finalText;
        delete j.finalMediaCount;
        delete j.code;
        delete j.errorDetail;
        delete j.blockMember;
        delete j.priorSentItems;
        const h = this.talkFor(j);
        if (h) h.updatedAt = this.now();
        await this.save();
        return { sent: true, request_id: j.id, message_id: j.replyId, delivery: j.delivery, ...sentItems.length > 1 ? { message_ids: sentItems.map((i) => i.messageId) } : {}, ...sentItems.length ? { sent_items: sentItems.map((i) => ({ kind: i.kind, message_id: i.messageId })) } : {} };
      }
      if (stage === "reply" && result?.outcome === "rejected" && result?.terminal !== true && result?.sent !== true) {
        const remainingFrom = Number.isSafeInteger(result.remainingFrom) && result.remainingFrom >= 0 && result.remainingFrom < count ? result.remainingFrom : 0;
        j.priorSentItems = Array.isArray(result.sentItems) ? result.sentItems : [];
        j.state = "reply_rejected";
        j.replyFailure = result.code;
        await this.save();
        guard();
        j.state = "proactive_sending";
        await this.save();
        guard();
        return this.deliver(j, "active", remainingFrom);
      }
      j.state = result?.outcome === "rejected" ? "failed" : "uncertain";
      j.code = result?.code || "QQ_SEND_UNCERTAIN";
      j.finalEligible = false;
      delete j.finalText;
      delete j.finalMediaCount;
      delete j.finalCatalogKey;
      await this.save();
      throw fault2(j.code, j.state === "failed" ? "\u6700\u7EC8\u7B54\u6848\u53D1\u9001\u5931\u8D25\uFF0C\u5DF2\u505C\u6B62\u3002" : "\u6700\u7EC8\u7B54\u6848\u53D1\u9001\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u672A\u8865\u53D1\u3002");
    }
    async releaseWaiting(id) {
      const j = this.jobs.find((j2) => j2.id === id);
      if (!j || j.state !== "waiting") throw fault2("QUESTION_NOT_WAITING", "\u53EA\u6709\u7B49\u5F85\u6700\u7EC8\u7B54\u6848\u7684\u8BF7\u6C42\u53EF\u4EE5\u91CA\u653E\u6392\u961F\u4F4D\u7F6E\u3002");
      j.slotReleased = true;
      j.blockMember = false;
      j.code = "WAITING_FINAL_RELEASED";
      await this.save();
      this.changed();
      await this.pump();
      return this.snapshot();
    }
    async status(state, code = "", epoch) {
      if (epoch !== void 0 && epoch !== this.connectionEpoch) return;
      if (!this.cfg.enabled && state !== "idle") return;
      this.connection = state;
      this.connectionCode = code;
      this.changed();
      await this.pump();
    }
    async tick() {
      let dirty = false;
      for (const j of this.jobs) if (this.chatType(j) === "c2c" && !DONE.has(j.state) && !j.commandDispatched && !this.matches(j)) {
        j.state = "cancelled";
        j.code = "PRIVATE_ADMIN_REVOKED";
        j.finalEligible = false;
        delete j.finalText;
        delete j.text;
        dirty = true;
      }
      for (const j of this.jobs) if (j.btw === true && !DONE.has(j.state) && !j.commandDispatched && this.btwRevoked(j)) {
        j.state = "cancelled";
        j.code = "BTW_ADMIN_REVOKED";
        j.finalEligible = false;
        delete j.finalText;
        delete j.text;
        delete j.actorDisplayName;
        delete j.targetDisplayName;
        dirty = true;
      }
      for (const j of this.jobs.filter((j2) => j2.state === "waiting")) {
        if (j.runId && this.host.getRun) try {
          const run = await this.host.getRun(j.runId);
          if (j.state === "waiting" && j.finalEligible && this.jobs.includes(j) && run.runId === j.runId && run.taskId === j.taskId && ["completed", "failed", "cancelled", "interrupted"].includes(run.status) && (!j.slotReleased || j.blockMember !== false || j.code !== "MODEL_ENDED_WITHOUT_REPLY")) {
            j.slotReleased = true;
            j.blockMember = false;
            j.code = "MODEL_ENDED_WITHOUT_REPLY";
            dirty = true;
            if (j.quiet) this.host.warnQuiet?.();
          }
        } catch {
        }
        if (this.now() - j.createdAt > this.cfg.waitAttentionMinutes * 6e4 && !["WAITING_FINAL_ATTENTION", "MODEL_ENDED_WITHOUT_REPLY", "WAITING_FINAL_RELEASED"].includes(j.code)) {
          j.code = "WAITING_FINAL_ATTENTION";
          dirty = true;
          if (j.quiet) this.host.warnQuiet?.();
        }
      }
      const now = this.now(), idleMs = this.cfg.idleMinutes * 6e4, jobsBefore = this.jobs.length, historiesBefore = this.histories.length;
      this.jobs = this.jobs.filter((j) => j.finalEligible || j.state === "uncertain" || !DONE.has(j.state) || j.createdAt >= now - 864e5);
      const activeTalks = new Set(this.jobs.filter((j) => j.finalEligible).map((j) => j.talkId));
      this.histories = this.histories.filter((h) => now - h.updatedAt < idleMs || activeTalks.has(h.id));
      if (this.jobs.length !== jobsBefore || this.histories.length !== historiesBefore) dirty = true;
      if (dirty) await this.save();
      this.changed();
      await this.pump();
    }
  };

  // src/fleet.mjs
  var BridgeFleet = class {
    constructor(host) {
      this.host = host;
      this.controllers = /* @__PURE__ */ new Map();
      this.config = fleetConfig();
      this.desired = this.config;
      this.configuring = Promise.resolve();
      this.recovery = /* @__PURE__ */ new Map();
      this.repairing = false;
      this.lastRecovery = /* @__PURE__ */ new Map();
    }
    async init() {
      for (const id of BOT_IDS) {
        const h = this.host.forBot(id);
        const node = h.node;
        const bridge = new BridgeController({ ...h, botId: id, node: (method, params) => node(method === "qq/connect" ? connectMethod(id) : method, { ...params, botId: id }), changed: () => this.changed() });
        this.controllers.set(id, bridge);
        await bridge.init();
      }
    }
    snapshot() {
      return { version: PLUGIN_VERSION, config: this.config, bots: this.config.bots.map((b) => ({ ...this.controllers.get(b.id)?.snapshot() || { connection: "needs_config", connectionCode: "BOOT_PENDING", jobs: [] }, id: b.id, name: b.name, nextReconnectAt: this.recovery.get(b.id)?.due || null, lastAutoRecoveryAt: this.lastRecovery.get(b.id) || null })), hostImageAttachments: void 0 };
    }
    changed() {
      this.host.changed?.(this.snapshot());
    }
    serializeWithConfig(fn) {
      const run = this.configuring.then(() => fn());
      this.configuring = run.catch(() => {
      });
      return run;
    }
    configure(raw, reconnectId, options) {
      const cfg = fleetConfig(raw, options);
      this.desired = cfg;
      const run = this.configuring.then(async () => {
        const old = this.config;
        this.config = cfg;
        for (const id of BOT_IDS) {
          const next = cfg.bots.find((b) => b.id === id), before = old.bots.find((b) => b.id === id);
          if (JSON.stringify(next) !== JSON.stringify(before) || reconnectId === id || !this.controllers.get(id).configured) {
            await this.controllers.get(id).configure(next || { enabled: false, groupMode: "all" }, reconnectId === id);
            this.controllers.get(id).configured = true;
          }
          if (!next?.enabled) this.recovery.delete(id);
          else this.schedule(id);
        }
        this.changed();
        return this.snapshot();
      });
      this.configuring = run.catch(() => {
      });
      return run;
    }
    async receive(message) {
      const b = this.controllers.get(message.botId || "bot1");
      if (b) await b.receive(message);
    }
    async status(params) {
      const id = params.botId || "bot1", b = this.controllers.get(id);
      if (!b) return;
      await b.status(params.state, params.code, params.epoch);
      if (b.connection === "connected") {
        if (this.recovery.has(id)) this.lastRecovery.set(id, b.now());
        this.recovery.delete(id);
      } else this.schedule(id);
    }
    gateway(params) {
      const id = params?.botId || "bot1", b = this.controllers.get(id);
      if (!b || !params?.gateway) return;
      b.updateGateway(params.gateway, params.epoch);
      this.changed();
    }
    syncGateways(bots) {
      if (!bots || typeof bots !== "object") return;
      let updated = false;
      for (const [id, info] of Object.entries(bots)) {
        const b = this.controllers.get(id);
        if (b && info?.gateway) {
          b.updateGateway(info.gateway, info.epoch);
          updated = true;
        }
      }
      if (updated) this.changed();
    }
    async stopped() {
      for (const [id, b] of this.controllers) {
        await b.status("error", "NODE_STOPPED");
        this.schedule(id, true);
      }
      this.changed();
    }
    repairAllowed(id) {
      const b = this.controllers.get(id), desired = this.desired.bots.find((x) => x.id === id);
      return b?.cfg.enabled && desired?.enabled && desired.appId === b.cfg.appId && !!desired.sandbox === b.cfg.sandbox;
    }
    schedule(id, immediately = false) {
      const b = this.controllers.get(id);
      if (!this.repairAllowed(id) || b.connection !== "error" || !["NODE_STOPPED", "QQ_CONNECTION_FAILED", "NODE_REQUEST_FAILED", "CONNECT_FAILED"].includes(b.connectionCode)) return;
      if (!this.recovery.has(id)) this.recovery.set(id, { due: b.now() + (immediately ? 0 : 5e3), attempts: 0 });
    }
    async recover() {
      if (this.repairing) return;
      this.repairing = true;
      const run = this.configuring.then(async () => {
        for (const [id, b] of this.controllers) {
          this.schedule(id);
          const retry = this.recovery.get(id);
          if (!retry || b.now() < retry.due) continue;
          if (!this.repairAllowed(id) || b.connection === "needs_config") {
            this.recovery.delete(id);
            continue;
          }
          if (b.connection === "connected") {
            this.recovery.delete(id);
            continue;
          }
          const generation = b.runtimeGeneration;
          try {
            const health = await b.host.node("qq/status", { health: true });
            if (!this.repairAllowed(id) || generation !== b.runtimeGeneration) continue;
            if (health.gateway) b.updateGateway(health.gateway, health.epoch);
            if (health.appId === b.cfg.appId && health.epoch === b.connectionEpoch && ["connected", "connecting"].includes(health.state)) {
              await b.status(health.state, health.state === "connecting" ? "QQ_RECONNECTING" : "", health.epoch);
              if (health.state === "connected") {
                this.recovery.delete(id);
                this.lastRecovery.set(id, b.now());
              } else retry.due = b.now() + 15e3;
              continue;
            }
            await b.configure(b.cfg, true);
            if (b.connection === "needs_config") {
              this.recovery.delete(id);
              continue;
            }
          } catch (error2) {
            await b.status(["PERMISSION_DENIED", "QQ_SECRET_REQUIRED"].includes(error2.code) ? "needs_config" : "error", error2.code || "NODE_REQUEST_FAILED");
            if (b.connection === "needs_config") {
              this.recovery.delete(id);
              continue;
            }
          }
          retry.attempts++;
          retry.due = b.now() + Math.min(6e4, 5e3 * 2 ** Math.min(retry.attempts, 4));
        }
        this.changed();
      });
      this.configuring = run.catch(() => {
      });
      try {
        await run;
      } finally {
        this.repairing = false;
      }
    }
    async tick() {
      await this.recover();
      for (const b of this.controllers.values()) await b.tick();
    }
    taskScope(sessionId) {
      for (const b of this.controllers.values()) {
        const scope = b.taskScope(sessionId);
        if (scope) return scope;
      }
      return null;
    }
    taskIdentity(taskId) {
      for (const b of this.controllers.values()) {
        const identity = b.taskIdentity(taskId);
        if (identity) return identity;
      }
      return null;
    }
    knownGroups(id) {
      const b = this.controllers.get(id), cfg = this.config.bots.find((x) => x.id === id);
      return /* @__PURE__ */ new Set([...(cfg?.groups || []).map((g) => g.groupOpenid), ...(b?.groups || []).map((g) => g.id)]);
    }
    knowsGroup(id, groupId) {
      return this.knownGroups(id).has(groupId);
    }
    configuredGroup(id, groupId) {
      const cfg = this.config.bots.find((x) => x.id === id);
      return !!cfg?.groups?.some((g) => g.groupOpenid === groupId);
    }
    adminView(id) {
      const b = this.controllers.get(id), cfg = this.config.bots.find((x) => x.id === id);
      if (!b || !cfg) throw fault2("BOT_CONFIG_INVALID", "\u673A\u5668\u4EBA\u4E0D\u5B58\u5728\u3002");
      const groups = /* @__PURE__ */ new Map();
      for (const g of cfg.groups || []) groups.set(g.groupOpenid, { group_openid: g.groupOpenid, label: g.label || "", configured: true, project_configured: !!g.projectId, route_configured: !!g.route, allow_send_images: g.allowSendImages === true, allow_send_files: g.allowSendFiles === true, allow_lan_download: g.allowLanDownload !== false, allow_wakeup_notice: g.allowWakeupNotice !== false, require_real_name: g.requireRealName !== false, allow_prod_aggregate_stats: g.allowProdAggregateStats === true, quiet: g.quiet === true, btw_admin_openids: Array.isArray(g.btwAdminOpenids) ? [...g.btwAdminOpenids] : [] });
      for (const g of b.groups || []) if (!groups.has(g.id)) groups.set(g.id, { group_openid: g.id, label: "", configured: false, project_configured: false, route_configured: false, allow_send_images: false, allow_send_files: false, allow_lan_download: true, allow_wakeup_notice: true, require_real_name: true, allow_prod_aggregate_stats: false, quiet: false, btw_admin_openids: [] });
      const pc = cfg.privateChat || {};
      return { id: cfg.id, name: cfg.name, connection: b.connection, connectionCode: b.connectionCode, config: { appId: cfg.appId, enabled: cfg.enabled, sandbox: cfg.sandbox, privateChat: { enabled: pc.enabled === true, project_configured: !!pc.projectId, route_configured: !!pc.route, model: pc.route?.model || "", effort: pc.route?.effort || "", admin_whitelist_count: Array.isArray(pc.adminOpenids) ? pc.adminOpenids.length : 0, allow_send_images: pc.allowSendImages !== false, allow_send_files: pc.allowSendFiles !== false } }, groups: [...groups.values()], conversation_count: b.histories.filter((h) => b.now() - h.updatedAt < cfg.idleMinutes * 6e4).length, jobs: { queued: b.jobs.filter((j) => j.state === "queued").length, waiting: b.jobs.filter((j) => j.state === "waiting").length, total: b.jobs.length } };
    }
    async endGroupSession(id, groupId) {
      const b = this.controllers.get(id);
      if (!b) throw fault2("BOT_CONFIG_INVALID", "\u673A\u5668\u4EBA\u4E0D\u5B58\u5728\u3002");
      if (!this.knowsGroup(id, groupId)) throw fault2("GROUP_NOT_FOUND", "\u8BE5\u7FA4\u4E0D\u5C5E\u4E8E\u6B64\u673A\u5668\u4EBA\u3002");
      return b.endGroupSession(groupId);
    }
    async clearHistory(id) {
      const b = this.controllers.get(id);
      if (!b) throw fault2("BOT_CONFIG_INVALID", "\u673A\u5668\u4EBA\u7F16\u53F7\u65E0\u6548\u3002");
      b.histories = [];
      for (const job of b.jobs) if (job.state === "queued") {
        job.state = "failed";
        job.code = "SESSION_UNAVAILABLE";
        delete job.text;
      }
      await b.save();
      this.changed();
      return this.snapshot();
    }
    async clearBot(id) {
      const run = this.configuring.then(async () => {
        const b = this.controllers.get(id);
        if (!b || this.config.bots.some((bot) => bot.id === id)) throw fault2("BOT_STILL_CONFIGURED", "\u8BF7\u5148\u79FB\u9664\u673A\u5668\u4EBA\u914D\u7F6E\uFF0C\u518D\u6E05\u7406\u8BB0\u5F55\u3002");
        if (b.cfg.enabled || b.connection !== "idle") throw fault2("BOT_BUSY", "\u6B64\u673A\u5668\u4EBA\u5C1A\u672A\u5B8C\u5168\u505C\u6B62\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u6E05\u7406\u3002");
        b.runtimeGeneration++;
        b.histories = [];
        b.groups = [];
        b.workerGateway = null;
        b.localGateway = { filteredByReason: {}, recentEvents: [] };
        await b.save();
        this.recovery.delete(id);
        this.lastRecovery.delete(id);
        this.changed();
        return this.snapshot();
      });
      this.configuring = run.catch(() => {
      });
      return run;
    }
    owner(requestId) {
      const b = [...this.controllers.values()].find((b2) => b2.jobs.some((j) => j.id === requestId));
      if (!b) throw fault2("QUESTION_FORBIDDEN", "\u672A\u627E\u5230\u5F53\u524D\u8BF7\u6C42\u3002");
      return b;
    }
    question(id, session) {
      return this.owner(id).question(id, session);
    }
    reply(id, text, session, args) {
      return this.owner(id).reply(id, text, session, args);
    }
  };

  // src/doc-format.mjs
  var clean = (value, max = 120) => typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "";
  function formatDocListReply(result, query = "") {
    const cleanQuery = clean(query, 80);
    const items = Array.isArray(result?.items) ? result.items : [];
    const total = Number.isInteger(result?.total) ? result.total : items.length;
    const multiProject = Number.isInteger(result?.projectCount) && result.projectCount > 1;
    if (!items.length) {
      if (result?.indexFound === 0 && Number.isInteger(result?.indexErrors) && result.indexErrors > 0) {
        return "\u9700\u6C42\u6E05\u5355\u6587\u4EF6\u635F\u574F\u6216\u4E0D\u53EF\u8BFB\u53D6\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458\u68C0\u67E5 proposals/index.json\u3002";
      }
      if (cleanQuery) return `\u672A\u627E\u5230\u5339\u914D\u300C${cleanQuery}\u300D\u7684\u9700\u6C42\u8BB0\u5F55\u3002`;
      if (!result?.indexFound) return "\u5F53\u524D\u9879\u76EE\u6682\u672A\u542F\u7528\u9700\u6C42\u6E05\u5355\uFF08\u672A\u627E\u5230 proposals/index.json\uFF09\u3002";
      return "\u5F53\u524D\u6682\u65E0\u9700\u6C42\u8BB0\u5F55\u3002";
    }
    if (cleanQuery && items.length === 1) {
      const it = items[0];
      const lines2 = [
        `\u9700\u6C42\u8BE6\u60C5\uFF1A${it.id}`,
        `- \u540D\u79F0\uFF1A${it.title}`,
        `- \u72B6\u6001\uFF1A${it.status}${it.version ? `\uFF08${it.version}\uFF09` : ""}`,
        `- \u73A9\u6CD5\u57DF\uFF1A${it.domain || "BY"}`,
        `- \u6700\u540E\u66F4\u65B0\uFF1A${it.updatedAt || "-"}`
      ];
      if (multiProject && it.groupLabel) lines2.push(`- \u6240\u5C5E\u7FA4\uFF1A${it.groupLabel}`);
      if (it.source) lines2.push(`- \u7B56\u5212\u6E90\u6587\u6863\uFF1A${it.source}`);
      if (it.branch) lines2.push(`- \u5F00\u53D1\u5206\u652F\uFF1A${it.branch}`);
      if (it.svnRev) lines2.push(`- SVN\u7248\u672C\uFF1A${it.svnRev}`);
      return lines2.join("\n").slice(0, 1800);
    }
    const header = cleanQuery ? `\u9700\u6C42\u72B6\u6001\u6E05\u5355\uFF08\u5339\u914D\u300C${cleanQuery}\u300D\uFF0C\u5171 ${total} \u6761\uFF09\uFF1A` : `\u9700\u6C42\u72B6\u6001\u6E05\u5355\uFF08\u5171 ${total} \u6761\uFF09\uFF1A`;
    const lines = [header];
    let used = header.length;
    let shown = 0;
    for (const it of items) {
      const prefix = multiProject && it.groupLabel ? `[${it.groupLabel}] ` : "";
      const line = `- ${prefix}${it.id} | ${it.title} | ${it.status} | ${it.updatedAt || "-"}`;
      if (shown > 0 && used + line.length + 40 > 1760) break;
      lines.push(line);
      used += line.length + 1;
      shown += 1;
    }
    if (total > shown) {
      lines.push(`\uFF08\u4EC5\u5C55\u793A\u6700\u65B0 ${shown} \u6761\uFF0C\u53EF\u53D1 /doc <\u7F16\u53F7\u6216\u5173\u952E\u8BCD> \u7B5B\u9009\uFF09`);
    }
    if (Number.isInteger(result?.indexErrors) && result.indexErrors > 0) {
      lines.push(`\uFF08\u6CE8\uFF1A\u53E6\u6709 ${result.indexErrors} \u4E2A\u9879\u76EE\u9700\u6C42\u6E05\u5355\u8BFB\u53D6\u5F02\u5E38\uFF0C\u90E8\u5206\u7ED3\u679C\u53EF\u80FD\u7F3A\u5931\uFF09`);
    }
    return lines.join("\n").slice(0, 1800);
  }

  // src/image-transfer.mjs
  async function collectImages(node, job, epoch) {
    const info = await node("qq/images", { appId: job.appId, requestId: job.id, ...job.chatType === "c2c" ? { chatType: "c2c", senderId: job.senderId } : { groupId: job.groupId }, messageId: job.messageId, epoch });
    if (typeof info?.transferId !== "string") throw fault2("IMAGE_TRANSFER_INVALID", "\u56FE\u7247\u4F20\u8F93\u672A\u80FD\u5F00\u59CB\u3002");
    try {
      if (!Array.isArray(info.images) || info.images.length !== job.imageCount || info.images.length > 4 || info.images.some((i) => !Number.isSafeInteger(i.bytes) || i.bytes < 1 || i.bytes > 5 * 1024 * 1024) || info.images.reduce((n, i) => n + i.bytes, 0) > 20 * 1024 * 1024) throw fault2("IMAGE_TRANSFER_INVALID", "\u56FE\u7247\u6570\u91CF\u6216\u5927\u5C0F\u65E0\u6548\u3002");
      const attachments = [];
      for (let index = 0; index < info.images.length; index++) {
        const image = info.images[index], chunks = [];
        let offset = 0;
        while (offset < image.bytes) {
          const part = await node("qq/image-chunk", { transferId: info.transferId, index, offset });
          const end = Math.min(offset + 192 * 1024, image.bytes), length = end - offset;
          if (part.offset !== offset || part.nextOffset !== end || part.done !== (end === image.bytes) || typeof part.base64 !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(part.base64) || part.base64.length !== Math.ceil(length / 3) * 4) throw fault2("IMAGE_TRANSFER_INVALID", "\u56FE\u7247\u4F20\u8F93\u4E0D\u5B8C\u6574\u3002");
          chunks.push(part.base64);
          offset = end;
        }
        attachments.push({ base64: chunks.join(""), name: /^qq-image-[1-4]\.(png|jpg|webp)$/.test(image.name || "") ? image.name : "qq-image-" + (index + 1) });
      }
      return attachments;
    } finally {
      await node("qq/images-release", { transferId: info.transferId }).catch(() => {
      });
    }
  }

  // src/proactive.mjs
  var RETENTION_MS = 7 * 24 * 60 * 60 * 1e3;
  var MAX_RECORDS = 1e4;
  var MAX_MENTIONS = 5;
  var MENTION_ID_RE = /^[A-Za-z0-9_-]{1,160}$/;
  var HEX64_RE = /^[a-f0-9]{64}$/;
  var QQ_AT_TAG_RE = /<\/?qqbot-at-[a-z0-9_-]*\b/i;
  var MENTION_UNCERTAIN_WARNING = "QQ \u5DF2\u786E\u8BA4\u6D88\u606F\u53D1\u9001\uFF0C\u4F46\u5DE5\u4F5C\u8FDB\u7A0B\u672A\u8FD4\u56DE @ \u63D0\u9192\u72B6\u6001\uFF0C\u8BF7\u67E5\u770B\u76EE\u6807\u7FA4\u786E\u8BA4\u662F\u5426\u5DF2\u89E6\u53D1 @\uFF1B\u4E0D\u8981\u66F4\u6362\u8BF7\u6C42\u7F16\u53F7\u91CD\u53D1\u3002";
  var MAX_SENT_ITEMS = MAX_OUTBOUND_ITEMS + 1;
  var MEDIA_FAILURES = ["GROUP_IMAGE_SEND_DISABLED", "GROUP_FILE_SEND_DISABLED", "STORAGE_UNSUPPORTED", "MEDIA_UNAVAILABLE", "HANDOFF_UNAVAILABLE", "MEDIA_TOO_LARGE", "INVALID_MEDIA"];
  function normalizeMentions(args) {
    const mentionAll = args?.mention_all === void 0 ? false : args.mention_all;
    if (typeof mentionAll !== "boolean") throw fault2("INVALID_GROUP_MESSAGE", "mention_all \u5FC5\u987B\u662F\u5E03\u5C14\u503C\u3002");
    const mentionOpenids = [];
    if (args?.mention_openids !== void 0) {
      if (!Array.isArray(args.mention_openids) || args.mention_openids.length > MAX_MENTIONS) {
        throw fault2("INVALID_GROUP_MESSAGE", "mention_openids \u987B\u4E3A\u6700\u591A 5 \u4E2A\u6709\u6548 member_openid \u7684\u6570\u7EC4\u3002");
      }
      const seen = /* @__PURE__ */ new Set();
      for (const raw of args.mention_openids) {
        if (typeof raw !== "string" || !MENTION_ID_RE.test(raw)) {
          throw fault2("INVALID_GROUP_MESSAGE", "mention_openids \u5305\u542B\u65E0\u6548\u7684 member_openid\u3002");
        }
        if (!seen.has(raw)) {
          seen.add(raw);
          mentionOpenids.push(raw);
        }
      }
    }
    return { mentionAll, mentionOpenids, hasMentions: mentionAll || mentionOpenids.length > 0 };
  }
  function validCatalogKey(record) {
    const hasMentions = record.mentionAll === true || Number.isSafeInteger(record.mentionCount) && record.mentionCount > 0;
    const hasMedia = Number.isSafeInteger(record.mediaCount) && record.mediaCount > 0;
    if (record.catalogKey === void 0) return !hasMentions && !hasMedia;
    if (typeof record.catalogKey !== "string" || record.catalogKey.length > 65536) return false;
    let parsed;
    try {
      parsed = JSON.parse(record.catalogKey);
    } catch {
      return false;
    }
    if (!Array.isArray(parsed) || parsed.length !== 6 && parsed.length !== 7) return false;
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
      state: r.state
    };
    if (r.catalogKey !== void 0) out.catalogKey = r.catalogKey;
    if (r.mediaCount !== void 0) out.mediaCount = r.mediaCount;
    if (r.mentionCount !== void 0) out.mentionCount = r.mentionCount;
    if (r.mentionAll !== void 0) out.mentionAll = r.mentionAll;
    if (r.mentionsApplied !== void 0) out.mentionsApplied = r.mentionsApplied;
    if (r.mentionsUncertain !== void 0) out.mentionsUncertain = r.mentionsUncertain;
    if (r.mentionFallback !== void 0) out.mentionFallback = r.mentionFallback;
    if (r.messageId !== void 0) out.messageId = r.messageId;
    if (r.messageIds !== void 0) out.messageIds = [...r.messageIds];
    if (r.sentItems !== void 0) out.sentItems = r.sentItems.map((item) => ({ kind: item.kind, messageId: item.messageId }));
    if (r.timestamp !== void 0) out.timestamp = r.timestamp;
    if (r.code !== void 0) out.code = r.code;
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
      state: r.state
    };
    if (r.mediaCount !== void 0) out.mediaCount = r.mediaCount;
    if (r.mentionCount !== void 0) out.mentionCount = r.mentionCount;
    if (r.mentionAll !== void 0) out.mentionAll = r.mentionAll;
    if (r.mentionsApplied !== void 0) out.mentionsApplied = r.mentionsApplied;
    if (r.mentionsUncertain !== void 0) out.mentionsUncertain = r.mentionsUncertain;
    if (r.mentionFallback !== void 0) out.mentionFallback = r.mentionFallback;
    if (r.messageId !== void 0) out.messageId = r.messageId;
    if (r.messageIds !== void 0) out.messageIds = [...r.messageIds];
    if (r.sentItems !== void 0) out.sentItems = r.sentItems.map((item) => ({ kind: item.kind, messageId: item.messageId }));
    if (r.timestamp !== void 0) out.timestamp = r.timestamp;
    if (r.code !== void 0) out.code = r.code;
    return out;
  }
  function sendErrorMessage(code) {
    if (code === "QQ_NOT_CONNECTED") return "\u6240\u9009\u673A\u5668\u4EBA\u8FDE\u63A5\u4E0D\u53EF\u7528\u6216\u5DF2\u66F4\u6362\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u6062\u590D\u8FDE\u63A5\u540E\u4F7F\u7528\u65B0\u7684\u8BF7\u6C42\u7F16\u53F7\u53D1\u9001\u3002";
    if (code === "PERMISSION_DENIED") return "Cindy \u672A\u6279\u51C6\u6B64\u673A\u5668\u4EBA\u7684\u8FDE\u63A5\u6743\u9650\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u6743\u9650\u540E\u4F7F\u7528\u65B0\u7684\u8BF7\u6C42\u7F16\u53F7\u53D1\u9001\u3002";
    if (code === "CONFIG_CHANGED") return "\u673A\u5668\u4EBA\u914D\u7F6E\u5DF2\u53D8\u5316\uFF0C\u6D88\u606F\u672A\u53D1\u9001\uFF0C\u8BF7\u6838\u5BF9\u673A\u5668\u4EBA\u548C\u7FA4\u540E\u4F7F\u7528\u65B0\u7684\u8BF7\u6C42\u7F16\u53F7\u53D1\u9001\u3002";
    if (code === "PROACTIVE_FORBIDDEN") return "\u4E3B\u52A8\u6D88\u606F\u987B\u7531\u4E3B\u4EBA\u5728 Cindy \u4EFB\u52A1\u4E2D\u53D1\u8D77\uFF1B\u7FA4\u5185\u95EE\u7B54\u4EFB\u52A1\u53EA\u80FD\u4F7F\u7528 reply_to_qq \u56DE\u590D\u539F\u95EE\u9898\u3002";
    if (code === "PRIVATE_ADMIN_FORBIDDEN") return "\u79C1\u804A Admin \u6388\u6743\u5DF2\u64A4\u9500\u3001\u673A\u5668\u4EBA\u914D\u7F6E\u5DF2\u53D8\u5316\uFF0C\u6216\u76EE\u6807\u7FA4\u4E0D\u5728\u672C\u673A\u5668\u4EBA\u5DF2\u914D\u7F6E\u7FA4\u4E2D\uFF0C\u6D88\u606F\u672A\u53D1\u9001\u3002";
    if (code === "PROACTIVE_STATE_WRITE_FAILED") return "\u53D1\u9001\u524D\u65E0\u6CD5\u4FDD\u5B58\u4E3B\u52A8\u6D88\u606F\u72B6\u6001\uFF0C\u6D88\u606F\u672A\u53D1\u51FA\uFF0C\u8BF7\u6062\u590D\u63D2\u4EF6\u6570\u636E\u5199\u5165\u540E\u4F7F\u7528\u65B0\u7684\u8BF7\u6C42\u7F16\u53F7\u53D1\u9001\u3002";
    if (MEDIA_FAILURES.includes(code)) return mediaErrorMessage(code);
    if (code === "QQ_UPLOAD_FAILED" || code === "QQ_UPLOAD_DAILY_LIMIT") return mediaErrorMessage(code);
    if (code === "QQ_API_40054010") return "QQ \u62E6\u622A\u4E86\u6D88\u606F\u4E2D\u7684\u94FE\u63A5\uFF08QQ_API_40054010\uFF09\uFF0C\u6D88\u606F\u672A\u53D1\u51FA\uFF1B\u8BF7\u68C0\u67E5\u94FE\u63A5\u6216\u6539\u7528\u65E0\u94FE\u63A5\u6587\u672C\u540E\u4F7F\u7528\u65B0\u7684\u8BF7\u6C42\u7F16\u53F7\u53D1\u9001\u3002";
    if (["QQ_API_40034100", "QQ_HTTP_429"].includes(code)) return "QQ \u4E3B\u52A8\u6D88\u606F\u9891\u7387\u6216\u914D\u989D\u5DF2\u8FBE\u4E0A\u9650\uFF0C\u8BF7\u7B49\u5F85\u914D\u989D\u6062\u590D\u540E\u4F7F\u7528\u65B0\u7684\u8BF7\u6C42\u7F16\u53F7\u53D1\u9001\u3002";
    if (["QQ_API_40034101", "QQ_API_40054003"].includes(code)) return "\u673A\u5668\u4EBA\u4E0D\u662F\u8BE5\u7FA4\u6210\u5458\uFF0C\u8BF7\u5C06\u6240\u9009\u673A\u5668\u4EBA\u52A0\u5165\u76EE\u6807\u7FA4\u3002";
    if (["QQ_API_40034105", "QQ_HTTP_401", "QQ_HTTP_403"].includes(code)) return "QQ \u62D2\u7EDD\u4E3B\u52A8\u6D88\u606F\uFF0C\u8BF7\u68C0\u67E5\u6240\u9009\u673A\u5668\u4EBA\u7684\u51ED\u8BC1\u548C\u4E3B\u52A8\u6D88\u606F\u6743\u9650\u3002";
    if (code === "QQ_API_40054002") return "\u673A\u5668\u4EBA\u88AB\u7981\u8A00\uFF0C\u8BF7\u7B49\u5F85\u89E3\u7981\u3002";
    if (/^QQ_(API_\d+|HTTP_4\d\d)$/.test(code)) return "QQ \u62D2\u7EDD\u4E3B\u52A8\u6D88\u606F\uFF08" + code + "\uFF09\uFF0C\u8BF7\u68C0\u67E5\u5185\u5BB9\u3001@ \u6210\u5458/\u5168\u4F53\u6210\u5458\u6743\u9650\u3001\u7FA4\u6210\u5458\u8D44\u683C\u548C\u673A\u5668\u4EBA\u6743\u9650\u3002";
    return "\u4E3B\u52A8\u6D88\u606F\u53D1\u9001\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u8BF7\u67E5\u770B\u76EE\u6807\u7FA4\uFF1B\u4E0D\u8981\u66F4\u6362\u8BF7\u6C42\u7F16\u53F7\u91CD\u53D1\u3002";
  }
  async function digestText(value) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, "0")).join("");
  }
  var ProactiveSender = class {
    constructor(host) {
      this.host = host;
      this.records = [];
      this.writeChain = Promise.resolve();
      this.preparing = Promise.resolve();
    }
    now() {
      return this.host.now?.() ?? Date.now();
    }
    snapshot() {
      return this.records.filter((r) => r.createdAt > this.now() - RETENTION_MS).slice(-24).reverse().map(snapshotRecord);
    }
    allowsSession(sessionId) {
      return typeof sessionId === "string" && !!sessionId && !this.host.isQQSession(sessionId);
    }
    save() {
      const data = JSON.parse(JSON.stringify({ schema: 1, records: this.records.map(projectRecord) }));
      const write = this.writeChain.then(() => this.host.write(data));
      this.writeChain = write.catch(() => {
      });
      return write;
    }
    async init() {
      const data = await this.host.read();
      if (data === null || data === void 0) return;
      if (typeof data !== "object" || Array.isArray(data) || data.schema !== 1 || !Array.isArray(data.records) || data.records.length > MAX_RECORDS || new Set(data.records.map((r) => r?.requestKey)).size !== data.records.length || data.records.some((r) => {
        if (!r || typeof r !== "object" || Array.isArray(r)) return true;
        if (typeof r.requestKey !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(r.requestKey) || typeof r.fingerprint !== "string" || !HEX64_RE.test(r.fingerprint) || typeof r.workerId !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(r.workerId) || !BOT_IDS.includes(r.botId) || typeof r.appId !== "string" || !/^\d{4,30}$/.test(r.appId) || typeof r.sandbox !== "boolean" || typeof r.groupId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(r.groupId) || !Number.isFinite(r.createdAt) || !["sending", "sent", "failed", "uncertain"].includes(r.state) || r.messageId !== void 0 && (r.state !== "sent" || typeof r.messageId !== "string" || !r.messageId || r.messageId.length > 512) || r.state === "sent" && (typeof r.messageId !== "string" || !r.messageId || r.messageId.length > 512) || r.code !== void 0 && (!["failed", "uncertain"].includes(r.state) || typeof r.code !== "string" || !r.code || r.code.length > 80) || r.state === "failed" && (typeof r.code !== "string" || !r.code || r.code.length > 80) || r.timestamp !== void 0 && (r.state !== "sent" || typeof r.timestamp !== "string" || !r.timestamp || r.timestamp.length > 128) || r.mediaCount !== void 0 && (!Number.isSafeInteger(r.mediaCount) || r.mediaCount < 0 || r.mediaCount > 4) || r.mentionCount !== void 0 && (!Number.isSafeInteger(r.mentionCount) || r.mentionCount < 0 || r.mentionCount > MAX_MENTIONS) || r.mentionAll !== void 0 && typeof r.mentionAll !== "boolean" || r.mentionsApplied !== void 0 && (r.state !== "sent" || typeof r.mentionsApplied !== "boolean") || r.mentionsUncertain !== void 0 && (r.state !== "sent" || r.mentionsUncertain !== true) || r.mentionFallback !== void 0 && (r.state !== "sent" || r.mentionFallback !== "plain_text_url_rejected") || r.messageIds !== void 0 && (r.state !== "sent" || !Array.isArray(r.messageIds) || r.messageIds.length > MAX_SENT_ITEMS || r.messageIds.some((id) => typeof id !== "string" || !id || id.length > 512)) || r.sentItems !== void 0 && (r.state !== "sent" || !Array.isArray(r.sentItems) || r.sentItems.length > MAX_SENT_ITEMS || r.sentItems.some((item) => !item || !["text", "image", "file"].includes(item.kind) || typeof item.messageId !== "string" || !item.messageId || item.messageId.length > 512))) return true;
        if (!validCatalogKey(r)) return true;
        const hasMentions = r.mentionAll === true || Number.isSafeInteger(r.mentionCount) && r.mentionCount > 0;
        if (!hasMentions && (r.mentionsApplied !== void 0 || r.mentionsUncertain !== void 0 || r.mentionFallback !== void 0)) return true;
        if (r.state === "sent" && hasMentions && r.mentionsApplied === void 0 && r.mentionsUncertain !== true) return true;
        if (r.mentionsUncertain === true && (r.mentionsApplied !== void 0 || r.mentionFallback !== void 0)) return true;
        if (r.mentionFallback !== void 0 && r.mentionsApplied !== false) return true;
        return false;
      })) throw fault2("PROACTIVE_STATE_INVALID", "\u4E3B\u52A8\u6D88\u606F\u8BB0\u5F55\u635F\u574F\uFF0C\u8BF7\u4FDD\u7559\u63D2\u4EF6\u6570\u636E\u5E76\u8054\u7CFB\u4F5C\u8005\u3002");
      this.records = data.records.filter((r) => r.createdAt > this.now() - RETENTION_MS).map(projectRecord);
      for (const record of this.records) if (record.state === "sending") {
        record.state = "uncertain";
        record.code = "QQ_SEND_UNCERTAIN";
      }
      await this.save();
    }
    async prune() {
      const before = this.records.length;
      this.records = this.records.filter((r) => r.createdAt > this.now() - RETENTION_MS);
      if (this.records.length !== before) await this.save().catch(() => {
      });
    }
    validate(args, sessionId) {
      if (!BOT_IDS.includes(args.bot_id) || typeof args.group_openid !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(args.group_openid) || args.text !== void 0 && typeof args.text !== "string" || typeof args.text === "string" && args.text.length > 1800 || typeof args.request_key !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(args.request_key)) throw fault2("INVALID_GROUP_MESSAGE", "\u8BF7\u6307\u5B9A\u673A\u5668\u4EBA\u3001\u6709\u6548\u7684 group_openid\u3001\u6700\u591A 1800 \u5B57\u7B26\u7684\u6587\u5B57\u548C 1\u201380 \u4F4D\u8BF7\u6C42\u7F16\u53F7\u3002");
      if (typeof args.text === "string" && QQ_AT_TAG_RE.test(args.text)) {
        throw fault2("INVALID_GROUP_MESSAGE", "\u8BF7\u52FF\u5728 text \u4E2D\u76F4\u63A5\u4E66\u5199 <qqbot-at-*> \u6807\u7B7E\uFF0C\u8BF7\u4F7F\u7528 mention_openids \u6216 mention_all \u53C2\u6570\u6307\u5B9A @ \u76EE\u6807\u3002");
      }
      const mentions = normalizeMentions(args);
      const catalog = outboundCatalog(args);
      if (!(args.text ?? "").trim() && !catalog.count) throw fault2("INVALID_GROUP_MESSAGE", "\u8BF7\u63D0\u4F9B\u6587\u5B57\uFF0C\u6216\u901A\u8FC7 attachments \u4EA4\u63A5\u81F3\u5C11\u4E00\u4E2A\u56FE\u7247\u6216\u6587\u4EF6\u3002");
      if (mentions.hasMentions && !(args.text ?? "").trim()) throw fault2("INVALID_GROUP_MESSAGE", "@ \u7FA4\u6210\u5458\u6216 @\u5168\u4F53\u6210\u5458 \u9700\u540C\u65F6\u63D0\u4F9B\u6587\u5B57\u5185\u5BB9 text\u3002");
      if (!this.allowsSession(sessionId)) throw fault2("PROACTIVE_FORBIDDEN", "\u4E3B\u52A8\u6D88\u606F\u987B\u7531\u4E3B\u4EBA\u5728 Cindy \u4EFB\u52A1\u4E2D\u53D1\u8D77\uFF1B\u7FA4\u5185\u95EE\u7B54\u4EFB\u52A1\u53EA\u80FD\u4F7F\u7528 reply_to_qq \u56DE\u590D\u539F\u95EE\u9898\u3002");
      return { catalog, mentions };
    }
    receipt(record) {
      return {
        sent: true,
        bot_id: record.botId,
        app_id: record.appId,
        sandbox: record.sandbox,
        group_openid: record.groupId,
        request_key: record.requestKey,
        message_id: record.messageId,
        ...record.mediaCount ? { media_count: record.mediaCount } : {},
        ...record.mentionCount ? { mention_count: record.mentionCount } : {},
        ...record.mentionAll ? { mention_all: true } : {},
        ...record.mentionsApplied !== void 0 ? { mentions_applied: record.mentionsApplied } : {},
        ...record.mentionsUncertain ? { mentions_applied: null, mentions_uncertain: true, warning: MENTION_UNCERTAIN_WARNING } : {},
        ...record.mentionFallback ? { mention_fallback: record.mentionFallback } : {},
        ...Array.isArray(record.messageIds) && record.messageIds.length > 1 ? { message_ids: record.messageIds } : {},
        ...Array.isArray(record.sentItems) && record.sentItems.length ? { sent_items: record.sentItems.map((item) => ({ kind: item.kind, message_id: item.messageId })) } : {},
        ...record.timestamp ? { timestamp: record.timestamp } : {}
      };
    }
    async cleanupHandoff(catalog) {
      if (typeof this.host.cleanupHandoff !== "function" || !catalog?.handoffs?.length) return;
      try {
        await this.host.cleanupHandoff(catalog.handoffs.map((file) => file.ref));
      } catch {
      }
    }
    async authorize(args, sessionId) {
      if (typeof this.host.authorize === "function") await this.host.authorize(args, sessionId);
      else if (!this.allowsSession(sessionId)) throw fault2("PROACTIVE_FORBIDDEN", "\u4E3B\u52A8\u6D88\u606F\u987B\u7531\u4E3B\u4EBA\u5728 Cindy \u4EFB\u52A1\u4E2D\u53D1\u8D77\uFF1B\u7FA4\u5185\u95EE\u7B54\u4EFB\u52A1\u53EA\u80FD\u4F7F\u7528 reply_to_qq \u56DE\u590D\u539F\u95EE\u9898\u3002");
    }
    async send(args, sessionId, callId) {
      const { catalog, mentions } = this.validate(args, sessionId);
      try {
        await this.authorize(args, sessionId);
      } catch (error2) {
        await this.cleanupHandoff(catalog);
        throw error2;
      }
      const text = (args.text ?? "").trim();
      const prepare = this.preparing.then(async () => {
        try {
          await this.authorize(args, sessionId);
        } catch (error2) {
          await this.cleanupHandoff(catalog);
          throw error2;
        }
        const context2 = this.host.context(args.bot_id);
        if (!context2) {
          await this.cleanupHandoff(catalog);
          throw fault2("BOT_CONFIG_INVALID", "\u6240\u9009\u673A\u5668\u4EBA\u6CA1\u6709\u914D\u7F6E\u3002");
        }
        const mentionDigest = mentions.hasMentions ? await digestText(JSON.stringify({ mentionAll: mentions.mentionAll, mentionOpenids: mentions.mentionOpenids })) : null;
        const catalogKey = JSON.stringify(mentions.hasMentions ? [
          args.bot_id,
          context2.appId,
          context2.sandbox,
          args.group_openid,
          await digestText(args.text ?? ""),
          await digestText(JSON.stringify(catalog.identity)),
          mentionDigest
        ] : [
          args.bot_id,
          context2.appId,
          context2.sandbox,
          args.group_openid,
          await digestText(args.text ?? ""),
          await digestText(JSON.stringify(catalog.identity))
        ]);
        this.records = this.records.filter((r) => r.createdAt > this.now() - RETENTION_MS);
        const old = this.records.find((r) => r.requestKey === args.request_key);
        if (old) {
          await this.cleanupHandoff(catalog);
          const matches = old.catalogKey !== void 0 ? old.catalogKey === catalogKey : !catalog.count && !mentions.hasMentions && old.fingerprint === await digestText(JSON.stringify([args.bot_id, context2.appId, context2.sandbox, args.group_openid, args.text]));
          if (!matches) throw fault2("GROUP_MESSAGE_CONFLICT", "\u540C\u4E00\u8BF7\u6C42\u7F16\u53F7\u5DF2\u7528\u4E8E\u4E0D\u540C\u7684\u673A\u5668\u4EBA\u3001\u7FA4\u6216\u5185\u5BB9\uFF0C\u8BF7\u68C0\u67E5\u539F\u53D1\u9001\u8BB0\u5F55\u3002");
          if (old.state === "sent") return { receipt: this.receipt(old) };
          if (old.state === "failed") throw fault2(old.code, sendErrorMessage(old.code));
          throw fault2("QQ_SEND_UNCERTAIN", sendErrorMessage("QQ_SEND_UNCERTAIN"));
        }
        if (!context2.enabled || context2.connection !== "connected") {
          await this.cleanupHandoff(catalog);
          throw fault2("QQ_NOT_CONNECTED", "\u6240\u9009\u673A\u5668\u4EBA\u5C1A\u672A\u8FDE\u63A5\u6216\u5DF2\u6682\u505C\uFF0C\u8BF7\u5728\u63D2\u4EF6\u8BBE\u7F6E\u4E2D\u6062\u590D\u8FDE\u63A5\u3002");
        }
        if (!this.host.current(context2)) {
          await this.cleanupHandoff(catalog);
          throw fault2("CONFIG_CHANGED", "\u673A\u5668\u4EBA\u914D\u7F6E\u5DF2\u53D8\u5316\uFF0C\u8BF7\u68C0\u67E5\u76EE\u6807\u540E\u91CD\u65B0\u8C03\u7528\u3002");
        }
        if (this.records.length >= MAX_RECORDS) {
          await this.cleanupHandoff(catalog);
          throw fault2("PROACTIVE_OUTBOX_FULL", "\u4E3B\u52A8\u6D88\u606F\u8BB0\u5F55\u5DF2\u6EE1\uFF0C\u8BF7\u7B49\u5F85\u4E03\u5929\u8BB0\u5F55\u8FC7\u671F\u540E\u518D\u53D1\u9001\u3002");
        }
        const policy = this.host.groupPolicy?.(args.bot_id, args.group_openid) ?? { allowImages: false, allowFiles: false };
        if (catalog.count) {
          const denied = catalog.handoffs.length && !policy.allowFiles ? "GROUP_FILE_SEND_DISABLED" : catalog.media.length && !policy.allowImages && !policy.allowFiles ? "GROUP_IMAGE_SEND_DISABLED" : "";
          if (denied) {
            await this.cleanupHandoff(catalog);
            throw fault2(denied, mediaErrorMessage(denied));
          }
        }
        const workerId = crypto.randomUUID();
        let prepared2 = [];
        if (catalog.count) {
          let result;
          try {
            result = await this.host.prepare({
              botId: args.bot_id,
              appId: context2.appId,
              sandbox: context2.sandbox,
              epoch: context2.epoch,
              groupId: args.group_openid,
              requestId: workerId,
              allowImages: policy.allowImages,
              allowFiles: policy.allowFiles,
              attachments: catalog.media,
              cindy_handoff_files: catalog.handoffs
            }, callId);
          } catch (error2) {
            await this.cleanupHandoff(catalog);
            throw error2;
          }
          prepared2 = preparedItems(result?.items, catalog.count);
        }
        await this.authorize(args, sessionId);
        if (!this.host.current(context2)) throw fault2("CONFIG_CHANGED", "\u673A\u5668\u4EBA\u914D\u7F6E\u5DF2\u53D8\u5316\uFF0C\u8BF7\u68C0\u67E5\u76EE\u6807\u540E\u91CD\u65B0\u8C03\u7528\u3002");
        const fingerprint = await digestText(JSON.stringify(prepared2.length ? [args.bot_id, context2.appId, context2.sandbox, args.group_openid, text, prepared2.map((item) => [item.kind, item.sha256, item.fileName]), ...mentionDigest ? [mentionDigest] : []] : mentionDigest ? [args.bot_id, context2.appId, context2.sandbox, args.group_openid, args.text, mentionDigest] : [args.bot_id, context2.appId, context2.sandbox, args.group_openid, args.text]));
        const record2 = {
          requestKey: args.request_key,
          workerId,
          fingerprint,
          catalogKey,
          mediaCount: prepared2.length,
          ...mentions.mentionOpenids.length ? { mentionCount: mentions.mentionOpenids.length } : {},
          ...mentions.mentionAll ? { mentionAll: true } : {},
          botId: args.bot_id,
          appId: context2.appId,
          sandbox: context2.sandbox,
          groupId: args.group_openid,
          createdAt: this.now(),
          state: "sending"
        };
        this.records.push(record2);
        try {
          await this.save();
        } catch {
          record2.state = "failed";
          record2.code = "PROACTIVE_STATE_WRITE_FAILED";
          await this.cleanupHandoff(catalog);
          throw fault2(record2.code, sendErrorMessage(record2.code));
        }
        return { record: record2, context: context2, prepared: prepared2 };
      });
      this.preparing = prepare.then(() => {
      }, () => {
      });
      const prepared = await prepare;
      if (prepared.receipt) return prepared.receipt;
      const { record, context, prepared: media } = prepared;
      try {
        await this.authorize(args, sessionId);
        if (!this.host.current(context)) throw fault2("CONFIG_CHANGED", "\u673A\u5668\u4EBA\u914D\u7F6E\u5DF2\u53D8\u5316\uFF0C\u6D88\u606F\u672A\u53D1\u9001\u3002");
        const result = await this.host.send({
          botId: record.botId,
          appId: record.appId,
          sandbox: record.sandbox,
          epoch: context.epoch,
          groupId: record.groupId,
          requestId: record.workerId,
          text,
          media,
          ...mentions.mentionOpenids.length ? { mentionOpenids: mentions.mentionOpenids } : {},
          ...mentions.mentionAll ? { mentionAll: true } : {}
        }, callId);
        if (!this.host.current(context) || result?.sent !== true || typeof result.messageId !== "string" || !result.messageId || result.messageId.length > 512) throw fault2("QQ_SEND_UNCERTAIN", sendErrorMessage("QQ_SEND_UNCERTAIN"));
        record.messageId = result.messageId;
        if (Array.isArray(result.messageIds) && result.messageIds.length > 1 && result.messageIds.length <= MAX_SENT_ITEMS && result.messageIds.every((id) => typeof id === "string" && id && id.length <= 512)) {
          record.messageIds = [...result.messageIds];
        }
        if (Array.isArray(result.sentItems) && result.sentItems.length && result.sentItems.length <= MAX_SENT_ITEMS && result.sentItems.every((item) => item && ["text", "image", "file"].includes(item.kind) && typeof item.messageId === "string" && item.messageId && item.messageId.length <= 512)) {
          record.sentItems = result.sentItems.map((item) => ({ kind: item.kind, messageId: item.messageId }));
        }
        if (typeof result.timestamp === "string" && result.timestamp && result.timestamp.length <= 128) record.timestamp = result.timestamp;
        if (mentions.hasMentions) {
          const validAppliedTrue = result.mentionsApplied === true && result.mentionFallback === void 0;
          const validAppliedFalse = result.mentionsApplied === false && (result.mentionFallback === void 0 || result.mentionFallback === "plain_text_url_rejected");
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
      } catch (error2) {
        const code = error2.code || "QQ_SEND_UNCERTAIN";
        const rejected = /^(QQ_API_\d{3,10}|QQ_HTTP_4\d\d)$/.test(code) || ["CONFIG_CHANGED", "QQ_NOT_CONNECTED", "PERMISSION_DENIED", "BOT_CONFIG_INVALID", "INVALID_GROUP_MESSAGE", "PROACTIVE_FORBIDDEN", "PRIVATE_ADMIN_FORBIDDEN", ...MEDIA_FAILURES, "QQ_UPLOAD_FAILED", "QQ_UPLOAD_DAILY_LIMIT"].includes(code);
        record.state = rejected ? "failed" : "uncertain";
        record.code = rejected ? code : "QQ_SEND_UNCERTAIN";
        await this.save().catch(() => {
        });
        throw fault2(record.code, rejected && !/^QQ_(API|HTTP)_/.test(code) ? error2.message : sendErrorMessage(record.code));
      }
      try {
        await this.save();
      } catch {
        const base = this.receipt(record);
        const saveWarn = "QQ \u5DF2\u786E\u8BA4\u6D88\u606F\u53D1\u9001\uFF0C\u4F46\u56DE\u6267\u4FDD\u5B58\u5931\u8D25\u3002\u8BF7\u68C0\u67E5\u76EE\u6807\u7FA4\uFF0C\u4E0D\u8981\u66F4\u6362\u8BF7\u6C42\u7F16\u53F7\u91CD\u53D1\uFF1B\u63D2\u4EF6\u91CD\u542F\u540E\u6B64\u8BB0\u5F55\u53EF\u80FD\u663E\u793A\u4E3A\u7ED3\u679C\u4E0D\u786E\u5B9A\u3002";
        return { ...base, state_saved: false, warning: base.warning ? `${base.warning} ${saveWarn}` : saveWarn };
      }
      return this.receipt(record);
    }
  };

  // src/wakeup-notice.mjs
  var WAKEUP_HEARTBEAT_WRITE_MS = 60 * 1e3;
  var WAKEUP_PENDING_WINDOW_MS = 15 * 60 * 1e3;
  var WAKEUP_MAX_RECENT_CYCLES = 10;
  var MAX_DEFERRED_RETRIES = 3;
  var TARGET_KEY_RE = /^bot[1-4]:\d{4,30}:[01]:[A-Za-z0-9_-]{1,160}$/;
  var CYCLE_ID_RE = /^[A-Za-z0-9_-]{1,48}$/;
  var WORKER_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
  var WAKEUP_TEMPLATES = Object.freeze([
    "\u4F38\u4E2A\u61D2\u8170\u4E0A\u7EBF\u5566\uFF5E\u4F11\u606F\u4E86 {duration}\uFF0C\u7535\u91CF\u6EE1\u683C\uFF0C\u968F\u65F6\u53EF\u4EE5\u5E72\u6D3B\uFF0C\u6709\u4E8B\u76F4\u63A5 @\u6211\uFF01\u26A1",
    "\u53EE\u549A\uFF01\u6EE1\u8840\u590D\u6D3B\u62A5\u9053\uFF5E\u505C\u673A\u5145\u7535 {duration} \u5B8C\u6BD5\uFF0C\u5DE5\u4F4D\u5DF2\u5C31\u7EEA\uFF0C\u653E\u9A6C\u8FC7\u6765\u5427 \u{1F4AA}",
    "\u547C\u2014\u2014\u7761\u4E86\u4E2A\u597D\u89C9\uFF0C\u8111\u5B50\u91CC\u7684\u7F13\u5B58\u90FD\u6E05\u5E72\u51C0\u4E86\uFF01\u6211\u5DF2\u5C31\u7EEA\u5F85\u547D\uFF0C\u4ECA\u5929\u5148\u4ECE\u54EA\u4EF6\u6D3B\u5F00\u5200\uFF1F\u{1F680}",
    "\u7CFB\u7EDF\u81EA\u68C0\u5168\u7EFF\uFF0C\u5496\u5561\u5DF2\u7EED\u676F \u2615 \u672C\u52A9\u624B\u56DE\u6765\u5566\uFF0C\u968F\u65F6 @\u6211 \u5F00\u5DE5\uFF01",
    "\u4E45\u7B49\u5566\u5404\u4F4D\uFF01\u6D88\u5931 {duration} \u53EA\u662F\u53BB\u5077\u5077\u5347\u7EA7\u88C5\u5907\u4E86\uFF0C\u73B0\u5728\u5DF2\u5C31\u4F4D\uFF0C\u6B22\u8FCE\u968F\u65F6 @\u6211 \u6D3E\u6D3B \u2728",
    "\u53EE\uFF01\u6253\u5DE5\u4EBA\u5DF2\u5237\u5361\u4E0A\u7EBF\uFF0C\u952E\u76D8\u70ED\u597D\u4E86\u3001\u601D\u8DEF\u62C9\u6EE1\u4E86\uFF0C\u968F\u65F6\u53EF\u4EE5\u5F00\u5E72\uFF01\u2328\uFE0F",
    "\u91CD\u542F\u5B8C\u6210\uFF0C\u7CBE\u6C14\u795E 100%\uFF01\u4F11\u6574\u4E86 {duration}\uFF0C\u73B0\u5728\u8111\u5B50\u8F6C\u5F97\u98DE\u5FEB\uFF0C\u6709\u9700\u6C42\u5C3D\u7BA1\u7838\u8FC7\u6765 \u{1F3AF}",
    "\u62A5\u544A\u7FA4\u91CC\u5404\u4F4D\uFF1A\u6211\u5DF2\u7ECF\u5C31\u7EEA\uFF0C\u72B6\u6001\u6781\u4F73\uFF0C\u968F\u65F6\u51C6\u5907\u63A5\u5355\u5E72\u6D3B\uFF0C\u76F4\u63A5 @\u6211 \u5C31\u884C\uFF5E\u{1FAE1}",
    "\u4F11\u7720\u7ED3\u675F\uFF0C\u7CBE\u795E\u6296\u64DE\u5F52\u961F\uFF01\u79BB\u7EBF {duration} \u540E\u6EE1\u683C\u4E0A\u7EBF\uFF0C\u9700\u8981\u5E2E\u5FD9\u968F\u65F6\u558A\u6211 \u{1F50B}",
    "\u54B3\u54B3\uFF0C\u6E05\u6E05\u55D3\u5B50\u2014\u2014\u672C\u52A9\u624B\u5DF2\u5C31\u4F4D\uFF01\u7075\u611F\u5728\u7EBF\u3001\u5DE5\u5177\u9F50\u5168\uFF0C\u968F\u65F6\u53EF\u4EE5\u5F00\u59CB\u642C\u7816 \u{1F9F1}",
    "\u6211\u53C8\u56DE\u6765\u5566\uFF01\u6B47\u4E86 {duration} \u80FD\u91CF\u6EE1\u6EE1\uFF0C\u73B0\u5728\u5168\u901F\u5F85\u547D\uFF0C\u6709\u4E8B\u968F\u65F6 @\u6211\uFF01\u{1F31F}",
    "\u5F00\u673A\u97F3\u4E50\u54CD\u8D77 \u{1F3B5} \u5404\u4F4D\u4E45\u7B49\uFF0C\u6211\u5DF2\u8FDB\u5165\u5DE5\u4F5C\u72B6\u6001\uFF0C\u968F\u65F6\u6B22\u8FCE @\u6211 \u5B89\u6392\u4EFB\u52A1\uFF01",
    "\u62C9\u4F38\u5B8C\u6BD5\uFF0C\u5DE5\u4F4D\u4EAE\u706F \u{1F4A1} \u79BB\u7EBF {duration} \u540E\u5DF2\u987A\u5229\u8FD4\u5C97\uFF0C\u4ECA\u5929\u4E5F\u8981\u9AD8\u6548\u51FA\u6D3B\uFF01",
    "\u4FE1\u53F7\u6EE1\u683C\uFF0C\u5927\u8111\u5728\u7EBF\uFF01\u5145\u7535 {duration} \u5F52\u6765\uFF0C\u5DF2\u5B8C\u5168\u5C31\u7EEA\uFF0C\u6709\u6D3B\u5C3D\u7BA1 @\u6211 \u6D3E\u53D1 \u{1F4E1}"
  ]);
  function formatDowntimeLabel(downtimeMs) {
    const safeMs = Number.isFinite(downtimeMs) && downtimeMs > 0 ? downtimeMs : 60 * 60 * 1e3;
    const totalMinutes = Math.max(1, Math.floor(safeMs / 6e4));
    if (totalMinutes < 60) return `${totalMinutes} \u5206\u949F`;
    if (totalMinutes < 24 * 60) {
      const hours = Math.floor(totalMinutes / 60);
      const remMin = totalMinutes % 60;
      return remMin >= 20 ? `${hours} \u4E2A\u591A\u5C0F\u65F6` : `${hours} \u5C0F\u65F6`;
    }
    const days = Math.floor(totalMinutes / (24 * 60));
    const remHours = Math.floor(totalMinutes % (24 * 60) / 60);
    return remHours >= 2 ? `${days} \u5929 ${remHours} \u5C0F\u65F6` : `${days} \u5929`;
  }
  function pickWakeupMessage({ downtimeMs, avoidIndices = [], random = Math.random } = {}) {
    const count = WAKEUP_TEMPLATES.length;
    const avoid = new Set(Array.isArray(avoidIndices) ? avoidIndices.filter((i) => Number.isInteger(i) && i >= 0 && i < count) : []);
    const candidates = [];
    for (let i = 0; i < count; i++) {
      if (!avoid.has(i)) candidates.push(i);
    }
    const pool = candidates.length ? candidates : Array.from({ length: count }, (_, i) => i);
    const raw = Number(random());
    const normalized = Number.isFinite(raw) && raw >= 0 && raw < 1 ? raw : 0;
    const index = pool[Math.floor(normalized * pool.length) % pool.length];
    const duration = formatDowntimeLabel(downtimeMs);
    const text = WAKEUP_TEMPLATES[index].replaceAll("{duration}", duration);
    return { index, text };
  }
  function targetKeyOf({ botId, appId, sandbox, groupId }) {
    return `${botId}:${appId}:${sandbox ? 1 : 0}:${groupId}`;
  }
  function validTargetRecord(r) {
    if (!r || typeof r !== "object" || Array.isArray(r)) return false;
    if (!BOT_IDS.includes(r.botId)) return false;
    if (typeof r.appId !== "string" || !/^\d{4,30}$/.test(r.appId)) return false;
    if (typeof r.sandbox !== "boolean") return false;
    if (typeof r.groupId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(r.groupId)) return false;
    if (typeof r.workerId !== "string" || !WORKER_ID_RE.test(r.workerId)) return false;
    if (!["sending", "sent", "failed", "uncertain"].includes(r.state)) return false;
    if (typeof r.text !== "string" || !r.text || r.text.length > 1800) return false;
    if (!Number.isSafeInteger(r.createdAt) || r.createdAt < 0) return false;
    if (r.finishedAt !== void 0 && (!Number.isSafeInteger(r.finishedAt) || r.finishedAt < 0)) return false;
    if (r.messageId !== void 0 && (typeof r.messageId !== "string" || !r.messageId || r.messageId.length > 512)) return false;
    if (r.code !== void 0 && (typeof r.code !== "string" || !r.code || r.code.length > 80)) return false;
    if (r.templateIndex !== void 0 && (!Number.isInteger(r.templateIndex) || r.templateIndex < 0 || r.templateIndex >= WAKEUP_TEMPLATES.length)) return false;
    return true;
  }
  function validPendingCycle(c) {
    if (c === null || c === void 0) return true;
    if (typeof c !== "object" || Array.isArray(c)) return false;
    if (typeof c.id !== "string" || !CYCLE_ID_RE.test(c.id)) return false;
    if (!Number.isSafeInteger(c.detectedAt) || c.detectedAt < 0) return false;
    if (!Number.isSafeInteger(c.expiresAt) || c.expiresAt < c.detectedAt) return false;
    if (!Number.isSafeInteger(c.lastAliveAt) || c.lastAliveAt < 0) return false;
    if (!Number.isSafeInteger(c.downtimeMs) || c.downtimeMs < 0) return false;
    if (!["restart", "sleep_resume"].includes(c.reason)) return false;
    if (!c.targets || typeof c.targets !== "object" || Array.isArray(c.targets)) return false;
    for (const [k, v] of Object.entries(c.targets)) {
      if (!TARGET_KEY_RE.test(k) || !validTargetRecord(v)) return false;
    }
    return true;
  }
  function validRecentCycle(c) {
    if (!c || typeof c !== "object" || Array.isArray(c)) return false;
    if (typeof c.id !== "string" || !CYCLE_ID_RE.test(c.id)) return false;
    if (!Number.isSafeInteger(c.detectedAt) || c.detectedAt < 0) return false;
    if (!Number.isSafeInteger(c.downtimeMs) || c.downtimeMs < 0) return false;
    if (!["restart", "sleep_resume"].includes(c.reason)) return false;
    if (!Number.isSafeInteger(c.sentCount) || c.sentCount < 0) return false;
    if (!Number.isSafeInteger(c.failedCount) || c.failedCount < 0) return false;
    if (!Number.isSafeInteger(c.uncertainCount) || c.uncertainCount < 0) return false;
    return true;
  }
  function summarizeCycle(cycle) {
    let sentCount = 0, failedCount = 0, uncertainCount = 0;
    for (const t of Object.values(cycle.targets || {})) {
      if (t.state === "sent") sentCount++;
      else if (t.state === "failed") failedCount++;
      else if (t.state === "uncertain" || t.state === "sending") uncertainCount++;
    }
    return {
      id: cycle.id,
      detectedAt: cycle.detectedAt,
      downtimeMs: cycle.downtimeMs,
      reason: cycle.reason,
      sentCount,
      failedCount,
      uncertainCount
    };
  }
  function sanitizeTargetForSnapshot(t) {
    return {
      botId: t.botId,
      groupId: t.groupId,
      state: t.state,
      text: t.text,
      createdAt: t.createdAt,
      ...t.finishedAt !== void 0 ? { finishedAt: t.finishedAt } : {},
      ...t.messageId ? { messageId: t.messageId } : {},
      ...t.code ? { code: t.code } : {}
    };
  }
  var WakeupNoticeManager = class {
    constructor(host) {
      this.host = host;
      this.initialized = false;
      this.lastAliveAt = null;
      this.lastSeenAt = null;
      this.lastPersistedAt = 0;
      this.lastMessageIndex = -1;
      this.pendingCycle = null;
      this.recentCycles = [];
      this.deferredCounts = /* @__PURE__ */ new Map();
      this.writeChain = Promise.resolve();
      this.dispatchChain = Promise.resolve();
      this.seq = 0;
    }
    now() {
      return this.host.now?.() ?? Date.now();
    }
    random() {
      return this.host.random ? this.host.random() : Math.random();
    }
    settings(overrideConfig = null) {
      const raw = (overrideConfig || this.host.config?.())?.wakeupNotice;
      const enabled = raw?.enabled !== false;
      const mins = Number.isInteger(raw?.thresholdMinutes) && raw.thresholdMinutes >= 10 && raw.thresholdMinutes <= 1440 ? raw.thresholdMinutes : DEFAULT_WAKEUP_THRESHOLD_MINUTES;
      return { enabled, thresholdMinutes: mins, thresholdMs: mins * 60 * 1e3 };
    }
    makeCycleId(now) {
      const rand = Math.floor(this.random() * 4294967296).toString(16).padStart(8, "0").slice(0, 8);
      return `wk_${now}_${rand}_${++this.seq}`;
    }
    startCycle({ now, lastAliveAt, downtimeMs, reason }) {
      if (this.pendingCycle) {
        this.archivePendingCycle();
      }
      this.deferredCounts.clear();
      this.pendingCycle = {
        id: this.makeCycleId(now),
        detectedAt: now,
        expiresAt: now + (this.host.pendingWindowMs ?? WAKEUP_PENDING_WINDOW_MS),
        lastAliveAt,
        downtimeMs,
        reason,
        targets: {}
      };
    }
    archivePendingCycle() {
      if (!this.pendingCycle) return;
      const summary = summarizeCycle(this.pendingCycle);
      this.recentCycles.push(summary);
      if (this.recentCycles.length > WAKEUP_MAX_RECENT_CYCLES) {
        this.recentCycles = this.recentCycles.slice(-WAKEUP_MAX_RECENT_CYCLES);
      }
      this.pendingCycle = null;
      this.deferredCounts.clear();
    }
    expireIfNeeded(now) {
      if (!this.pendingCycle) return false;
      if (now >= this.pendingCycle.expiresAt) {
        this.archivePendingCycle();
        return true;
      }
      return false;
    }
    save() {
      const payload = JSON.parse(JSON.stringify({
        schema: 1,
        lastAliveAt: this.lastAliveAt,
        lastMessageIndex: this.lastMessageIndex,
        pendingCycle: this.pendingCycle,
        recentCycles: this.recentCycles
      }));
      const persistedAt = this.lastAliveAt;
      const run = this.writeChain.then(async () => {
        await this.host.write(payload);
        if (Number.isSafeInteger(persistedAt)) this.lastPersistedAt = persistedAt;
      });
      this.writeChain = run.catch(() => {
      });
      return run;
    }
    async init(overrideConfig = null) {
      const data = await this.host.read();
      const now = this.now();
      if (data === null || data === void 0) {
        this.lastAliveAt = now;
        this.lastSeenAt = now;
        this.lastMessageIndex = -1;
        this.pendingCycle = null;
        this.recentCycles = [];
        this.initialized = true;
        await this.save();
        this.host.changed?.();
        return;
      }
      if (typeof data !== "object" || Array.isArray(data) || data.schema !== 1 || !Number.isSafeInteger(data.lastAliveAt) || data.lastAliveAt < 0 || data.lastMessageIndex !== void 0 && (!Number.isInteger(data.lastMessageIndex) || data.lastMessageIndex < -1 || data.lastMessageIndex >= WAKEUP_TEMPLATES.length) || !validPendingCycle(data.pendingCycle) || data.recentCycles !== void 0 && (!Array.isArray(data.recentCycles) || data.recentCycles.length > WAKEUP_MAX_RECENT_CYCLES || data.recentCycles.some((c) => !validRecentCycle(c)))) {
        throw fault2("WAKEUP_STATE_INVALID", "\u505C\u673A\u5524\u9192\u72B6\u6001\u8BB0\u5F55\u635F\u574F\uFF0C\u5DF2\u505C\u6B62\u81EA\u52A8\u64AD\u62A5\uFF0C\u8BF7\u4FDD\u7559\u6570\u636E\u5E76\u68C0\u67E5\u63D2\u4EF6\u72B6\u6001\u3002");
      }
      this.lastMessageIndex = Number.isInteger(data.lastMessageIndex) ? data.lastMessageIndex : -1;
      this.recentCycles = Array.isArray(data.recentCycles) ? data.recentCycles.map((c) => ({ ...c })) : [];
      this.pendingCycle = data.pendingCycle ? JSON.parse(JSON.stringify(data.pendingCycle)) : null;
      if (this.pendingCycle) {
        for (const target of Object.values(this.pendingCycle.targets)) {
          if (target.state === "sending") {
            target.state = "uncertain";
            target.code = "QQ_SEND_UNCERTAIN";
            target.finishedAt = now;
          }
        }
      }
      const prevAliveAt = data.lastAliveAt;
      const gapMs = now - prevAliveAt;
      const { enabled, thresholdMs } = this.settings(overrideConfig);
      this.expireIfNeeded(now);
      if (enabled && gapMs >= thresholdMs) {
        this.startCycle({ now, lastAliveAt: prevAliveAt, downtimeMs: gapMs, reason: "restart" });
      }
      this.lastAliveAt = now;
      this.lastSeenAt = now;
      this.initialized = true;
      await this.save();
      this.host.changed?.();
    }
    async heartbeat({ forcePersist = false } = {}) {
      if (!this.initialized) return;
      const now = this.now();
      const { enabled, thresholdMs } = this.settings();
      let dirty = false;
      if (this.expireIfNeeded(now)) {
        dirty = true;
      }
      if (this.lastSeenAt !== null && now >= this.lastSeenAt) {
        const gapMs = now - this.lastSeenAt;
        if (enabled && gapMs >= thresholdMs) {
          this.startCycle({ now, lastAliveAt: this.lastSeenAt, downtimeMs: gapMs, reason: "sleep_resume" });
          dirty = true;
        }
        this.lastSeenAt = now;
      } else {
        this.lastSeenAt = now;
        if (this.lastAliveAt !== null && now < this.lastAliveAt) {
          this.lastAliveAt = now;
          dirty = true;
        }
      }
      const writeInterval = this.host.heartbeatWriteMs ?? WAKEUP_HEARTBEAT_WRITE_MS;
      if (dirty || forcePersist || this.lastAliveAt === null || now - this.lastPersistedAt >= writeInterval) {
        this.lastAliveAt = now;
        await this.save();
        if (dirty) this.host.changed?.();
      }
    }
    dispatchConnected(onlyBotId = null) {
      const run = this.dispatchChain.then(() => this.dispatchConnectedInner(onlyBotId));
      this.dispatchChain = run.catch(() => {
      });
      return run;
    }
    async dispatchConnectedInner(onlyBotId = null) {
      if (!this.initialized || !this.pendingCycle) return;
      const now = this.now();
      if (this.expireIfNeeded(now)) {
        await this.save().catch(() => {
        });
        this.host.changed?.();
        return;
      }
      if (!this.settings().enabled) return;
      const cfg = this.host.config?.();
      const bots = Array.isArray(cfg?.bots) ? cfg.bots : [];
      let anyChanged = false;
      for (const bot of bots) {
        if (onlyBotId && bot.id !== onlyBotId) continue;
        if (!bot.enabled || bot.paused) continue;
        const context = this.host.context?.(bot.id);
        if (!context || !context.enabled || context.connection !== "connected" || !this.host.current?.(context)) continue;
        const groups = Array.isArray(bot.groups) ? bot.groups : [];
        for (const group of groups) {
          if (!this.pendingCycle) return;
          if (this.now() >= this.pendingCycle.expiresAt) {
            this.archivePendingCycle();
            await this.save().catch(() => {
            });
            this.host.changed?.();
            return;
          }
          if (!this.settings().enabled) return;
          if (!group.projectId || !group.route || group.allowWakeupNotice === false) continue;
          const scopeKey = targetKeyOf({
            botId: bot.id,
            appId: context.appId,
            sandbox: !!context.sandbox,
            groupId: group.groupOpenid
          });
          if (Object.hasOwn(this.pendingCycle.targets, scopeKey)) continue;
          if (!this.isTargetStillEligible(bot.id, group.groupOpenid, context)) continue;
          const usedInCycle = Object.values(this.pendingCycle.targets).map((t) => t.templateIndex).filter((i) => Number.isInteger(i));
          const avoidIndices = this.lastMessageIndex >= 0 ? [this.lastMessageIndex, ...usedInCycle] : usedInCycle;
          const picked = pickWakeupMessage({
            downtimeMs: this.pendingCycle.downtimeMs,
            avoidIndices,
            random: () => this.random()
          });
          const targetIndex = Object.keys(this.pendingCycle.targets).length + 1;
          const workerId = `${this.pendingCycle.id}_g${targetIndex}`.slice(0, 80);
          const record = {
            botId: bot.id,
            appId: context.appId,
            sandbox: !!context.sandbox,
            groupId: group.groupOpenid,
            workerId,
            state: "sending",
            text: picked.text,
            templateIndex: picked.index,
            createdAt: this.now()
          };
          this.pendingCycle.targets[scopeKey] = record;
          this.lastMessageIndex = picked.index;
          try {
            await this.save();
          } catch {
            delete this.pendingCycle.targets[scopeKey];
            continue;
          }
          anyChanged = true;
          if (!this.isTargetStillEligible(bot.id, group.groupOpenid, context)) {
            delete this.pendingCycle.targets[scopeKey];
            await this.save().catch(() => {
            });
            continue;
          }
          try {
            const result = await this.host.send({
              botId: record.botId,
              appId: record.appId,
              sandbox: record.sandbox,
              epoch: context.epoch,
              groupId: record.groupId,
              requestId: record.workerId,
              text: record.text,
              media: []
            });
            if (result?.sent !== true || typeof result.messageId !== "string" || !result.messageId || result.messageId.length > 512) {
              record.state = "uncertain";
              record.code = "QQ_SEND_UNCERTAIN";
            } else {
              record.state = "sent";
              record.messageId = result.messageId;
            }
            record.finishedAt = this.now();
          } catch (error2) {
            const code = error2?.code || "QQ_SEND_UNCERTAIN";
            if (code === "QQ_NOT_CONNECTED") {
              const tries = (this.deferredCounts.get(scopeKey) || 0) + 1;
              this.deferredCounts.set(scopeKey, tries);
              if (tries < MAX_DEFERRED_RETRIES) {
                delete this.pendingCycle.targets[scopeKey];
                await this.save().catch(() => {
                });
                continue;
              }
            }
            const rejected = /^(QQ_API_\d{3,10}|QQ_HTTP_4\d\d)$/.test(code) || ["QQ_NOT_CONNECTED", "CONFIG_CHANGED", "PERMISSION_DENIED", "BOT_CONFIG_INVALID", "INVALID_GROUP_MESSAGE"].includes(code);
            record.state = rejected ? "failed" : "uncertain";
            record.code = rejected ? code : "QQ_SEND_UNCERTAIN";
            record.finishedAt = this.now();
          }
          await this.save().catch(() => {
          });
        }
      }
      if (anyChanged) this.host.changed?.();
    }
    isTargetStillEligible(botId, groupId, context) {
      if (!this.settings().enabled) return false;
      if (!this.host.current?.(context)) return false;
      const cfg = this.host.config?.();
      const bot = cfg?.bots?.find((b) => b.id === botId);
      if (!bot || !bot.enabled || bot.paused) return false;
      const group = bot.groups?.find((g) => g.groupOpenid === groupId);
      return !!group && !!group.projectId && !!group.route && group.allowWakeupNotice !== false;
    }
    snapshot(scope = { kind: "owner" }) {
      const { enabled, thresholdMinutes } = this.settings();
      if (scope.kind !== "owner" && scope.kind !== "private-admin") return null;
      const filterTargets = (targets) => {
        const list = Object.values(targets || {});
        if (scope.kind === "private-admin") {
          return list.filter((t) => t.botId === scope.botId && this.host.configuredGroup?.(scope.botId, t.groupId)).map(sanitizeTargetForSnapshot);
        }
        return list.map(sanitizeTargetForSnapshot);
      };
      return {
        enabled,
        thresholdMinutes,
        lastAliveAt: this.lastAliveAt,
        pendingCycle: this.pendingCycle ? {
          id: this.pendingCycle.id,
          detectedAt: this.pendingCycle.detectedAt,
          expiresAt: this.pendingCycle.expiresAt,
          downtimeMs: this.pendingCycle.downtimeMs,
          reason: this.pendingCycle.reason,
          targets: filterTargets(this.pendingCycle.targets)
        } : null,
        recentCycles: scope.kind === "owner" ? this.recentCycles.map((c) => ({ ...c })) : []
      };
    }
  };

  // src/state-store.mjs
  var clone = (value) => JSON.parse(JSON.stringify(value));
  var error = () => Object.assign(new Error("\u63D2\u4EF6\u72B6\u6001\u65E0\u6CD5\u6838\u5B9E\uFF0C\u5DF2\u4FDD\u7559\u539F\u6587\u4EF6\uFF0C\u672A\u91CD\u653E\u53D1\u9001\u3002"), { code: "STATE_RECOVERY_REQUIRED" });
  async function hash(value) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
    return [...new Uint8Array(bytes)].map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  var StateStore = class {
    constructor(io, name, legacy) {
      this.io = io;
      this.paths = [name + ".a.json", name + ".b.json"];
      this.legacy = legacy;
      this.seq = 0;
      this.tail = Promise.resolve();
      this.blocked = false;
    }
    async read() {
      const raws = await Promise.all(this.paths.map((p) => this.io.read(p)));
      if (raws.every((x) => x === null)) {
        if (await this.io.read(this.paths[0] + ".started") !== null) throw error();
        return this.legacy ? this.legacy() : null;
      }
      const copies = [];
      for (const raw of raws) {
        if (raw === null) throw error();
        let x;
        try {
          x = JSON.parse(raw);
        } catch {
          throw error();
        }
        if (x.format !== 1 || !Number.isSafeInteger(x.seq) || x.seq < 1 || !x.payload || x.hash !== await hash([x.seq, x.payload])) throw error();
        copies.push(x);
      }
      if (copies[0].seq !== copies[1].seq || copies[0].hash !== copies[1].hash) throw error();
      this.seq = copies[0].seq;
      return clone(copies[0].payload);
    }
    write(payload) {
      const frozen = clone(payload);
      const run = this.tail.then(async () => {
        if (this.blocked) throw error();
        const record = { format: 1, seq: ++this.seq, payload: frozen };
        record.hash = await hash([record.seq, record.payload]);
        const text = JSON.stringify(record);
        if (new TextEncoder().encode(text).length > 4 * 1024 * 1024) throw Object.assign(new Error("\u63D2\u4EF6\u72B6\u6001\u7A7A\u95F4\u4E0D\u8DB3\uFF0C\u672A\u53D1\u9001\u3002"), { code: "STATE_CAPACITY_FULL" });
        try {
          await this.io.write(this.paths[0] + ".started", "1");
          for (const path of this.paths) {
            await this.io.write(path, text);
            if (await this.io.read(path) !== text) throw error();
          }
        } catch (e) {
          this.blocked = true;
          throw e;
        }
      });
      this.tail = run.catch(() => {
      });
      return run;
    }
  };

  // src/host-task.mjs
  function routeMatchesTask(task, desiredRoute) {
    if (!task || !desiredRoute || typeof desiredRoute !== "object") return false;
    if (desiredRoute.modelGroup) return false;
    const current = task.resolvedConfig && typeof task.resolvedConfig === "object" ? task.resolvedConfig : task.route && typeof task.route === "object" ? task.route : null;
    if (!current || current.modelGroup) return false;
    const normKind = (k) => k === "claude-code" ? "cc" : k;
    const normEffort = (v) => typeof v === "string" ? v : "";
    const normFast = (v) => v === "ultrafast" ? "ultrafast" : v === true;
    const normDevice = (v) => typeof v === "string" && v && v !== "local" ? v : void 0;
    return normKind(current.agentKind) === normKind(desiredRoute.agentKind) && (current.providerId || "") === (desiredRoute.providerId || "") && current.model === desiredRoute.model && normEffort(current.effort) === normEffort(desiredRoute.effort) && normFast(current.fastMode) === normFast(desiredRoute.fastMode) && normDevice(current.agentDeviceId) === normDevice(desiredRoute.agentDeviceId);
  }
  async function getHostTask(taskId) {
    const result = await cindy.send({ type: "tasks-request", kind: "get", taskId });
    if (result?.ok === true) return result.data;
    const code = result?.ok === false && typeof result.error?.code === "string" && result.error.code.trim() ? result.error.code.trim() : "SOURCE_UNCERTAIN";
    throw fault2(code, result?.error?.message || "\u5BBF\u4E3B\u4EFB\u52A1\u6765\u6E90\u67E5\u8BE2\u672A\u786E\u8BA4\u3002");
  }
  async function setHostTaskModel({ taskId, expectedRevision, route }) {
    let result;
    try {
      result = await cindy.send({ type: "tasks-request", kind: "setModel", taskId, expectedRevision, route });
    } catch (error2) {
      throw fault2(error2?.code || "MODEL_SYNC_FAILED", error2?.message);
    }
    if (result?.ok === true) return result.data;
    const code = result?.ok === false && typeof result.error?.code === "string" && result.error.code.trim() ? result.error.code.trim() : "MODEL_SYNC_FAILED";
    throw fault2(code, result?.error?.message || "\u7FA4\u6A21\u578B\u540C\u6B65\u5931\u8D25\uFF0C\u6D88\u606F\u5C1A\u672A\u6295\u9012\u3002");
  }

  // src/usage-ledger.mjs
  var ID_RE = /^[A-Za-z0-9_-]{1,160}$/;
  var APP_ID_RE = /^\d{4,30}$/;
  var MAX_OWNERS = 1e4;
  var MAX_MEMBERS = 5e3;
  var MAX_COMMITTED_COMMANDS = 500;
  var MAX_DAILY_KEYS = 62;
  var MAX_MONTHLY_KEYS = 24;
  var MAX_SEEN_USAGE_IDS = 4096;
  var MAX_QQ_TEXT = 1800;
  var SEEN_FLUSH_INTERVAL_MS = 5 * 60 * 1e3;
  function nonNegInt(value) {
    return Number.isSafeInteger(value) && value > 0 ? value : 0;
  }
  var REAL_NAME_RE = /^[\u3400-\u4dbf\u4e00-\u9fff]{2,4}$/;
  function isValidRealName(value) {
    if (typeof value !== "string") return false;
    return REAL_NAME_RE.test(value.trim());
  }
  function sanitizeDisplayName(value) {
    if (typeof value !== "string") return "";
    return value.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 30);
  }
  function dayKey(ms) {
    const d = new Date(ms);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }
  function monthKey(ms) {
    const d = new Date(ms);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    return `${y}-${m}`;
  }
  function formatTokens(count) {
    const safe = nonNegInt(count);
    return safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  function rowTokens(row) {
    if (!row || typeof row !== "object") return 0;
    return nonNegInt(row.inputTokens) + nonNegInt(row.outputTokens) + nonNegInt(row.cacheReadTokens) + nonNegInt(row.cacheCreationTokens);
  }
  function claimUsageId(seen, sessionId, usageId) {
    if (typeof usageId !== "string" || !usageId) return true;
    const key = `${sessionId}:${usageId}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (seen.size > MAX_SEEN_USAGE_IDS) {
      seen.delete(seen.values().next().value);
    }
    return true;
  }
  function extractTurnTokens(sessionId, usage, seenUsageIds) {
    if (!usage || typeof usage !== "object") return 0;
    const top = rowTokens(usage);
    const requests = Array.isArray(usage.requests) ? usage.requests : [];
    if (top === 0) {
      if (!requests.length) return 0;
      let sum = 0;
      for (const row of requests) {
        if (!row || typeof row !== "object" || row.complete === false) continue;
        if (!claimUsageId(seenUsageIds, sessionId, row.usageId)) continue;
        sum += rowTokens(row);
      }
      return sum;
    }
    let extra = 0;
    for (const row of requests) {
      if (!row || typeof row !== "object") continue;
      if (row.includedInTurnTotal !== false || row.complete === false) continue;
      if (!claimUsageId(seenUsageIds, sessionId, row.usageId)) continue;
      extra += rowTokens(row);
    }
    return top + extra;
  }
  function extractSubagentTokens(sessionId, requests, seenUsageIds) {
    if (!Array.isArray(requests) || !requests.length) return 0;
    let sum = 0;
    for (const row of requests) {
      if (!row || typeof row !== "object") continue;
      if (row.includedInTurnTotal !== false || row.complete === false) continue;
      if (!claimUsageId(seenUsageIds, sessionId, row.usageId)) continue;
      sum += rowTokens(row);
    }
    return sum;
  }
  function memberKey(botId, groupId, senderId) {
    return `${botId}:${groupId}:${senderId}`;
  }
  function identityMemberKey(botId, appId, sandbox, groupId, senderId) {
    return `${botId}:${appId}:${sandbox ? 1 : 0}:${groupId}:${senderId}`;
  }
  function validIdentity(identity) {
    return !!identity && typeof identity.appId === "string" && APP_ID_RE.test(identity.appId);
  }
  function pruneMapKeys(obj, maxKeys) {
    const keys = Object.keys(obj);
    if (keys.length <= maxKeys) return obj;
    keys.sort();
    const drop = keys.length - maxKeys;
    for (let i = 0; i < drop; i++) delete obj[keys[i]];
    return obj;
  }
  function validateBucketMap(raw, keyRe) {
    const out = {};
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
    for (const [k, v] of Object.entries(raw)) {
      if (keyRe.test(k) && Number.isSafeInteger(v) && v >= 0) out[k] = v;
    }
    return out;
  }
  var DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  var MONTH_RE = /^\d{4}-\d{2}$/;
  function normalizeStored(raw) {
    if (!raw) return { schema: 1, owners: {}, members: {}, names: {}, seen: {}, committedCommands: {} };
    if (raw.schema !== 1 || typeof raw !== "object") {
      throw fault2("USAGE_STATE_UNSUPPORTED", "\u7528\u91CF\u7EDF\u8BA1\u6570\u636E\u7248\u672C\u4E0D\u517C\u5BB9\uFF0C\u5DF2\u4FDD\u7559\u539F\u6587\u4EF6\u3002");
    }
    const owners = {};
    if (raw.owners && typeof raw.owners === "object" && !Array.isArray(raw.owners)) {
      for (const [taskId, info] of Object.entries(raw.owners)) {
        if (typeof taskId !== "string" || !taskId || taskId.length > 160 || !info || typeof info !== "object" || !ID_RE.test(info.botId || "") || !ID_RE.test(info.groupId || "") || !ID_RE.test(info.senderId || "")) continue;
        owners[taskId] = {
          botId: info.botId,
          groupId: info.groupId,
          senderId: info.senderId,
          boundAt: Number.isSafeInteger(info.boundAt) && info.boundAt >= 0 ? info.boundAt : 0
        };
      }
    }
    const members = {};
    if (raw.members && typeof raw.members === "object" && !Array.isArray(raw.members)) {
      for (const entry of Object.values(raw.members)) {
        if (!entry || typeof entry !== "object" || !ID_RE.test(entry.botId || "") || !ID_RE.test(entry.groupId || "") || !ID_RE.test(entry.senderId || "")) continue;
        const key = memberKey(entry.botId, entry.groupId, entry.senderId);
        members[key] = {
          botId: entry.botId,
          groupId: entry.groupId,
          senderId: entry.senderId,
          total: Number.isSafeInteger(entry.total) && entry.total >= 0 ? entry.total : 0,
          daily: pruneMapKeys(validateBucketMap(entry.daily, DAY_RE), MAX_DAILY_KEYS),
          monthly: pruneMapKeys(validateBucketMap(entry.monthly, MONTH_RE), MAX_MONTHLY_KEYS),
          updatedAt: Number.isSafeInteger(entry.updatedAt) && entry.updatedAt >= 0 ? entry.updatedAt : 0
        };
      }
    }
    const names = {};
    if (raw.names && typeof raw.names === "object" && !Array.isArray(raw.names)) {
      for (const [key, entry] of Object.entries(raw.names)) {
        if (!entry || typeof entry !== "object") continue;
        const alias = sanitizeDisplayName(entry.alias);
        const observed = sanitizeDisplayName(entry.observed);
        if (!alias && !observed) continue;
        const hasIdentity = typeof entry.appId === "string" && APP_ID_RE.test(entry.appId) && typeof entry.sandbox === "boolean";
        names[key] = {
          ...alias ? { alias } : {},
          ...observed ? { observed } : {},
          ...hasIdentity ? { appId: entry.appId, sandbox: entry.sandbox } : {},
          updatedAt: Number.isSafeInteger(entry.updatedAt) && entry.updatedAt >= 0 ? entry.updatedAt : 0
        };
      }
    }
    const seen = {};
    if (raw.seen && typeof raw.seen === "object" && !Array.isArray(raw.seen)) {
      for (const [key, entry] of Object.entries(raw.seen)) {
        const parts = key.split(":");
        if (parts.length !== 5 || !ID_RE.test(parts[0]) || !APP_ID_RE.test(parts[1]) || parts[2] !== "0" && parts[2] !== "1" || !ID_RE.test(parts[3]) || !ID_RE.test(parts[4])) continue;
        const ts = typeof entry === "number" ? entry : entry?.ts;
        if (!Number.isSafeInteger(ts) || ts < 0) continue;
        const observed = typeof entry === "object" && entry ? sanitizeDisplayName(entry.observed) : "";
        const alias = typeof entry === "object" && entry ? sanitizeDisplayName(entry.alias) : "";
        seen[key] = { ts, ...observed ? { observed } : {}, ...alias ? { alias } : {} };
      }
      const seenKeys = Object.keys(seen);
      if (seenKeys.length > MAX_MEMBERS) {
        seenKeys.sort((a, b) => (seen[a].ts || 0) - (seen[b].ts || 0));
        const drop = seenKeys.length - MAX_MEMBERS;
        for (let i = 0; i < drop; i++) delete seen[seenKeys[i]];
      }
    }
    const committedCommands = {};
    if (raw.committedCommands && typeof raw.committedCommands === "object" && !Array.isArray(raw.committedCommands)) {
      for (const [cmdId, entry] of Object.entries(raw.committedCommands)) {
        if (typeof cmdId !== "string" || cmdId.length === 0 || cmdId.length > 160) continue;
        if (Number.isSafeInteger(entry) && entry >= 0) {
          committedCommands[cmdId] = { ts: entry, confirmed: false };
        } else if (entry && typeof entry === "object" && !Array.isArray(entry) && Number.isSafeInteger(entry.ts) && entry.ts >= 0) {
          committedCommands[cmdId] = { ts: entry.ts, confirmed: entry.confirmed === true };
        }
      }
      const confirmedKeys = Object.keys(committedCommands).filter((k) => committedCommands[k].confirmed === true);
      if (confirmedKeys.length > MAX_COMMITTED_COMMANDS) {
        const drop = confirmedKeys.length - MAX_COMMITTED_COMMANDS;
        for (let i = 0; i < drop; i++) delete committedCommands[confirmedKeys[i]];
      }
    }
    return { schema: 1, owners, members, names, seen, committedCommands };
  }
  var UsageLedger = class {
    constructor(io) {
      this.io = io;
      this.data = { schema: 1, owners: {}, members: {}, names: {}, seen: {}, committedCommands: {} };
      this.seenUsageIds = /* @__PURE__ */ new Set();
      this.persistedSeen = /* @__PURE__ */ new Map();
      this.writeChain = Promise.resolve();
      this.savingSeen = false;
      this.seenSaveQueued = false;
      this.dirty = false;
    }
    now() {
      return this.io.now?.() ?? Date.now();
    }
    async init() {
      const raw = await this.io.read();
      this.data = normalizeStored(raw);
      this.persistedSeen.clear();
      for (const [key, entry] of Object.entries(this.data.seen || {})) {
        this.persistedSeen.set(key, entry.ts || 0);
      }
      this.dirty = false;
    }
    save() {
      const snapshot2 = JSON.parse(JSON.stringify(this.data));
      const run = this.writeChain.then(async () => {
        await this.io.write(snapshot2);
        this.persistedSeen.clear();
        for (const [key, entry] of Object.entries(snapshot2.seen || {})) {
          this.persistedSeen.set(key, entry.ts || 0);
        }
      });
      this.writeChain = run.catch(() => {
      });
      return run;
    }
    scheduleSeenSave() {
      if (this.savingSeen) {
        this.seenSaveQueued = true;
        return;
      }
      this.savingSeen = true;
      void this.save().catch(() => {
      }).finally(() => {
        this.savingSeen = false;
        if (this.seenSaveQueued) {
          this.seenSaveQueued = false;
          this.scheduleSeenSave();
        }
      });
    }
    bindSession(taskId, { botId, groupId, senderId }, persist = true) {
      if (typeof taskId !== "string" || !taskId || taskId.length > 160 || !ID_RE.test(botId || "") || !ID_RE.test(groupId || "") || !ID_RE.test(senderId || "")) {
        return false;
      }
      const existing = this.data.owners[taskId];
      if (existing && existing.botId === botId && existing.groupId === groupId && existing.senderId === senderId) {
        return false;
      }
      this.data.owners[taskId] = { botId, groupId, senderId, boundAt: this.now() };
      const ownerKeys = Object.keys(this.data.owners);
      if (ownerKeys.length > MAX_OWNERS) {
        ownerKeys.sort((a, b) => (this.data.owners[a].boundAt || 0) - (this.data.owners[b].boundAt || 0));
        const drop = ownerKeys.length - MAX_OWNERS;
        for (let i = 0; i < drop; i++) delete this.data.owners[ownerKeys[i]];
      }
      this.dirty = true;
      if (persist) return this.save().then(() => true).catch(() => true);
      return true;
    }
    slotIdentities(botId) {
      const out = /* @__PURE__ */ new Set();
      if (!ID_RE.test(botId || "")) return out;
      const prefix = `${botId}:`;
      for (const key of Object.keys(this.data.seen || {})) {
        if (!key.startsWith(prefix)) continue;
        const parts = key.split(":");
        if (parts.length === 5 && APP_ID_RE.test(parts[1]) && (parts[2] === "0" || parts[2] === "1")) {
          out.add(`${parts[1]}:${parts[2]}`);
        }
      }
      for (const [key, entry] of Object.entries(this.data.names || {})) {
        if (!key.startsWith(prefix) || !entry || typeof entry !== "object") continue;
        if (typeof entry.appId === "string" && APP_ID_RE.test(entry.appId) && typeof entry.sandbox === "boolean") {
          out.add(`${entry.appId}:${entry.sandbox ? 1 : 0}`);
        }
      }
      return out;
    }
    observeMember(botId, groupId, senderId, rawName = "", seenAt = this.now(), persist = true, identity = null, options = null) {
      if (!ID_RE.test(botId || "") || !ID_RE.test(groupId || "") || !ID_RE.test(senderId || "")) return false;
      const observed = sanitizeDisplayName(rawName);
      const ts = Number.isSafeInteger(seenAt) && seenAt >= 0 ? seenAt : this.now();
      let shouldPersist = false;
      if (validIdentity(identity)) {
        const idKey = identityMemberKey(botId, identity.appId, !!identity.sandbox, groupId, senderId);
        this.data.seen ??= {};
        const existing = this.data.seen[idKey];
        const isNew = existing === void 0;
        const nextTs = isNew ? ts : Math.max(existing.ts || 0, ts);
        if (isNew) {
          const existingKeys = Object.keys(this.data.seen);
          if (existingKeys.length >= MAX_MEMBERS) {
            let oldestKey = existingKeys[0];
            let oldestTs = this.data.seen[oldestKey]?.ts || 0;
            for (let i = 1; i < existingKeys.length; i++) {
              const candidateTs = this.data.seen[existingKeys[i]]?.ts || 0;
              if (candidateTs < oldestTs) {
                oldestTs = candidateTs;
                oldestKey = existingKeys[i];
              }
            }
            if (nextTs <= oldestTs) {
              return false;
            }
            delete this.data.seen[oldestKey];
            this.persistedSeen.delete(oldestKey);
          }
        }
        let legacyAlias = "", legacyObserved = "", migratedLegacyName = false;
        if (options?.migrateLegacyName === true) {
          const legacyKey = memberKey(botId, groupId, senderId);
          const legacyEntry = this.data.names[legacyKey];
          if (legacyEntry && legacyEntry.appId === void 0) {
            legacyAlias = legacyEntry.alias || "";
            legacyObserved = legacyEntry.observed || "";
            this.data.names[legacyKey] = {
              ...legacyEntry,
              appId: identity.appId,
              sandbox: !!identity.sandbox
            };
            migratedLegacyName = true;
          }
        }
        const prevObserved = existing?.observed || "";
        const prevAlias = existing?.alias || "";
        const nextObserved = observed || prevObserved || legacyObserved;
        const nextAlias = prevAlias || legacyAlias;
        const seenEntryChanged = isNew || migratedLegacyName || nextObserved !== prevObserved || nextAlias !== prevAlias;
        this.data.seen[idKey] = {
          ts: nextTs,
          ...nextObserved ? { observed: nextObserved } : {},
          ...nextAlias ? { alias: nextAlias } : {}
        };
        const persistedTs = this.persistedSeen.get(idKey);
        const seenAdvanced = persistedTs === void 0 || nextTs - persistedTs >= SEEN_FLUSH_INTERVAL_MS;
        if (seenEntryChanged || seenAdvanced) shouldPersist = true;
      }
      if (observed) {
        const key = memberKey(botId, groupId, senderId);
        const current = this.data.names[key] || {};
        const hasId = validIdentity(identity);
        const sameIdentity = hasId && current.appId === identity.appId && !!current.sandbox === !!identity.sandbox;
        if (hasId) {
          if (!sameIdentity || current.observed !== observed) {
            this.data.names[key] = {
              ...sameIdentity && current.alias ? { alias: current.alias } : {},
              observed,
              appId: identity.appId,
              sandbox: !!identity.sandbox,
              updatedAt: this.now()
            };
            shouldPersist = true;
          }
        } else if (current.observed !== observed) {
          this.data.names[key] = {
            ...current,
            observed,
            updatedAt: this.now()
          };
          shouldPersist = true;
        }
      }
      if (!shouldPersist) return false;
      this.dirty = true;
      if (persist) this.scheduleSeenSave();
      return true;
    }
    observeName(botId, groupId, senderId, rawName, identity = null) {
      return this.observeMember(botId, groupId, senderId, rawName, this.now(), true, identity);
    }
    collectGroupMembers(botId, groupId, options = {}) {
      if (!ID_RE.test(botId || "") || !ID_RE.test(groupId || "")) {
        throw fault2("INVALID_MEMBER_QUERY", "\u673A\u5668\u4EBA\u6216\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
      }
      const appId = typeof options.appId === "string" && APP_ID_RE.test(options.appId) ? options.appId : "";
      const sandbox = options.sandbox === true;
      const byId = /* @__PURE__ */ new Map();
      const touch = (sId, ts, entry = null) => {
        if (!ID_RE.test(sId || "")) return;
        const safeTs = Number.isSafeInteger(ts) && ts > 0 ? ts : 0;
        const prev = byId.get(sId);
        if (!prev) {
          byId.set(sId, { ts: safeTs, observed: entry?.observed || "", alias: entry?.alias || "" });
        } else {
          if (safeTs > prev.ts) prev.ts = safeTs;
          if (!prev.observed && entry?.observed) prev.observed = entry.observed;
          if (!prev.alias && entry?.alias) prev.alias = entry.alias;
        }
      };
      if (appId) {
        const prefix = `${botId}:${appId}:${sandbox ? 1 : 0}:${groupId}:`;
        for (const [key, entry] of Object.entries(this.data.seen || {})) {
          if (key.startsWith(prefix)) touch(key.slice(prefix.length), entry?.ts || 0, entry);
        }
        for (const extra of Array.isArray(options.extraMembers) ? options.extraMembers : []) {
          if (extra && typeof extra.senderId === "string") touch(extra.senderId, extra.lastSeenAt || 0);
        }
      }
      const rows = [];
      for (const [sId, info] of byId.entries()) {
        const alias = info.alias || "";
        const observed = info.observed || "";
        const name = alias || observed || "";
        rows.push({
          member_openid: sId,
          name,
          alias,
          observed_name: observed,
          last_seen_at: info.ts || null
        });
      }
      rows.sort((a, b) => {
        const seenDiff = (b.last_seen_at || 0) - (a.last_seen_at || 0);
        if (seenDiff !== 0) return seenDiff;
        const namedDiff = Number(Boolean(b.name)) - Number(Boolean(a.name));
        if (namedDiff !== 0) return namedDiff;
        return a.member_openid.localeCompare(b.member_openid);
      });
      return rows;
    }
    listKnownGroupMembers(botId, groupId, options = {}) {
      const rows = this.collectGroupMembers(botId, groupId, options);
      const limit = Number.isInteger(options.limit) && options.limit > 0 && options.limit <= 5e3 ? options.limit : 5e3;
      return rows.slice(0, limit);
    }
    listGroupMembers(botId, groupId, options = {}) {
      const query = typeof options.query === "string" ? options.query.trim() : "";
      const queryLower = query.toLowerCase();
      const limit = Number.isInteger(options.limit) && options.limit > 0 && options.limit <= 200 ? options.limit : 50;
      const groupLabel = typeof options.groupLabel === "string" ? options.groupLabel : "";
      const rows = [];
      for (const row of this.collectGroupMembers(botId, groupId, options)) {
        if (queryLower) {
          const matched = row.member_openid.toLowerCase().includes(queryLower) || row.name.toLowerCase().includes(queryLower) || row.alias.toLowerCase().includes(queryLower) || row.observed_name.toLowerCase().includes(queryLower);
          if (!matched) continue;
        }
        rows.push(row);
      }
      return {
        bot_id: botId,
        group_openid: groupId,
        group_label: groupLabel,
        ...query ? { query } : {},
        total_count: rows.length,
        members: rows.slice(0, limit)
      };
    }
    hasCommittedCommand(commandId) {
      return typeof commandId === "string" && !!commandId && Object.prototype.hasOwnProperty.call(this.data.committedCommands || {}, commandId);
    }
    pruneConfirmedCommands() {
      const map = this.data.committedCommands;
      if (!map) return false;
      const confirmedKeys = Object.keys(map).filter((k) => map[k]?.confirmed === true);
      if (confirmedKeys.length <= MAX_COMMITTED_COMMANDS) return false;
      const drop = confirmedKeys.length - MAX_COMMITTED_COMMANDS;
      for (let i = 0; i < drop; i++) delete map[confirmedKeys[i]];
      return true;
    }
    confirmCommittedCommand(commandId, persist = true) {
      if (typeof commandId !== "string" || !commandId || !this.data.committedCommands) return false;
      const entry = this.data.committedCommands[commandId];
      if (!entry) return false;
      if (entry.confirmed === true) return false;
      entry.confirmed = true;
      this.pruneConfirmedCommands();
      this.dirty = true;
      if (persist) this.scheduleSeenSave();
      return true;
    }
    async setAlias(botId, groupId, senderId, rawAlias, identity = null, options = null) {
      if (!ID_RE.test(botId || "") || !ID_RE.test(groupId || "") || !ID_RE.test(senderId || "")) {
        throw fault2("INVALID_USAGE_TARGET", "\u6210\u5458\u6216\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
      }
      if (rawAlias !== void 0 && typeof rawAlias !== "string") {
        throw fault2("INVALID_MEMBER_ALIAS", "\u6210\u5458\u5907\u6CE8\u683C\u5F0F\u65E0\u6548\u3002");
      }
      const alias = sanitizeDisplayName(rawAlias || "");
      const key = memberKey(botId, groupId, senderId);
      const current = this.data.names[key] || {};
      const hasId = validIdentity(identity);
      const sameIdentity = hasId && current.appId === identity.appId && !!current.sandbox === !!identity.sandbox;
      let preservedObserved = "";
      if (hasId) {
        const idKey = identityMemberKey(botId, identity.appId, !!identity.sandbox, groupId, senderId);
        preservedObserved = this.data.seen?.[idKey]?.observed || (sameIdentity ? current.observed || "" : "");
      } else {
        preservedObserved = current.observed || "";
      }
      const next = {
        ...alias ? { alias } : {},
        ...preservedObserved ? { observed: preservedObserved } : {},
        ...hasId ? { appId: identity.appId, sandbox: !!identity.sandbox } : current.appId ? { appId: current.appId, sandbox: !!current.sandbox } : {},
        updatedAt: this.now()
      };
      if (!next.alias && !next.observed) delete this.data.names[key];
      else this.data.names[key] = next;
      if (hasId) {
        const idKey = identityMemberKey(botId, identity.appId, !!identity.sandbox, groupId, senderId);
        this.data.seen ??= {};
        const existing = this.data.seen[idKey];
        if (existing) {
          const nextSeen = { ts: existing.ts || 0, ...existing.observed ? { observed: existing.observed } : {}, ...alias ? { alias } : {} };
          this.data.seen[idKey] = nextSeen;
        } else if (alias) {
          const existingKeys = Object.keys(this.data.seen);
          if (existingKeys.length < MAX_MEMBERS) {
            this.data.seen[idKey] = { ts: 0, alias };
          }
        }
      }
      if (typeof options?.commandId === "string" && options.commandId.length > 0 && options.commandId.length <= 160) {
        this.data.committedCommands ??= {};
        delete this.data.committedCommands[options.commandId];
        this.data.committedCommands[options.commandId] = { ts: this.now(), confirmed: false };
        this.pruneConfirmedCommands();
      }
      this.dirty = true;
      await this.save();
      return {
        bot_id: botId,
        group_openid: groupId,
        member_openid: senderId,
        alias,
        name: this.displayName(botId, groupId, senderId)
      };
    }
    getMemberAlias(botId, groupId, senderId, identity = null) {
      if (!ID_RE.test(botId || "") || !ID_RE.test(groupId || "") || !ID_RE.test(senderId || "")) return "";
      if (validIdentity(identity)) {
        const idKey = identityMemberKey(botId, identity.appId, !!identity.sandbox, groupId, senderId);
        const seenEntry = this.data.seen?.[idKey];
        if (seenEntry?.alias) return seenEntry.alias;
        const legacyEntry = this.data.names?.[memberKey(botId, groupId, senderId)];
        if (!legacyEntry?.alias) return "";
        if (legacyEntry.appId !== void 0) {
          return legacyEntry.appId === identity.appId && !!legacyEntry.sandbox === !!identity.sandbox ? legacyEntry.alias : "";
        }
        return legacyEntry.alias;
      }
      return this.data.names?.[memberKey(botId, groupId, senderId)]?.alias || "";
    }
    displayName(botId, groupId, senderId) {
      const entry = this.data.names[memberKey(botId, groupId, senderId)];
      return entry?.alias || entry?.observed || "";
    }
    nameMeta(botId, groupId, senderId) {
      const entry = this.data.names[memberKey(botId, groupId, senderId)];
      return {
        alias: entry?.alias || "",
        observed: entry?.observed || "",
        name: entry?.alias || entry?.observed || ""
      };
    }
    addTokens(sessionId, tokens, timestampMs = this.now()) {
      if (typeof sessionId !== "string" || !sessionId || !Number.isSafeInteger(tokens) || tokens <= 0) {
        return false;
      }
      const owner = this.data.owners[sessionId];
      if (!owner) return false;
      const key = memberKey(owner.botId, owner.groupId, owner.senderId);
      let record = this.data.members[key];
      if (!record) {
        const existingKeys = Object.keys(this.data.members);
        if (existingKeys.length >= MAX_MEMBERS) {
          existingKeys.sort((a, b) => (this.data.members[a].updatedAt || 0) - (this.data.members[b].updatedAt || 0));
          delete this.data.members[existingKeys[0]];
        }
        record = {
          botId: owner.botId,
          groupId: owner.groupId,
          senderId: owner.senderId,
          total: 0,
          daily: {},
          monthly: {},
          updatedAt: timestampMs
        };
        this.data.members[key] = record;
      }
      const day = dayKey(timestampMs);
      const month = monthKey(timestampMs);
      record.total += tokens;
      record.daily[day] = (record.daily[day] || 0) + tokens;
      record.monthly[month] = (record.monthly[month] || 0) + tokens;
      record.updatedAt = timestampMs;
      pruneMapKeys(record.daily, MAX_DAILY_KEYS);
      pruneMapKeys(record.monthly, MAX_MONTHLY_KEYS);
      this.dirty = true;
      return true;
    }
    async recordTurnEnd(data) {
      if (!data || typeof data !== "object" || typeof data.sessionId !== "string") return 0;
      if (!this.data.owners[data.sessionId]) return 0;
      const tokens = extractTurnTokens(data.sessionId, data.usage, this.seenUsageIds);
      if (tokens <= 0) return 0;
      this.addTokens(data.sessionId, tokens, this.now());
      try {
        await this.save();
      } catch {
      }
      return tokens;
    }
    async recordSubagentUsage(data) {
      if (!data || typeof data !== "object" || typeof data.sessionId !== "string") return 0;
      if (!this.data.owners[data.sessionId]) return 0;
      const tokens = extractSubagentTokens(data.sessionId, data.requests, this.seenUsageIds);
      if (tokens <= 0) return 0;
      this.addTokens(data.sessionId, tokens, this.now());
      try {
        await this.save();
      } catch {
      }
      return tokens;
    }
    memberUsage(botId, groupId, senderId, nowMs = this.now()) {
      const day = dayKey(nowMs);
      const month = monthKey(nowMs);
      const record = this.data.members[memberKey(botId, groupId, senderId)];
      const name = this.displayName(botId, groupId, senderId);
      return {
        group_openid: groupId,
        member_openid: senderId,
        ...name ? { name } : {},
        day,
        month,
        today_tokens: record?.daily?.[day] || 0,
        month_tokens: record?.monthly?.[month] || 0,
        total_tokens: record?.total || 0
      };
    }
    formatMemberUsageReply(botId, groupId, senderId, groupLabel = "", nowMs = this.now()) {
      const stats = this.memberUsage(botId, groupId, senderId, nowMs);
      const header = groupLabel ? `\u672C\u7FA4\uFF08${groupLabel}\uFF09\u4E2A\u4EBA Token \u7528\u91CF` : "\u5F53\u524D\u7FA4\u4E2A\u4EBA Token \u7528\u91CF";
      const lines = [
        header,
        ...stats.name ? [`\u6210\u5458\uFF1A${stats.name}`] : [],
        `\u4ECA\u65E5\uFF08${stats.day}\uFF09\uFF1A${formatTokens(stats.today_tokens)} tokens`,
        `\u672C\u6708\uFF08${stats.month}\uFF09\uFF1A${formatTokens(stats.month_tokens)} tokens`,
        `\u7D2F\u8BA1\uFF1A${formatTokens(stats.total_tokens)} tokens`
      ];
      return lines.join("\n").slice(0, MAX_QQ_TEXT);
    }
    ranking(botId, options = {}, nowMs = this.now()) {
      const period = ["day", "month", "total"].includes(options.period) ? options.period : "total";
      const groupId = typeof options.groupId === "string" && options.groupId ? options.groupId : "";
      const limit = Number.isInteger(options.limit) && options.limit > 0 && options.limit <= 200 ? options.limit : 50;
      const groupLabels = options.groupLabels || {};
      const day = dayKey(nowMs);
      const month = monthKey(nowMs);
      const rows = [];
      const seenKeys = /* @__PURE__ */ new Set();
      const addRow = (bId, gId, sId, record) => {
        const key = memberKey(bId, gId, sId);
        if (seenKeys.has(key)) return;
        seenKeys.add(key);
        const todayTokens = record?.daily?.[day] || 0;
        const monthTokens = record?.monthly?.[month] || 0;
        const totalTokens = record?.total || 0;
        const meta = this.nameMeta(bId, gId, sId);
        rows.push({
          group_openid: gId,
          group_label: groupLabels[gId] || "",
          member_openid: sId,
          name: meta.name,
          alias: meta.alias,
          observed_name: meta.observed,
          today_tokens: todayTokens,
          month_tokens: monthTokens,
          total_tokens: totalTokens
        });
      };
      for (const record of Object.values(this.data.members)) {
        if (record.botId !== botId) continue;
        if (groupId && record.groupId !== groupId) continue;
        addRow(record.botId, record.groupId, record.senderId, record);
      }
      if (options.includeNamedZero === true) {
        for (const [key] of Object.entries(this.data.names)) {
          const [bId, gId, sId] = key.split(":");
          if (bId !== botId) continue;
          if (groupId && gId !== groupId) continue;
          addRow(bId, gId, sId, null);
        }
      }
      const metric = (row) => period === "day" ? row.today_tokens : period === "month" ? row.month_tokens : row.total_tokens;
      rows.sort((a, b) => {
        const diff = metric(b) - metric(a);
        if (diff !== 0) return diff;
        const totalDiff = b.total_tokens - a.total_tokens;
        if (totalDiff !== 0) return totalDiff;
        return a.member_openid.localeCompare(b.member_openid);
      });
      const summary = {
        today_tokens: rows.reduce((s, r) => s + r.today_tokens, 0),
        month_tokens: rows.reduce((s, r) => s + r.month_tokens, 0),
        total_tokens: rows.reduce((s, r) => s + r.total_tokens, 0),
        member_count: rows.length
      };
      return {
        bot_id: botId,
        ...groupId ? { group_openid: groupId, group_label: groupLabels[groupId] || "" } : {},
        period,
        day,
        month,
        summary,
        members: rows.slice(0, limit)
      };
    }
    formatAdminRankingReply(botId, options = {}, nowMs = this.now()) {
      const period = ["day", "month", "total"].includes(options.period) ? options.period : "total";
      const knownGroups = Array.isArray(options.knownGroups) ? options.knownGroups : [];
      const groupLabels = Object.fromEntries(knownGroups.map((g) => [g.groupOpenid, g.label || ""]));
      let groupId = "";
      const query = typeof options.groupQuery === "string" ? options.groupQuery.trim() : "";
      if (query) {
        const exact = knownGroups.find((g) => g.groupOpenid === query || g.label && g.label === query);
        const partial = exact || knownGroups.find((g) => g.groupOpenid.startsWith(query) || g.label && g.label.includes(query));
        if (!partial) {
          const list = knownGroups.length ? knownGroups.slice(0, 10).map((g) => `- ${g.label ? `${g.label}\uFF08${g.groupOpenid}\uFF09` : g.groupOpenid}`).join("\n") : "\uFF08\u5F53\u524D\u673A\u5668\u4EBA\u6682\u65E0\u5DF2\u77E5\u7FA4\uFF09";
          return `\u672A\u627E\u5230\u5339\u914D\u300C${query}\u300D\u7684\u7FA4\u3002
\u5F53\u524D\u673A\u5668\u4EBA\u5DF2\u77E5\u7FA4\uFF1A
${list}`.slice(0, MAX_QQ_TEXT);
        }
        groupId = partial.groupOpenid;
      }
      const report = this.ranking(botId, { groupId, period, limit: 30, groupLabels }, nowMs);
      const periodLabel = period === "day" ? `\u4ECA\u65E5\uFF08${report.day}\uFF09` : period === "month" ? `\u672C\u6708\uFF08${report.month}\uFF09` : "\u7D2F\u8BA1";
      const scopeLabel = groupId ? groupLabels[groupId] ? `\u7FA4\u300C${groupLabels[groupId]}\u300D` : `\u7FA4 ${groupId}` : "\u672C\u673A\u5668\u4EBA\u5168\u90E8\u7FA4";
      const lines = [
        `${scopeLabel} Token \u6392\u884C\uFF08\u6309${periodLabel}\u6392\u5E8F\uFF09`,
        `\u6C47\u603B\uFF1A\u4ECA\u65E5 ${formatTokens(report.summary.today_tokens)} \xB7 \u672C\u6708 ${formatTokens(report.summary.month_tokens)} \xB7 \u7D2F\u8BA1 ${formatTokens(report.summary.total_tokens)} tokens\uFF08\u5171 ${report.summary.member_count} \u4EBA\uFF09`
      ];
      if (!report.members.length) {
        lines.push("\u6682\u65E0\u6210\u5458 Token \u7528\u91CF\u8BB0\u5F55\u3002");
        return lines.join("\n");
      }
      let shown = 0;
      for (let i = 0; i < report.members.length; i++) {
        const m = report.members[i];
        const shortId = m.member_openid.length > 12 ? `${m.member_openid.slice(0, 6)}\u2026${m.member_openid.slice(-4)}` : m.member_openid;
        const who = m.name ? `${m.name}\uFF08${shortId}\uFF09` : shortId;
        const groupPrefix = !groupId ? `[${m.group_label || m.group_openid.slice(0, 8)}] ` : "";
        const line = `${i + 1}. ${groupPrefix}${who}\uFF1A\u4ECA ${formatTokens(m.today_tokens)} / \u6708 ${formatTokens(m.month_tokens)} / \u7D2F ${formatTokens(m.total_tokens)}`;
        const candidate = [...lines, line].join("\n");
        if (candidate.length > MAX_QQ_TEXT - 40) {
          lines.push(`\u2026\u5176\u4F59 ${report.summary.member_count - shown} \u4F4D\u6210\u5458\u53EF\u5728\u63D2\u4EF6\u8BBE\u7F6E\u9762\u677F\u67E5\u770B`);
          break;
        }
        lines.push(line);
        shown++;
      }
      return lines.join("\n").slice(0, MAX_QQ_TEXT);
    }
  };

  // src/main.mjs
  var channel = new BroadcastChannel("qq-companion-bot-ui");
  async function readState(path) {
    const result = await cindy.fs({ op: "read", root: "data", path });
    if (!result.ok) {
      if (new RegExp("not found|\u4E0D\u5B58\u5728|ENOENT", "i").test(result.message || "") || ["NOT_FOUND", "FILE_NOT_FOUND", "ENOENT"].includes(result.errorCode)) return null;
      throw fault2("STATE_READ_FAILED", "\u65E0\u6CD5\u8BFB\u53D6\u63D2\u4EF6\u6570\u636E\uFF0C\u8BF7\u4FDD\u7559\u6570\u636E\u5E76\u68C0\u67E5\u63D2\u4EF6\u72B6\u6001\u3002");
    }
    try {
      const parsed = JSON.parse(result.content);
      if (parsed === null) throw new Error("null root");
      return parsed;
    } catch {
      throw fault2("STATE_INVALID", "\u63D2\u4EF6\u6570\u636E\u635F\u574F\uFF0C\u8BF7\u4FDD\u7559\u539F\u6570\u636E\u5E76\u8054\u7CFB\u4F5C\u8005\u3002");
    }
  }
  var imageSupport = async () => {
    if (typeof cindy.tasks?.capabilities !== "function") return false;
    const caps = await cindy.tasks.capabilities();
    return Array.isArray(caps?.messageAttachments?.kinds) && caps.messageAttachments.kinds.includes("image");
  };
  var defaultSupport = async () => {
    const caps = await cindy.tasks?.capabilities?.();
    if (!["get", "send"].every((op) => caps?.operations?.includes(op) && typeof cindy.tasks?.[op] === "function") || !["list", "resolve", "send", "get"].every((op) => typeof cindy.targets?.[op] === "function")) throw fault2("HOST_UNSUPPORTED", "\u5F53\u524D Cindy \u7F3A\u5C11\u9879\u76EE\u6295\u9012\u6216\u72EC\u7ACB\u4EFB\u52A1\u7EED\u804A\u80FD\u529B\u3002");
  };
  var quietSubmittingTasks = /* @__PURE__ */ new Set();
  var ownerNoticeTimer;
  var ownerNoticeInFlight = false;
  var pendingOwnerNotice = null;
  function sanitizeNotifyText(text) {
    if (typeof text !== "string") return "";
    const cleaned = text.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, " ").replace(/[ \t]+/g, " ").trim();
    if (!cleaned) return "";
    return cleaned.length > 200 ? cleaned.slice(0, 199) + "\u2026" : cleaned;
  }
  function queuePendingNotice(tone, text) {
    if (pendingOwnerNotice?.tone === "error" && tone !== "error") return;
    pendingOwnerNotice = { tone, text };
  }
  async function sendOwnerNotice(tone, rawText) {
    const text = sanitizeNotifyText(rawText);
    if (!text) return;
    if (ownerNoticeInFlight || ownerNoticeTimer !== void 0) {
      queuePendingNotice(tone, text);
      return;
    }
    ownerNoticeInFlight = true;
    try {
      const result = await cindy.send({ type: "notify", tone, text });
      if (result?.ok === false && typeof result.message === "string" && result.message.startsWith("\u63D0\u793A\u8FC7\u4E8E\u9891\u7E41")) {
        queuePendingNotice(tone, text);
      }
    } catch {
    } finally {
      ownerNoticeInFlight = false;
    }
    ownerNoticeTimer = setTimeout(() => {
      ownerNoticeTimer = void 0;
      if (pendingOwnerNotice) {
        const next = pendingOwnerNotice;
        pendingOwnerNotice = null;
        void sendOwnerNotice(next.tone, next.text);
      }
    }, 5100);
  }
  function warnQuiet() {
    return sendOwnerNotice("warning", "QQ \u7FA4\u6D88\u606F\u9700\u8981\u5904\u7406\uFF0C\u8BF7\u67E5\u770B QQ \u7FA4\u4F19\u4F34\u72B6\u6001\u6216\u63D2\u4EF6\u8BE6\u60C5\u7684\u300C\u540E\u53F0\u4EFB\u52A1\u300D\u3002");
  }
  function notifyBeforeSendFailure(info) {
    const bot = controller.config.bots.find((b) => b.id === info?.botId);
    const botName = bot?.name || info?.botId || "bot1";
    const target = info?.chatType === "c2c" ? "\u79C1\u804A" : "\u7FA4 " + (info?.groupLabel || (typeof info?.groupId === "string" ? info.groupId.slice(0, 8) : "\u672A\u77E5"));
    const code = info?.code || "DELIVERY_FAILED";
    const detail = sanitizeErrorDetail(info?.detail);
    const text = `QQ \u6D88\u606F\u6295\u9012\u524D\u5931\u8D25\uFF08${botName} \xB7 ${target}\uFF09\uFF1A${code}${detail ? " \u2014 " + detail : ""}`;
    return sendOwnerNotice("error", text);
  }
  function logDeliveryError(entry) {
    if (typeof console !== "undefined" && typeof console.error === "function") {
      try {
        console.error("[qq-companion-bot] delivery failed", JSON.stringify(entry));
      } catch {
      }
    }
  }
  async function quietProject(projectId) {
    const caps = await cindy.tasks.capabilities();
    if (caps?.hiddenTasks !== true || caps?.imProjects !== true || caps?.imProjectOverrides !== true || !["create", "get", "send"].every((op) => caps.operations?.includes(op) && typeof cindy.tasks?.[op] === "function") || typeof cindy.tasks.imProjects !== "function")
      throw fault2("QUIET_UNAVAILABLE", "\u5F53\u524D Cindy \u4E0D\u652F\u6301\u9759\u9ED8\u540E\u53F0\u4EFB\u52A1\uFF0C\u8BF7\u66F4\u65B0\u5BBF\u4E3B\u6216\u5173\u95ED\u9759\u9ED8\u8FD0\u884C\u3002");
    const normalize = (path) => /^[a-z]:[\\/]|^\\\\/i.test(path) ? path.replaceAll("\\", "/").replace(/\/+$/, "").toLowerCase() : path.replace(/\/+$/, "");
    const projects = await cindy.tasks.imProjects({});
    const project = projects?.projects?.find((p) => typeof p.directory === "string" && normalize(p.directory) === normalize(projectId));
    if (!project?.id) throw fault2("QUIET_PROJECT_UNAVAILABLE", "\u9879\u76EE\u4E0D\u5728 Cindy \u7684 IM \u9879\u76EE\u5217\u8868\u4E2D\uFF0C\u8BF7\u5148\u767B\u8BB0\u9879\u76EE\u3002");
    return project.id;
  }
  async function sendQuestion(params, assertCurrent) {
    let submitted = false;
    const submit = (api, request) => {
      submitted = true;
      return api.send(request);
    };
    try {
      return await dispatchQuestion(params, assertCurrent, submit);
    } catch (error2) {
      throw Object.assign(fault2(error2?.code, error2?.message), { beforeSend: !submitted });
    }
  }
  async function dispatchQuestion(params, assertCurrent, submit) {
    assertCurrent();
    await defaultSupport();
    assertCurrent();
    if (params.requireExistingTask && !params.taskId) throw fault2("BTW_NO_ACTIVE_SESSION", "\u76EE\u6807\u6210\u5458\u5F53\u524D\u6CA1\u6709\u6D3B\u8DC3\u4F1A\u8BDD\uFF0C\u672A\u521B\u5EFA\u65B0\u4F1A\u8BDD\u3002");
    let task;
    if (params.taskId) try {
      task = await getHostTask(params.taskId);
      assertCurrent();
      if (task.status !== "active" || params.quiet && task.hidden !== true) task = null;
    } catch (error2) {
      if (error2?.code === "TASK_NOT_FOUND") task = null;
      else throw error2;
    }
    if (params.requireExistingTask && !task) throw fault2("BTW_NO_ACTIVE_SESSION", "\u76EE\u6807\u6210\u5458\u7684\u4F1A\u8BDD\u5DF2\u5931\u6548\uFF0C\u672A\u521B\u5EFA\u65B0\u4F1A\u8BDD\u3002");
    if (task) {
      if (!routeMatchesTask(task, params.route)) {
        const caps = await cindy.tasks.capabilities();
        if (!caps.operations?.includes("setModel") || typeof cindy.tasks.setModel !== "function") throw fault2("HOST_UNSUPPORTED", "\u5BBF\u4E3B\u7F3A\u5C11\u7FA4\u6A21\u578B\u540C\u6B65\u80FD\u529B\u3002");
        const selected = await setHostTaskModel({ taskId: task.taskId, expectedRevision: task.revision, route: params.route });
        task = selected?.task;
        assertCurrent();
      }
      if (!task || task.taskId !== params.taskId) throw fault2("TASK_SOURCE_CONFLICT", "\u4EFB\u52A1\u56DE\u6267\u4E0D\u5339\u914D\u3002");
      if (params.quiet && task.hidden !== true) throw fault2("TARGET_NOT_HIDDEN", "\u4EFB\u52A1\u5DF2\u663E\u793A\u5230\u5217\u8868\uFF0C\u8BF7\u91CD\u65B0\u53D1\u9001\u7FA4\u6D88\u606F\u3002");
      if (params.chatType === "group") void usageLedger.bindSession(task.taskId, { botId: params.botId, groupId: params.groupId, senderId: params.senderId }, true);
      const sendTaskQueue = async (targetTask) => {
        if (params.quiet) quietSubmittingTasks.add(targetTask.taskId);
        let run;
        try {
          run = await submit(cindy.tasks, { taskId: targetTask.taskId, expectedRevision: targetTask.revision, requestKey: params.requestKey, text: params.text, ...params.attachments ? { attachments: params.attachments } : {} });
        } finally {
          if (params.quiet) quietSubmittingTasks.delete(targetTask.taskId);
        }
        if (!run?.runId) throw fault2("DELIVERY_UNCERTAIN", "\u4EFB\u52A1\u53D7\u7406\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u672A\u91CD\u53D1\u3002");
        return { accepted: true, taskId: targetTask.taskId, runId: run.runId };
      };
      if (params.quiet || task.hidden === true) return sendTaskQueue(task);
      try {
        const receipt2 = await submit(cindy.targets, { target: { kind: "task", id: task.taskId }, requestKey: params.requestKey, text: params.text, delivery: "steer", ...params.attachments ? { attachments: params.attachments } : {} });
        if (receipt2?.accepted !== true || receipt2.taskId !== task.taskId) throw fault2("DELIVERY_UNCERTAIN", "\u4EFB\u52A1\u53D7\u7406\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u672A\u91CD\u53D1\u3002");
        return { accepted: true, taskId: task.taskId };
      } catch (error2) {
        let receipt2;
        try {
          receipt2 = await cindy.targets.get({ requestKey: params.requestKey });
        } catch {
          throw error2;
        }
        if (receipt2?.found === true) {
          if (receipt2.status === "accepted" && receipt2.target?.kind === "task" && receipt2.target.id === task.taskId && receipt2.taskId === task.taskId) return { accepted: true, taskId: task.taskId };
          throw error2;
        }
        assertCurrent();
        let latest;
        try {
          latest = await getHostTask(task.taskId);
        } catch {
          throw error2;
        }
        assertCurrent();
        if (latest?.status === "active" && latest.hidden === true) return sendTaskQueue(latest);
        throw error2;
      }
    }
    if (params.quiet) {
      const imProject = await quietProject(params.projectId);
      assertCurrent();
      const imOverride = { route: params.route, ...params.quietPermission && params.quietPermission !== "follow" ? { permissionMode: params.quietPermission, ...params.quietGrant ? { permissionGrant: params.quietGrant } : {} } : {} };
      const created = await cindy.tasks.create({ requestKey: params.requestKey + "-task", title: "QQ \u6210\u5458\u8FDE\u7EED\u4F1A\u8BDD", hidden: true, imProject, imOverride });
      assertCurrent();
      if (!created?.taskId || created.hidden !== true || !Number.isInteger(created.revision)) throw fault2("TARGET_NOT_HIDDEN", "\u672A\u53D6\u5F97\u540E\u53F0\u4EFB\u52A1\uFF0C\u7FA4\u6D88\u606F\u5C1A\u672A\u6295\u9012\u3002");
      await recordSource(created.taskId);
      assertCurrent();
      if (params.chatType === "group") void usageLedger.bindSession(created.taskId, { botId: params.botId, groupId: params.groupId, senderId: params.senderId }, true);
      const current = await getHostTask(created.taskId);
      assertCurrent();
      if (current.hidden !== true || current.status !== "active" || current.revision !== created.revision) throw fault2("TARGET_NOT_HIDDEN", "\u540E\u53F0\u4EFB\u52A1\u5DF2\u6539\u53D8\uFF0C\u7FA4\u6D88\u606F\u5C1A\u672A\u6295\u9012\u3002");
      quietSubmittingTasks.add(created.taskId);
      let run;
      try {
        run = await submit(cindy.tasks, { taskId: created.taskId, expectedRevision: created.revision, requestKey: params.requestKey, text: params.text, ...params.attachments ? { attachments: params.attachments } : {} });
      } finally {
        quietSubmittingTasks.delete(created.taskId);
      }
      if (!run?.runId || run.taskId !== created.taskId) throw fault2("DELIVERY_UNCERTAIN", "\u540E\u53F0\u4EFB\u52A1\u53D7\u7406\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u672A\u91CD\u53D1\u3002");
      return { accepted: true, taskId: created.taskId, runId: run.runId };
    }
    const receipt = await submit(cindy.targets, { target: { kind: "project", id: params.projectId }, requestKey: params.requestKey, text: params.text, title: "QQ \u6210\u5458\u8FDE\u7EED\u4F1A\u8BDD", route: params.route, delivery: "queue", ...params.attachments ? { attachments: params.attachments } : {} });
    if (!receipt?.accepted || !receipt.taskId) throw fault2("DELIVERY_UNCERTAIN", "\u9879\u76EE\u6295\u9012\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u672A\u91CD\u53D1\u3002");
    await recordSource(receipt.taskId);
    assertCurrent();
    if (params.chatType === "group") void usageLedger.bindSession(receipt.taskId, { botId: params.botId, groupId: params.groupId, senderId: params.senderId }, true);
    return receipt;
  }
  var connectionScopes = /* @__PURE__ */ new Map();
  var migratedQQSessions = /* @__PURE__ */ new Set();
  var rawIO = {
    read: async (path) => {
      const value = await cindy.fs({ op: "read", root: "data", path });
      if (value.ok) return value.content;
      if (["NOT_FOUND", "FILE_NOT_FOUND", "ENOENT"].includes(value.errorCode) || /not found|不存在|ENOENT/i.test(value.message || "")) return null;
      throw fault2("STATE_READ_FAILED", "\u72B6\u6001\u8BFB\u53D6\u5931\u8D25\uFF0C\u672A\u91CD\u653E\u3002");
    },
    write: async (path, content) => {
      const value = await cindy.fs({ op: "write", root: "data", path, content });
      if (!value.ok) throw fault2("STATE_WRITE_FAILED", "\u72B6\u6001\u4FDD\u5B58\u5931\u8D25\uFF0C\u672A\u53D1\u9001\u3002");
    }
  };
  var stores = new Map(["bot1", "bot2", "bot3", "bot4"].map((id) => [id, new StateStore(rawIO, "member-state-" + id, () => readState(id === "bot1" ? "bridge-state.json" : "bridge-state-" + id + ".json"))]));
  var sourceStore = new StateStore(rawIO, "member-sources");
  var sourcesReady = false;
  var sourceWrite = Promise.resolve();
  var usageStore = new StateStore(rawIO, "usage-ledger");
  var usageLedger = new UsageLedger({ read: () => usageStore.read(), write: (data) => usageStore.write(data), now: () => Date.now() });
  var usageError = null;
  function knownGroupsForBot(botId) {
    const cfg = controller.config.bots.find((b) => b.id === botId), bridge = controller.controllers.get(botId);
    const byId = /* @__PURE__ */ new Map();
    for (const g of cfg?.groups || []) byId.set(g.groupOpenid, { groupOpenid: g.groupOpenid, label: g.label || "" });
    for (const g of bridge?.groups || []) if (!byId.has(g.id)) byId.set(g.id, { groupOpenid: g.id, label: "" });
    return [...byId.values()];
  }
  function groupLabelsForBot(botId) {
    return Object.fromEntries(knownGroupsForBot(botId).map((g) => [g.groupOpenid, g.label || ""]));
  }
  function botIdentityFor(botId) {
    const cfg = controller.config.bots.find((b) => b.id === botId);
    return cfg && /^\d{4,30}$/.test(cfg.appId || "") ? { appId: cfg.appId, sandbox: !!cfg.sandbox } : null;
  }
  function formatFileSize(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KB";
    return (n / (1024 * 1024)).toFixed(2) + " MB";
  }
  function formatRemainingDays(expiresAt, now = Date.now()) {
    if (expiresAt === null || expiresAt === void 0) return "\u6C38\u4E45\u6709\u6548";
    const left = expiresAt - now;
    if (left <= 0) return "\u5373\u5C06\u8FC7\u671F";
    const hours = Math.ceil(left / (60 * 60 * 1e3));
    if (hours < 24) return "\u5269\u4F59 " + hours + " \u5C0F\u65F6";
    return "\u5269\u4F59 " + Math.ceil(left / (24 * 60 * 60 * 1e3)) + " \u5929";
  }
  function isGroupLanEnabled(botId, groupId) {
    if (controller.config.lanDownload?.enabled === false) return false;
    const bot = controller.config.bots.find((b) => b.id === botId);
    if (!bot) return false;
    const group = bot.groups?.find((g) => g.groupOpenid === groupId);
    return group ? lanDownloadAllowed(group) : true;
  }
  function lanConfigPayload() {
    const lan = lanDownloadFrom(controller.config.lanDownload);
    const groups = [];
    for (const bot of controller.config.bots) {
      const seen = /* @__PURE__ */ new Set();
      for (const g of bot.groups || []) {
        seen.add(g.groupOpenid);
        groups.push({ botId: bot.id, groupOpenid: g.groupOpenid, label: g.label || "", allowed: g.allowLanDownload !== false });
      }
      for (const g of controller.controllers.get(bot.id)?.groups || []) {
        if (seen.has(g.id)) continue;
        groups.push({ botId: bot.id, groupOpenid: g.id, label: "", allowed: true });
      }
    }
    return { ...lan, groups };
  }
  var lanStatus = null;
  var lanNeedsSync = true;
  var lanSyncChain = Promise.resolve();
  function syncLanConfig() {
    const run = lanSyncChain.then(async () => {
      try {
        const res = await cindy.node.request({ method: "lan/configure", params: lanConfigPayload(), timeoutMs: 3e4 });
        if (res?.ok && res.result && typeof res.result.state === "string") {
          lanStatus = res.result;
          lanNeedsSync = controller.config.lanDownload?.enabled !== false && res.result.state === "error" && res.result.code === "LAN_STORAGE_ERROR";
          channel.postMessage({ type: "snapshot", snapshot: snapshot() });
        } else {
          lanNeedsSync = true;
          if (controller.config.lanDownload?.enabled !== false) {
            lanStatus = null;
            channel.postMessage({ type: "snapshot", snapshot: snapshot() });
          }
        }
        return lanStatus;
      } catch {
        lanNeedsSync = true;
        if (controller.config.lanDownload?.enabled !== false) {
          lanStatus = null;
          channel.postMessage({ type: "snapshot", snapshot: snapshot() });
        }
        return lanStatus;
      }
    });
    lanSyncChain = run.catch(() => {
    });
    return run;
  }
  async function refreshLanStatus() {
    try {
      const res = await cindy.node.request({ method: "lan/status", params: {}, timeoutMs: 15e3 });
      if (res?.ok && res.result && typeof res.result.state === "string") {
        lanStatus = res.result;
        channel.postMessage({ type: "snapshot", snapshot: snapshot() });
      }
    } catch {
    }
    return lanStatus;
  }
  function scopedLanStatus(scope) {
    if (!lanStatus) return null;
    if (scope.kind === "owner") return lanStatus;
    if (scope.kind === "private-admin") {
      const groups = {};
      let totalFiles = 0, totalBytes = 0;
      for (const [k, g] of Object.entries(lanStatus.groups || {})) {
        if (g.botId === scope.botId && controller.configuredGroup(scope.botId, g.groupOpenid)) {
          groups[k] = g;
          totalFiles += g.fileCount || 0;
          totalBytes += g.totalBytes || 0;
        }
      }
      return { ...lanStatus, totalFiles, totalBytes, groups };
    }
    return null;
  }
  async function handleGroupCommand(botId, cmd, ctx) {
    if (cmd.kind === "usage-self") return usageLedger.formatMemberUsageReply(botId, ctx.groupId, ctx.senderId, ctx.groupLabel);
    if (cmd.kind === "usage-forbidden") return "\u7FA4\u5185\u4EC5\u652F\u6301\u67E5\u8BE2\u4E2A\u4EBA Token \u7528\u91CF\uFF08\u53D1\u9001 /usage\uFF09\uFF1B\u6392\u884C\u4E0E\u5168\u7FA4\u7EDF\u8BA1\u4EC5\u9650\u7BA1\u7406\u5458\u5728\u79C1\u804A\u6216\u63D2\u4EF6\u9762\u677F\u67E5\u770B\u3002";
    if (cmd.kind === "lan-files") {
      if (!isGroupLanEnabled(botId, ctx.groupId)) return "\u672C\u7FA4\u6682\u672A\u5F00\u542F\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u3002";
      if (lanNeedsSync || !lanStatus?.running) await syncLanConfig();
      let res;
      try {
        res = await cindy.node.request({ method: "lan/list", params: { botId, groupOpenid: ctx.groupId, limit: 10 }, timeoutMs: 15e3 });
      } catch {
        lanNeedsSync = true;
        lanStatus = null;
        return "\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u670D\u52A1\u6682\u4E0D\u53EF\u7528\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458\u68C0\u67E5\u63D2\u4EF6\u8BBE\u7F6E\u3002";
      }
      if (!res?.ok || !res.result) {
        lanNeedsSync = true;
        return "\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u670D\u52A1\u6682\u4E0D\u53EF\u7528\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458\u68C0\u67E5\u63D2\u4EF6\u8BBE\u7F6E\u3002";
      }
      const data = res.result;
      if (!data.lan_enabled || !data.allow_lan_download) return "\u672C\u7FA4\u6682\u672A\u5F00\u542F\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u3002";
      if (!data.server_running) return "\u5185\u7F51\u6587\u4EF6\u4E0B\u8F7D\u670D\u52A1\u6682\u672A\u5C31\u7EEA\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458\u68C0\u67E5\u63D2\u4EF6\u8BBE\u7F6E\u3002";
      const files = Array.isArray(data.files) ? data.files : [];
      if (!files.length) return "\u672C\u7FA4\u6682\u65E0\u53EF\u4E0B\u8F7D\u7684\u5185\u7F51\u6587\u4EF6\u3002";
      const items = [], fallbackItems = [];
      let used = 64, fbUsed = 64, itemsFull = false, fbFull = false;
      for (const [idx, f] of files.entries()) {
        if (!itemsFull) {
          const header = idx + 1 + "\u3001" + f.file_name + "\uFF08" + formatFileSize(f.bytes) + " | " + formatRemainingDays(f.expires_at) + "\uFF09";
          const item = f.download_url ? header + "\n" + f.download_url : header + " | \u63D0\u53D6\u7801\uFF1A" + f.pickup_code;
          if (items.length > 0 && used + item.length + 1 > 1680) itemsFull = true;
          else {
            items.push(item);
            used += item.length + 1;
          }
        }
        if (!fbFull) {
          const fbItem = idx + 1 + "\u3001" + f.file_name + "\uFF08" + formatFileSize(f.bytes) + "\uFF09| \u63D0\u53D6\u7801\uFF1A" + f.pickup_code + " | " + formatRemainingDays(f.expires_at);
          if (fallbackItems.length > 0 && fbUsed + fbItem.length + 1 > 1680) fbFull = true;
          else {
            fallbackItems.push(fbItem);
            fbUsed += fbItem.length + 1;
          }
        }
      }
      const text = ["\u672C\u7FA4\u5185\u7F51\u6587\u4EF6\u5217\u8868\uFF08\u5171 " + data.total_count + " \u4E2A\uFF0C\u5C55\u793A\u6700\u65B0 " + items.length + " \u4E2A\uFF09\uFF1A", ...items, "\u70B9\u51FB\u6216\u590D\u5236\u4E0A\u65B9\u5B8C\u6574\u94FE\u63A5\u5230\u6D4F\u89C8\u5668\u5373\u53EF\u76F4\u63A5\u5728\u7EBF\u9884\u89C8\uFF08HTML/Excel/Markdown/PDF/\u56FE\u7247\u7B49\u652F\u6301\u76F4\u63A5\u6253\u5F00\uFF1BExcel/Markdown \u9884\u89C8\u9875\u81EA\u5E26\u4E0B\u8F7D\u6309\u94AE\uFF0C\u4EFB\u610F\u76F4\u94FE\u9644 ?download=1 \u4E5F\u53EF\u5F3A\u5236\u4E0B\u8F7D\u539F\u6587\u4EF6\uFF0C\u4EC5\u9650\u516C\u53F8\u5185\u7F51\uFF0C\u6309\u7FA4\u9694\u79BB\uFF0C\u8BF7\u52FF\u8F6C\u53D1\u7ED9\u5176\u4ED6\u7FA4\uFF09\u3002"].join("\n").slice(0, 1800);
      const fallbackText = ["\u672C\u7FA4\u5185\u7F51\u6587\u4EF6\u5217\u8868\uFF08\u5171 " + data.total_count + " \u4E2A\uFF0C\u5C55\u793A\u6700\u65B0 " + fallbackItems.length + " \u4E2A\uFF09\uFF1A", ...fallbackItems, "\u5F53\u524D\u901A\u9053\u53D7\u94FE\u63A5\u7B56\u7565\u9650\u5236\uFF0C\u5DF2\u81EA\u52A8\u8F6C\u4E3A\u63D0\u53D6\u7801\u6E05\u5355\uFF1B\u8BF7\u5728\u516C\u53F8\u5185\u7F51\u6253\u5F00\u672C\u7FA4\u9875\u9762\u6216\u63D0\u53D6\u7801\u9875\u9762\u5728\u7EBF\u67E5\u770B/\u4E0B\u8F7D\u3002"].join("\n").slice(0, 1800);
      return { text, fallbackText };
    }
    if (cmd.kind === "doc-invalid-media") return "\u53D1\u9001 /doc \u67E5\u8BE2\u9700\u6C42\u72B6\u6001\u65F6\u65E0\u9700\u9644\u5E26\u56FE\u7247\u3002";
    if (cmd.kind === "doc-list") {
      const botCfg = controller.config.bots.find((b) => b.id === botId);
      const groupCfg = botCfg?.groups?.find((g) => g.groupOpenid === ctx.groupId);
      const projectId = groupCfg?.projectId || "";
      if (!projectId) return "\u5F53\u524D\u7FA4\u5C1A\u672A\u7ED1\u5B9A\u9879\u76EE\uFF0C\u65E0\u6CD5\u67E5\u8BE2\u9700\u6C42\u6E05\u5355\u3002";
      let res;
      try {
        res = await cindy.node.request({ method: "doc/list", params: { projects: [{ projectId, groupLabel: groupCfg.label || ctx.groupLabel || "" }], query: cmd.query || "" }, timeoutMs: 1e4 });
      } catch {
        return "\u9700\u6C42\u6E05\u5355\u6682\u65F6\u65E0\u6CD5\u8BFB\u53D6\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u6216\u8054\u7CFB\u7BA1\u7406\u5458\u3002";
      }
      if (!res?.ok || !res.result) return "\u9700\u6C42\u6E05\u5355\u6682\u65F6\u65E0\u6CD5\u8BFB\u53D6\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u6216\u8054\u7CFB\u7BA1\u7406\u5458\u3002";
      return formatDocListReply(res.result, cmd.query || "");
    }
    if (cmd.kind === "set-self-name-invalid-media") return "\u53D1\u9001 /name \u767B\u8BB0\u59D3\u540D\u65F6\u65E0\u9700\u9644\u5E26\u56FE\u7247\uFF0C\u8BF7\u53D1\u9001\u7EAF\u6587\u5B57\uFF0C\u4F8B\u5982\uFF1A/name \u5F20\u4E09\u3002";
    if (cmd.kind === "set-self-name") {
      const requireRealName = ctx.requireRealName !== false;
      if (!cmd.rawName) {
        return requireRealName ? "\u7528\u6CD5\uFF1A/name \u4F60\u7684\u771F\u5B9E\u59D3\u540D\uFF082\uFF5E4 \u4F4D\u7EAF\u4E2D\u6587\uFF0C\u4F8B\u5982\uFF1A/name \u5F20\u4E09\uFF09\uFF0C\u767B\u8BB0\u5B8C\u6210\u540E\u5373\u53EF\u6B63\u5E38\u4F7F\u7528\u673A\u5668\u4EBA\uFF1B\u53D1\u9001 /name - \u53EF\u6E05\u9664\u3002" : "\u7528\u6CD5\uFF1A/name \u4F60\u7684\u6635\u79F0\uFF08\u6700\u591A 30 \u5B57\uFF09\uFF0C\u7528\u4E8E\u5728\u7EDF\u8BA1\u4E2D\u5C55\u793A\u540D\u79F0\uFF1B\u53D1\u9001 /name - \u53EF\u6E05\u9664\u3002";
      }
      const identity = ctx.identity || botIdentityFor(botId);
      const opts = ctx.commandId ? { commandId: ctx.commandId } : null;
      if (cmd.rawName === "-") {
        const clearText = requireRealName ? "\u5DF2\u6E05\u9664\u4F60\u5728\u672C\u7FA4\u7684\u5B9E\u540D\u767B\u8BB0\u3002\u6E05\u9664\u540E\u9700\u91CD\u65B0\u53D1\u9001 /name \u771F\u5B9E\u59D3\u540D \u624D\u80FD\u7EE7\u7EED\u4F7F\u7528\u673A\u5668\u4EBA\u3002" : "\u5DF2\u6E05\u9664\u4F60\u5728\u672C\u7FA4\u7684\u81EA\u5B9A\u4E49\u7EDF\u8BA1\u540D\u79F0\u3002";
        return { text: clearText, commit: async () => {
          await usageLedger.setAlias(botId, ctx.groupId, ctx.senderId, "", identity, opts);
          channel.postMessage({ type: "usage-updated" });
        } };
      }
      const clean2 = sanitizeDisplayName(cmd.rawName);
      if (requireRealName) {
        if (!isValidRealName(clean2)) return "\u672C\u7FA4\u5DF2\u5F00\u542F\u5B9E\u540D\u767B\u8BB0\uFF0C\u540D\u79F0\u987B\u4E3A 2\uFF5E4 \u4F4D\u7EAF\u4E2D\u6587\u771F\u5B9E\u59D3\u540D\uFF08\u4E0D\u542B\u7A7A\u683C\u3001\u6570\u5B57\u6216\u7B26\u53F7\uFF09\uFF0C\u4F8B\u5982\uFF1A/name \u5F20\u4E09\u3002";
        return { text: "\u5DF2\u5B8C\u6210\u5B9E\u540D\u767B\u8BB0\uFF1A" + clean2 + "\u3002\u73B0\u5728\u53EF\u4EE5\u6B63\u5E38 @ \u673A\u5668\u4EBA\u63D0\u95EE\u5566\uFF01", commit: async () => {
          await usageLedger.setAlias(botId, ctx.groupId, ctx.senderId, clean2, identity, opts);
          channel.postMessage({ type: "usage-updated" });
        } };
      }
      if (!clean2) return "\u540D\u79F0\u65E0\u6548\uFF0C\u8BF7\u4F7F\u7528\u666E\u901A\u6587\u5B57\uFF08\u6700\u591A 30 \u5B57\uFF0C\u4E0D\u80FD\u5305\u542B\u5C16\u62EC\u53F7\u6216\u63A7\u5236\u5B57\u7B26\uFF09\u3002";
      return { text: "\u5DF2\u5C06\u4F60\u5728\u672C\u7FA4\u7684\u7EDF\u8BA1\u540D\u79F0\u8BBE\u4E3A\uFF1A" + clean2, commit: async () => {
        await usageLedger.setAlias(botId, ctx.groupId, ctx.senderId, clean2, identity, opts);
        channel.postMessage({ type: "usage-updated" });
      } };
    }
    return "";
  }
  async function handleAdminCommand(botId, cmd, ctx = {}) {
    if (cmd.kind === "rank") return usageLedger.formatAdminRankingReply(botId, { period: cmd.period, groupQuery: cmd.groupQuery, knownGroups: knownGroupsForBot(botId) });
    if (cmd.kind === "doc-invalid-media") return "\u53D1\u9001 /doc \u67E5\u8BE2\u9700\u6C42\u72B6\u6001\u65F6\u65E0\u9700\u9644\u5E26\u56FE\u7247\u3002";
    if (cmd.kind === "doc-list") {
      const botCfg = controller.config.bots.find((b) => b.id === botId);
      const projects = [];
      for (const g of botCfg?.groups || []) if (g.projectId) projects.push({ projectId: g.projectId, groupLabel: g.label || "" });
      if (!projects.length) return "\u5F53\u524D\u673A\u5668\u4EBA\u6682\u65E0\u5DF2\u7ED1\u5B9A\u9879\u76EE\u7684\u914D\u7F6E\u7FA4\u3002";
      let res;
      try {
        res = await cindy.node.request({ method: "doc/list", params: { projects, query: cmd.query || "" }, timeoutMs: 1e4 });
      } catch {
        return "\u9700\u6C42\u6E05\u5355\u6682\u65F6\u65E0\u6CD5\u8BFB\u53D6\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002";
      }
      if (!res?.ok || !res.result) return "\u9700\u6C42\u6E05\u5355\u6682\u65F6\u65E0\u6CD5\u8BFB\u53D6\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002";
      return formatDocListReply(res.result, cmd.query || "");
    }
    if (cmd.kind === "set-member-name") {
      const parts = cmd.rawArgs ? cmd.rawArgs.split(/\s+/) : [];
      if (parts.length < 3) return "\u7528\u6CD5\uFF1A/name <group_openid> <member_openid> <\u5907\u6CE8\u540D>\uFF08\u4F20 - \u53EF\u6E05\u9664\uFF09\u3002";
      const [groupId, memberId, ...rest] = parts;
      if (!controller.knowsGroup(botId, groupId)) return "\u8BE5\u7FA4\u4E0D\u5C5E\u4E8E\u5F53\u524D\u673A\u5668\u4EBA\uFF0C\u672A\u4FEE\u6539\u5907\u6CE8\u3002";
      if (!CHAT_ID_RE2.test(memberId)) return "member_openid \u683C\u5F0F\u65E0\u6548\uFF0C\u672A\u4FEE\u6539\u5907\u6CE8\u3002";
      const identity = ctx.identity || botIdentityFor(botId);
      const opts = ctx.commandId ? { commandId: ctx.commandId } : null;
      const rawAlias = rest.join(" ").trim();
      if (rawAlias === "-") return { text: "\u5DF2\u6E05\u9664\u8BE5\u6210\u5458\u7684\u7EDF\u8BA1\u540D\u79F0\u3002", commit: async () => {
        await usageLedger.setAlias(botId, groupId, memberId, "", identity, opts);
        channel.postMessage({ type: "usage-updated" });
      } };
      const clean2 = sanitizeDisplayName(rawAlias);
      if (!clean2) return "\u540D\u79F0\u65E0\u6548\uFF0C\u8BF7\u4F7F\u7528\u666E\u901A\u6587\u5B57\uFF08\u6700\u591A 30 \u5B57\uFF0C\u4E0D\u80FD\u5305\u542B\u5C16\u62EC\u53F7\u6216\u63A7\u5236\u5B57\u7B26\uFF09\u3002";
      return { text: "\u5DF2\u8BBE\u7F6E\u6210\u5458\u7EDF\u8BA1\u540D\u79F0\uFF1A" + clean2, commit: async () => {
        await usageLedger.setAlias(botId, groupId, memberId, clean2, identity, opts);
        channel.postMessage({ type: "usage-updated" });
      } };
    }
    return "";
  }
  async function recordSource(id) {
    if (typeof id !== "string" || !id || id.length > 160) throw fault2("TASK_SOURCE_CONFLICT", "\u4EFB\u52A1\u8EAB\u4EFD\u65E0\u6548\u3002");
    migratedQQSessions.add(id);
    const run = sourceWrite.then(() => {
      if (migratedQQSessions.size > 1e4) throw fault2("SOURCE_CAPACITY_FULL", "\u6765\u6E90\u8BB0\u5F55\u5DF2\u6EE1\uFF0C\u672A\u53D1\u9001\u3002");
      return sourceStore.write({ schema: 1, sessionIds: [...migratedQQSessions] });
    });
    sourceWrite = run.catch(() => {
    });
    await run;
  }
  var controller = new BridgeFleet({ forBot: (id) => ({
    botId: id,
    read: () => stores.get(id).read(),
    write: (state) => stores.get(id).write(state),
    resolve: (projectId) => cindy.targets.resolve({ target: { kind: "project", id: projectId } }),
    send: sendQuestion,
    defaultSupport,
    imageSupport,
    warnQuiet,
    notifyBeforeSendFailure,
    logError: logDeliveryError,
    observeMember: (groupId, senderId, name, seenAt, identity) => usageLedger.observeMember(id, groupId, senderId, name, seenAt, true, identity),
    observeName: (groupId, senderId, name) => usageLedger.observeName(id, groupId, senderId, name, botIdentityFor(id)),
    btwMembers: async ({ groupId, appId, sandbox }) => {
      const bridge = controller.controllers.get(id);
      const identity = typeof appId === "string" && /^\d{4,30}$/.test(appId) ? { appId, sandbox: sandbox === true } : null;
      const extraMembers = collectExtraGroupMembers(bridge, identity, groupId);
      return usageLedger.listKnownGroupMembers(id, groupId, { ...identity ? { appId: identity.appId, sandbox: identity.sandbox } : {}, extraMembers });
    },
    onGroupObserved: () => {
      void syncLanConfig();
    },
    lanEnabled: () => controller.config.lanDownload?.enabled !== false && (lanStatus ? lanStatus.running === true : true),
    bindUsageSession: (taskId, info) => usageLedger.bindSession(taskId, { botId: id, groupId: info.groupId, senderId: info.senderId }, true),
    checkRealName: ({ groupId, senderId, identity }) => {
      if (senderId === OWNER_PRIVATE_OPENID) return { allowed: true, exempt: true };
      if (usageError) return { allowed: false, code: "USAGE_STATE_INVALID", message: "\u5B9E\u540D\u767B\u8BB0\u72B6\u6001\u6682\u65F6\u4E0D\u53EF\u7528\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u6216\u8054\u7CFB\u7BA1\u7406\u5458\u3002" };
      const alias = usageLedger.getMemberAlias(id, groupId, senderId, identity || botIdentityFor(id));
      if (alias) return { allowed: true, alias };
      return {
        allowed: false,
        code: "REAL_NAME_REQUIRED",
        message: "\u8BF7\u5148\u5B8C\u6210\u5B9E\u540D\u767B\u8BB0\u540E\u518D\u4F7F\u7528\u673A\u5668\u4EBA\u3002\n\u8BF7\u53D1\u9001\uFF1A@\u673A\u5668\u4EBA /name \u4F60\u7684\u771F\u5B9E\u59D3\u540D\uFF082\uFF5E4 \u4F4D\u7EAF\u4E2D\u6587\uFF0C\u4F8B\u5982\uFF1A/name \u5F20\u4E09\uFF09\n\u767B\u8BB0\u5B8C\u6210\u540E\u5373\u53EF\u6B63\u5E38\u63D0\u95EE\u3002"
      };
    },
    handleGroupCommand: (cmd, ctx) => handleGroupCommand(id, cmd, ctx),
    handleAdminCommand: (cmd, ctx) => handleAdminCommand(id, cmd, ctx),
    confirmCommittedCommand: (cmdId) => usageLedger.confirmCommittedCommand(cmdId, true),
    serializeWithConfig: (fn) => controller.serializeWithConfig(fn),
    getRun: async (runId) => {
      const caps = await cindy.tasks.capabilities();
      if (!caps.operations?.includes("getRun") || typeof cindy.tasks.getRun !== "function") throw fault2("HOST_UNSUPPORTED", "\u7F3A\u5C11\u539F\u751F\u8FD0\u884C\u72B6\u6001\u8BFB\u53D6\u80FD\u529B\u3002");
      return cindy.tasks.getRun({ runId });
    },
    images: (job, epoch) => collectImages(controller.controllers.get(id).host.node, job, epoch),
    prepareMedia: async (params) => {
      const result = await cindy.node.request({ method: "qq/prepare-media", params: { ...params, botId: id }, timeoutMs: 12e4, maxTotalMs: 3e5 });
      if (!result.ok) {
        const code = mediaErrorCode(result.errorCode === "PERMISSION_DENIED" ? "PERMISSION_DENIED" : result.message);
        throw fault2(code, mediaErrorMessage(code));
      }
      return result.result;
    },
    cleanupHandoff: async (refs) => {
      if (!Array.isArray(refs) || !refs.length) return;
      try {
        await cindy.node.request({ method: "qq/cleanup-handoff", params: { refs }, timeoutMs: 3e4 });
      } catch {
      }
    },
    node: async (method, params) => {
      if (method.startsWith("qq/connect")) {
        const secrets = await (await fetch("/secrets")).json();
        if (!secrets.some((s) => s.key === secretKey(id) && s.saved)) throw fault2("QQ_SECRET_REQUIRED", "\u8BF7\u4FDD\u5B58\u6B64\u673A\u5668\u4EBA\u7684AppSecret\u3002");
      }
      const result = await cindy.node.request({ method, params, timeoutMs: method === "qq/reply" || method === "qq/final-active" ? 4e4 : 3e4 });
      if (!result.ok) {
        const code = result.errorCode === "PERMISSION_DENIED" ? "PERMISSION_DENIED" : /^(QQ_[A-Z_]+|IMAGE_[A-Z_]+|(?:MEDIA|HANDOFF|STORAGE)_[A-Z_]+|GROUP_(?:IMAGE|FILE)_SEND_DISABLED|INVALID_MEDIA|INVALID_REPLY|REPLY_CONFLICT|FINAL_CONFLICT|FINAL_STATE_REQUIRED|FINAL_INBOX_FULL)$/.test(result.message || "") ? result.message : "QQ_SEND_UNCERTAIN";
        throw fault2(code, "QQ\u64CD\u4F5C\u672A\u786E\u8BA4\uFF0C\u672A\u91CD\u53D1\u3002");
      }
      if (method.startsWith("qq/connect")) connectionScopes.set(id, { appId: params.appId, sandbox: params.sandbox === true, epoch: params.epoch });
      else if (method === "qq/disconnect") connectionScopes.delete(id);
      return result.result;
    }
  }), changed: () => channel.postMessage({ type: "snapshot", snapshot: snapshot() }) });
  var proactive = new ProactiveSender({
    read: () => readState("proactive-state.json"),
    write: async (state) => {
      const result = await cindy.fs({ op: "write", root: "data", path: "proactive-state.json", content: JSON.stringify(state) });
      if (!result.ok) throw fault2("PROACTIVE_STATE_WRITE_FAILED", "\u65E0\u6CD5\u4FDD\u5B58\u4E3B\u52A8\u6D88\u606F\u72B6\u6001\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u6570\u636E\u3002");
    },
    authorize: async (args, sessionId) => {
      const scope = await callerScope(sessionId);
      if (scope.kind !== "owner" && scope.kind !== "private-admin") {
        throw fault2("PROACTIVE_FORBIDDEN", "\u7FA4\u95EE\u7B54\u53EA\u80FD\u56DE\u590D\u539F\u8BF7\u6C42\uFF0C\u4E0D\u80FD\u4E3B\u52A8\u9009\u62E9\u7FA4\u53D1\u9001\u3002");
      }
      if (scope.kind === "private-admin") {
        await assertPrivateAdminActive(scope);
        if (args.bot_id !== scope.botId || !controller.configuredGroup(scope.botId, args.group_openid)) {
          throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u53EA\u80FD\u5411\u672C\u673A\u5668\u4EBA\u5DF2\u5728\u8BBE\u7F6E\u4E2D\u914D\u7F6E\u7684\u7FA4\u53D1\u9001\u3002");
        }
      }
    },
    isQQSession: (sessionId) => !sourcesReady || !controller.taskScope(sessionId) && (migratedQQSessions.has(sessionId) || [...controller.controllers.values()].some((b) => b.jobs.some((j) => j.taskId === sessionId) || b.histories.some((h) => h.taskId === sessionId))),
    context: (id) => {
      const cfg = controller.config.bots.find((b2) => b2.id === id), b = controller.controllers.get(id);
      return cfg && b ? { botId: id, appId: cfg.appId, sandbox: cfg.sandbox, enabled: cfg.enabled, connection: b.connection, generation: b.runtimeGeneration, epoch: b.connectionEpoch } : null;
    },
    current: (context) => {
      const b = controller.controllers.get(context.botId), cfg = controller.desired.bots.find((b2) => b2.id === context.botId), connected = connectionScopes.get(context.botId);
      return !!b && !!cfg?.enabled && cfg.appId === context.appId && cfg.sandbox === context.sandbox && b.cfg.enabled && b.connection === "connected" && b.runtimeGeneration === context.generation && b.connectionEpoch === context.epoch && connected?.appId === context.appId && connected.sandbox === context.sandbox && connected.epoch === context.epoch;
    },
    // Missing or legacy group rows keep both outbound switches closed.
    groupPolicy: (botId, groupId) => {
      const bot = controller.config.bots.find((b) => b.id === botId);
      const group = bot?.groups?.find((g) => g.groupOpenid === groupId);
      return { allowImages: group?.allowSendImages === true, allowFiles: group?.allowSendFiles === true };
    },
    prepare: async (params, callId) => {
      const result = await cindy.node.request({ method: "qq/prepare-media", params, callId, timeoutMs: 12e4, maxTotalMs: 3e5 });
      if (!result.ok) {
        const code = mediaErrorCode(result.errorCode === "PERMISSION_DENIED" ? "PERMISSION_DENIED" : result.message);
        throw fault2(code, mediaErrorMessage(code));
      }
      return result.result;
    },
    cleanupHandoff: async (refs) => {
      if (!Array.isArray(refs) || !refs.length) return;
      try {
        await cindy.node.request({ method: "qq/cleanup-handoff", params: { refs }, timeoutMs: 3e4 });
      } catch {
      }
    },
    send: async (params, callId) => {
      const result = await cindy.node.request({ method: "qq/send-group", params, callId, timeoutMs: 3e4 });
      if (!result.ok) {
        const code = result.errorCode === "PERMISSION_DENIED" ? "PERMISSION_DENIED" : /^(QQ_API_\d{3,10}|QQ_HTTP_4\d\d|QQ_UPLOAD_[A-Z_]+|QQ_NOT_CONNECTED|QQ_SEND_UNCERTAIN|BOT_CONFIG_INVALID|INVALID_GROUP_MESSAGE|INVALID_MEDIA|GROUP_(?:IMAGE|FILE)_SEND_DISABLED|GROUP_MESSAGE_CONFLICT)$/.test(result.message || "") ? result.message : "QQ_SEND_UNCERTAIN";
        throw fault2(code, sendErrorMessage(code));
      }
      return result.result;
    }
  });
  var wakeupNotice = new WakeupNoticeManager({
    read: () => readState("wakeup-notice-state.json"),
    write: async (state) => {
      const result = await cindy.fs({ op: "write", root: "data", path: "wakeup-notice-state.json", content: JSON.stringify(state) });
      if (!result.ok) throw fault2("WAKEUP_STATE_WRITE_FAILED", "\u65E0\u6CD5\u4FDD\u5B58\u505C\u673A\u5524\u9192\u72B6\u6001\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u6570\u636E\u3002");
    },
    config: () => controller.config,
    configuredGroup: (botId, groupId) => controller.configuredGroup(botId, groupId),
    context: (id) => {
      const cfg = controller.config.bots.find((b2) => b2.id === id), b = controller.controllers.get(id);
      return cfg && b ? { botId: id, appId: cfg.appId, sandbox: cfg.sandbox, enabled: cfg.enabled, connection: b.connection, generation: b.runtimeGeneration, epoch: b.connectionEpoch } : null;
    },
    current: (context) => {
      const b = controller.controllers.get(context.botId), cfg = controller.desired.bots.find((b2) => b2.id === context.botId), connected = connectionScopes.get(context.botId);
      return !!b && !!cfg?.enabled && cfg.appId === context.appId && cfg.sandbox === context.sandbox && b.cfg.enabled && b.connection === "connected" && b.runtimeGeneration === context.generation && b.connectionEpoch === context.epoch && connected?.appId === context.appId && connected.sandbox === context.sandbox && connected.epoch === context.epoch;
    },
    send: async (params) => {
      const result = await cindy.node.request({ method: "qq/send-group", params, timeoutMs: 3e4 });
      if (!result.ok) {
        const code = result.errorCode === "PERMISSION_DENIED" ? "PERMISSION_DENIED" : /^(QQ_API_\d{3,10}|QQ_HTTP_4\d\d|QQ_NOT_CONNECTED|QQ_SEND_UNCERTAIN|BOT_CONFIG_INVALID|INVALID_GROUP_MESSAGE|GROUP_MESSAGE_CONFLICT)$/.test(result.message || "") ? result.message : "QQ_SEND_UNCERTAIN";
        throw fault2(code, sendErrorMessage(code));
      }
      return result.result;
    },
    changed: () => channel.postMessage({ type: "snapshot", snapshot: snapshot() })
  });
  var CHAT_ID_RE2 = /^[A-Za-z0-9_-]{1,160}$/;
  var anyQQTask = (id) => [...controller.controllers.values()].some((b) => b.jobs.some((j) => j.taskId === id) || b.histories.some((h) => h.taskId === id));
  async function callerScope(id) {
    if (!sourcesReady || typeof id !== "string" || !id) throw fault2("PROACTIVE_FORBIDDEN", "\u6765\u6E90\u672A\u6838\u5B9E\uFF0C\u4E3B\u52A8\u53D1\u9001\u4E0D\u53EF\u7528\u3002");
    const admin = controller.taskScope(id);
    if (admin) return admin;
    if (migratedQQSessions.has(id) || anyQQTask(id)) return { kind: "qq-request" };
    try {
      const task = await getHostTask(id);
      if (task?.taskId === id) return { kind: "qq-request" };
      throw fault2("SOURCE_UNCERTAIN", "\u4EFB\u52A1\u6765\u6E90\u4E0D\u660E\u786E\u3002");
    } catch (error2) {
      if (error2.code === "TASK_NOT_FOUND") return { kind: "owner" };
      throw error2;
    }
  }
  var configWrite = Promise.resolve();
  function normalizeBtwAdminOpenidsInput(value) {
    if (!Array.isArray(value) || value.length > 40) throw fault2("INVALID_GROUP_SETTINGS", "btw_admin_openids \u987B\u4E3A\u6700\u591A 40 \u4E2A\u7FA4\u6210\u5458 member_openid \u7684\u6570\u7EC4\u3002");
    const seen = /* @__PURE__ */ new Set(), out = [];
    for (const item of value) {
      if (typeof item !== "string") throw fault2("INVALID_GROUP_SETTINGS", "btw_admin_openids \u5305\u542B\u65E0\u6548\u7684 member_openid\u3002");
      const id = item.trim();
      if (!/^[A-Za-z0-9_-]{1,160}$/.test(id)) throw fault2("INVALID_GROUP_SETTINGS", "btw_admin_openids \u5305\u542B\u65E0\u6548\u7684 member_openid\u3002");
      if (!seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }
  async function updateGroupSettings(args, sessionId) {
    const scope = await callerScope(sessionId);
    if (!["owner", "private-admin"].includes(scope.kind)) throw fault2("PROACTIVE_FORBIDDEN", "\u7FA4\u95EE\u7B54\u4EFB\u52A1\u4E0D\u80FD\u4FEE\u6539\u673A\u5668\u4EBA\u914D\u7F6E\u3002");
    const botId = args.bot_id, groupId = args.group_openid;
    if (!BOT_IDS.includes(botId) || typeof groupId !== "string" || !CHAT_ID_RE2.test(groupId)) throw fault2("INVALID_GROUP_SETTINGS", "\u8BF7\u6307\u5B9A\u6709\u6548\u7684\u673A\u5668\u4EBA\u548C\u7FA4\u6807\u8BC6\u3002");
    const hasLabel = args.label !== void 0, hasImages = args.allow_send_images !== void 0, hasFiles = args.allow_send_files !== void 0, hasLan = args.allow_lan_download !== void 0, hasWakeup = args.allow_wakeup_notice !== void 0, hasRealName = args.require_real_name !== void 0, hasProdStats = args.allow_prod_aggregate_stats !== void 0, hasBtw = args.btw_admin_openids !== void 0;
    if (!hasLabel && !hasImages && !hasFiles && !hasLan && !hasWakeup && !hasRealName && !hasProdStats && !hasBtw) throw fault2("INVALID_GROUP_SETTINGS", "\u8BF7\u81F3\u5C11\u63D0\u4F9B\u5907\u6CE8\u3001\u56FE\u7247\u5F00\u5173\u3001\u6587\u4EF6\u5F00\u5173\u3001\u5185\u7F51\u4E0B\u8F7D\u5F00\u5173\u3001\u505C\u673A\u5524\u9192\u5F00\u5173\u3001\u5B9E\u540D\u51C6\u5165\u5F00\u5173\u3001\u6B63\u5F0F\u670D\u805A\u5408\u7EDF\u8BA1\u5F00\u5173\u6216 /btw \u7BA1\u7406\u5458\u5217\u8868\u4E4B\u4E00\u3002");
    if (hasLabel && (typeof args.label !== "string" || args.label.length > 60)) throw fault2("INVALID_GROUP_SETTINGS", "\u7FA4\u5907\u6CE8\u6700\u591A 60 \u5B57\u3002");
    if (hasImages && typeof args.allow_send_images !== "boolean" || hasFiles && typeof args.allow_send_files !== "boolean" || hasLan && typeof args.allow_lan_download !== "boolean" || hasWakeup && typeof args.allow_wakeup_notice !== "boolean" || hasRealName && typeof args.require_real_name !== "boolean" || hasProdStats && typeof args.allow_prod_aggregate_stats !== "boolean") throw fault2("INVALID_GROUP_SETTINGS", "\u7FA4\u5F00\u5173\u5FC5\u987B\u662F\u5E03\u5C14\u503C\u3002");
    const btwAdminOpenids = hasBtw ? normalizeBtwAdminOpenidsInput(args.btw_admin_openids) : void 0;
    if (scope.kind === "private-admin" && botId !== scope.botId) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u53EA\u80FD\u7BA1\u7406\u672C\u673A\u5668\u4EBA\u5DF2\u5728\u8BBE\u7F6E\u4E2D\u914D\u7F6E\u7684\u7FA4\u3002");
    if (scope.kind !== "private-admin" && !controller.knowsGroup(botId, groupId)) throw fault2("GROUP_NOT_FOUND", "\u8BE5\u7FA4\u4E0D\u5C5E\u4E8E\u6B64\u673A\u5668\u4EBA\uFF0C\u672A\u4FEE\u6539\u914D\u7F6E\u3002");
    const run = configWrite.then(async () => {
      const cfg = fleetConfig(await (await fetch("/kv")).json());
      const bot = cfg.bots.find((b) => b.id === botId);
      if (!bot) throw fault2("BOT_CONFIG_INVALID", "\u673A\u5668\u4EBA\u4E0D\u5B58\u5728\u3002");
      if (scope.kind === "private-admin") {
        const identity = controller.taskIdentity(scope.taskId);
        if (!bot.enabled || !identity || identity.appId !== bot.appId || !!identity.sandbox !== !!bot.sandbox || !privateAdmin(bot.privateChat, scope.senderId)) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u6388\u6743\u5DF2\u64A4\u9500\u6216\u673A\u5668\u4EBA\u914D\u7F6E\u5DF2\u53D8\u66F4\uFF0C\u672A\u4FEE\u6539\u3002");
      }
      if (scope.kind === "private-admin" && !bot.groups.some((g) => g.groupOpenid === groupId)) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u53EA\u80FD\u7BA1\u7406\u672C\u673A\u5668\u4EBA\u5DF2\u5728\u8BBE\u7F6E\u4E2D\u914D\u7F6E\u7684\u7FA4\u3002");
      let group = bot.groups.find((g) => g.groupOpenid === groupId);
      if (!group) {
        group = { groupOpenid: groupId, label: "", projectId: "", route: null, allowSendImages: false, allowSendFiles: false, allowLanDownload: true, allowWakeupNotice: true, requireRealName: true, allowProdAggregateStats: false, quiet: false, quietPermission: "follow", btwAdminOpenids: [] };
        bot.groups = [...bot.groups, group];
      }
      const next = { ...group, ...hasLabel ? { label: args.label.trim() } : {}, ...hasImages ? { allowSendImages: args.allow_send_images } : {}, ...hasFiles ? { allowSendFiles: args.allow_send_files } : {}, ...hasLan ? { allowLanDownload: args.allow_lan_download } : {}, ...hasWakeup ? { allowWakeupNotice: args.allow_wakeup_notice } : {}, ...hasRealName ? { requireRealName: args.require_real_name } : {}, ...hasProdStats ? { allowProdAggregateStats: args.allow_prod_aggregate_stats } : {}, ...hasBtw ? { btwAdminOpenids } : {} };
      bot.groups = bot.groups.map((g) => g.groupOpenid === groupId ? next : g);
      const saved = fleetConfig(cfg);
      const put = await fetch("/kv", { method: "PUT", body: JSON.stringify(saved) });
      if (!put.ok) throw fault2("CONFIG_SAVE_FAILED", "\u7FA4\u914D\u7F6E\u4FDD\u5B58\u5931\u8D25\uFF0C\u539F\u914D\u7F6E\u672A\u88AB\u66FF\u6362\u3002");
      await put.json().catch(() => {
      });
      await controller.configure(saved);
      await syncLanConfig();
      return { ok: true, bot_id: botId, group_openid: groupId, label: next.label, allow_send_images: next.allowSendImages === true, allow_send_files: next.allowSendFiles === true, allow_lan_download: next.allowLanDownload !== false, allow_wakeup_notice: next.allowWakeupNotice !== false, require_real_name: next.requireRealName !== false, allow_prod_aggregate_stats: next.allowProdAggregateStats === true, btw_admin_openids: Array.isArray(next.btwAdminOpenids) ? [...next.btwAdminOpenids] : [] };
    });
    configWrite = run.catch(() => {
    });
    return run;
  }
  async function endGroupSession(args, sessionId) {
    const scope = await callerScope(sessionId);
    if (!["owner", "private-admin"].includes(scope.kind)) throw fault2("PROACTIVE_FORBIDDEN", "\u7FA4\u95EE\u7B54\u4EFB\u52A1\u4E0D\u80FD\u7ED3\u675F\u5176\u5B83\u4F1A\u8BDD\u3002");
    const botId = args.bot_id, groupId = args.group_openid;
    if (!BOT_IDS.includes(botId) || typeof groupId !== "string" || !CHAT_ID_RE2.test(groupId)) throw fault2("INVALID_GROUP_SETTINGS", "\u8BF7\u6307\u5B9A\u6709\u6548\u7684\u673A\u5668\u4EBA\u548C\u7FA4\u6807\u8BC6\u3002");
    if (scope.kind === "private-admin" && (botId !== scope.botId || !controller.configuredGroup(botId, groupId))) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u53EA\u80FD\u7BA1\u7406\u672C\u673A\u5668\u4EBA\u5DF2\u5728\u8BBE\u7F6E\u4E2D\u914D\u7F6E\u7684\u7FA4\u3002");
    return controller.endGroupSession(botId, groupId);
  }
  async function getUsageStatsTool(args, sessionId) {
    const scope = await callerScope(sessionId);
    if (!["owner", "private-admin"].includes(scope.kind)) throw fault2("USAGE_FORBIDDEN", "\u7FA4\u95EE\u7B54\u4EFB\u52A1\u65E0\u6743\u67E5\u770B\u7FA4\u5185\u7528\u91CF\u6392\u884C\u6216\u4ED6\u4EBA\u7EDF\u8BA1\u3002");
    if (usageError) throw fault2(usageError.code, usageError.message);
    const period = args.period === void 0 ? "total" : args.period;
    if (!["day", "month", "total"].includes(period)) throw fault2("INVALID_USAGE_QUERY", "\u7EDF\u8BA1\u5468\u671F\u4EC5\u652F\u6301 day\u3001month \u6216 total\u3002");
    const limit = args.limit === void 0 ? 50 : args.limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw fault2("INVALID_USAGE_QUERY", "limit \u987B\u4E3A 1 \u5230 200 \u7684\u6574\u6570\u3002");
    const groupId = args.group_openid === void 0 ? "" : args.group_openid;
    if (groupId && (typeof groupId !== "string" || !CHAT_ID_RE2.test(groupId))) throw fault2("INVALID_USAGE_QUERY", "\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
    if (scope.kind === "private-admin") {
      const botId = args.bot_id === void 0 ? scope.botId : args.bot_id;
      if (botId !== scope.botId) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u53EA\u80FD\u67E5\u770B\u672C\u673A\u5668\u4EBA\u7684\u7528\u91CF\u7EDF\u8BA1\u3002");
      if (groupId && !controller.knowsGroup(scope.botId, groupId)) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u8BE5\u7FA4\u4E0D\u5C5E\u4E8E\u672C\u673A\u5668\u4EBA\u3002");
      return usageLedger.ranking(scope.botId, { groupId, period, limit, groupLabels: groupLabelsForBot(scope.botId) });
    }
    if (args.bot_id !== void 0) {
      if (!BOT_IDS.includes(args.bot_id)) throw fault2("BOT_CONFIG_INVALID", "\u673A\u5668\u4EBA\u7F16\u53F7\u65E0\u6548\u3002");
      if (groupId && !controller.knowsGroup(args.bot_id, groupId)) throw fault2("GROUP_NOT_FOUND", "\u8BE5\u7FA4\u4E0D\u5C5E\u4E8E\u6B64\u673A\u5668\u4EBA\u3002");
      return usageLedger.ranking(args.bot_id, { groupId, period, limit, groupLabels: groupLabelsForBot(args.bot_id) });
    }
    if (groupId) throw fault2("INVALID_USAGE_QUERY", "\u6309\u7FA4\u7B5B\u9009\u65F6\u8BF7\u540C\u65F6\u6307\u5B9A bot_id\u3002");
    return { period, bots: controller.config.bots.map((b) => usageLedger.ranking(b.id, { period, limit, groupLabels: groupLabelsForBot(b.id) })) };
  }
  function isMemberSourceJob(item) {
    if (!item || item.legacy || item.chatType === "c2c") return false;
    if (item.memberObserved === false) return false;
    if (item.delivery === "passive" && (item.state === "cancelled" || item.state === "replying")) return false;
    return typeof item.groupId === "string" && !!item.groupId && typeof item.senderId === "string" && !!item.senderId && typeof item.appId === "string" && /^\d{4,30}$/.test(item.appId);
  }
  function collectExtraGroupMembers(bridge, identity, groupId) {
    const extraMembers = [];
    if (!identity) return extraMembers;
    for (const item of bridge?.jobs || []) {
      if (isMemberSourceJob(item) && item.groupId === groupId && item.appId === identity.appId && !!item.sandbox === identity.sandbox) {
        extraMembers.push({ senderId: item.senderId, lastSeenAt: Number.isSafeInteger(item.createdAt) ? item.createdAt : 0 });
      }
    }
    for (const hist of bridge?.histories || []) {
      if (hist.chatType === "c2c" || hist.groupId !== groupId || typeof hist.senderId !== "string" || !hist.senderId) continue;
      const histId = bridge.historyIdentity(hist);
      if (histId && histId.appId === identity.appId && !!histId.sandbox === identity.sandbox) {
        extraMembers.push({ senderId: hist.senderId, lastSeenAt: 0 });
      }
    }
    return extraMembers;
  }
  function knownGroupMembersPayload(botId, groupId) {
    const bridge = controller.controllers.get(botId), identity = botIdentityFor(botId);
    const extraMembers = collectExtraGroupMembers(bridge, identity, groupId);
    return { bot_id: botId, group_openid: groupId, group_label: groupLabelsForBot(botId)[groupId] || "", members: usageLedger.listKnownGroupMembers(botId, groupId, { ...identity ? { appId: identity.appId, sandbox: identity.sandbox } : {}, extraMembers }) };
  }
  async function listGroupMembersTool(args, sessionId) {
    const scope = await callerScope(sessionId);
    if (!["owner", "private-admin"].includes(scope.kind)) throw fault2("PROACTIVE_FORBIDDEN", "\u7FA4\u95EE\u7B54\u4EFB\u52A1\u65E0\u6743\u67E5\u770B\u7FA4\u6210\u5458\u5217\u8868\u3002");
    if (usageError) throw fault2(usageError.code, usageError.message);
    const groupId = args.group_openid;
    if (typeof groupId !== "string" || !CHAT_ID_RE2.test(groupId)) throw fault2("INVALID_MEMBER_QUERY", "\u8BF7\u63D0\u4F9B\u6709\u6548\u7684 group_openid\u3002");
    const query = args.query === void 0 ? "" : args.query;
    if (typeof query !== "string" || query.length > 80) throw fault2("INVALID_MEMBER_QUERY", "query \u987B\u4E3A\u4E0D\u8D85\u8FC7 80 \u5B57\u7684\u5B57\u7B26\u4E32\u3002");
    const limit = args.limit === void 0 ? 50 : args.limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw fault2("INVALID_MEMBER_QUERY", "limit \u987B\u4E3A 1 \u5230 200 \u7684\u6574\u6570\u3002");
    let botId;
    if (scope.kind === "private-admin") {
      await assertPrivateAdminActive(scope);
      botId = args.bot_id === void 0 ? scope.botId : args.bot_id;
      if (botId !== scope.botId || !controller.configuredGroup(scope.botId, groupId)) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u53EA\u80FD\u67E5\u770B\u672C\u673A\u5668\u4EBA\u5DF2\u5728\u8BBE\u7F6E\u4E2D\u914D\u7F6E\u7FA4\u7684\u5DF2\u77E5\u6210\u5458\u3002");
    } else {
      botId = args.bot_id;
      if (!BOT_IDS.includes(botId)) throw fault2("BOT_CONFIG_INVALID", "\u673A\u5668\u4EBA\u7F16\u53F7\u65E0\u6548\u3002");
      if (!controller.knowsGroup(botId, groupId)) throw fault2("GROUP_NOT_FOUND", "\u8BE5\u7FA4\u4E0D\u5C5E\u4E8E\u6B64\u673A\u5668\u4EBA\u3002");
    }
    const bridge = controller.controllers.get(botId);
    const identity = botIdentityFor(botId);
    const extraMembers = collectExtraGroupMembers(bridge, identity, groupId);
    return usageLedger.listGroupMembers(botId, groupId, {
      query,
      limit,
      groupLabel: groupLabelsForBot(botId)[groupId] || "",
      ...identity ? { appId: identity.appId, sandbox: identity.sandbox } : {},
      extraMembers
    });
  }
  var LAN_FILE_ID_RE = /^[a-f0-9]{24}$/;
  async function cleanupHandoffRefs(args) {
    const files = Array.isArray(args?.cindy_handoff_files) ? args.cindy_handoff_files : [];
    const refs = files.map((f) => f?.ref).filter((ref) => typeof ref === "string");
    if (!refs.length) return;
    try {
      await cindy.node.request({ method: "qq/cleanup-handoff", params: { refs }, timeoutMs: 3e4 });
    } catch {
    }
  }
  async function assertPrivateAdminActive(scope) {
    const bot = controller.config.bots.find((b) => b.id === scope.botId);
    const identity = controller.taskIdentity(scope.taskId);
    if (!bot || !bot.enabled || !identity || identity.appId !== bot.appId || !!identity.sandbox !== !!bot.sandbox || !privateAdmin(bot.privateChat, scope.senderId)) {
      throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u6388\u6743\u5DF2\u64A4\u9500\u6216\u673A\u5668\u4EBA\u914D\u7F6E\u5DF2\u53D8\u66F4\uFF0C\u672A\u6267\u884C\u3002");
    }
  }
  async function publishLanFileTool(args, sessionId, callId) {
    let catalog;
    try {
      let botId, groupId, requestId = "", uploadedBy = "";
      if (args.request_id !== void 0) {
        if (typeof args.request_id !== "string" || !args.request_id.trim()) throw fault2("INVALID_LAN_TARGET", "request_id \u65E0\u6548\u3002");
        const ownerBot = controller.owner(args.request_id);
        const job = await ownerBot.forCaller(args.request_id, sessionId);
        if (ownerBot.chatType(job) !== "group") throw fault2("INVALID_LAN_TARGET", "\u79C1\u804A\u4EFB\u52A1\u53D1\u5E03\u7FA4\u5185\u7F51\u4E0B\u8F7D\u6587\u4EF6\u65F6\u8BF7\u4F20 bot_id \u4E0E group_openid \u6307\u5B9A\u76EE\u6807\u7FA4\uFF0C\u52FF\u4F20\u79C1\u804A request_id\u3002");
        botId = ownerBot.host.botId || "bot1";
        groupId = job.groupId;
        if (args.bot_id !== void 0 && args.bot_id !== botId || args.group_openid !== void 0 && args.group_openid !== groupId) {
          throw fault2("QUESTION_FORBIDDEN", "\u7FA4\u95EE\u7B54\u4EFB\u52A1\u53EA\u80FD\u5C06\u6587\u4EF6\u53D1\u5E03\u5230\u539F\u95EE\u9898\u6240\u5728\u7684\u7FA4\uFF0C\u7981\u6B62\u8DE8\u7FA4\u53D1\u5E03\u3002");
        }
        requestId = job.id;
        uploadedBy = job.senderId || "";
      } else {
        const scope = await callerScope(sessionId);
        if (!["owner", "private-admin"].includes(scope.kind)) throw fault2("PROACTIVE_FORBIDDEN", "\u7FA4\u95EE\u7B54\u4EFB\u52A1\u53D1\u5E03\u5185\u7F51\u6587\u4EF6\u5FC5\u987B\u4F20\u5165\u539F\u95EE\u9898 request_id\uFF0C\u4E14\u4EC5\u9650\u53D1\u5E03\u5230\u539F\u7FA4\u3002");
        botId = args.bot_id;
        groupId = args.group_openid;
        if (!BOT_IDS.includes(botId) || typeof groupId !== "string" || !CHAT_ID_RE2.test(groupId)) throw fault2("INVALID_LAN_TARGET", "\u8BF7\u6307\u5B9A\u6709\u6548\u7684 bot_id \u4E0E group_openid\u3002");
        if (scope.kind === "private-admin") {
          await assertPrivateAdminActive(scope);
          if (botId !== scope.botId || !controller.configuredGroup(scope.botId, groupId)) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u53EA\u80FD\u5411\u672C\u673A\u5668\u4EBA\u5DF2\u5728\u8BBE\u7F6E\u4E2D\u914D\u7F6E\u7684\u7FA4\u53D1\u5E03\u5185\u7F51\u6587\u4EF6\u3002");
          uploadedBy = scope.senderId || "";
        } else {
          if (!controller.knowsGroup(botId, groupId)) throw fault2("GROUP_NOT_FOUND", "\u8BE5\u7FA4\u4E0D\u5C5E\u4E8E\u6B64\u673A\u5668\u4EBA\uFF0C\u672A\u53D1\u5E03\u6587\u4EF6\u3002");
          uploadedBy = "owner";
        }
      }
      if (args.note !== void 0 && (typeof args.note !== "string" || args.note.length > 120)) throw fault2("INVALID_MEDIA", "\u6587\u4EF6\u5907\u6CE8\u4E0D\u80FD\u8D85\u8FC7 120 \u5B57\u3002");
      if (args.retention_days !== void 0 && (!Number.isInteger(args.retention_days) || args.retention_days < 0 || args.retention_days > 30)) throw fault2("INVALID_MEDIA", "retention_days \u987B\u4E3A 0 \u5230 30 \u4E4B\u95F4\u7684\u6574\u6570\uFF080 \u8868\u793A\u6C38\u4E45\u6709\u6548\uFF09\u3002");
      catalog = outboundCatalog(args);
      if (!catalog.count) throw fault2("INVALID_MEDIA", "\u8BF7\u901A\u8FC7 ghost_call \u9876\u5C42 attachments \u4EA4\u63A5\u81F3\u5C11\u4E00\u4E2A\u8981\u53D1\u5E03\u7684\u6587\u4EF6\uFF08\u6700\u591A 4 \u9879\uFF0C\u5355\u4E2A\u6700\u5927 64 MiB\uFF09\u3002");
      if (controller.config.lanDownload?.enabled === false) throw fault2("LAN_DOWNLOAD_DISABLED", mediaErrorMessage("LAN_DOWNLOAD_DISABLED"));
      if (!isGroupLanEnabled(botId, groupId)) throw fault2("GROUP_LAN_DOWNLOAD_DISABLED", mediaErrorMessage("GROUP_LAN_DOWNLOAD_DISABLED"));
      if (lanNeedsSync || !lanStatus?.running) await syncLanConfig();
      const botCfg = controller.config.bots.find((b) => b.id === botId);
      const groupCfg = botCfg?.groups?.find((g) => g.groupOpenid === groupId);
      const res = await cindy.node.request({
        method: "lan/publish",
        callId,
        params: {
          botId,
          groupId,
          groupLabel: groupCfg?.label || "",
          attachments: catalog.media,
          cindy_handoff_files: catalog.handoffs,
          note: typeof args.note === "string" ? args.note.trim() : "",
          ...args.retention_days !== void 0 ? { retentionDays: args.retention_days } : {},
          requestId,
          uploadedBy
        },
        timeoutMs: 12e4,
        maxTotalMs: 3e5
      });
      if (!res?.ok) {
        const code = mediaErrorCode(res?.errorCode === "PERMISSION_DENIED" ? "PERMISSION_DENIED" : res?.message);
        if (code === "LAN_SERVER_UNAVAILABLE") {
          lanNeedsSync = true;
          lanStatus = null;
        }
        throw fault2(code, mediaErrorMessage(code));
      }
      void refreshLanStatus();
      channel.postMessage({ type: "lan-updated", botId, groupId });
      return {
        ...res.result,
        qq_reply_tip: "\u6587\u4EF6\u5DF2\u53D1\u5E03\u5230\u672C\u7FA4\u4E13\u5C5E\u9694\u79BB\u7684\u5185\u7F51\u670D\u52A1\u3002\u8BF7\u4F7F\u7528 reply_to_qq\uFF08\u6216 send_group_message\uFF09\u76F4\u63A5\u628A\u6BCF\u4E2A\u6587\u4EF6\u7684\u5B8C\u6574\u5355\u6587\u4EF6\u76F4\u94FE files[].download_url\uFF08\u5355\u72EC\u6210\u884C\uFF0C\u542B\u672C\u7FA4\u9694\u79BB token\uFF0C\u8BF7\u63D0\u9192\u52FF\u8F6C\u53D1\u8DE8\u7FA4\uFF09\u8FDE\u540C\u6587\u4EF6\u540D\u3001\u5927\u5C0F\u4E0E\u6709\u6548\u671F\uFF08expires_at \u4E3A null \u65F6\u6CE8\u660E\u201C\u6C38\u4E45\u6709\u6548\uFF0C\u672C\u5730\u6587\u4EF6\u672A\u5220\u9664\u524D\u6301\u7EED\u6709\u6548\u201D\uFF09\u53D1\u7ED9\u73A9\u5BB6\uFF0C\u6253\u5F00\u94FE\u63A5\u5373\u53EF\u5728\u6D4F\u89C8\u5668\u76F4\u63A5\u9884\u89C8\u5C55\u793A\uFF08HTML/PDF/\u56FE\u7247\u7B49\u76F4\u63A5\u5185\u8054\u6253\u5F00\uFF0CExcel/CSV/Markdown \u6E32\u67D3\u4E3A\u5E26\u4E00\u952E\u4E0B\u8F7D\u539F\u6587\u4EF6\u7684\u9884\u89C8\u9875\uFF0C\u4EFB\u610F\u76F4\u94FE\u540E\u52A0 ?download=1 \u6216\u5728\u672C\u7FA4\u6587\u4EF6\u5217\u8868\u9875\u4E5F\u53EF\u76F4\u63A5\u4E0B\u8F7D\u539F\u6587\u4EF6\uFF09\uFF0C\u4E0D\u8981\u53EA\u53D1\u63D0\u53D6\u7801\u8BA9\u73A9\u5BB6\u624B\u52A8\u8F93\u5165\uFF08\u591A\u6587\u4EF6\u8D85 1800 \u5B57\u65F6\u6309\u5B8C\u6574\u6761\u76EE\u5206\u6BB5\u53D1\u9001\uFF1B\u4E5F\u53EF\u63D0\u793A\u7FA4\u5185\u53D1 /files \u968F\u65F6\u91CD\u67E5\u672C\u7FA4\u76F4\u94FE\u5217\u8868\uFF09\u3002\u82E5\u7FA4 Markdown \u901A\u9053\u89E6\u53D1 QQ \u5916\u94FE\u62E6\u622A 40054010\uFF0C\u63D2\u4EF6\u4F1A\u81EA\u52A8\u5C1D\u8BD5\u7EAF\u6587\u672C\u901A\u9053\uFF08\u4E0D\u5E26 @\uFF09\u964D\u7EA7\u4E00\u6B21\uFF1B\u82E5\u4ECD\u8FD4\u56DE QQ_API_40054010\uFF0C\u63D2\u4EF6\u4F1A\u76F4\u63A5\u7EC8\u6B62\u4E14\u4E0D\u4E3B\u52A8\u8865\u53D1\uFF0C\u8BF7\u7ACB\u5373\u505C\u6B62\u53D1\u9001\u4E0D\u8981\u7528\u540C request_id \u91CD\u8BD5\uFF0C\u5E76\u5728 Cindy \u8BF4\u660E\u5931\u8D25\u539F\u56E0\uFF08\u73A9\u5BB6\u53EF\u5728\u7FA4\u5185\u53D1 /files \u81EA\u52A8\u56DE\u9000\u63D0\u53D6\u7801\u6E05\u5355\uFF09\u3002"
      };
    } catch (error2) {
      await cleanupHandoffRefs(args);
      throw error2;
    }
  }
  async function listLanFilesTool(args, sessionId) {
    const limit = args.limit === void 0 ? 50 : args.limit;
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw fault2("INVALID_LAN_QUERY", "limit \u987B\u4E3A 1 \u5230 200 \u4E4B\u95F4\u7684\u6574\u6570\u3002");
    const offset = args.offset === void 0 ? 0 : args.offset;
    if (!Number.isInteger(offset) || offset < 0) throw fault2("INVALID_LAN_QUERY", "offset \u987B\u4E3A\u4E0D\u5C0F\u4E8E 0 \u7684\u6574\u6570\u3002");
    if (controller.config.lanDownload?.enabled !== false && (lanNeedsSync || !lanStatus?.running)) await syncLanConfig();
    if (args.request_id !== void 0) {
      if (typeof args.request_id !== "string" || !args.request_id.trim()) throw fault2("INVALID_LAN_QUERY", "request_id \u65E0\u6548\u3002");
      const ownerBot = controller.owner(args.request_id);
      const job = await ownerBot.forCaller(args.request_id, sessionId);
      if (ownerBot.chatType(job) !== "group") throw fault2("INVALID_LAN_QUERY", "\u79C1\u804A\u4EFB\u52A1\u8BF7\u901A\u8FC7 bot_id \u4E0E group_openid \u67E5\u8BE2\u7FA4\u6587\u4EF6\u3002");
      const botId = ownerBot.host.botId || "bot1", groupId2 = job.groupId;
      if (args.bot_id !== void 0 && args.bot_id !== botId || args.group_openid !== void 0 && args.group_openid !== groupId2) {
        throw fault2("QUESTION_FORBIDDEN", "\u7FA4\u95EE\u7B54\u4EFB\u52A1\u4EC5\u53EF\u67E5\u770B\u539F\u95EE\u9898\u6240\u5728\u7FA4\u7684\u5185\u7F51\u6587\u4EF6\uFF0C\u7981\u6B62\u8DE8\u7FA4\u67E5\u770B\u3002");
      }
      const res = await cindy.node.request({ method: "lan/list", params: { botId, groupOpenid: groupId2, limit, offset }, timeoutMs: 15e3 });
      if (!res?.ok) {
        const code = mediaErrorCode(res?.message);
        throw fault2(code, mediaErrorMessage(code));
      }
      return res.result;
    }
    const scope = await callerScope(sessionId);
    if (!["owner", "private-admin"].includes(scope.kind)) throw fault2("PROACTIVE_FORBIDDEN", "\u7FA4\u95EE\u7B54\u4EFB\u52A1\u67E5\u770B\u5185\u7F51\u6587\u4EF6\u5FC5\u987B\u4F20\u5165\u539F\u95EE\u9898 request_id\uFF0C\u4E14\u4EC5\u9650\u67E5\u770B\u672C\u7FA4\u3002");
    const groupId = args.group_openid === void 0 ? "" : args.group_openid;
    if (groupId && (typeof groupId !== "string" || !CHAT_ID_RE2.test(groupId))) throw fault2("INVALID_LAN_QUERY", "\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
    if (scope.kind === "private-admin") {
      await assertPrivateAdminActive(scope);
      const botId = args.bot_id === void 0 ? scope.botId : args.bot_id;
      if (botId !== scope.botId) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u53EA\u80FD\u67E5\u770B\u672C\u673A\u5668\u4EBA\u7684\u5185\u7F51\u6587\u4EF6\u3002");
      if (groupId) {
        if (!controller.configuredGroup(scope.botId, groupId)) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u53EA\u80FD\u67E5\u770B\u672C\u673A\u5668\u4EBA\u5DF2\u5728\u8BBE\u7F6E\u4E2D\u914D\u7F6E\u7684\u7FA4\u3002");
        const res = await cindy.node.request({ method: "lan/list", params: { botId, groupOpenid: groupId, limit, offset }, timeoutMs: 15e3 });
        if (!res?.ok) {
          const code = mediaErrorCode(res?.message);
          throw fault2(code, mediaErrorMessage(code));
        }
        return res.result;
      }
      const botCfg = controller.config.bots.find((b) => b.id === botId);
      const groups = [];
      for (const g of botCfg?.groups || []) {
        const res = await cindy.node.request({ method: "lan/list", params: { botId, groupOpenid: g.groupOpenid, limit, offset }, timeoutMs: 15e3 });
        if (res?.ok && res.result) groups.push(res.result);
      }
      return { bot_id: botId, lan: scopedLanStatus(scope), groups };
    }
    if (args.bot_id !== void 0) {
      if (!BOT_IDS.includes(args.bot_id)) throw fault2("BOT_CONFIG_INVALID", "\u673A\u5668\u4EBA\u7F16\u53F7\u65E0\u6548\u3002");
      if (groupId) {
        if (!controller.knowsGroup(args.bot_id, groupId)) throw fault2("GROUP_NOT_FOUND", "\u8BE5\u7FA4\u4E0D\u5C5E\u4E8E\u6B64\u673A\u5668\u4EBA\u3002");
        const res = await cindy.node.request({ method: "lan/list", params: { botId: args.bot_id, groupOpenid: groupId, limit, offset }, timeoutMs: 15e3 });
        if (!res?.ok) {
          const code = mediaErrorCode(res?.message);
          throw fault2(code, mediaErrorMessage(code));
        }
        return res.result;
      }
      const groups = [];
      for (const g of knownGroupsForBot(args.bot_id)) {
        const res = await cindy.node.request({ method: "lan/list", params: { botId: args.bot_id, groupOpenid: g.groupOpenid, limit, offset }, timeoutMs: 15e3 });
        if (res?.ok && res.result) groups.push(res.result);
      }
      return { bot_id: args.bot_id, lan: lanStatus, groups };
    }
    if (groupId) throw fault2("INVALID_LAN_QUERY", "\u6309\u7FA4\u7B5B\u9009\u65F6\u8BF7\u540C\u65F6\u6307\u5B9A bot_id\u3002");
    await refreshLanStatus();
    return { lan: lanStatus };
  }
  async function deleteLanFileTool(args, sessionId) {
    const scope = await callerScope(sessionId);
    if (!["owner", "private-admin"].includes(scope.kind)) throw fault2("PROACTIVE_FORBIDDEN", "\u7FA4\u95EE\u7B54\u4EFB\u52A1\u65E0\u6743\u5220\u9664\u5185\u7F51\u4E0B\u8F7D\u6587\u4EF6\uFF1B\u4EC5\u4E3B\u4EBA\u6216\u79C1\u804A Admin \u53EF\u5220\u9664\u3002");
    const botId = args.bot_id, groupId = args.group_openid, fileId = args.file_id;
    if (!BOT_IDS.includes(botId) || typeof groupId !== "string" || !CHAT_ID_RE2.test(groupId) || typeof fileId !== "string" || !LAN_FILE_ID_RE.test(fileId)) {
      throw fault2("LAN_FILE_NOT_FOUND", "\u8BF7\u63D0\u4F9B\u6709\u6548\u7684 bot_id\u3001group_openid \u4E0E file_id\u3002");
    }
    if (scope.kind === "private-admin") {
      await assertPrivateAdminActive(scope);
      if (botId !== scope.botId || !controller.configuredGroup(scope.botId, groupId)) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u53EA\u80FD\u5220\u9664\u672C\u673A\u5668\u4EBA\u5DF2\u5728\u8BBE\u7F6E\u4E2D\u914D\u7F6E\u7FA4\u7684\u6587\u4EF6\u3002");
    } else if (!controller.knowsGroup(botId, groupId)) {
      throw fault2("GROUP_NOT_FOUND", "\u8BE5\u7FA4\u4E0D\u5C5E\u4E8E\u6B64\u673A\u5668\u4EBA\u3002");
    }
    const res = await cindy.node.request({ method: "lan/delete", params: { botId, groupOpenid: groupId, fileId }, timeoutMs: 15e3 });
    if (!res?.ok) {
      const code = mediaErrorCode(res?.message);
      throw fault2(code, mediaErrorMessage(code));
    }
    await refreshLanStatus();
    channel.postMessage({ type: "lan-updated", botId, groupId });
    return res.result;
  }
  var ADMIN_NOTICE_KEY_RE = /^[A-Za-z0-9_-]{1,80}$/;
  var ADMIN_NOTICE_PROPOSAL_RE = /^REQ-\d{8}-\d{2,4}$/;
  var ADMIN_NOTICE_AT_RE = /<\/?qqbot-at-[a-z0-9_-]*\b/i;
  var ADMIN_NOTICE_RETENTION_MS = 7 * 24 * 60 * 60 * 1e3;
  var ADMIN_NOTICE_MAX_RECORDS = 2e3;
  var ADMIN_NOTICE_VALID_STATES = /* @__PURE__ */ new Set(["sending", "sent", "failed", "uncertain"]);
  var adminNoticeRecords = /* @__PURE__ */ new Map();
  var adminNoticeLoadPromise = null;
  var adminNoticeWrite = Promise.resolve();
  function adminNoticeScopeKey({ botId, appId, sandbox, sourceGroupId, requestKey }) {
    return JSON.stringify([botId, appId, !!sandbox, sourceGroupId || "", requestKey]);
  }
  async function sha256Hex(value) {
    const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
    return [...new Uint8Array(bytes)].map((n) => n.toString(16).padStart(2, "0")).join("");
  }
  function adminNoticeErrorMessage(code) {
    if (code === "QQ_NOT_CONNECTED") return "\u6240\u9009\u673A\u5668\u4EBA\u8FDE\u63A5\u4E0D\u53EF\u7528\uFF0C\u79C1\u804A\u63D0\u9192\u672A\u53D1\u9001\uFF0C\u8BF7\u68C0\u67E5\u8FDE\u63A5\u72B6\u6001\uFF08\u4E0D\u8981\u6362\u7F16\u53F7\u91CD\u53D1\uFF09\u3002";
    if (code === "PERMISSION_DENIED") return "Cindy \u672A\u6279\u51C6\u6B64\u673A\u5668\u4EBA\u7684\u8FDE\u63A5\u6743\u9650\uFF0C\u79C1\u804A\u63D0\u9192\u672A\u53D1\u9001\u3002";
    if (code === "CONFIG_CHANGED" || code === "PRIVATE_ADMIN_REVOKED" || code === "PRIVATE_ADMIN_FORBIDDEN") return "\u673A\u5668\u4EBA\u914D\u7F6E\u6216\u79C1\u804A\u7BA1\u7406\u5458\u6388\u6743\u5DF2\u53D8\u66F4\uFF0C\u79C1\u804A\u63D0\u9192\u672A\u53D1\u9001\u3002";
    if (code === "ADMIN_NOTICE_INBOX_FULL") return "\u79C1\u804A\u63D0\u9192\u8BB0\u5F55\u5DF2\u8FBE\u4E0A\u9650\uFF0C\u4E3A\u4FDD\u62A4\u672A\u51B3\u8BB0\u5F55\u5DF2\u505C\u6B62\u53D1\u9001\u3002";
    if (code === "QQ_API_40034100" || code === "QQ_HTTP_429") return "QQ \u4E3B\u52A8\u79C1\u804A\u914D\u989D\u6216\u9891\u7387\u5DF2\u8FBE\u4E0A\u9650\uFF0C\u79C1\u804A\u63D0\u9192\u672A\u53D1\u51FA\uFF1B\u8BF7\u901A\u77E5\u7BA1\u7406\u5458\u76F4\u63A5\u5728\u79C1\u804A\u53D1 /doc \u67E5\u770B\uFF0C\u4E0D\u8981\u6362\u7F16\u53F7\u91CD\u8BD5\u3002";
    if (code === "QQ_API_40054010") return "QQ \u62E6\u622A\u4E86\u63D0\u9192\u4E2D\u7684\u5916\u94FE\uFF08QQ_API_40054010\uFF09\uFF0C\u79C1\u804A\u63D0\u9192\u672A\u53D1\u51FA\uFF0C\u8BF7\u53BB\u6389\u94FE\u63A5\u540E\u5BA1\u614E\u5904\u7406\u3002";
    if (/^QQ_(API_\d+|HTTP_4\d\d)$/.test(code)) return "QQ \u62D2\u7EDD\u79C1\u804A\u4E3B\u52A8\u63D0\u9192\uFF08" + code + "\uFF09\uFF0C\u672A\u53D1\u51FA\uFF1B\u8BF7\u901A\u77E5\u7BA1\u7406\u5458\u5728\u79C1\u804A\u53D1 /doc \u67E5\u770B\u3002";
    return "\u79C1\u804A\u63D0\u9192\u53D1\u9001\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u8BF7\u6838\u5B9E\u79C1\u804A\u8BB0\u5F55\uFF0C\u4E25\u7981\u6362\u7F16\u53F7\u91CD\u53D1\u3002";
  }
  async function loadAdminNotices() {
    if (!adminNoticeLoadPromise) {
      adminNoticeLoadPromise = (async () => {
        const saved = await readState("private-notice-state.json");
        if (saved !== null) {
          if (saved.schema !== 1 || !Array.isArray(saved.records)) {
            throw fault2("STATE_INVALID", "\u79C1\u804A\u63D0\u9192\u72B6\u6001\u8BB0\u5F55\u635F\u574F\uFF0C\u8BF7\u4FDD\u7559\u6570\u636E\u5E76\u68C0\u67E5\u63D2\u4EF6\u72B6\u6001\u3002");
          }
          const cutoff = Date.now() - ADMIN_NOTICE_RETENTION_MS;
          for (const r of saved.records) {
            if (!r || typeof r !== "object" || !ADMIN_NOTICE_KEY_RE.test(r.requestKey || "") || !BOT_IDS.includes(r.botId) || typeof r.appId !== "string" || !r.appId || typeof r.userId !== "string" || !CHAT_ID_RE2.test(r.userId) || typeof r.text !== "string" || !ADMIN_NOTICE_VALID_STATES.has(r.state) || !Number.isSafeInteger(r.createdAt) || r.createdAt < 0) {
              throw fault2("STATE_INVALID", "\u79C1\u804A\u63D0\u9192\u72B6\u6001\u6761\u76EE\u635F\u574F\uFF0C\u8BF7\u4FDD\u7559\u6570\u636E\u5E76\u68C0\u67E5\u63D2\u4EF6\u72B6\u6001\u3002");
            }
            if (r.createdAt > cutoff || r.state === "sending" || r.state === "uncertain") {
              const key = adminNoticeScopeKey(r);
              adminNoticeRecords.set(key, r);
            }
          }
        }
      })().catch((err) => {
        adminNoticeLoadPromise = null;
        throw err;
      });
    }
    await adminNoticeLoadPromise;
  }
  async function saveAdminNotices() {
    const next = adminNoticeWrite.then(async () => {
      const cutoff = Date.now() - ADMIN_NOTICE_RETENTION_MS;
      for (const [k, v] of adminNoticeRecords) {
        if (v.createdAt <= cutoff && v.state !== "sending" && v.state !== "uncertain") adminNoticeRecords.delete(k);
      }
      if (adminNoticeRecords.size > ADMIN_NOTICE_MAX_RECORDS) {
        throw fault2("ADMIN_NOTICE_INBOX_FULL", "\u79C1\u804A\u63D0\u9192\u6301\u4E45\u8BB0\u5F55\u5DF2\u8FBE\u4E0A\u9650\uFF0C\u672A\u6DD8\u6C70\u672A\u8FC7\u671F\u8BB0\u5F55\uFF0C\u5DF2\u505C\u6B62\u53D1\u9001\u3002");
      }
      const snapshotPayload = JSON.stringify({ schema: 1, records: [...adminNoticeRecords.values()] });
      const res = await cindy.fs({ op: "write", root: "data", path: "private-notice-state.json", content: snapshotPayload });
      if (!res?.ok) throw fault2("STATE_WRITE_FAILED", "\u65E0\u6CD5\u4FDD\u5B58\u79C1\u804A\u63D0\u9192\u53BB\u91CD\u72B6\u6001\uFF0C\u672A\u53D1\u9001\u3002");
    });
    adminNoticeWrite = next.catch(() => {
    });
    await next;
  }
  async function notifyPrivateAdminTool(args, sessionId) {
    await loadAdminNotices();
    let botId, sourceGroupId = "", sourceJob = null, ownerBot = null, callerKind = "owner", callerScopeObj = null, proposalId = "";
    if (args.request_id !== void 0) {
      if (typeof args.request_id !== "string" || !args.request_id.trim()) throw fault2("INVALID_ADMIN_NOTICE", "request_id \u65E0\u6548\u3002");
      ownerBot = controller.owner(args.request_id);
      sourceJob = await ownerBot.forCaller(args.request_id, sessionId);
      if (ownerBot.chatType(sourceJob) !== "group") throw fault2("INVALID_ADMIN_NOTICE", "\u79C1\u804A\u4EFB\u52A1\u901A\u77E5\u7BA1\u7406\u5458\u8BF7\u4F20 bot_id\uFF0C\u52FF\u4F20\u79C1\u804A request_id\u3002");
      callerKind = "group";
      botId = ownerBot.host.botId || "bot1";
      sourceGroupId = sourceJob.groupId || "";
      if (args.bot_id !== void 0 && args.bot_id !== botId) throw fault2("QUESTION_FORBIDDEN", "\u7FA4\u95EE\u7B54\u4EFB\u52A1\u4EC5\u53EF\u5411\u672C\u673A\u5668\u4EBA\u7684\u9501\u5B9A\u79C1\u804A\u7BA1\u7406\u5458\u53D1\u9001\u63D0\u9192\u3002");
      proposalId = typeof args.proposal_id === "string" ? args.proposal_id.trim() : "";
      if (!ADMIN_NOTICE_PROPOSAL_RE.test(proposalId)) throw fault2("INVALID_ADMIN_NOTICE", "\u7FA4\u95EE\u7B54\u4EFB\u52A1\u53D1\u9001\u79C1\u804A\u63D0\u9192\u5FC5\u987B\u63D0\u4F9B\u5DF2\u51BB\u7ED3\u7684 proposal_id\uFF08\u683C\u5F0F REQ-YYYYMMDD-NN\uFF09\u3002");
    } else {
      callerScopeObj = await callerScope(sessionId);
      callerKind = callerScopeObj.kind;
      if (!["owner", "private-admin"].includes(callerKind)) throw fault2("PROACTIVE_FORBIDDEN", "\u7FA4\u95EE\u7B54\u4EFB\u52A1\u53D1\u9001\u79C1\u804A\u63D0\u9192\u5FC5\u987B\u4F20\u5165\u539F\u95EE\u9898 request_id \u4E0E proposal_id\u3002");
      if (callerKind === "private-admin") {
        await assertPrivateAdminActive(callerScopeObj);
        botId = args.bot_id === void 0 ? callerScopeObj.botId : args.bot_id;
        if (botId !== callerScopeObj.botId) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A Admin \u53EA\u80FD\u901A\u8FC7\u672C\u673A\u5668\u4EBA\u53D1\u9001\u63D0\u9192\u3002");
      } else {
        botId = args.bot_id;
        if (!BOT_IDS.includes(botId)) throw fault2("BOT_CONFIG_INVALID", "\u8BF7\u6307\u5B9A\u6709\u6548\u7684 bot_id\u3002");
      }
      if (args.proposal_id !== void 0) {
        proposalId = typeof args.proposal_id === "string" ? args.proposal_id.trim() : "";
        if (proposalId && !ADMIN_NOTICE_PROPOSAL_RE.test(proposalId)) throw fault2("INVALID_ADMIN_NOTICE", "proposal_id \u683C\u5F0F\u65E0\u6548\u3002");
      }
    }
    const requestKey = typeof args.request_key === "string" ? args.request_key.trim() : "";
    if (!ADMIN_NOTICE_KEY_RE.test(requestKey)) throw fault2("INVALID_ADMIN_NOTICE", "request_key \u987B\u4E3A 1 \u5230 80 \u4F4D\u5B57\u6BCD\u3001\u6570\u5B57\u3001\u4E0B\u5212\u7EBF\u6216\u77ED\u6A2A\u7EBF\u3002");
    const text = typeof args.text === "string" ? args.text.trim() : "";
    if (!text || text.length > 600 || ADMIN_NOTICE_AT_RE.test(text)) throw fault2("INVALID_ADMIN_NOTICE", "text \u987B\u4E3A 1 \u5230 600 \u5B57\u7EAF\u6587\u672C\u63D0\u9192\uFF0C\u4E14\u4E0D\u80FD\u5305\u542B @ \u6807\u7B7E\u3002");
    const resolveAndVerifyTarget = async (expectedUserId = null, expectedEpoch = null) => {
      const botCfg = controller.config.bots.find((b) => b.id === botId);
      if (!botCfg || !botCfg.enabled) throw fault2("QQ_NOT_CONNECTED", "\u76EE\u6807\u673A\u5668\u4EBA\u672A\u542F\u7528\uFF0C\u672A\u53D1\u9001\u79C1\u804A\u63D0\u9192\u3002");
      if (botCfg.privateChat?.enabled !== true) throw fault2("PRIVATE_CHAT_DISABLED", "\u76EE\u6807\u673A\u5668\u4EBA\u672A\u5F00\u542F\u79C1\u804A Admin\uFF0C\u65E0\u6CD5\u53D1\u9001\u79C1\u804A\u63D0\u9192\u3002");
      const admins = effectivePrivateAdminOpenids(botCfg.privateChat);
      if (admins.length !== 1) throw fault2("PRIVATE_ADMIN_FORBIDDEN", "\u79C1\u804A\u63D0\u9192\u4EC5\u652F\u6301\u552F\u4E00\u9501\u5B9A\u7684\u79C1\u804A\u7BA1\u7406\u5458\uFF0C\u5F53\u524D\u767D\u540D\u5355\u4EBA\u6570\u4E0D\u4E3A 1\uFF0C\u5DF2\u62D2\u7EDD\u53D1\u9001\u3002");
      const targetUserId = admins[0];
      if (expectedUserId && targetUserId !== expectedUserId) throw fault2("PRIVATE_ADMIN_REVOKED", "\u79C1\u804A\u7BA1\u7406\u5458\u767D\u540D\u5355\u5728\u53D1\u9001\u524D\u53D1\u751F\u53D8\u66F4\uFF0C\u5DF2\u505C\u6B62\u53D1\u9001\u3002");
      const conn = connectionScopes.get(botId);
      const bridge = controller.controllers.get(botId);
      if (!conn || !bridge || bridge.connection !== "connected" || conn.appId !== botCfg.appId || !!conn.sandbox !== !!botCfg.sandbox) {
        throw fault2("QQ_NOT_CONNECTED", "\u6240\u9009\u673A\u5668\u4EBA\u5F53\u524D\u672A\u8FDE\u63A5\uFF0C\u672A\u53D1\u9001\u79C1\u804A\u63D0\u9192\u3002");
      }
      if (expectedEpoch !== null && conn.epoch !== expectedEpoch) throw fault2("QQ_NOT_CONNECTED", "\u673A\u5668\u4EBA\u8FDE\u63A5\u4F1A\u8BDD\u5728\u53D1\u9001\u524D\u5DF2\u91CD\u5EFA\uFF0C\u5DF2\u505C\u6B62\u53D1\u9001\u3002");
      if (callerKind === "group") {
        if (!ownerBot.matches(sourceJob) || sourceJob.finalEligible !== true || sourceJob.state === "cancelled" || sourceJob.state === "failed") {
          throw fault2("CONFIG_CHANGED", "\u539F\u7FA4\u8BF7\u6C42\u5DF2\u5931\u6548\u3001\u64A4\u6743\u6216\u673A\u5668\u4EBA\u914D\u7F6E\u5DF2\u53D8\u66F4\uFF0C\u7981\u6B62\u53D1\u9001\u79C1\u804A\u63D0\u9192\u3002");
        }
        const groupCfg = botCfg.groups?.find((g) => g.groupOpenid === sourceGroupId);
        if (!groupCfg || !groupCfg.projectId || sourceJob.projectId && groupCfg.projectId !== sourceJob.projectId) {
          throw fault2("CONFIG_CHANGED", "\u539F\u7B56\u5212\u7FA4\u9879\u76EE\u7ED1\u5B9A\u5DF2\u53D8\u66F4\u6216\u53D6\u6D88\uFF0C\u7981\u6B62\u53D1\u9001\u79C1\u804A\u63D0\u9192\u3002");
        }
        return { botCfg, groupCfg, conn, targetUserId };
      }
      if (callerKind === "private-admin") await assertPrivateAdminActive(callerScopeObj);
      return { botCfg, groupCfg: null, conn, targetUserId };
    };
    const verifyFrozenProposal = async (groupCfg, expectedSnap = null) => {
      let docRes;
      try {
        docRes = await cindy.node.request({ method: "doc/list", params: { projects: [{ projectId: groupCfg.projectId, groupLabel: groupCfg.label || "" }], query: proposalId }, timeoutMs: 1e4 });
      } catch {
        docRes = null;
      }
      const matched = docRes?.ok && Array.isArray(docRes.result?.items) ? docRes.result.items.find((it) => it && it.id === proposalId) : null;
      if (!matched || matched.status !== "\u7B49\u5F85\u7A0B\u5E8F\u786E\u8BA4") {
        throw fault2("ADMIN_NOTICE_FORBIDDEN", "\u4EC5\u5F53\u672C\u7FA4\u7ED1\u5B9A\u9879\u76EE\u7684\u9700\u6C42\u5355\u5DF2\u51BB\u7ED3\u4E3A\u300C\u7B49\u5F85\u7A0B\u5E8F\u786E\u8BA4\u300D\u65F6\u624D\u53EF\u53D1\u9001\u79C1\u804A\u63D0\u9192\u3002");
      }
      const snap = { version: matched.version || "", updatedAt: matched.updatedAt || "" };
      if (expectedSnap && (snap.version !== expectedSnap.version || snap.updatedAt !== expectedSnap.updatedAt)) {
        throw fault2("ADMIN_NOTICE_FORBIDDEN", "\u9700\u6C42\u51BB\u7ED3\u72B6\u6001\u5728\u53D1\u9001\u524D\u5DF2\u53D1\u751F\u53D8\u5316\uFF0C\u5DF2\u505C\u6B62\u53D1\u9001\u79C1\u804A\u63D0\u9192\u3002");
      }
      return snap;
    };
    const pre = await resolveAndVerifyTarget();
    const frozenSnap = callerKind === "group" ? await verifyFrozenProposal(pre.groupCfg) : null;
    const scopeKey = adminNoticeScopeKey({ botId, appId: pre.conn.appId, sandbox: pre.conn.sandbox, sourceGroupId, requestKey });
    const workerRequestId = "notice:" + await sha256Hex(scopeKey);
    const existing = adminNoticeRecords.get(scopeKey);
    const formatResult = (deduplicated, rec) => callerKind === "group" ? { ok: true, deduplicated, bot_id: botId, proposal_id: proposalId, request_key: requestKey, message_id: rec.messageId, ...rec.timestamp ? { timestamp: rec.timestamp } : {} } : { ok: true, deduplicated, bot_id: botId, user_openid: rec.userId, ...proposalId ? { proposal_id: proposalId } : {}, request_key: requestKey, message_id: rec.messageId, ...rec.timestamp ? { timestamp: rec.timestamp } : {} };
    if (existing && (existing.createdAt > Date.now() - ADMIN_NOTICE_RETENTION_MS || existing.state === "sending" || existing.state === "uncertain")) {
      if (existing.userId !== pre.targetUserId || existing.text !== text || (existing.proposalId || "") !== (proposalId || "")) {
        throw fault2("ADMIN_NOTICE_CONFLICT", "\u540C\u4E00 request_key \u5DF2\u7528\u4E8E\u4E0D\u540C\u5185\u5BB9\u7684\u79C1\u804A\u63D0\u9192\u3002");
      }
      if (existing.state === "sent") return formatResult(true, existing);
      if (existing.state === "uncertain" || existing.state === "sending") {
        throw fault2("QQ_SEND_UNCERTAIN", "\u8BE5\u63D0\u9192\u7F16\u53F7\u6B64\u524D\u53D1\u9001\u7ED3\u679C\u4E0D\u786E\u5B9A\uFF0C\u8BF7\u6838\u5B9E\u79C1\u804A\u8BB0\u5F55\uFF0C\u4E0D\u8981\u6362\u7F16\u53F7\u91CD\u53D1\u3002");
      }
      if (existing.state === "failed") {
        const prevCode = existing.code || "QQ_REQUEST_FAILED";
        throw fault2(prevCode, adminNoticeErrorMessage(prevCode));
      }
    }
    if (callerKind === "group") {
      for (const rec of adminNoticeRecords.values()) {
        if (rec.sourceRequestId && rec.sourceRequestId === sourceJob.id) {
          throw fault2("ADMIN_NOTICE_CONFLICT", "\u540C\u4E00\u7FA4\u8BF7\u6C42\u4EC5\u5141\u8BB8\u53D1\u8D77\u4E00\u6B21\u79C1\u804A\u63D0\u9192\uFF08\u5931\u8D25\u540E\u4E0D\u5F97\u6362\u7F16\u53F7\u91CD\u53D1\uFF09\uFF0C\u8BF7\u590D\u7528\u539F request_key \u6838\u5BF9\u72B6\u6001\u3002");
        }
      }
    }
    if (adminNoticeRecords.size >= ADMIN_NOTICE_MAX_RECORDS) {
      const cutoff = Date.now() - ADMIN_NOTICE_RETENTION_MS;
      for (const [k, v] of adminNoticeRecords) if (v.createdAt <= cutoff && v.state !== "sending" && v.state !== "uncertain") adminNoticeRecords.delete(k);
      if (adminNoticeRecords.size >= ADMIN_NOTICE_MAX_RECORDS) {
        throw fault2("ADMIN_NOTICE_INBOX_FULL", "\u79C1\u804A\u63D0\u9192\u6301\u4E45\u8BB0\u5F55\u5DF2\u8FBE\u4E0A\u9650\uFF0C\u672A\u6DD8\u6C70\u672A\u8FC7\u671F\u8BB0\u5F55\uFF0C\u5DF2\u505C\u6B62\u53D1\u9001\u3002");
      }
    }
    const record = {
      requestKey,
      botId,
      appId: pre.conn.appId,
      sandbox: !!pre.conn.sandbox,
      userId: pre.targetUserId,
      sourceGroupId,
      sourceRequestId: sourceJob?.id || "",
      proposalId,
      text,
      createdAt: Date.now(),
      state: "sending"
    };
    adminNoticeRecords.set(scopeKey, record);
    try {
      await saveAdminNotices();
    } catch (saveErr) {
      adminNoticeRecords.delete(scopeKey);
      throw saveErr;
    }
    try {
      if (callerKind === "group") await verifyFrozenProposal(pre.groupCfg, frozenSnap);
      await resolveAndVerifyTarget(pre.targetUserId, pre.conn.epoch);
    } catch (err) {
      record.state = "failed";
      record.code = err.code || "CONFIG_CHANGED";
      try {
        await saveAdminNotices();
      } catch {
      }
      throw err;
    }
    let res;
    try {
      res = await cindy.node.request({
        method: "qq/send-private-notice",
        params: { botId, appId: pre.conn.appId, sandbox: !!pre.conn.sandbox, epoch: pre.conn.epoch, userId: pre.targetUserId, text, requestId: workerRequestId },
        timeoutMs: 3e4
      });
    } catch {
      record.state = "uncertain";
      record.code = "QQ_SEND_UNCERTAIN";
      try {
        await saveAdminNotices();
      } catch {
      }
      throw fault2("QQ_SEND_UNCERTAIN", adminNoticeErrorMessage("QQ_SEND_UNCERTAIN"));
    }
    if (!res?.ok) {
      const code = res?.errorCode === "PERMISSION_DENIED" ? "PERMISSION_DENIED" : /^(QQ_NOT_CONNECTED|INVALID_ADMIN_NOTICE|ADMIN_NOTICE_CONFLICT|ADMIN_NOTICE_INBOX_FULL|QQ_API_\d{3,10}|QQ_HTTP_4\d\d)$/.test(res?.message || "") ? res.message : "QQ_SEND_UNCERTAIN";
      record.state = code === "QQ_SEND_UNCERTAIN" ? "uncertain" : "failed";
      record.code = code;
      try {
        await saveAdminNotices();
      } catch {
      }
      throw fault2(code, adminNoticeErrorMessage(code));
    }
    if (res.result?.sent !== true || typeof res.result?.messageId !== "string" || !res.result.messageId.trim()) {
      record.state = "uncertain";
      record.code = "QQ_SEND_UNCERTAIN";
      try {
        await saveAdminNotices();
      } catch {
      }
      throw fault2("QQ_SEND_UNCERTAIN", adminNoticeErrorMessage("QQ_SEND_UNCERTAIN"));
    }
    record.state = "sent";
    record.messageId = res.result.messageId.trim();
    if (typeof res.result?.timestamp === "string" && res.result.timestamp) record.timestamp = res.result.timestamp;
    try {
      await saveAdminNotices();
    } catch {
    }
    return formatResult(false, record);
  }
  var bootError = null;
  var checkedAt = null;
  var proactiveError = null;
  var wakeupError = null;
  var lastHandoffSweepAt = 0;
  var HANDOFF_SWEEP_MS = 15 * 60 * 1e3;
  async function sweepHandoffs(force = false) {
    const now = Date.now();
    if (!force && now - lastHandoffSweepAt < HANDOFF_SWEEP_MS) return;
    lastHandoffSweepAt = now;
    try {
      await cindy.node.request({ method: "qq/sweep-handoff", params: {}, timeoutMs: 3e4 });
    } catch {
    }
  }
  var snapshot = () => ({ ...controller.snapshot(), lanDownload: lanStatus, bootError, checkedAt, proactiveMessages: proactive.snapshot(), proactiveError, wakeupNotice: wakeupNotice.snapshot(), wakeupError });
  function failBoot(error2, message) {
    bootError = { code: error2.code || "BOOT_FAILED", message };
    checkedAt = Date.now();
    channel.postMessage({ type: "boot-error", error: bootError });
    channel.postMessage({ type: "snapshot", snapshot: snapshot() });
  }
  var ready = (async () => {
    if (typeof cindy.targets?.send !== "function") throw fault2("HOST_UNSUPPORTED", "\u5F53\u524D Cindy \u7F3A\u5C11\u9879\u76EE\u6295\u9012\u63A5\u53E3\u3002");
    const raw = await (await fetch("/kv")).json(), config = fleetConfig(raw, { enforceSizeLimit: false });
    if (raw.schema !== 3) {
      if (await rawIO.read("config-legacy-1.5.1.json") === null) await rawIO.write("config-legacy-1.5.1.json", JSON.stringify(raw));
      const saved = await fetch("/kv", { method: "PUT", body: JSON.stringify(config) });
      if (!saved.ok) throw fault2("CONFIG_SAVE_FAILED", "\u65E7\u914D\u7F6E\u8F6C\u6362\u540E\u65E0\u6CD5\u4FDD\u5B58\u3002");
    }
    const previousSessions = await readState("qq-source-session-compat.json");
    if (previousSessions) {
      if (previousSessions.schema !== 1 || !Array.isArray(previousSessions.sessionIds) || previousSessions.sessionIds.length > 1e4 || previousSessions.sessionIds.some((id) => typeof id !== "string" || !id || id.length > 160)) throw fault2("STATE_INVALID", "\u539F QQ \u4F1A\u8BDD\u6743\u9650\u8BB0\u5F55\u635F\u574F\uFF0C\u8BF7\u4FDD\u7559\u6570\u636E\u5E76\u8054\u7CFB\u4F5C\u8005\u3002");
      for (const id of previousSessions.sessionIds) migratedQQSessions.add(id);
    }
    const prior = await sourceStore.read();
    if (prior) {
      if (prior.schema !== 1 || !Array.isArray(prior.sessionIds) || prior.sessionIds.length > 1e4 || prior.sessionIds.some((id) => typeof id !== "string" || !id || id.length > 160)) throw fault2("STATE_INVALID", "\u7FA4\u8BF7\u6C42\u6765\u6E90\u8BB0\u5F55\u635F\u574F\u3002");
      for (const id of prior.sessionIds) migratedQQSessions.add(id);
    }
    for (const id of ["bot1", "bot2", "bot3", "bot4"]) {
      const legacy = await readState(id === "bot1" ? "bridge-state.json" : "bridge-state-" + id + ".json");
      if (legacy) {
        if (![1, 2, 3].includes(legacy.schema) || !Array.isArray(legacy.jobs) || legacy.histories !== void 0 && !Array.isArray(legacy.histories)) throw fault2("STATE_UNSUPPORTED", "\u65E7\u6765\u6E90\u6570\u636E\u4E0D\u517C\u5BB9\uFF0C\u672A\u6E05\u7A7A\u3002");
        for (const item of [...legacy.jobs, ...legacy.histories || []]) if (item.taskId) {
          if (typeof item.taskId !== "string" || item.taskId.length > 160) throw fault2("STATE_INVALID", "\u65E7\u6765\u6E90\u8EAB\u4EFD\u635F\u574F\u3002");
          migratedQQSessions.add(item.taskId);
        }
      }
    }
    await sourceStore.write({ schema: 1, sessionIds: [...migratedQQSessions] });
    await controller.init();
    for (const b of controller.controllers.values()) for (const j of b.jobs) if (j.taskId) migratedQQSessions.add(j.taskId);
    await sourceStore.write({ schema: 1, sessionIds: [...migratedQQSessions] });
    sourcesReady = true;
    try {
      await usageLedger.init();
      for (const [botId, b] of controller.controllers) {
        const slotIdentities = usageLedger.slotIdentities(botId);
        let hasUnverifiableGroupHistory = false;
        const cfgBot = config.bots.find((item) => item.id === botId);
        if (cfgBot && typeof cfgBot.appId === "string" && /^\d{4,30}$/.test(cfgBot.appId)) slotIdentities.add(cfgBot.appId + ":" + (cfgBot.sandbox ? 1 : 0));
        for (const item of b.jobs) if (item.chatType !== "c2c") {
          if (!item.legacy && item.groupId && item.senderId && typeof item.appId === "string" && /^\d{4,30}$/.test(item.appId)) slotIdentities.add(item.appId + ":" + (item.sandbox ? 1 : 0));
          else hasUnverifiableGroupHistory = true;
        }
        for (const hist of b.histories) if (hist.chatType !== "c2c") {
          const histId = b.historyIdentity(hist);
          if (hist.groupId && hist.senderId && histId && /^\d{4,30}$/.test(histId.appId || "")) slotIdentities.add(histId.appId + ":" + (histId.sandbox ? 1 : 0));
          else hasUnverifiableGroupHistory = true;
        }
        const uniqueSlotIdentity = !hasUnverifiableGroupHistory && slotIdentities.size === 1;
        const recoveredIds = [];
        for (const item of b.jobs) {
          if (usageLedger.hasCommittedCommand(item.id)) {
            if (item.commandCommitted !== true) {
              item.commandCommitted = true;
              recoveredIds.push(item.id);
            } else {
              usageLedger.confirmCommittedCommand(item.id, false);
            }
          }
          if (item.chatType !== "c2c" && item.groupId && item.senderId) {
            if (item.taskId) usageLedger.bindSession(item.taskId, { botId, groupId: item.groupId, senderId: item.senderId }, false);
            if (isMemberSourceJob(item)) {
              usageLedger.observeMember(botId, item.groupId, item.senderId, "", Number.isSafeInteger(item.createdAt) ? item.createdAt : 0, false, { appId: item.appId, sandbox: !!item.sandbox }, { migrateLegacyName: uniqueSlotIdentity });
            }
          }
        }
        if (recoveredIds.length) {
          await b.save();
          for (const cmdId of recoveredIds) usageLedger.confirmCommittedCommand(cmdId, false);
        }
        for (const hist of b.histories) if (hist.chatType !== "c2c" && hist.groupId && hist.senderId) {
          if (hist.taskId) usageLedger.bindSession(hist.taskId, { botId, groupId: hist.groupId, senderId: hist.senderId }, false);
          const histId = b.historyIdentity(hist);
          if (histId && /^\d{4,30}$/.test(histId.appId || "")) {
            usageLedger.observeMember(botId, hist.groupId, hist.senderId, "", 0, false, { appId: histId.appId, sandbox: !!histId.sandbox }, { migrateLegacyName: uniqueSlotIdentity });
          }
        }
      }
      if (usageLedger.dirty) await usageLedger.save();
    } catch (error2) {
      usageError = { code: error2.code || "USAGE_STATE_INVALID", message: error2.message || "\u7528\u91CF\u7EDF\u8BA1\u6570\u636E\u65E0\u6CD5\u8BFB\u53D6\u3002" };
    }
    try {
      await wakeupNotice.init(config);
    } catch (error2) {
      wakeupError = { code: error2.code || "WAKEUP_STATE_INVALID", message: error2.message || "\u505C\u673A\u5524\u9192\u72B6\u6001\u65E0\u6CD5\u8BFB\u53D6\uFF0C\u5DF2\u505C\u6B62\u81EA\u52A8\u64AD\u62A5\u3002" };
    }
    await controller.configure(config, void 0, { enforceSizeLimit: false });
    await syncLanConfig();
    checkedAt = Date.now();
    try {
      await proactive.init();
    } catch (error2) {
      proactiveError = { code: error2.code || "PROACTIVE_STATE_INVALID", message: error2.message || "\u4E3B\u52A8\u6D88\u606F\u8BB0\u5F55\u65E0\u6CD5\u8BFB\u53D6\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u6570\u636E\u3002" };
    }
  })().catch((error2) => {
    failBoot(error2, "\u63D2\u4EF6\u542F\u52A8\u81EA\u68C0\u672A\u901A\u8FC7\uFF0C\u8BF7\u68C0\u67E5\u6743\u9650\u6216\u4FDD\u5B58\u7684\u6570\u636E\uFF1B\u4FEE\u590D\u540E\u91CD\u65B0\u542F\u7528\u63D2\u4EF6\u3002");
  });
  var uiRequests = /* @__PURE__ */ new Map();
  setInterval(async () => {
    await ready;
    if (!bootError) {
      try {
        await controller.tick();
      } catch (error2) {
        failBoot(error2, "\u72B6\u6001\u4FDD\u5B58\u5931\u8D25\uFF0C\u5DF2\u505C\u6B62\u53D1\u9001\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u6570\u636E\u3002");
      }
      if (!bootError) {
        try {
          if (lanNeedsSync || controller.config.lanDownload?.enabled !== false && !lanStatus) await syncLanConfig();
          await sweepHandoffs();
          if (!proactiveError) await proactive.prune();
          if (!wakeupError) {
            await wakeupNotice.heartbeat();
            await wakeupNotice.dispatchConnected();
          }
        } catch {
        }
      }
    }
  }, 15e3);
  async function selfCheck() {
    await ready;
    if (!bootError) {
      for (const b of controller.controllers.values()) for (const j of b.jobs) if (!j.legacy && !j.quiet && j.nativeSubmissionUnknown && j.projectId && j.sendKey) {
        try {
          const receipt = await cindy.targets.get({ requestKey: j.sendKey });
          const h = b.talkFor(j);
          const knownTaskId = h?.taskId || b.jobs.find((x) => x !== j && x.talkId === j.talkId && typeof x.taskId === "string" && x.taskId)?.taskId;
          const matchesProject = receipt.target?.kind === "project" && receipt.target.id === j.projectId;
          const matchesTask = receipt.target?.kind === "task" && typeof knownTaskId === "string" && receipt.target.id === knownTaskId && receipt.taskId === knownTaskId;
          if (receipt.found === true && receipt.status === "accepted" && (matchesProject || matchesTask) && typeof receipt.taskId === "string" && receipt.taskId && receipt.taskId.length <= 160) {
            await recordSource(receipt.taskId);
            j.taskId = receipt.taskId;
            j.state = "waiting";
            j.finalEligible = true;
            j.slotReleased = true;
            j.blockMember = false;
            j.nativeSubmissionUnknown = false;
            j.code = "HOST_RECEIPT_RECOVERED";
            delete j.errorDetail;
            if (j.chatType !== "c2c" && j.groupId && j.senderId) void usageLedger.bindSession(receipt.taskId, { botId: b.host.botId || "bot1", groupId: j.groupId, senderId: j.senderId }, true);
            if (h) h.taskId = receipt.taskId;
            await b.save();
          }
        } catch {
        }
      }
      for (const cfg of controller.config.bots) {
        const b = controller.controllers.get(cfg.id);
        if (!cfg.enabled) {
          if (b.connection === "error") await controller.configure(controller.desired, cfg.id);
          continue;
        }
        if (b.connection === "needs_config") continue;
        try {
          const health = await b.host.node("qq/status", { health: true });
          if (health.gateway) b.updateGateway(health.gateway, health.epoch);
          if (health.appId === b.cfg.appId && health.epoch === b.connectionEpoch && ["connected", "connecting"].includes(health.state)) await controller.status({ botId: cfg.id, state: health.state, epoch: health.epoch });
          else await controller.status({ botId: cfg.id, state: "error", code: "NODE_STOPPED", epoch: b.connectionEpoch });
        } catch (error2) {
          await controller.status({ botId: cfg.id, state: ["PERMISSION_DENIED", "QQ_SECRET_REQUIRED"].includes(error2.code) ? "needs_config" : "error", code: error2.code || "NODE_REQUEST_FAILED", epoch: b.connectionEpoch });
        }
      }
      await syncLanConfig();
      await sweepHandoffs(true);
      if (!proactiveError) {
        try {
          await proactive.prune();
        } catch {
        }
      }
      await controller.tick();
      if (!wakeupError) {
        try {
          await wakeupNotice.heartbeat({ forcePersist: true });
          await wakeupNotice.dispatchConnected();
        } catch {
        }
      }
    }
    checkedAt = Date.now();
    return snapshot();
  }
  ready.then(async () => {
    try {
      await selfCheck();
    } catch (error2) {
      failBoot(error2, "\u542F\u52A8\u540E\u7684\u81EA\u68C0\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u6743\u9650\u548C\u4FDD\u5B58\u7684\u6570\u636E\u3002");
    }
    channel.postMessage({ type: "snapshot", snapshot: snapshot() });
  });
  channel.onmessage = async (event) => {
    const msg = event.data;
    if (!msg || msg.type !== "ui-request" || typeof msg.id !== "string") return;
    if (uiRequests.has(msg.id)) {
      channel.postMessage(await uiRequests.get(msg.id));
      return;
    }
    const run = (async () => {
      try {
        let data;
        if (msg.action === "targets") data = await cindy.targets.list({ targetKind: "project" });
        else {
          await ready;
          if (msg.action === "snapshot") data = snapshot();
          else if (msg.action === "self-check") data = await selfCheck();
          else {
            if (bootError) throw fault2(bootError.code, bootError.message);
            if (msg.action === "reload") {
              await controller.configure(await (await fetch("/kv")).json(), msg.botId);
              await syncLanConfig();
              data = snapshot();
            } else if (msg.action === "quiet-prepare") {
              const group = controller.config.bots.find((b) => b.id === msg.botId)?.groups.find((g) => g.groupOpenid === msg.groupId);
              if (!group?.projectId || !group.route) throw fault2("GROUP_CONFIG_REQUIRED", "\u8BF7\u5148\u4E3A\u7FA4\u9009\u62E9\u9879\u76EE\u548C\u6A21\u578B\u3002");
              if (!["follow", "ask", "auto", "bypassPermissions"].includes(msg.permission)) throw fault2("BOT_CONFIG_INVALID", "\u9759\u9ED8\u4EFB\u52A1\u6743\u9650\u65E0\u6548\u3002");
              const imProject = await quietProject(group.projectId);
              if (msg.permission === "follow") data = {};
              else {
                if (typeof cindy.tasks.confirmImPermission !== "function") throw fault2("QUIET_UNAVAILABLE", "\u5F53\u524D Cindy \u4E0D\u652F\u6301\u786E\u8BA4\u9759\u9ED8\u4EFB\u52A1\u6743\u9650\u3002");
                const confirmation = await cindy.tasks.confirmImPermission({ imProject, permissionMode: msg.permission, conversation: { label: group.label || "QQ \u7FA4", kind: "group" }, ...msg.mobilePageId ? { mobilePageId: msg.mobilePageId } : {} });
                if (confirmation?.granted !== true) throw fault2("CONFIRMATION_REQUIRED", "\u672A\u786E\u8BA4\u6743\u9650\uFF0C\u9759\u9ED8\u8FD0\u884C\u8BBE\u7F6E\u672A\u66F4\u6539\u3002");
                data = confirmation.grant ? { grant: confirmation.grant } : {};
              }
              const current = controller.config.bots.find((b) => b.id === msg.botId)?.groups.find((g) => g.groupOpenid === msg.groupId);
              if (!current || current.projectId !== group.projectId || JSON.stringify(current.route) !== JSON.stringify(group.route)) throw fault2("GROUP_CONFIG_CHANGED", "\u7FA4\u9879\u76EE\u6216\u6A21\u578B\u5DF2\u6539\u53D8\uFF0C\u8BF7\u91CD\u65B0\u8BBE\u7F6E\u9759\u9ED8\u8FD0\u884C\u3002");
            } else if (msg.action === "pick-model") {
              if (typeof cindy.pickModel !== "function") throw fault2("HOST_UNSUPPORTED", "\u5F53\u524D Cindy \u7F3A\u5C11\u7EDF\u4E00\u6A21\u578B\u9009\u62E9\u5668\uFF0C\u8BF7\u5347\u7EA7\u5BA2\u6237\u7AEF\u3002");
              const caps = await (async () => {
                try {
                  return await cindy.tasks?.capabilities?.();
                } catch {
                  return null;
                }
              })();
              data = await cindy.pickModel({ ...caps?.remoteRoutes === true ? { allowRemote: true } : {}, ...msg.initial ? { initial: msg.initial } : {}, ...msg.mobilePageId ? { mobilePageId: msg.mobilePageId } : {} });
            } else if (msg.action === "release-waiting") {
              const b = controller.controllers.get(msg.botId);
              if (!b) throw fault2("BOT_CONFIG_INVALID", "\u673A\u5668\u4EBA\u4E0D\u5B58\u5728\u3002");
              await b.releaseWaiting(msg.requestId);
              data = snapshot();
            } else if (msg.action === "clear-history") {
              await controller.clearHistory(msg.botId);
              data = snapshot();
            } else if (msg.action === "end-group-session") {
              data = { ...await controller.endGroupSession(msg.botId, msg.groupId), snapshot: snapshot() };
            } else if (msg.action === "clear-bot") {
              await controller.clearBot(msg.botId);
              await syncLanConfig();
              data = snapshot();
            } else if (msg.action === "lan-list-files") {
              if (!BOT_IDS.includes(msg.botId) || typeof msg.groupId !== "string" || !CHAT_ID_RE2.test(msg.groupId)) throw fault2("INVALID_LAN_QUERY", "\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
              const limit = Number.isInteger(msg.limit) && msg.limit >= 1 && msg.limit <= 200 ? msg.limit : 200;
              const offset = Number.isInteger(msg.offset) && msg.offset >= 0 ? msg.offset : 0;
              const res = await cindy.node.request({ method: "lan/list", params: { botId: msg.botId, groupOpenid: msg.groupId, limit, offset }, timeoutMs: 15e3 });
              if (!res?.ok) {
                const code = mediaErrorCode(res?.message);
                throw fault2(code, mediaErrorMessage(code));
              }
              data = res.result;
            } else if (msg.action === "lan-delete-file") {
              if (!BOT_IDS.includes(msg.botId) || typeof msg.groupId !== "string" || !CHAT_ID_RE2.test(msg.groupId) || typeof msg.fileId !== "string" || !LAN_FILE_ID_RE.test(msg.fileId)) throw fault2("LAN_FILE_NOT_FOUND", "\u6587\u4EF6\u6216\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
              const res = await cindy.node.request({ method: "lan/delete", params: { botId: msg.botId, groupOpenid: msg.groupId, fileId: msg.fileId }, timeoutMs: 15e3 });
              if (!res?.ok) {
                const code = mediaErrorCode(res?.message);
                throw fault2(code, mediaErrorMessage(code));
              }
              await refreshLanStatus();
              data = { deleted: res.result, snapshot: snapshot() };
            } else if (msg.action === "lan-clear-group") {
              if (!BOT_IDS.includes(msg.botId) || typeof msg.groupId !== "string" || !CHAT_ID_RE2.test(msg.groupId)) throw fault2("INVALID_LAN_QUERY", "\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
              const res = await cindy.node.request({ method: "lan/clear-group", params: { botId: msg.botId, groupOpenid: msg.groupId }, timeoutMs: 15e3 });
              if (!res?.ok) {
                const code = mediaErrorCode(res?.message);
                throw fault2(code, mediaErrorMessage(code));
              }
              await refreshLanStatus();
              data = { cleared: res.result, snapshot: snapshot() };
            } else if (msg.action === "lan-rotate-token") {
              if (!BOT_IDS.includes(msg.botId) || typeof msg.groupId !== "string" || !CHAT_ID_RE2.test(msg.groupId)) throw fault2("INVALID_LAN_QUERY", "\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
              const res = await cindy.node.request({ method: "lan/rotate-token", params: { botId: msg.botId, groupOpenid: msg.groupId }, timeoutMs: 15e3 });
              if (!res?.ok) {
                const code = mediaErrorCode(res?.message);
                throw fault2(code, mediaErrorMessage(code));
              }
              await refreshLanStatus();
              data = { rotated: res.result, snapshot: snapshot() };
            } else if (msg.action === "usage-stats") {
              if (!BOT_IDS.includes(msg.botId)) throw fault2("BOT_CONFIG_INVALID", "\u673A\u5668\u4EBA\u7F16\u53F7\u65E0\u6548\u3002");
              if (usageError) throw fault2(usageError.code, usageError.message);
              const groupId = typeof msg.groupId === "string" && msg.groupId ? msg.groupId : "";
              if (groupId && !CHAT_ID_RE2.test(groupId)) throw fault2("INVALID_USAGE_QUERY", "\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
              const period = ["day", "month", "total"].includes(msg.period) ? msg.period : "total";
              data = { ...usageLedger.ranking(msg.botId, { groupId, period, limit: 200, groupLabels: groupLabelsForBot(msg.botId), includeNamedZero: true }), groups: knownGroupsForBot(msg.botId) };
            } else if (msg.action === "set-member-alias") {
              if (!BOT_IDS.includes(msg.botId)) throw fault2("BOT_CONFIG_INVALID", "\u673A\u5668\u4EBA\u7F16\u53F7\u65E0\u6548\u3002");
              if (usageError) throw fault2(usageError.code, usageError.message);
              const updated = await usageLedger.setAlias(msg.botId, msg.groupId, msg.memberId, msg.alias, botIdentityFor(msg.botId));
              const groupId = typeof msg.filterGroupId === "string" && msg.filterGroupId ? msg.filterGroupId : "";
              const period = ["day", "month", "total"].includes(msg.period) ? msg.period : "total";
              data = { updated, stats: { ...usageLedger.ranking(msg.botId, { groupId, period, limit: 200, groupLabels: groupLabelsForBot(msg.botId), includeNamedZero: true }), groups: knownGroupsForBot(msg.botId) } };
            } else if (msg.action === "group-members") {
              if (!BOT_IDS.includes(msg.botId)) throw fault2("BOT_CONFIG_INVALID", "\u673A\u5668\u4EBA\u7F16\u53F7\u65E0\u6548\u3002");
              if (typeof msg.groupId !== "string" || !CHAT_ID_RE2.test(msg.groupId)) throw fault2("INVALID_MEMBER_QUERY", "\u7FA4\u6807\u8BC6\u65E0\u6548\u3002");
              if (usageError) throw fault2(usageError.code, usageError.message);
              if (!controller.knowsGroup(msg.botId, msg.groupId)) throw fault2("GROUP_NOT_FOUND", "\u8BE5\u7FA4\u4E0D\u5C5E\u4E8E\u6B64\u673A\u5668\u4EBA\u3002");
              data = knownGroupMembersPayload(msg.botId, msg.groupId);
            } else throw fault2("INVALID_UI_REQUEST", "\u4E0D\u652F\u6301\u7684\u64CD\u4F5C\u3002");
          }
        }
        return { type: "ui-response", id: msg.id, ok: true, data };
      } catch (error2) {
        return { type: "ui-response", id: msg.id, ok: false, error: { code: error2.code || "REQUEST_FAILED", message: error2.message || "\u64CD\u4F5C\u672A\u5B8C\u6210\uFF0C\u8BF7\u68C0\u67E5\u63D2\u4EF6\u6743\u9650\u3001\u9879\u76EE\u548C\u6A21\u578B\u914D\u7F6E\u3002" } };
      }
    })();
    uiRequests.set(msg.id, run);
    if (uiRequests.size > 64) uiRequests.delete(uiRequests.keys().next().value);
    channel.postMessage(await run);
  };
  cindy.onHostMessage(async (msg) => {
    await ready;
    if (msg.type === "event" && ["did-approval-start", "did-user-input-start"].includes(msg.name)) {
      const sessionId = msg.data?.sessionId;
      if (sessionId && (quietSubmittingTasks.has(sessionId) || [...controller.controllers.values()].some((b) => b.jobs.some((j) => j.quiet && j.taskId === sessionId && j.finalEligible)))) void warnQuiet();
      return;
    }
    if (msg.type === "event" && msg.name === "did-turn-end" && !bootError && !usageError) {
      const added = await usageLedger.recordTurnEnd(msg.data);
      if (added > 0) channel.postMessage({ type: "usage-updated" });
      return;
    }
    if (msg.type === "event" && msg.name === "did-subagent-usage" && !bootError && !usageError) {
      const added = await usageLedger.recordSubagentUsage(msg.data);
      if (added > 0) channel.postMessage({ type: "usage-updated" });
      return;
    }
    if (msg.type === "event" && msg.name === "node-notification" && !bootError) {
      try {
        if (msg.method === "qq/message") await controller.receive(msg.params);
        else if (msg.method === "qq/status") {
          await controller.status(msg.params);
          if (msg.params?.state === "connected" && !wakeupError) {
            try {
              await wakeupNotice.dispatchConnected(msg.params.botId || "bot1");
            } catch {
            }
          }
        } else if (msg.method === "qq/gateway") controller.gateway(msg.params);
        else if (msg.method === "qq/tick") {
          controller.syncGateways(msg.params?.bots);
          await controller.tick();
          if (lanNeedsSync || controller.config.lanDownload?.enabled !== false && !lanStatus) void syncLanConfig();
          if (!wakeupError) {
            try {
              await wakeupNotice.heartbeat();
              await wakeupNotice.dispatchConnected();
            } catch {
            }
          }
        }
      } catch (error2) {
        failBoot(error2, "\u6D88\u606F\u5904\u7406\u6216\u4FDD\u5B58\u5931\u8D25\uFF0C\u5DF2\u505C\u6B62\u53D1\u9001\uFF0C\u8BF7\u4FDD\u7559\u6570\u636E\u68C0\u67E5\uFF1B\u672A\u81EA\u52A8\u91CD\u53D1\u3002");
      }
    }
    if (msg.type === "event" && msg.name === "node-status" && ["stopped", "crashed"].includes(msg.state) && !bootError) {
      lanNeedsSync = true;
      lanStatus = null;
      await controller.stopped();
      setTimeout(async () => {
        if (!bootError) {
          try {
            await controller.recover();
            await syncLanConfig();
          } catch {
          }
        }
      }, 2e3);
    }
    if (msg.type !== "tool-call") return;
    try {
      let result;
      const args = msg.args || {};
      if (msg.tool === "get_status") {
        const view = snapshot(), caller = args.session_context?.session_id;
        let scope = { kind: "unverified", code: "CALLER_CONTEXT_REQUIRED" };
        if (caller) try {
          scope = await callerScope(caller);
        } catch (error2) {
          scope = { kind: "unverified", code: /^[A-Z][A-Z0-9_]{0,79}$/.test(error2.code || "") ? error2.code : "SOURCE_UNCERTAIN" };
        }
        const isOwner = scope.kind === "owner", isAdmin = scope.kind === "private-admin";
        if (isAdmin) {
          view.bots = [controller.adminView(scope.botId)];
          delete view.config;
          view.lanDownload = scopedLanStatus(scope);
          view.proactiveMessages = (view.proactiveMessages || []).filter((r) => r.botId === scope.botId);
          view.proactiveError = null;
          view.wakeupNotice = wakeupNotice.snapshot(scope);
          view.wakeupError = null;
        } else if (!isOwner) {
          view.bots = view.bots.map((b) => {
            const scoped = scope.kind === "qq-request" ? b.jobs.filter((j) => j.taskId === caller) : [], groups = new Set(scoped.map((j) => j.groupId));
            return { ...b, jobs: scoped, groups: (b.groups || []).filter((g) => groups.has(g.id)), config: { appId: b.config?.appId, enabled: b.config?.enabled, sandbox: b.config?.sandbox }, conversationCount: void 0, gateway: void 0 };
          }).filter((b) => b.jobs.length);
          delete view.config;
          delete view.lanDownload;
          delete view.wakeupNotice;
          delete view.wakeupError;
        }
        result = {
          ...view,
          caller_scope: isAdmin ? { kind: "private-admin", bot_id: scope.botId } : scope,
          config_visibility: isOwner ? "full" : isAdmin ? "scoped" : "not-included",
          ...!isOwner && !isAdmin ? { proactiveMessages: [], proactiveError: null, scope_message: scope.kind === "unverified" ? "\u8C03\u7528\u6765\u6E90\u672A\u6838\u5B9E\uFF0C\u672A\u63D0\u4F9B\u5168\u5C40\u673A\u5668\u4EBA\u914D\u7F6E\uFF1B\u7A7A\u7684\u53EF\u89C1\u8BF7\u6C42\u5217\u8868\u4E0D\u4EE3\u8868\u8D26\u53F7\u6216\u51ED\u8BC1\u88AB\u5220\u9664\u3002" : "\u4EC5\u663E\u793A\u672C\u4EFB\u52A1\u8BF7\u6C42\uFF1B\u672A\u63D0\u4F9B\u5168\u5C40\u673A\u5668\u4EBA\u914D\u7F6E\u3002" } : isAdmin ? { scope_message: "\u4EC5\u663E\u793A\u672C\u673A\u5668\u4EBA\u72B6\u6001\u4E0E\u7FA4\u5217\u8868\uFF1B\u4E0D\u8BFB\u53D6\u6210\u5458\u4F1A\u8BDD\u5386\u53F2\u6216\u5176\u5B83\u673A\u5668\u4EBA\u914D\u7F6E\u3002" } : {},
          hostImageAttachments: await imageSupport().catch(() => false),
          ...isOwner || isAdmin ? { hostTaskCapabilities: await (async () => cindy.tasks?.capabilities?.())().catch(() => null) } : {}
        };
      } else if (bootError) throw fault2(bootError.code, bootError.message);
      else if (msg.tool === "get_question") result = await controller.question(args.request_id, args.session_context?.session_id);
      else if (msg.tool === "reply_to_qq") result = await controller.reply(args.request_id, args.text, args.session_context?.session_id, args);
      else if (msg.tool === "send_group_message") {
        if (proactiveError) throw fault2(proactiveError.code, proactiveError.message);
        result = await proactive.send(args, args.session_context?.session_id, msg.callId);
      } else if (msg.tool === "update_group_settings") result = await updateGroupSettings(args, args.session_context?.session_id);
      else if (msg.tool === "end_group_session") result = await endGroupSession(args, args.session_context?.session_id);
      else if (msg.tool === "get_usage_stats") result = await getUsageStatsTool(args, args.session_context?.session_id);
      else if (msg.tool === "list_group_members") result = await listGroupMembersTool(args, args.session_context?.session_id);
      else if (msg.tool === "publish_lan_file") result = await publishLanFileTool(args, args.session_context?.session_id, msg.callId);
      else if (msg.tool === "list_lan_files") result = await listLanFilesTool(args, args.session_context?.session_id);
      else if (msg.tool === "delete_lan_file") result = await deleteLanFileTool(args, args.session_context?.session_id);
      else if (msg.tool === "notify_private_admin") result = await notifyPrivateAdminTool(args, args.session_context?.session_id);
      else throw fault2("UNKNOWN_TOOL", "\u4E0D\u652F\u6301\u7684\u5DE5\u5177\u3002");
      await cindy.send({ type: "tool-result", callId: msg.callId, ok: true, result });
    } catch (error2) {
      await cindy.send({ type: "tool-result", callId: msg.callId, ok: false, errorCode: error2.code || "QQ_PLUGIN_FAILED", message: error2.message || "\u64CD\u4F5C\u5931\u8D25\uFF0C\u8BF7\u67E5\u770B\u63D2\u4EF6\u8BBE\u7F6E\u3002" });
    }
  });
})();
