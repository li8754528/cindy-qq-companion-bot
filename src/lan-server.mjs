// Node-only LAN file preview & download server with strict per-group isolation.
// Files are partitioned on disk by (botId, groupOpenid) scope hash, gated by
// high-entropy per-group portal tokens and single-file pickup codes. Previewable
// types (HTML via opaque-origin sandbox CSP, Excel/CSV/TSV & Markdown rendered
// to safe HTML, plus inline PDF/images/SVG/text) open directly in the browser,
// while ?download=1 forces safe attachment downloads.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { BOT_IDS, DEFAULT_LAN_PORT, DEFAULT_LAN_RETENTION_DAYS } from "./config.mjs";
import { MAX_FILE_BYTES, sanitizeFileName } from "./attachments.mjs";
import { readCatalogItems } from "./outbound-media.mjs";
import { fault } from "./controller.mjs";
import {
  classifyPreviewMode,
  isPreviewableFile,
  inlineMimeFor,
  detectHtmlCharsetFromSample,
  parseSpreadsheetFile,
  renderSpreadsheetPreviewPage,
  renderMarkdownPreviewPage,
  MAX_EXCEL_PREVIEW_BYTES,
  MAX_CSV_PREVIEW_BYTES,
  MAX_MARKDOWN_PREVIEW_BYTES,
} from "./lan-preview.mjs";

const GROUP_ID_RE = /^[A-Za-z0-9_-]{1,160}$/;
const FILE_ID_RE = /^[a-f0-9]{24}$/;
const GROUP_TOKEN_RE = /^[A-Za-z0-9_-]{16,128}$/;
const PICKUP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 unambiguous chars
const PICKUP_RE = /^[A-Z0-9]{8}$/;

export const MAX_FILES_PER_GROUP = 200;
export const MAX_BYTES_PER_GROUP = 1024 * 1024 * 1024; // 1 GiB per group (timed files)
export const MAX_FILES_TOTAL = 1000;
export const MAX_BYTES_TOTAL = 4 * 1024 * 1024 * 1024; // 4 GiB total (timed files)
export const MAX_PERMANENT_FILES_PER_GROUP = 1000;
export const MAX_PERMANENT_BYTES_PER_GROUP = 2 * 1024 * 1024 * 1024; // 2 GiB per group (permanent files)
export const MAX_PERMANENT_FILES_TOTAL = 5000;
export const MAX_PERMANENT_BYTES_TOTAL = 8 * 1024 * 1024 * 1024; // 8 GiB total (permanent files)
const DAY_MS = 24 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_FAILURES = 30;
const MAX_NOTE_LENGTH = 120;
const BUSINESS_ERROR_CODES = new Set([
  "LAN_DOWNLOAD_DISABLED", "GROUP_LAN_DOWNLOAD_DISABLED",
  "LAN_SERVER_UNAVAILABLE", "LAN_PORT_IN_USE", "LAN_PORT_FORBIDDEN",
  "LAN_FILE_NOT_FOUND", "LAN_STORAGE_ERROR", "LAN_QUOTA_EXCEEDED",
  "STORAGE_UNSUPPORTED", "MEDIA_UNAVAILABLE", "HANDOFF_UNAVAILABLE",
  "MEDIA_TOO_LARGE", "INVALID_MEDIA", "PERMISSION_DENIED",
]);

const VIRTUAL_IFACE_RE = /vethernet|wsl|docker|hyper-v|vmware|virtualbox|vbox|loopback|tailscale|zerotier|utun|npcap|bridge|virbr|br-|veth/i;

