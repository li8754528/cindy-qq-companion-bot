// Shared, host-agnostic attachment rules. Main (browser) and Node worker both
// import this module, so it must stay free of node:* built-ins and Electron APIs.

export const MAX_OUTBOUND_ITEMS = 4;
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_FILE_BYTES = 64 * 1024 * 1024;
export const MAX_FILE_NAME_LENGTH = 120;

// Host media refs are content-addressed: cindy-media://blobs/<sha256><ext>.
export const IMAGE_EXTENSIONS = [".png", ".jpg", ".webp", ".gif"];
export const MEDIA_FILE_EXTENSIONS = [".mp4", ".webm", ".mov", ".mp3", ".wav", ".m4a", ".ogg", ".glb"];
export const MEDIA_HASH_RE = /^[a-f0-9]{64}$/;
// Mirrors GHOST_HANDOFF_REF_RE in the Cindy host.
export const HANDOFF_REF_RE = /^handoff:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function fault(code, message) {
  return Object.assign(new Error(message), { code });
}

/** One display-safe file name; never a host path. */
export function sanitizeFileName(value) {
  if (typeof value !== "string") return "file";
  const cleaned = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f/\\]/g, "")
    .trim()
    .slice(0, MAX_FILE_NAME_LENGTH);
  return !cleaned || cleaned === "." || cleaned === ".." ? "file" : cleaned;
}

/**
 * Validate the two host-injected attachment arrays and return a stable
 * catalog. `identity` is content-addressed (sha256 based) so it can be used
 * for request-key conflict detection without persisting names or bytes.
 */
export function outboundCatalog(raw = {}) {
  const attachments = raw?.attachments;
  if (attachments !== undefined && !Array.isArray(attachments)) throw fault("INVALID_MEDIA", "附件清单格式不正确，请重新发送。");
  const handoffInput = raw?.cindy_handoff_files;
  if (handoffInput !== undefined && !Array.isArray(handoffInput)) throw fault("INVALID_MEDIA", "文件交接清单格式不正确，请重新发送。");

  const media = [];
  for (const hash of attachments || []) {
    if (typeof hash !== "string" || !MEDIA_HASH_RE.test(hash)) throw fault("INVALID_MEDIA", "图片或文件交接信息不完整，请重新发送。");
    media.push(hash);
  }
  const handoffs = [];
  for (const file of handoffInput || []) handoffs.push(normalizeHandoff(file));

  if (media.length + handoffs.length > MAX_OUTBOUND_ITEMS) throw fault("INVALID_MEDIA", "单次最多发送 4 个图片或文件，请分批发送。");
  return {
    media,
    handoffs,
    count: media.length + handoffs.length,
    identity: [...media.map(hash => ["media", hash]), ...handoffs.map(file => ["file", file.sha256, file.name])],
  };
}

function normalizeHandoff(file) {
  if (!file || typeof file !== "object" || typeof file.ref !== "string" || !HANDOFF_REF_RE.test(file.ref)) {
    throw fault("INVALID_MEDIA", "文件交接引用无效，请重新发送文件。");
  }
  const size = file.size;
  if (!Number.isSafeInteger(size) || size < 1) throw fault("INVALID_MEDIA", "文件交接信息不完整，请重新发送。");
  if (size > MAX_FILE_BYTES) throw fault("MEDIA_TOO_LARGE", "单个文件不能超过 64 MiB。");
  const sha256 = typeof file.sha256 === "string" ? file.sha256.toLowerCase() : "";
  if (!MEDIA_HASH_RE.test(sha256)) throw fault("INVALID_MEDIA", "文件校验信息不完整，请重新发送。");
  return {
    ref: file.ref,
    name: sanitizeFileName(file.name),
    mimeType: typeof file.mimeType === "string" && file.mimeType.length <= 255 ? file.mimeType : "",
    size,
    sha256,
  };
}

/**
 * Validate the lightweight descriptors returned by qq/prepare-media. Only
 * kind/fileInfo/fileName/bytes/sha256 may cross the process boundary; bytes
 * and file_info never reach the state store.
 */
export function preparedItems(value, expected) {
  if (!Array.isArray(value) || value.length !== expected) throw fault("QQ_UPLOAD_FAILED", "图片或文件准备结果不完整，未发送。");
  return value.map(item => {
    if (!item || typeof item !== "object"
      || (item.kind !== "image" && item.kind !== "file")
      || typeof item.fileInfo !== "string" || !item.fileInfo || item.fileInfo.length > 4096
      || typeof item.fileName !== "string" || !item.fileName || item.fileName.length > MAX_FILE_NAME_LENGTH
      || typeof item.sha256 !== "string" || !MEDIA_HASH_RE.test(item.sha256)
      || !Number.isSafeInteger(item.bytes) || item.bytes < 1 || item.bytes > MAX_FILE_BYTES) {
      throw fault("QQ_UPLOAD_FAILED", "图片或文件准备结果不完整，未发送。");
    }
    return { kind: item.kind, fileInfo: item.fileInfo, fileName: item.fileName, sha256: item.sha256, bytes: item.bytes };
  });
}