// Safe downloadable MIME types; HTML/SVG/JS/XML intentionally fall back to
// application/octet-stream so files can never execute in the server origin.
const SAFE_MIME_BY_EXT = {
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".xls": "application/vnd.ms-excel",
  ".xlsm": "application/vnd.ms-excel.sheet.macroEnabled.12",
  ".csv": "text/csv; charset=utf-8",
  ".tsv": "text/tab-separated-values; charset=utf-8",
  ".pdf": "application/pdf",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".doc": "application/msword",
  ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".zip": "application/zip",
  ".gz": "application/gzip",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

export function safeDownloadMime(fileName) {
  const ext = path.extname(String(fileName || "")).toLowerCase();
  return SAFE_MIME_BY_EXT[ext] || "application/octet-stream";
}

export function defaultLanStorageDir() {
  const override = typeof process.env.QQ_COMPANION_LAN_DIR === "string" ? process.env.QQ_COMPANION_LAN_DIR.trim() : "";
  if (override) return path.resolve(override);
  if (process.platform === "win32" && typeof process.env.LOCALAPPDATA === "string" && process.env.LOCALAPPDATA.trim()) {
    return path.join(process.env.LOCALAPPDATA.trim(), "qq-companion-bot", "lan-downloads");
  }
  return path.join(os.homedir(), ".qq-companion-bot", "lan-downloads");
}

export function scopeKeyOf(botId, groupOpenid) {
  return `${botId}:${groupOpenid}`;
}

export function scopeHashOf(botId, groupOpenid) {
  return createHash("sha256").update(JSON.stringify([botId, groupOpenid])).digest("hex").slice(0, 32);
}

export function formatPickupCode(code) {
  const clean = normalizePickupCode(code);
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean;
}

export function normalizePickupCode(raw) {
  return String(raw || "").replace(/[\s-]+/g, "").toUpperCase();
}

function isPrivateRfc1918(ip) {
  return /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
}

export function detectLanAddresses(getInterfaces = () => os.networkInterfaces()) {
  let raw;
  try { raw = getInterfaces() || {}; } catch { raw = {}; }
  const candidates = [];
  for (const [name, list] of Object.entries(raw)) {
    if (!Array.isArray(list)) continue;
    for (const item of list) {
      if (!item || item.internal) continue;
      const family = typeof item.family === "number" ? (item.family === 4 ? "IPv4" : "") : item.family;
      if (family !== "IPv4") continue;
      if (typeof item.address !== "string" || !item.address || item.address.startsWith("127.") || item.address.startsWith("169.254.")) continue;
      candidates.push({
        name,
        address: item.address,
        virtual: VIRTUAL_IFACE_RE.test(name),
        private: isPrivateRfc1918(item.address),
      });
    }
  }
  candidates.sort((a, b) => {
    if (a.virtual !== b.virtual) return a.virtual ? 1 : -1;
    if (a.private !== b.private) return a.private ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return {
    preferredIp: candidates[0]?.address || "127.0.0.1",
    lanIpUnavailable: candidates.length === 0,
    candidates: candidates.map(({ name, address, virtual }) => ({ name, address, virtual })),
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(ms) {
  const d = new Date(ms);
  const pad = v => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatRemaining(expiresAt, now) {
  if (expiresAt === null || expiresAt === undefined) return "永久有效";
  const left = expiresAt - now;
  if (left <= 0) return "即将过期";
  const hours = Math.ceil(left / (60 * 60 * 1000));
  if (hours < 24) return `剩余 ${hours} 小时`;
  return `剩余 ${Math.ceil(left / DAY_MS)} 天`;
}

function fileBadge(fileName) {
  const ext = path.extname(String(fileName || "")).toLowerCase().replace(/^\./, "");
  if (["xlsx", "xls", "xlsm", "csv", "tsv"].includes(ext)) return { tag: ext.toUpperCase(), cls: "badge-excel" };
  if (["html", "htm"].includes(ext)) return { tag: "HTML", cls: "badge-html" };
  if (["md", "markdown"].includes(ext)) return { tag: "MD", cls: "badge-md" };
  if (ext === "pdf") return { tag: "PDF", cls: "badge-pdf" };
  if (["zip", "gz", "7z", "rar"].includes(ext)) return { tag: ext.toUpperCase(), cls: "badge-zip" };
  if (["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "ico"].includes(ext)) return { tag: ext.toUpperCase(), cls: "badge-img" };
  return { tag: (ext || "FILE").slice(0, 5).toUpperCase(), cls: "badge-other" };
}

function contentDisposition(fileName, mode = "attachment") {
  const clean = sanitizeFileName(fileName);
  const ext = path.extname(clean).replace(/[^A-Za-z0-9.]/g, "").slice(0, 16);
  const stem = clean.slice(0, clean.length - path.extname(clean).length).replace(/[^A-Za-z0-9._-]/g, "_").replace(/_+/g, "_").slice(0, 60) || "download";
  const fallback = `${stem}${ext}`;
  const encoded = encodeURIComponent(clean).replace(/['()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  const disposition = mode === "inline" ? "inline" : "attachment";
  return `${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

function safeNote(value) {
  if (typeof value !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NOTE_LENGTH);
}

function formatHostForUrl(host) {
  if (host.includes(":") && !host.startsWith("[")) return `[${host}]`;
  return host;
}

function safeTokenEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const bufA = Buffer.from(a, "utf8"), bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

const COMMON_CSS = `
*{box-sizing:border-box}
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#ffffff;--text:#1b1f23;--muted:#5c6570;--border:#e1e5ea;--accent:#1677ff;--accent-hover:#0958d9;--excel-bg:#e6f4ea;--excel-fg:#137333;--html-bg:#fff0e6;--html-fg:#c2410c;--md-bg:#e8f0fe;--md-fg:#1967d2;--pdf-bg:#fce8e6;--pdf-fg:#c5221f;--other-bg:#eef2f6;--other-fg:#3c4043;--code-bg:#f0f4f8;--shadow:0 2px 10px rgba(0,0,0,.04)}
@media(prefers-color-scheme:dark){:root{--bg:#121417;--card:#1c2026;--text:#e6edf3;--muted:#8b949e;--border:#30363d;--accent:#4493f8;--accent-hover:#6cb6ff;--excel-bg:#163522;--excel-fg:#7ee787;--html-bg:#3b1f12;--html-fg:#ffb085;--md-bg:#182b49;--md-fg:#79c0ff;--pdf-bg:#3c191a;--pdf-fg:#ffa198;--other-bg:#262c36;--other-fg:#c9d1d9;--code-bg:#22272e;--shadow:none}}
body{margin:0;padding:24px 16px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--text);line-height:1.55}
main{max-width:860px;margin:0 auto}
.card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:20px;box-shadow:var(--shadow)}
h1{margin:0 0 6px;font-size:22px}
.muted{color:var(--muted);font-size:13px;margin:0}
.header{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:16px}
.toolbar{display:flex;gap:10px;align-items:center;margin:14px 0 18px;flex-wrap:wrap}
input[type=text],input[type=search]{flex:1 1 220px;min-width:0;padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:var(--bg);color:var(--text);font:inherit}
button,.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:9px 15px;border-radius:10px;border:1px solid var(--border);background:var(--card);color:var(--text);font:inherit;font-weight:600;text-decoration:none;cursor:pointer;white-space:nowrap}
.btn-primary{background:var(--accent);border-color:var(--accent);color:#fff}
.btn-primary:hover{background:var(--accent-hover)}
.file-list{display:grid;gap:10px}
.file-row{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:14px 16px;border:1px solid var(--border);border-radius:12px;background:var(--card);flex-wrap:wrap}
.file-main{display:flex;align-items:flex-start;gap:12px;min-width:0;flex:1 1 280px}
.badge{flex:none;font-size:11px;font-weight:700;padding:4px 8px;border-radius:7px;letter-spacing:.3px;margin-top:2px}
.badge-excel{background:var(--excel-bg);color:var(--excel-fg)}
.badge-html{background:var(--html-bg);color:var(--html-fg)}
.badge-md{background:var(--md-bg);color:var(--md-fg)}
.badge-pdf{background:var(--pdf-bg);color:var(--pdf-fg)}
.badge-zip,.badge-img,.badge-other{background:var(--other-bg);color:var(--other-fg)}
.file-actions{display:flex;align-items:center;gap:8px;flex:none}
.file-info{min-width:0;flex:1}
.file-name{font-weight:650;font-size:15px;word-break:break-all}
.file-meta{font-size:12px;color:var(--muted);margin-top:3px;display:flex;flex-wrap:wrap;gap:6px 12px}
.file-note{font-size:13px;margin-top:4px;color:var(--text);word-break:break-word}
.code-pill{display:inline-block;padding:1px 7px;border-radius:6px;background:var(--code-bg);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;font-weight:600;letter-spacing:.5px}
.empty{text-align:center;padding:38px 16px;color:var(--muted)}
footer{margin-top:18px;font-size:12px;color:var(--muted);text-align:center}
.center-card{max-width:460px;margin:48px auto;text-align:center}
.pickup-form{display:flex;gap:10px;margin-top:18px}
.pickup-input{text-align:center;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:18px;letter-spacing:2px;text-transform:uppercase}
@media(max-width:520px){.pickup-form{flex-direction:column}.file-row{flex-direction:column;align-items:stretch}.file-actions{width:100%}.file-actions .btn{flex:1}}
`;

function renderHomePage() {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>QQ 群内网文件服务</title><style>${COMMON_CSS}</style></head>
<body><main><section class="card center-card">
<h1>内网文件预览与下载</h1>
<p class="muted">请输入机器人回复的 8 位提取码打开或下载单个文件（HTML、Excel、Markdown、PDF、图片等支持浏览器直接展示）；如需查看本群文件列表，请打开管理员提供的本群专属页面。</p>
<form id="pickup-form" class="pickup-form" method="GET" action="/c/">
<input id="pickup-code" class="pickup-input" type="text" placeholder="例如 K7M9-P2X4" maxlength="16" autocomplete="off" spellcheck="false" required aria-label="提取码">
<button type="submit" class="btn btn-primary">打开 / 下载</button>
</form>
<p id="pickup-error" class="muted" style="margin-top:12px;color:#d93025" hidden></p>
<footer>各 QQ 群文件彼此严格隔离，首页不列出任何群或文件信息。</footer>
</section></main>
<script>
document.getElementById('pickup-form').addEventListener('submit',function(e){
  e.preventDefault();
  var raw=(document.getElementById('pickup-code').value||'').replace(/[\\s-]+/g,'').toUpperCase();
  var err=document.getElementById('pickup-error');
  if(!/^[A-Z0-9]{8}$/.test(raw)){err.textContent='请输入有效的 8 位字母数字提取码。';err.hidden=false;return;}
  err.hidden=true;
  window.location.href='/c/'+encodeURIComponent(raw);
});
</script></body></html>`;
}

function renderNotFoundPage(title, detail) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><style>${COMMON_CSS}</style></head>
<body><main><section class="card center-card">
<h1>${escapeHtml(title)}</h1>
<p class="muted" style="margin-top:8px">${escapeHtml(detail)}</p>
<div style="margin-top:18px"><a class="btn" href="/">返回提取码首页</a></div>
</section></main></body></html>`;
}

function renderGroupPortalPage({ groupTitle, token, files, now }) {
  const rowsHtml = files.length
    ? files.map(f => {
        const badge = fileBadge(f.fileName);
        const viewUrl = `/g/${encodeURIComponent(token)}/f/${encodeURIComponent(f.id)}/${encodeURIComponent(f.fileName)}`;
        const dlUrl = `${viewUrl}?download=1`;
        const previewable = isPreviewableFile(f.fileName);
        const searchText = escapeHtml(`${f.fileName} ${f.note || ""} ${formatPickupCode(f.pickupCode)}`.toLowerCase());
        const actionsHtml = previewable
          ? `<div class="file-actions"><a class="btn btn-primary" href="${viewUrl}" target="_blank" rel="noopener">查看</a><a class="btn" href="${dlUrl}" download="${escapeHtml(f.fileName)}">下载</a></div>`
          : `<div class="file-actions"><a class="btn btn-primary" href="${dlUrl}" download="${escapeHtml(f.fileName)}">下载</a></div>`;
        return `<article class="file-row" data-search="${searchText}">
<div class="file-main">
<span class="badge ${badge.cls}">${escapeHtml(badge.tag)}</span>
<div class="file-info">
<div class="file-name">${escapeHtml(f.fileName)}</div>
${f.note ? `<div class="file-note">${escapeHtml(f.note)}</div>` : ""}
<div class="file-meta">
<span>${escapeHtml(formatBytes(f.bytes))}</span>
<span>提取码 <span class="code-pill">${escapeHtml(formatPickupCode(f.pickupCode))}</span></span>
<span>发布于 ${escapeHtml(formatTime(f.createdAt))}</span>
<span>${escapeHtml(formatRemaining(f.expiresAt, now))}</span>
</div>
</div>
</div>
${actionsHtml}
</article>`;
      }).join("\n")
    : `<div class="empty">本群暂无可访问的内网文件。<br>当机器人在群内生成 HTML、Excel 或文档后，刷新本页即可在线查看或下载。</div>`;

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(groupTitle)} · 内网文件列表</title><style>${COMMON_CSS}</style></head>
<body><main><section class="card">
<div class="header">
<div>
<h1>${escapeHtml(groupTitle)} · 内网文件列表</h1>
<p class="muted">当前共 ${files.length} 个有效文件 · 仅展示本群文件，与其他群完全隔离</p>
</div>
<button type="button" class="btn" onclick="location.reload()">刷新列表</button>
</div>
<div class="toolbar">
<input id="filter" type="search" placeholder="按文件名、备注或提取码筛选..." aria-label="筛选文件">
</div>
<div id="list" class="file-list">${rowsHtml}</div>
<footer>本页面仅限当前 QQ 群成员在公司内网使用，请勿外传群专属链接。限时文件到期后将自动清理，永久文件在本地文件未删除前持续有效。</footer>
</section></main>
<script>
var input=document.getElementById('filter');
if(input){input.addEventListener('input',function(){
  var q=(input.value||'').trim().toLowerCase();
  document.querySelectorAll('.file-row').forEach(function(row){
    var text=row.getAttribute('data-search')||'';
    row.style.display=!q||text.indexOf(q)>=0?'':'none';
  });
});}
</script></body></html>`;
}

export class LanFileServer {
  constructor(options = {}) {
    this.storageDir = options.storageDir ? path.resolve(options.storageDir) : defaultLanStorageDir();
    this.now = typeof options.now === "function" ? options.now : () => Date.now();
    this.getInterfaces = typeof options.networkInterfaces === "function" ? options.networkInterfaces : () => os.networkInterfaces();
    this.allowEphemeralPort = options.allowEphemeralPort === true;
    const q = options.quotas && typeof options.quotas === "object" ? options.quotas : {};
    this.maxTimedFilesPerGroup = Number.isInteger(q.maxTimedFilesPerGroup) && q.maxTimedFilesPerGroup > 0 ? q.maxTimedFilesPerGroup : MAX_FILES_PER_GROUP;
    this.maxTimedBytesPerGroup = Number.isInteger(q.maxTimedBytesPerGroup) && q.maxTimedBytesPerGroup > 0 ? q.maxTimedBytesPerGroup : MAX_BYTES_PER_GROUP;
    this.maxTimedFilesTotal = Number.isInteger(q.maxTimedFilesTotal) && q.maxTimedFilesTotal > 0 ? q.maxTimedFilesTotal : MAX_FILES_TOTAL;
    this.maxTimedBytesTotal = Number.isInteger(q.maxTimedBytesTotal) && q.maxTimedBytesTotal > 0 ? q.maxTimedBytesTotal : MAX_BYTES_TOTAL;
    this.maxPermanentFilesPerGroup = Number.isInteger(q.maxPermanentFilesPerGroup) && q.maxPermanentFilesPerGroup > 0 ? q.maxPermanentFilesPerGroup : MAX_PERMANENT_FILES_PER_GROUP;
    this.maxPermanentBytesPerGroup = Number.isInteger(q.maxPermanentBytesPerGroup) && q.maxPermanentBytesPerGroup > 0 ? q.maxPermanentBytesPerGroup : MAX_PERMANENT_BYTES_PER_GROUP;
    this.maxPermanentFilesTotal = Number.isInteger(q.maxPermanentFilesTotal) && q.maxPermanentFilesTotal > 0 ? q.maxPermanentFilesTotal : MAX_PERMANENT_FILES_TOTAL;
    this.maxPermanentBytesTotal = Number.isInteger(q.maxPermanentBytesTotal) && q.maxPermanentBytesTotal > 0 ? q.maxPermanentBytesTotal : MAX_PERMANENT_BYTES_TOTAL;
    this.config = { enabled: true, port: DEFAULT_LAN_PORT, publicHost: "", retentionDays: DEFAULT_LAN_RETENTION_DAYS };
    this.allowedGroups = new Map();
    this.index = { schema: 1, groups: {}, files: [] };
    this.indexLoaded = false;
    this.orphanSweepBlocked = false;
    this.server = null;
    this.listeningPort = null;
    this.state = "disabled"; // 'disabled' | 'running' | 'error'
    this.errorCode = "";
    this.lifecycleChain = Promise.resolve();
    this.writeSeq = 0;
    this.saveTimer = null;
    this.failRates = new Map(); // ip -> number[] timestamps
    // Tracks files written to disk by in-flight publishes before index commit,
    // plus reserved pickup codes across concurrent publishes.
    this.inFlightDiskKeys = new Set();
    this.inFlightPickupCodes = new Set();
  }

  _hasExistingDownloadFiles() {
    const groupsRoot = path.join(this.storageDir, "groups");
    try {
      for (const dirEntry of fs.readdirSync(groupsRoot, { withFileTypes: true })) {
        if (!dirEntry.isDirectory() || !/^[a-f0-9]{32}$/.test(dirEntry.name)) continue;
        const entries = fs.readdirSync(path.join(groupsRoot, dirEntry.name));
        if (entries.some(name => name.endsWith(".bin"))) return true;
      }
      return false;
    } catch {
      return true;
    }
  }

  ensureLoaded() {
    if (this.indexLoaded) return;
    const groupsRoot = path.join(this.storageDir, "groups");
    try {
      fs.mkdirSync(groupsRoot, { recursive: true });
    } catch {
      throw fault("LAN_STORAGE_ERROR", "内网下载存储目录不可访问，请检查本机磁盘与权限。");
    }
    const indexPath = path.join(this.storageDir, "index.json");
    let raw;
    try {
      raw = fs.readFileSync(indexPath, "utf8");
    } catch (err) {
      if (err?.code === "ENOENT") {
        this.orphanSweepBlocked = this._hasExistingDownloadFiles();
        this.index = { schema: 1, groups: {}, files: [], ...(this.orphanSweepBlocked ? { orphanSweepBlocked: true } : {}) };
        this.indexLoaded = true;
        return;
      }
      // Transient I/O or permission errors (e.g. EIO/EACCES) must NOT mark the
      // index loaded or overwrite index.json; a later call will retry cleanly.
      throw fault("LAN_STORAGE_ERROR", "内网下载索引读取失败，请检查本机磁盘与权限。");
    }
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.schema !== 1 || typeof parsed.groups !== "object" || !parsed.groups || !Array.isArray(parsed.files)) {
        throw new Error("Invalid index schema");
      }
      const groups = {};
      for (const [k, g] of Object.entries(parsed.groups)) {
        if (!g || !BOT_IDS.includes(g.botId) || typeof g.groupOpenid !== "string" || !GROUP_ID_RE.test(g.groupOpenid)
          || typeof g.token !== "string" || !GROUP_TOKEN_RE.test(g.token)) continue;
        const expectedKey = scopeKeyOf(g.botId, g.groupOpenid);
        if (k !== expectedKey) continue;
        groups[expectedKey] = {
          botId: g.botId,
          groupOpenid: g.groupOpenid,
          scopeHash: scopeHashOf(g.botId, g.groupOpenid),
          token: g.token,
          label: typeof g.label === "string" ? g.label.slice(0, 60) : "",
          createdAt: Number.isSafeInteger(g.createdAt) ? g.createdAt : this.now(),
          rotatedAt: Number.isSafeInteger(g.rotatedAt) ? g.rotatedAt : this.now(),
        };
      }
      const files = [];
      const seenIds = new Set();
      let skippedFiles = 0;
      for (const f of parsed.files) {
        if (!f || typeof f.id !== "string" || !FILE_ID_RE.test(f.id) || seenIds.has(f.id)
          || !BOT_IDS.includes(f.botId) || typeof f.groupOpenid !== "string" || !GROUP_ID_RE.test(f.groupOpenid)
          || typeof f.pickupCode !== "string" || !PICKUP_RE.test(f.pickupCode)
          || typeof f.fileName !== "string" || !f.fileName
          || !Number.isSafeInteger(f.bytes) || f.bytes < 1 || f.bytes > MAX_FILE_BYTES
          || !Number.isSafeInteger(f.createdAt) || (f.expiresAt !== null && !Number.isSafeInteger(f.expiresAt))) {
          skippedFiles++;
          continue;
        }
        seenIds.add(f.id);
        files.push({
          id: f.id,
          pickupCode: f.pickupCode,
          botId: f.botId,
          groupOpenid: f.groupOpenid,
          scopeHash: scopeHashOf(f.botId, f.groupOpenid),
          fileName: sanitizeFileName(f.fileName),
          mimeType: typeof f.mimeType === "string" ? f.mimeType.slice(0, 255) : "",
          bytes: f.bytes,
          sha256: typeof f.sha256 === "string" && /^[a-f0-9]{64}$/.test(f.sha256) ? f.sha256 : "",
          note: safeNote(f.note),
          requestId: typeof f.requestId === "string" ? f.requestId.slice(0, 160) : "",
          uploadedBy: typeof f.uploadedBy === "string" ? f.uploadedBy.slice(0, 160) : "",
          createdAt: f.createdAt,
          expiresAt: f.expiresAt,
          downloadCount: Number.isSafeInteger(f.downloadCount) && f.downloadCount >= 0 ? f.downloadCount : 0,
        });
      }
      const blocked = parsed.orphanSweepBlocked === true || skippedFiles > 0;
      this.orphanSweepBlocked = blocked;
      this.index = { schema: 1, groups, files, ...(blocked ? { orphanSweepBlocked: true } : {}) };
      this.indexLoaded = true;
    } catch {
      try {
        const backup = path.join(this.storageDir, `index.corrupt.${Date.now()}.json`);
        fs.renameSync(indexPath, backup);
      } catch { /* ignore backup error */ }
      this.orphanSweepBlocked = true;
      this.index = { schema: 1, groups: {}, files: [], orphanSweepBlocked: true };
      this.indexLoaded = true;
    }
  }

  saveIndex() {
    this.ensureLoaded();
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    fs.mkdirSync(path.join(this.storageDir, "groups"), { recursive: true });
    const indexPath = path.join(this.storageDir, "index.json");
    const tmpPath = path.join(this.storageDir, `index.${process.pid}.${++this.writeSeq}.tmp`);
    if (this.orphanSweepBlocked) this.index.orphanSweepBlocked = true;
    else delete this.index.orphanSweepBlocked;
    const payload = JSON.stringify(this.index);
    try {
      fs.writeFileSync(tmpPath, payload, "utf8");
      try {
        fs.renameSync(tmpPath, indexPath);
      } catch {
        fs.copyFileSync(tmpPath, indexPath);
        try { fs.unlinkSync(tmpPath); } catch {}
      }
    } catch {
      try { fs.unlinkSync(tmpPath); } catch {}
      throw fault("LAN_STORAGE_ERROR", "内网下载索引保存失败，请检查本机磁盘空间与权限。");
    }
  }

  scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      try { this.saveIndex(); } catch {}
    }, 500);
    this.saveTimer.unref?.();
  }

  ensureGroupRecord(botId, groupOpenid, label = "") {
    this.ensureLoaded();
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE.test(groupOpenid)) {
      throw fault("INVALID_MEDIA", "目标机器人或群标识无效。");
    }
    const key = scopeKeyOf(botId, groupOpenid);
    let record = this.index.groups[key];
    let dirty = false;
    if (!record) {
      const now = this.now();
      record = {
        botId,
        groupOpenid,
        scopeHash: scopeHashOf(botId, groupOpenid),
        token: randomBytes(24).toString("base64url"),
        label: typeof label === "string" ? label.slice(0, 60) : "",
        createdAt: now,
        rotatedAt: now,
      };
      this.index.groups[key] = record;
      dirty = true;
    } else if (typeof label === "string" && label !== record.label) {
      record.label = label.slice(0, 60);
      dirty = true;
    }
    if (dirty) this.saveIndex();
    return record;
  }

  fileDiskPath(scopeHash, fileId) {
    if (!/^[a-f0-9]{32}$/.test(scopeHash) || !FILE_ID_RE.test(fileId)) {
      throw fault("LAN_FILE_NOT_FOUND", "文件标识无效。");
    }
    const groupDir = path.resolve(this.storageDir, "groups", scopeHash);
    const resolved = path.resolve(groupDir, `${fileId}.bin`);
    if (path.dirname(resolved) !== groupDir) throw fault("LAN_FILE_NOT_FOUND", "文件路径无效。");
    return resolved;
  }

  _statDiskFile(scopeHash, fileId) {
    let target;
    try { target = this.fileDiskPath(scopeHash, fileId); }
    catch { return { state: "missing" }; }
    try {
      const stat = fs.lstatSync(target);
      return stat.isFile() && !stat.isSymbolicLink() ? { state: "present" } : { state: "missing" };
    } catch (err) {
      if (err?.code === "ENOENT" || err?.code === "ENOTDIR") return { state: "missing" };
      return { state: "error", code: err?.code || "UNKNOWN" };
    }
  }

  _isActive(file, now) {
    return file.expiresAt === null || file.expiresAt > now;
  }

  unlinkFileSafe(scopeHash, fileId) {
    try {
      const target = this.fileDiskPath(scopeHash, fileId);
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch { /* best-effort cleanup */ }
  }

  isGroupAccessible(botId, groupOpenid) {
    if (!this.config.enabled || this.state !== "running") return false;
    const policy = this.allowedGroups.get(scopeKeyOf(botId, groupOpenid));
    return !!policy && policy.allowed === true;
  }

  baseUrlInfo() {
    const detected = detectLanAddresses(this.getInterfaces);
    const host = this.config.publicHost || detected.preferredIp;
    const port = this.listeningPort ?? this.config.port;
    const baseUrl = `http://${formatHostForUrl(host)}:${port}`;
    const displayHost = `${formatHostForUrl(host)}:${port}`;
    return { ...detected, host, port, baseUrl, displayHost };
  }

  portalUrlFor(token) {
    return `${this.baseUrlInfo().baseUrl}/g/${encodeURIComponent(token)}/`;
  }

  downloadUrlFor(token, file) {
    return `${this.baseUrlInfo().baseUrl}/g/${encodeURIComponent(token)}/f/${encodeURIComponent(file.id)}/${encodeURIComponent(file.fileName)}`;
  }

  configure(params = {}) {
    const run = this.lifecycleChain.then(() => this._applyConfig(params));
    this.lifecycleChain = run.catch(() => {});
    return run;
  }

  async _applyConfig(params = {}) {
    const enabled = params.enabled !== false;
    const port = Number.isInteger(params.port) && (params.port >= 1024 && params.port <= 65535 || (this.allowEphemeralPort && params.port === 0))
      ? params.port
      : DEFAULT_LAN_PORT;
    const publicHost = typeof params.publicHost === "string" ? params.publicHost.trim().slice(0, 253) : "";
    const retentionDays = Number.isInteger(params.retentionDays) && params.retentionDays >= 0 && params.retentionDays <= 30
      ? params.retentionDays
      : DEFAULT_LAN_RETENTION_DAYS;
    this.config = { enabled, port, publicHost, retentionDays };
    try {
      this.ensureLoaded();
    } catch (err) {
      await this._stopServer();
      this.state = enabled ? "error" : "disabled";
      this.errorCode = enabled ? (BUSINESS_ERROR_CODES.has(err?.code) ? err.code : "LAN_STORAGE_ERROR") : "";
      return this.statusSnapshot();
    }

    const nextGroups = new Map();
    let indexDirty = false;
    for (const g of Array.isArray(params.groups) ? params.groups : []) {
      if (!g || !BOT_IDS.includes(g.botId) || typeof g.groupOpenid !== "string" || !GROUP_ID_RE.test(g.groupOpenid)) continue;
      const key = scopeKeyOf(g.botId, g.groupOpenid);
      const label = typeof g.label === "string" ? g.label.slice(0, 60) : "";
      nextGroups.set(key, { botId: g.botId, groupOpenid: g.groupOpenid, label, allowed: g.allowed !== false });
      const existing = this.index.groups[key];
      if (!existing) {
        const now = this.now();
        this.index.groups[key] = {
          botId: g.botId,
          groupOpenid: g.groupOpenid,
          scopeHash: scopeHashOf(g.botId, g.groupOpenid),
          token: randomBytes(24).toString("base64url"),
          label,
          createdAt: now,
          rotatedAt: now,
        };
        indexDirty = true;
      } else if (existing.label !== label) {
        existing.label = label;
        indexDirty = true;
      }
    }
    this.allowedGroups = nextGroups;
    const portChanged = this.listeningPort !== port && !(this.allowEphemeralPort && port === 0 && this.server);
    this.config = { enabled, port, publicHost, retentionDays };
    if (indexDirty) this.saveIndex();
    this.pruneExpired();

    if (!enabled) {
      await this._stopServer();
      this.state = "disabled";
      this.errorCode = "";
      return this.statusSnapshot();
    }

    if (this.server && this.state === "running" && !portChanged) {
      return this.statusSnapshot();
    }

    await this._stopServer();
    await this._startServer(port);
    return this.statusSnapshot();
  }

  async _startServer(port) {
    const server = http.createServer((req, res) => {
      try {
        this._handleHttp(req, res);
      } catch {
        try {
          if (!res.headersSent) {
            this._setSecurityHeaders(res, false);
            res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
          }
          if (!res.writableEnded) res.end("Internal Server Error");
        } catch {}
      }
    });
    server.requestTimeout = 30000;
    server.headersTimeout = 15000;
    try {
      await new Promise((resolve, reject) => {
        const onError = err => { server.off("listening", onListening); reject(err); };
        const onListening = () => { server.off("error", onError); resolve(); };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, "0.0.0.0");
      });
      server.on("error", () => { /* runtime socket errors handled per-connection */ });
      const addr = server.address();
      this.server = server;
      this.listeningPort = typeof addr === "object" && addr ? addr.port : port;
      this.state = "running";
      this.errorCode = "";
    } catch (err) {
      try { server.close(); } catch {}
      this.server = null;
      this.listeningPort = null;
      this.state = "error";
      this.errorCode = err?.code === "EADDRINUSE" ? "LAN_PORT_IN_USE"
        : err?.code === "EACCES" ? "LAN_PORT_FORBIDDEN"
          : "LAN_SERVER_UNAVAILABLE";
    }
  }

  async _stopServer() {
    const old = this.server;
    this.server = null;
    this.listeningPort = null;
    if (!old) return;
    await new Promise(resolve => {
      try { old.closeAllConnections?.(); } catch {}
      old.close(() => resolve());
    });
  }

  async close() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      try { this.saveIndex(); } catch {}
    }
    const run = this.lifecycleChain.then(() => this._stopServer());
    this.lifecycleChain = run.catch(() => {});
    await run;
    this.state = "disabled";
  }

  _clientIp(req) {
    return req.socket?.remoteAddress || "unknown";
  }

  _isRateLimited(ip) {
    const now = this.now();
    const list = (this.failRates.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
    if (list.length) this.failRates.set(ip, list); else this.failRates.delete(ip);
    return list.length >= RATE_MAX_FAILURES;
  }

  _recordFailure(ip) {
    const now = this.now();
    const list = (this.failRates.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS);
    list.push(now);
    this.failRates.set(ip, list);
    if (this.failRates.size > 512) this.failRates.delete(this.failRates.keys().next().value);
  }

  _findGroupByToken(token) {
    if (typeof token !== "string" || !GROUP_TOKEN_RE.test(token)) return null;
    let matched = null;
    for (const g of Object.values(this.index.groups)) {
      if (safeTokenEqual(g.token, token)) matched = g;
    }
    return matched;
  }

  _setSecurityHeaders(res, isHtml = false) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cache-Control", "no-store");
    if (isHtml) {
      res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
    }
  }

  _sendHtml(res, status, html, headOnly = false) {
    const body = Buffer.from(html, "utf8");
    this._setSecurityHeaders(res, true);
    res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Content-Length": body.length });
    res.end(headOnly ? undefined : body);
  }

  _sendJson(res, status, data, headOnly = false) {
    const body = Buffer.from(JSON.stringify(data), "utf8");
    this._setSecurityHeaders(res, false);
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": body.length });
    res.end(headOnly ? undefined : body);
  }

  _serveFile(req, res, file, { headOnly = false, forceDownload = false, canonicalPath = "" } = {}) {
    let diskPath;
    try { diskPath = this.fileDiskPath(file.scopeHash, file.id); }
    catch { this._sendHtml(res, 404, renderNotFoundPage("文件不可用", "未找到该文件，可能已过期或已被清理。"), headOnly); return; }
    let stat;
    try { stat = fs.lstatSync(diskPath); }
    catch (err) {
      if (err?.code === "ENOENT" || err?.code === "ENOTDIR") {
        const idx = this.index.files.findIndex(f => f.id === file.id);
        if (idx >= 0) {
          this.index.files.splice(idx, 1);
          this.scheduleSave();
        }
      }
      this._sendHtml(res, 404, renderNotFoundPage("文件不可用", "文件已不存在或已被清理。"), headOnly);
      return;
    }
    if (!stat.isFile() || stat.isSymbolicLink()) {
      const idx = this.index.files.findIndex(f => f.id === file.id);
      if (idx >= 0) {
        this.index.files.splice(idx, 1);
        this.scheduleSave();
      }
      this._sendHtml(res, 404, renderNotFoundPage("文件不可用", "文件已不可读取。"), headOnly);
      return;
    }

    const mode = forceDownload ? "download" : classifyPreviewMode(file.fileName);
    const downloadHref = `${canonicalPath}?download=1`;

    if (mode === "excel") {
      const ext = path.extname(file.fileName).toLowerCase();
      const maxBytes = (ext === ".csv" || ext === ".tsv") ? MAX_CSV_PREVIEW_BYTES : MAX_EXCEL_PREVIEW_BYTES;
      let parsed = null;
      let errorReason = "";
      if (stat.size > maxBytes) {
        const mb = Math.round(maxBytes / (1024 * 1024));
        errorReason = `该表格文件超过在线预览上限（${mb} MB），请点击「下载原文件」使用本地软件打开。`;
      } else {
        try {
          const buf = fs.readFileSync(diskPath);
          const result = parseSpreadsheetFile(file.fileName, buf);
          parsed = result.parsed || null;
          errorReason = result.errorReason || "";
        } catch {
          errorReason = "读取表格文件失败，请稍后重试或直接下载原文件。";
        }
      }
      const html = renderSpreadsheetPreviewPage({
        fileName: file.fileName,
        bytes: stat.size,
        note: file.note || "",
        expiresAt: file.expiresAt,
        now: this.now(),
        downloadHref,
        parsed,
        errorReason,
      });
      if (!headOnly) {
        file.downloadCount = (file.downloadCount || 0) + 1;
        this.scheduleSave();
      }
      this._sendHtml(res, 200, html, headOnly);
      return;
    }

    if (mode === "markdown") {
      let buf = null;
      if (stat.size <= MAX_MARKDOWN_PREVIEW_BYTES) {
        try { buf = fs.readFileSync(diskPath); }
        catch {
          this._sendHtml(res, 500, renderNotFoundPage("读取失败", "文件暂时无法读取，请稍后重试。"), headOnly);
          return;
        }
      }
      const html = renderMarkdownPreviewPage({
        fileName: file.fileName,
        bytes: stat.size,
        note: file.note || "",
        expiresAt: file.expiresAt,
        now: this.now(),
        downloadHref,
        buf,
      });
      if (!headOnly) {
        file.downloadCount = (file.downloadCount || 0) + 1;
        this.scheduleSave();
      }
      this._sendHtml(res, 200, html, headOnly);
      return;
    }

    this._setSecurityHeaders(res, false);
    if (mode === "html") {
      // Sandboxed opaque origin (no allow-same-origin) lets interactive HTML/JS
      // reports render natively while preventing any access to the LAN server origin.
      let charset = "utf-8";
      try {
        const sampleLen = Math.min(stat.size, 65536);
        if (sampleLen > 0) {
          const fd = fs.openSync(diskPath, "r");
          try {
            const sample = Buffer.allocUnsafe(sampleLen);
            const n = fs.readSync(fd, sample, 0, sampleLen, 0);
            charset = detectHtmlCharsetFromSample(sample.subarray(0, n), stat.size > n);
          } finally {
            fs.closeSync(fd);
          }
        }
      } catch { /* fall back to utf-8 */ }
      res.setHeader("Content-Security-Policy", "sandbox allow-scripts allow-forms allow-popups allow-downloads");
      res.writeHead(200, {
        "Content-Type": `text/html; charset=${charset}`,
        "Content-Length": stat.size,
        "Content-Disposition": contentDisposition(file.fileName, "inline"),
      });
    } else if (mode === "svg") {
      // Script-disabled sandbox renders vector SVG inline without executing scripts.
      res.setHeader("Content-Security-Policy", "sandbox");
      res.writeHead(200, {
        "Content-Type": "image/svg+xml",
        "Content-Length": stat.size,
        "Content-Disposition": contentDisposition(file.fileName, "inline"),
      });
    } else if (mode === "inline") {
      res.writeHead(200, {
        "Content-Type": inlineMimeFor(file.fileName),
        "Content-Length": stat.size,
        "Content-Disposition": contentDisposition(file.fileName, "inline"),
      });
    } else {
      res.writeHead(200, {
        "Content-Type": safeDownloadMime(file.fileName),
        "Content-Length": stat.size,
        "Content-Disposition": contentDisposition(file.fileName, "attachment"),
      });
    }
    if (headOnly) { res.end(); return; }
    file.downloadCount = (file.downloadCount || 0) + 1;
    this.scheduleSave();
    const stream = fs.createReadStream(diskPath);
    stream.on("error", () => { if (!res.headersSent) res.writeHead(500); res.end(); });
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  }

  _handleHttp(req, res) {
    const method = (req.method || "").toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      this._setSecurityHeaders(res, false);
      res.writeHead(405, { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" });
      res.end(method === "HEAD" ? undefined : "Method Not Allowed");
      return;
    }
    const headOnly = method === "HEAD";
    let pathname, forceDownload = false;
    try {
      const url = new URL(req.url || "/", "http://localhost");
      pathname = url.pathname;
      const dlParam = url.searchParams.get("download");
      forceDownload = dlParam === "1" || dlParam === "true";
    } catch {
      this._sendHtml(res, 400, renderNotFoundPage("请求无效", "请求路径格式不正确。"), headOnly);
      return;
    }

    if (pathname === "/health") {
      this._sendJson(res, 200, { ok: true }, headOnly);
      return;
    }
    if (pathname === "/favicon.ico") {
      this._setSecurityHeaders(res, false);
      res.writeHead(204);
      res.end();
      return;
    }
    if (pathname === "/" || pathname === "") {
      this._sendHtml(res, 200, renderHomePage(), headOnly);
      return;
    }

    const ip = this._clientIp(req);
    const wantsJson = String(req.headers.accept || "").includes("application/json");
    const respond404 = (title, detail) => {
      this._recordFailure(ip);
      if (wantsJson) this._sendJson(res, 404, { ok: false, error: "NOT_FOUND" }, headOnly);
      else this._sendHtml(res, 404, renderNotFoundPage(title, detail), headOnly);
    };

    if (this._isRateLimited(ip)) {
      if (wantsJson) this._sendJson(res, 429, { ok: false, error: "RATE_LIMITED" }, headOnly);
      else this._sendHtml(res, 429, renderNotFoundPage("请求过于频繁", "短时间内失败次数过多，请稍后再试。"), headOnly);
      return;
    }

    try {
      this.ensureLoaded();
    } catch {
      if (wantsJson) this._sendJson(res, 503, { ok: false, error: "LAN_STORAGE_ERROR" }, headOnly);
      else this._sendHtml(res, 503, renderNotFoundPage("服务暂不可用", "内网下载索引暂不可读取，请稍后重试。"), headOnly);
      return;
    }
    this.pruneExpired({ ignoreSaveError: true });
    const now = this.now();

    // 1. Single-file pickup code route: /c/<pickupCode>
    const pickupMatch = /^\/c\/([^/]+)\/?$/.exec(pathname);
    if (pickupMatch) {
      let decoded;
      try { decoded = decodeURIComponent(pickupMatch[1]); } catch { respond404("提取码无效", "提取码格式不正确。"); return; }
      const code = normalizePickupCode(decoded);
      if (!PICKUP_RE.test(code)) { respond404("提取码无效", "请检查 8 位提取码是否输入完整。"); return; }
      const file = this.index.files.find(f => f.pickupCode === code && this._isActive(f, now));
      if (!file || !this.isGroupAccessible(file.botId, file.groupOpenid)) {
        respond404("文件不存在或已过期", "提取码无效、文件已过期，或所在群已关闭内网下载。");
        return;
      }
      this._serveFile(req, res, file, { headOnly, forceDownload, canonicalPath: `/c/${encodeURIComponent(code)}` });
      return;
    }

    // 2. Per-group isolated portal: /g/<groupToken> or /g/<groupToken>/
    const portalMatch = /^\/g\/([^/]+)\/?$/.exec(pathname);
    if (portalMatch) {
      let token;
      try { token = decodeURIComponent(portalMatch[1]); } catch { respond404("链接无效", "群下载链接无效。"); return; }
      const group = this._findGroupByToken(token);
      if (!group || !this.isGroupAccessible(group.botId, group.groupOpenid)) {
        respond404("页面不可用", "群下载链接无效、已重置，或该群未开启内网文件下载。");
        return;
      }
      this._pruneRecords({
        ignoreSaveError: true,
        checkDisk: true,
        groupFilter: f => f.botId === group.botId && f.groupOpenid === group.groupOpenid,
      });
      const files = this.index.files
        .filter(f => f.botId === group.botId && f.groupOpenid === group.groupOpenid && this._isActive(f, now))
        .sort((a, b) => b.createdAt - a.createdAt);
      const policy = this.allowedGroups.get(scopeKeyOf(group.botId, group.groupOpenid));
      const label = (policy?.label || group.label || "").trim();
      const groupTitle = label || `QQ 群 …${group.groupOpenid.slice(-6)}`;
      this._sendHtml(res, 200, renderGroupPortalPage({ groupTitle, token: group.token, files, now }), headOnly);
      return;
    }

    // 3. Per-group isolated JSON file list: /g/<groupToken>/api/files
    const apiMatch = /^\/g\/([^/]+)\/api\/files\/?$/.exec(pathname);
    if (apiMatch) {
      let token;
      try { token = decodeURIComponent(apiMatch[1]); } catch { this._recordFailure(ip); this._sendJson(res, 404, { ok: false, error: "NOT_FOUND" }, headOnly); return; }
      const group = this._findGroupByToken(token);
      if (!group || !this.isGroupAccessible(group.botId, group.groupOpenid)) {
        this._recordFailure(ip);
        this._sendJson(res, 404, { ok: false, error: "NOT_FOUND" }, headOnly);
        return;
      }
      this._pruneRecords({
        ignoreSaveError: true,
        checkDisk: true,
        groupFilter: f => f.botId === group.botId && f.groupOpenid === group.groupOpenid,
      });
      const files = this.index.files
        .filter(f => f.botId === group.botId && f.groupOpenid === group.groupOpenid && this._isActive(f, now))
        .sort((a, b) => b.createdAt - a.createdAt)
        .map(f => ({
          id: f.id,
          fileName: f.fileName,
          bytes: f.bytes,
          note: f.note || "",
          pickupCode: formatPickupCode(f.pickupCode),
          createdAt: f.createdAt,
          expiresAt: f.expiresAt,
          permanent: f.expiresAt === null,
          downloadCount: f.downloadCount || 0,
          previewable: isPreviewableFile(f.fileName),
          downloadPath: `/g/${encodeURIComponent(group.token)}/f/${encodeURIComponent(f.id)}/${encodeURIComponent(f.fileName)}`,
          forceDownloadPath: `/g/${encodeURIComponent(group.token)}/f/${encodeURIComponent(f.id)}/${encodeURIComponent(f.fileName)}?download=1`,
        }));
      this._sendJson(res, 200, { ok: true, files }, headOnly);
      return;
    }

    // 4. Per-group isolated direct file download: /g/<groupToken>/f/<fileId>(/<fileName>)?
    const fileMatch = /^\/g\/([^/]+)\/f\/([^/]+)(?:\/[^/]*)?$/.exec(pathname);
    if (fileMatch) {
      let token, fileId;
      try {
        token = decodeURIComponent(fileMatch[1]);
        fileId = decodeURIComponent(fileMatch[2]);
      } catch {
        respond404("链接无效", "下载链接格式无效。");
        return;
      }
      const group = this._findGroupByToken(token);
      if (!group || !this.isGroupAccessible(group.botId, group.groupOpenid) || !FILE_ID_RE.test(fileId)) {
        respond404("文件不可用", "下载链接无效、已过期，或所在群已关闭内网下载。");
        return;
      }
      // Strict cross-group isolation check: file MUST belong to this exact (botId, groupOpenid).
      const file = this.index.files.find(
        f => f.id === fileId && f.botId === group.botId && f.groupOpenid === group.groupOpenid && this._isActive(f, now),
      );
      if (!file) {
        respond404("文件不可用", "未找到该文件，可能已过期或已被删除。");
        return;
      }
      this._serveFile(req, res, file, {
        headOnly,
        forceDownload,
        canonicalPath: `/g/${encodeURIComponent(group.token)}/f/${encodeURIComponent(file.id)}/${encodeURIComponent(file.fileName)}`,
      });
      return;
    }

    respond404("页面不存在", "请检查内网下载链接是否正确。");
  }

  _generatePickupCode(extraActive = null) {
    const active = new Set(this.index.files.map(f => f.pickupCode));
    for (const code of this.inFlightPickupCodes) active.add(code);
    if (extraActive) for (const code of extraActive) active.add(code);
    for (let attempt = 0; attempt < 64; attempt++) {
      const bytes = randomBytes(8);
      let code = "";
      for (let i = 0; i < 8; i++) code += PICKUP_ALPHABET[bytes[i] & 31];
      if (!active.has(code)) return code;
    }
    throw fault("LAN_STORAGE_ERROR", "无法生成唯一提取码，请稍后重试。");
  }

  _assertPermanentCapacity(botId, groupOpenid, incomingCount, incomingBytes) {
    let groupCount = 0, groupBytes = 0, totalCount = 0, totalBytes = 0;
    for (const f of this.index.files) {
      if (f.expiresAt !== null) continue;
      totalCount++;
      totalBytes += f.bytes;
      if (f.botId === botId && f.groupOpenid === groupOpenid) {
        groupCount++;
        groupBytes += f.bytes;
      }
    }
    if (groupCount + incomingCount > this.maxPermanentFilesPerGroup
      || groupBytes + incomingBytes > this.maxPermanentBytesPerGroup
      || totalCount + incomingCount > this.maxPermanentFilesTotal
      || totalBytes + incomingBytes > this.maxPermanentBytesTotal) {
      throw fault("LAN_QUOTA_EXCEEDED", "本群或全局永久内网下载文件已达容量上限，请先删除旧文件后再发布。");
    }
  }

  _assertWritableScope(botId, groupOpenid, { requireRegistered = false } = {}) {
    if (!this.config.enabled) throw fault("LAN_DOWNLOAD_DISABLED", "内网文件下载服务已关闭，请在插件设置中启用。");
    if (this.state !== "running") throw fault(this.errorCode || "LAN_SERVER_UNAVAILABLE", "内网文件下载服务未在运行，请检查插件设置中的端口与服务状态。");
    const policy = this.allowedGroups.get(scopeKeyOf(botId, groupOpenid));
    if (requireRegistered ? (!policy || policy.allowed !== true) : (policy && policy.allowed === false)) {
      throw fault("GROUP_LAN_DOWNLOAD_DISABLED", "目标群已关闭内网文件下载。");
    }
    return policy;
  }

  _enforceQuotas(botId, groupOpenid, protectedIds = new Set()) {
    let changed = false;
    const evictFrom = (filterFn, maxCount, maxBytes) => {
      // Timed-file quotas only count and evict timed files; permanent files have
      // their own capacity guard and are never auto-evicted or counted here.
      const matching = this.index.files
        .filter(f => f.expiresAt !== null && filterFn(f))
        .sort((a, b) => a.createdAt - b.createdAt);
      let count = matching.length;
      let totalBytes = matching.reduce((sum, f) => sum + f.bytes, 0);
      const dropIds = new Set();
      for (const f of matching) {
        if (count <= maxCount && totalBytes <= maxBytes) break;
        if (protectedIds.has(f.id)) continue;
        dropIds.add(f.id);
        count--;
        totalBytes -= f.bytes;
        this.unlinkFileSafe(f.scopeHash, f.id);
      }
      if (dropIds.size) {
        this.index.files = this.index.files.filter(f => !dropIds.has(f.id));
        changed = true;
      }
    };
    evictFrom(f => f.botId === botId && f.groupOpenid === groupOpenid, this.maxTimedFilesPerGroup, this.maxTimedBytesPerGroup);
    evictFrom(() => true, this.maxTimedFilesTotal, this.maxTimedBytesTotal);
    return changed;
  }

  _pruneRecords({ ignoreSaveError = false, checkDisk = false, groupFilter = null } = {}) {
    this.ensureLoaded();
    const now = this.now();
    const kept = [];
    let removed = 0;
    let ioErrors = 0;
    for (const f of this.index.files) {
      if (f.expiresAt !== null && f.expiresAt <= now) {
        this.unlinkFileSafe(f.scopeHash, f.id);
        removed++;
        continue;
      }
      if (checkDisk && (!groupFilter || groupFilter(f))) {
        const st = this._statDiskFile(f.scopeHash, f.id);
        if (st.state === "missing") {
          removed++;
          continue;
        }
        if (st.state === "error") {
          ioErrors++;
        }
      }
      kept.push(f);
    }
    if (removed > 0) {
      this.index.files = kept;
      if (ignoreSaveError) {
        try { this.saveIndex(); } catch { this.scheduleSave(); }
      } else {
        this.saveIndex();
      }
    }
    return { removed, ioErrors };
  }

  pruneExpired({ ignoreSaveError = false, checkDisk = false, groupFilter = null } = {}) {
    return this._pruneRecords({ ignoreSaveError, checkDisk, groupFilter }).removed;
  }

  sweep() {
    try {
      this.ensureLoaded();
    } catch {
      return { expired: 0, orphans: 0 };
    }
    const { removed: expired, ioErrors } = this._pruneRecords({ ignoreSaveError: true, checkDisk: true });
    if (ioErrors > 0 || this.orphanSweepBlocked) {
      // Never run orphan deletion after transient stat errors or index recovery.
      return { expired, orphans: 0 };
    }
    const validKeys = new Set(this.index.files.map(f => `${f.scopeHash}/${f.id}.bin`));
    for (const key of this.inFlightDiskKeys) validKeys.add(key);
    let orphans = 0;
    const groupsRoot = path.join(this.storageDir, "groups");
    try {
      for (const dirEntry of fs.readdirSync(groupsRoot, { withFileTypes: true })) {
        if (!dirEntry.isDirectory() || !/^[a-f0-9]{32}$/.test(dirEntry.name)) continue;
        const dirPath = path.join(groupsRoot, dirEntry.name);
        for (const fileEntry of fs.readdirSync(dirPath, { withFileTypes: true })) {
          if (!fileEntry.isFile()) continue;
          const rel = `${dirEntry.name}/${fileEntry.name}`;
          if (!validKeys.has(rel)) {
            try { fs.unlinkSync(path.join(dirPath, fileEntry.name)); orphans++; } catch {}
          }
        }
      }
    } catch { /* best-effort orphan sweep */ }
    return { expired, orphans };
  }

  publishBuffers({ botId, groupOpenid, groupLabel = "", items = [], note = "", retentionDays, requestId = "", uploadedBy = "" }) {
    this.ensureLoaded();
    if (!this.config.enabled) throw fault("LAN_DOWNLOAD_DISABLED", "内网文件下载服务已关闭，请在插件设置中启用。");
    if (this.state !== "running") throw fault(this.errorCode || "LAN_SERVER_UNAVAILABLE", "内网文件下载服务未在运行，请检查插件设置中的端口与服务状态。");
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE.test(groupOpenid)) {
      throw fault("INVALID_MEDIA", "目标机器人或群标识无效。");
    }
    const policy = this.allowedGroups.get(scopeKeyOf(botId, groupOpenid));
    if (policy && policy.allowed === false) {
      throw fault("GROUP_LAN_DOWNLOAD_DISABLED", "目标群已关闭内网文件下载。");
    }
    if (!Array.isArray(items) || items.length === 0) throw fault("INVALID_MEDIA", "没有可发布的文件。");

    // Ensure the group is registered as accessible (if a brand-new group was just observed).
    if (!policy) {
      this.allowedGroups.set(scopeKeyOf(botId, groupOpenid), { botId, groupOpenid, label: groupLabel, allowed: true });
    }
    const group = this.ensureGroupRecord(botId, groupOpenid, groupLabel || policy?.label || "");
    const effectiveDays = Number.isInteger(retentionDays) && retentionDays >= 0 && retentionDays <= 30
      ? retentionDays
      : this.config.retentionDays;
    const now = this.now();
    const expiresAt = effectiveDays === 0 ? null : now + effectiveDays * DAY_MS;
    const cleanNote = safeNote(note);
    const groupDir = path.join(this.storageDir, "groups", group.scopeHash);

    const created = [];
    const writtenDiskPaths = [];
    const trackedDiskKeys = [];
    const trackedCodes = [];
    try {
      if (effectiveDays === 0) {
        const incomingBytes = items.reduce((sum, item) => sum + (Buffer.isBuffer(item?.buffer) ? item.buffer.length : 0), 0);
        this._assertPermanentCapacity(botId, groupOpenid, items.length, incomingBytes);
      }
      fs.mkdirSync(groupDir, { recursive: true });
      for (const item of items) {
        if (!item || !Buffer.isBuffer(item.buffer) || item.buffer.length < 1 || item.buffer.length > MAX_FILE_BYTES) {
          throw fault("INVALID_MEDIA", "文件内容为空或超过 64 MiB 上限。");
        }
        const fileId = randomBytes(12).toString("hex");
        const pickupCode = this._generatePickupCode();
        this.inFlightPickupCodes.add(pickupCode);
        trackedCodes.push(pickupCode);
        const fileName = sanitizeFileName(item.fileName);
        const sha256 = typeof item.sha256 === "string" && /^[a-f0-9]{64}$/.test(item.sha256)
          ? item.sha256
          : createHash("sha256").update(item.buffer).digest("hex");
        const diskPath = this.fileDiskPath(group.scopeHash, fileId);
        const diskKey = `${group.scopeHash}/${fileId}.bin`;
        const tmpName = `${fileId}.bin.${process.pid}.${++this.writeSeq}.tmp`;
        const tmpKey = `${group.scopeHash}/${tmpName}`;
        const tmpPath = path.join(groupDir, tmpName);
        this.inFlightDiskKeys.add(diskKey);
        this.inFlightDiskKeys.add(tmpKey);
        trackedDiskKeys.push(diskKey, tmpKey);
        fs.writeFileSync(tmpPath, item.buffer);
        try { fs.renameSync(tmpPath, diskPath); }
        catch {
          fs.copyFileSync(tmpPath, diskPath);
          try { fs.unlinkSync(tmpPath); } catch {}
        }
        writtenDiskPaths.push(diskPath);
        const record = {
          id: fileId,
          pickupCode,
          botId,
          groupOpenid,
          scopeHash: group.scopeHash,
          fileName,
          mimeType: typeof item.mimeType === "string" ? item.mimeType.slice(0, 255) : safeDownloadMime(fileName),
          bytes: item.buffer.length,
          sha256,
          note: cleanNote,
          requestId: typeof requestId === "string" ? requestId.slice(0, 160) : "",
          uploadedBy: typeof uploadedBy === "string" ? uploadedBy.slice(0, 160) : "",
          createdAt: now,
          expiresAt,
          downloadCount: 0,
        };
        created.push(record);
      }
      // Re-verify scope, permanent capacity, and disk presence of every newly written file before commit.
      this._assertWritableScope(botId, groupOpenid, { requireRegistered: true });
      if (effectiveDays === 0) {
        const batchBytes = created.reduce((sum, r) => sum + r.bytes, 0);
        this._assertPermanentCapacity(botId, groupOpenid, created.length, batchBytes);
      }
      for (const rec of created) {
        if (this._statDiskFile(rec.scopeHash, rec.id).state !== "present") {
          throw fault("LAN_STORAGE_ERROR", "发布期间本地文件丢失或不可读取，已回滚本次发布。");
        }
      }
      const createdIds = new Set(created.map(r => r.id));
      for (const rec of created) this.index.files.push(rec);
      this.pruneExpired();
      if (effectiveDays !== 0) {
        this._enforceQuotas(botId, groupOpenid, createdIds);
      }
      this.saveIndex();
    } catch (err) {
      const createdIds = new Set(created.map(r => r.id));
      this.index.files = this.index.files.filter(f => !createdIds.has(f.id));
      for (const p of writtenDiskPaths) { try { fs.unlinkSync(p); } catch {} }
      if (BUSINESS_ERROR_CODES.has(err?.code)) throw err;
      throw fault("LAN_STORAGE_ERROR", "保存内网下载文件失败，请检查本机磁盘空间与权限。");
    } finally {
      for (const k of trackedDiskKeys) this.inFlightDiskKeys.delete(k);
      for (const c of trackedCodes) this.inFlightPickupCodes.delete(c);
    }

    return this._commitPublished(botId, groupOpenid, group, effectiveDays, created);
  }

  /**
   * Stream each catalog item from Cindy storage directly to disk one at a time,
   * dropping each buffer immediately after writing so peak memory stays at one
   * file. Any error rolls back all newly written files atomically.
   */
  async publishFromCatalog({ botId, groupOpenid, groupLabel = "", catalog, call, notify, note = "", retentionDays, requestId = "", uploadedBy = "" }) {
    this.ensureLoaded();
    if (!this.config.enabled) throw fault("LAN_DOWNLOAD_DISABLED", "内网文件下载服务已关闭，请在插件设置中启用。");
    if (this.state !== "running") throw fault(this.errorCode || "LAN_SERVER_UNAVAILABLE", "内网文件下载服务未在运行，请检查插件设置中的端口与服务状态。");
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE.test(groupOpenid)) {
      throw fault("INVALID_MEDIA", "目标机器人或群标识无效。");
    }
    const policy = this.allowedGroups.get(scopeKeyOf(botId, groupOpenid));
    if (policy && policy.allowed === false) {
      throw fault("GROUP_LAN_DOWNLOAD_DISABLED", "目标群已关闭内网文件下载。");
    }
    if (!catalog || !catalog.count) throw fault("INVALID_MEDIA", "没有可发布的文件。");
    if (!policy) {
      this.allowedGroups.set(scopeKeyOf(botId, groupOpenid), { botId, groupOpenid, label: groupLabel, allowed: true });
    }
    const group = this.ensureGroupRecord(botId, groupOpenid, groupLabel || policy?.label || "");
    const effectiveDays = Number.isInteger(retentionDays) && retentionDays >= 0 && retentionDays <= 30
      ? retentionDays
      : this.config.retentionDays;
    const now = this.now();
    const expiresAt = effectiveDays === 0 ? null : now + effectiveDays * DAY_MS;
    const cleanNote = safeNote(note);
    const groupDir = path.join(this.storageDir, "groups", group.scopeHash);

    const created = [];
    const writtenDiskPaths = [];
    const trackedDiskKeys = [];
    const trackedCodes = [];
    try {
      const knownHandoffBytes = (catalog.handoffs || []).reduce(
        (sum, h) => sum + (Number.isSafeInteger(h?.size) && h.size > 0 ? h.size : 0),
        0,
      );
      if (effectiveDays === 0) {
        // Pre-check permanent file count & known handoff bytes before streaming from Cindy storage.
        this._assertPermanentCapacity(botId, groupOpenid, catalog.count, knownHandoffBytes);
      }
      let writtenBytes = 0;
      fs.mkdirSync(groupDir, { recursive: true });
      await readCatalogItems({
        catalog,
        call,
        notify,
        visit: async source => {
          if (!Buffer.isBuffer(source.buffer) || source.buffer.length < 1 || source.buffer.length > MAX_FILE_BYTES) {
            throw fault("INVALID_MEDIA", "文件内容为空或超过 64 MiB 上限。");
          }
          if (effectiveDays === 0) {
            const projectedBytes = Math.max(knownHandoffBytes, writtenBytes + source.buffer.length);
            this._assertPermanentCapacity(botId, groupOpenid, Math.max(catalog.count, created.length + 1), projectedBytes);
          }
          const fileId = randomBytes(12).toString("hex");
          const pickupCode = this._generatePickupCode();
          this.inFlightPickupCodes.add(pickupCode);
          trackedCodes.push(pickupCode);
          const fileName = sanitizeFileName(source.fileName);
          const diskPath = this.fileDiskPath(group.scopeHash, fileId);
          const diskKey = `${group.scopeHash}/${fileId}.bin`;
          const tmpName = `${fileId}.bin.${process.pid}.${++this.writeSeq}.tmp`;
          const tmpKey = `${group.scopeHash}/${tmpName}`;
          const tmpPath = path.join(groupDir, tmpName);
          this.inFlightDiskKeys.add(diskKey);
          this.inFlightDiskKeys.add(tmpKey);
          trackedDiskKeys.push(diskKey, tmpKey);
          fs.writeFileSync(tmpPath, source.buffer);
          try { fs.renameSync(tmpPath, diskPath); }
          catch {
            fs.copyFileSync(tmpPath, diskPath);
            try { fs.unlinkSync(tmpPath); } catch {}
          }
          writtenDiskPaths.push(diskPath);
          writtenBytes += source.buffer.length;
          created.push({
            id: fileId,
            pickupCode,
            botId,
            groupOpenid,
            scopeHash: group.scopeHash,
            fileName,
            mimeType: typeof source.mimeType === "string" && source.mimeType ? source.mimeType.slice(0, 255) : safeDownloadMime(fileName),
            bytes: source.buffer.length,
            sha256: source.sha256,
            note: cleanNote,
            requestId: typeof requestId === "string" ? requestId.slice(0, 160) : "",
            uploadedBy: typeof uploadedBy === "string" ? uploadedBy.slice(0, 160) : "",
            createdAt: now,
            expiresAt,
            downloadCount: 0,
          });
        },
      });
      // Re-verify global/group policy (must remain registered & allowed), permanent capacity, and disk presence before commit.
      this._assertWritableScope(botId, groupOpenid, { requireRegistered: true });
      if (effectiveDays === 0) {
        const batchBytes = created.reduce((sum, r) => sum + r.bytes, 0);
        this._assertPermanentCapacity(botId, groupOpenid, created.length, batchBytes);
      }
      for (const rec of created) {
        if (this._statDiskFile(rec.scopeHash, rec.id).state !== "present") {
          throw fault("LAN_STORAGE_ERROR", "发布期间本地文件丢失或不可读取，已回滚本次发布。");
        }
      }
      const createdIds = new Set(created.map(r => r.id));
      for (const rec of created) this.index.files.push(rec);
      this.pruneExpired();
      if (effectiveDays !== 0) {
        this._enforceQuotas(botId, groupOpenid, createdIds);
      }
      this.saveIndex();
    } catch (err) {
      const createdIds = new Set(created.map(r => r.id));
      this.index.files = this.index.files.filter(f => !createdIds.has(f.id));
      for (const p of writtenDiskPaths) { try { fs.unlinkSync(p); } catch {} }
      if (BUSINESS_ERROR_CODES.has(err?.code)) throw err;
      throw fault("LAN_STORAGE_ERROR", "保存内网下载文件失败，请检查本机磁盘空间与权限。");
    } finally {
      for (const k of trackedDiskKeys) this.inFlightDiskKeys.delete(k);
      for (const c of trackedCodes) this.inFlightPickupCodes.delete(c);
    }
    return this._commitPublished(botId, groupOpenid, group, effectiveDays, created);
  }

  _commitPublished(botId, groupOpenid, group, effectiveDays, created) {
    const net = this.baseUrlInfo();
    const groupPortalUrl = this.portalUrlFor(group.token);
    return {
      ok: true,
      bot_id: botId,
      group_openid: groupOpenid,
      group_label: group.label || "",
      server_home_url: `${net.baseUrl}/`,
      group_portal_url: groupPortalUrl,
      display_host: net.displayHost,
      retention_days: effectiveDays,
      permanent: effectiveDays === 0,
      files: created.map(f => ({
        file_id: f.id,
        file_name: f.fileName,
        bytes: f.bytes,
        sha256: f.sha256,
        pickup_code: formatPickupCode(f.pickupCode),
        previewable: isPreviewableFile(f.fileName),
        download_url: this.downloadUrlFor(group.token, f),
        note: f.note || "",
        created_at: f.createdAt,
        expires_at: f.expiresAt,
        permanent: f.expiresAt === null,
      })),
    };
  }

  listGroupFiles({ botId, groupOpenid, limit = 50, offset = 0 }) {
    this.ensureLoaded();
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE.test(groupOpenid)) {
      throw fault("INVALID_MEDIA", "目标机器人或群标识无效。");
    }
    this._pruneRecords({
      checkDisk: true,
      groupFilter: f => f.botId === botId && f.groupOpenid === groupOpenid,
    });
    const now = this.now();
    const policy = this.allowedGroups.get(scopeKeyOf(botId, groupOpenid));
    const allowed = policy ? policy.allowed === true : true;
    const group = this.ensureGroupRecord(botId, groupOpenid, policy?.label || "");
    const capped = Number.isInteger(limit) && limit >= 1 && limit <= 200 ? limit : 50;
    const safeOffset = Number.isInteger(offset) && offset >= 0 ? offset : 0;
    const all = this.index.files
      .filter(f => f.botId === botId && f.groupOpenid === groupOpenid && this._isActive(f, now))
      .sort((a, b) => b.createdAt - a.createdAt);
    const page = all.slice(safeOffset, safeOffset + capped);
    const net = this.baseUrlInfo();
    const groupPortalUrl = this.state === "running" && allowed ? this.portalUrlFor(group.token) : "";
    return {
      bot_id: botId,
      group_openid: groupOpenid,
      group_label: group.label || "",
      lan_enabled: this.config.enabled,
      server_running: this.state === "running",
      allow_lan_download: allowed,
      server_home_url: this.state === "running" ? `${net.baseUrl}/` : "",
      group_portal_url: groupPortalUrl,
      display_host: this.state === "running" ? net.displayHost : "",
      total_count: all.length,
      total_bytes: all.reduce((sum, f) => sum + f.bytes, 0),
      offset: safeOffset,
      limit: capped,
      has_more: safeOffset + page.length < all.length,
      files: page.map(f => ({
        file_id: f.id,
        file_name: f.fileName,
        bytes: f.bytes,
        sha256: f.sha256,
        pickup_code: formatPickupCode(f.pickupCode),
        previewable: isPreviewableFile(f.fileName),
        download_url: groupPortalUrl ? this.downloadUrlFor(group.token, f) : "",
        note: f.note || "",
        created_at: f.createdAt,
        expires_at: f.expiresAt,
        permanent: f.expiresAt === null,
        download_count: f.downloadCount || 0,
      })),
    };
  }

  deleteFile({ botId, groupOpenid, fileId }) {
    this.ensureLoaded();
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE.test(groupOpenid) || typeof fileId !== "string" || !FILE_ID_RE.test(fileId)) {
      throw fault("LAN_FILE_NOT_FOUND", "文件或群标识无效。");
    }
    const idx = this.index.files.findIndex(f => f.id === fileId && f.botId === botId && f.groupOpenid === groupOpenid);
    if (idx < 0) throw fault("LAN_FILE_NOT_FOUND", "未找到该内网下载文件，可能已过期、已删除或不属于目标群。");
    const [removed] = this.index.files.splice(idx, 1);
    this.unlinkFileSafe(removed.scopeHash, removed.id);
    this.saveIndex();
    return { ok: true, bot_id: botId, group_openid: groupOpenid, file_id: removed.id, file_name: removed.fileName };
  }

  clearGroupFiles({ botId, groupOpenid }) {
    this.ensureLoaded();
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE.test(groupOpenid)) {
      throw fault("INVALID_MEDIA", "目标机器人或群标识无效。");
    }
    const kept = [];
    let deleted = 0;
    for (const f of this.index.files) {
      if (f.botId === botId && f.groupOpenid === groupOpenid) {
        this.unlinkFileSafe(f.scopeHash, f.id);
        deleted++;
      } else {
        kept.push(f);
      }
    }
    if (deleted > 0) {
      this.index.files = kept;
      this.saveIndex();
    }
    return { ok: true, bot_id: botId, group_openid: groupOpenid, deleted };
  }

  rotateGroupToken({ botId, groupOpenid }) {
    this.ensureLoaded();
    if (!BOT_IDS.includes(botId) || typeof groupOpenid !== "string" || !GROUP_ID_RE.test(groupOpenid)) {
      throw fault("INVALID_MEDIA", "目标机器人或群标识无效。");
    }
    const policy = this.allowedGroups.get(scopeKeyOf(botId, groupOpenid));
    const group = this.ensureGroupRecord(botId, groupOpenid, policy?.label || "");
    group.token = randomBytes(24).toString("base64url");
    group.rotatedAt = this.now();
    // Rotate pickup codes of every file in this group as well, so resetting a
    // leaked group link invalidates both old URLs and old pickup codes immediately.
    const used = new Set(this.index.files.map(f => f.pickupCode));
    let rotatedFiles = 0;
    for (const f of this.index.files) {
      if (f.botId === botId && f.groupOpenid === groupOpenid) {
        const nextCode = this._generatePickupCode(used);
        used.add(nextCode);
        f.pickupCode = nextCode;
        rotatedFiles++;
      }
    }
    this.saveIndex();
    const running = this.state === "running" && (policy ? policy.allowed === true : true);
    return {
      ok: true,
      bot_id: botId,
      group_openid: groupOpenid,
      group_portal_url: running ? this.portalUrlFor(group.token) : "",
      rotated_at: group.rotatedAt,
      rotated_files: rotatedFiles,
    };
  }

  statusSnapshot(scopeFilter = null) {
    let indexReady = true;
    try {
      this.ensureLoaded();
      this.pruneExpired({ ignoreSaveError: true });
    } catch {
      indexReady = false;
    }
    const now = this.now();
    const net = this.baseUrlInfo();
    const counts = new Map();
    let totalFiles = 0, totalBytes = 0;
    if (indexReady) {
      for (const f of this.index.files) {
        if (!this._isActive(f, now)) continue;
        const key = scopeKeyOf(f.botId, f.groupOpenid);
        if (scopeFilter && !scopeFilter(f.botId, f.groupOpenid)) continue;
        totalFiles++;
        totalBytes += f.bytes;
        const entry = counts.get(key) || { fileCount: 0, totalBytes: 0 };
        entry.fileCount++;
        entry.totalBytes += f.bytes;
        counts.set(key, entry);
      }
    }
    const groups = {};
    for (const [key, policy] of this.allowedGroups.entries()) {
      if (scopeFilter && !scopeFilter(policy.botId, policy.groupOpenid)) continue;
      const rec = this.index.groups[key];
      const stats = counts.get(key) || { fileCount: 0, totalBytes: 0 };
      const portalUrl = this.state === "running" && policy.allowed && rec ? this.portalUrlFor(rec.token) : "";
      groups[key] = {
        botId: policy.botId,
        groupOpenid: policy.groupOpenid,
        label: policy.label || rec?.label || "",
        allowed: policy.allowed === true,
        portalUrl,
        fileCount: stats.fileCount,
        totalBytes: stats.totalBytes,
      };
    }
    return {
      enabled: this.config.enabled,
      running: this.state === "running",
      state: this.state,
      code: this.errorCode,
      port: this.listeningPort ?? this.config.port,
      configuredPort: this.config.port,
      publicHost: this.config.publicHost,
      detectedIp: net.preferredIp,
      lanIpUnavailable: net.lanIpUnavailable,
      detectedIps: net.candidates,
      baseUrl: this.state === "running" ? net.baseUrl : "",
      displayHost: this.state === "running" ? net.displayHost : "",
      retentionDays: this.config.retentionDays,
      totalFiles,
      totalBytes,
      groups,
    };
  }
}