/** Map whitespace-only policy switches: missing/unknown config means closed. */
export function outboundPolicy(group) {
  return { allowImages: group?.allowSendImages === true, allowFiles: group?.allowSendFiles === true };
}

/** Per-group LAN file download defaults to enabled unless explicitly turned off. */
export function lanDownloadAllowed(group) {
  return group?.allowLanDownload !== false;
}

/** Private chat (admin) media switches default to open unless explicitly turned off. */
export function privateOutboundPolicy(privateChat) {
  return { allowImages: privateChat?.allowSendImages !== false, allowFiles: privateChat?.allowSendFiles !== false };
}

const MEDIA_CODES = new Set([
  "GROUP_IMAGE_SEND_DISABLED", "GROUP_FILE_SEND_DISABLED",
  "C2C_IMAGE_SEND_DISABLED", "C2C_FILE_SEND_DISABLED",
  "LAN_DOWNLOAD_DISABLED", "GROUP_LAN_DOWNLOAD_DISABLED",
  "LAN_SERVER_UNAVAILABLE", "LAN_PORT_IN_USE", "LAN_PORT_FORBIDDEN",
  "LAN_FILE_NOT_FOUND", "LAN_STORAGE_ERROR", "LAN_QUOTA_EXCEEDED",
  "STORAGE_UNSUPPORTED", "MEDIA_UNAVAILABLE", "HANDOFF_UNAVAILABLE",
  "MEDIA_TOO_LARGE", "INVALID_MEDIA", "QQ_UPLOAD_FAILED", "QQ_UPLOAD_DAILY_LIMIT",
  "PERMISSION_DENIED", "QQ_NOT_CONNECTED",
]);

/** Narrow an untrusted code/message to a controlled error code. */
export function mediaErrorCode(value) {
  if (typeof value !== "string") return "QQ_UPLOAD_FAILED";
  if (MEDIA_CODES.has(value)) return value;
  if (/^QQ_(?:API_\d{3,10}|HTTP_4\d\d|UPLOAD_[A-Z_]+)$/.test(value)) return value;
  return "QQ_UPLOAD_FAILED";
}

export function mediaErrorMessage(code) {
  switch (code) {
    case "GROUP_IMAGE_SEND_DISABLED": return "目标群未开启图片发送，请在插件设置中为该群勾选「允许发送图片」。";
    case "GROUP_FILE_SEND_DISABLED": return "目标群未开启直接发送文件/文档到群；如需让玩家自行下载，请改用 publish_lan_file 发布到本群内网下载区，或在插件设置中为该群勾选「允许发送文件/文档」。";
    case "C2C_IMAGE_SEND_DISABLED": return "私聊未开启图片发送，请在插件设置中为私聊勾选「允许私聊发送图片」。";
    case "C2C_FILE_SEND_DISABLED": return "私聊未开启文件/文档发送，请在插件设置中为私聊勾选「允许私聊发送文件/文档」。";
    case "LAN_DOWNLOAD_DISABLED": return "内网文件下载服务已关闭，请在插件设置中启用「内网文件下载服务」。";
    case "GROUP_LAN_DOWNLOAD_DISABLED": return "目标群已关闭内网文件下载，请在插件设置中为该群勾选「允许内网文件下载（本群隔离）」。";
    case "LAN_SERVER_UNAVAILABLE": return "内网文件下载服务暂不可用，请检查插件设置中的服务状态。";
    case "LAN_PORT_IN_USE": return "内网文件下载端口已被占用，请在插件设置中更换端口。";
    case "LAN_PORT_FORBIDDEN": return "无权监听该内网端口，请在插件设置中更换为 1024–65535 之间的端口。";
    case "LAN_FILE_NOT_FOUND": return "未找到该内网下载文件，可能已过期、已删除或不属于目标群。";
    case "LAN_STORAGE_ERROR": return "内网下载文件写入或读取失败，请检查本机磁盘空间与权限。";
    case "LAN_QUOTA_EXCEEDED": return "本群或全局永久内网下载文件已达容量上限，请先删除旧文件后再发布。";
    case "STORAGE_UNSUPPORTED": return "当前 Cindy 宿主不支持存储读取，图片或文件未发送。";
    case "MEDIA_UNAVAILABLE": return "交接的图片或文件已不可读取，请重新发送。";
    case "HANDOFF_UNAVAILABLE": return "交接的文件已过期或已清理，请重新发送。";
    case "MEDIA_TOO_LARGE": return "单个图片不能超过 20 MiB、文件不能超过 64 MiB，单次最多 4 项。";
    case "INVALID_MEDIA": return "图片或文件交接信息无效，请重新发送。";
    case "QQ_UPLOAD_DAILY_LIMIT": return "QQ 今日上传额度已用完，请明天再试。";
    case "QQ_UPLOAD_FAILED": return "QQ 上传未完成，消息未发送；请稍后重新发送。";
    case "PERMISSION_DENIED": return "Cindy 未批准此机器人的存储读取权限，图片或文件未发送。";
    case "QQ_NOT_CONNECTED": return "机器人连接不可用或已更换，图片或文件未发送。";
    default: return "图片或文件未能发送，请检查群开关与 QQ 权限。";
  }
}
