// Zero-dependency browser preview engine for the LAN file server.
// All XML and Markdown parsers run in strictly linear O(N) time without
// backtracking regexes, with explicit caps on ZIP decompression, sheets,
// rows, columns, merges, grid slots, per-cell text length, and total HTML size.
import path from "node:path";
import zlib from "node:zlib";

export const MAX_EXCEL_PREVIEW_BYTES = 16 * 1024 * 1024; // 16 MiB
export const MAX_CSV_PREVIEW_BYTES = 8 * 1024 * 1024; // 8 MiB
export const MAX_MARKDOWN_PREVIEW_BYTES = 2 * 1024 * 1024; // 2 MiB
export const MAX_ZIP_ENTRY_BYTES = 32 * 1024 * 1024; // 32 MiB per XML entry
export const MAX_ZIP_TOTAL_BYTES = 48 * 1024 * 1024; // 48 MiB total decompressed XML
export const MAX_PREVIEW_SHEETS = 50;
export const MAX_PREVIEW_ROWS = 2000;
export const MAX_PREVIEW_COLS = 100;
export const MAX_PREVIEW_TOTAL_CELLS = 100000; // Total grid slots (rows * cols) across workbook
export const MAX_MERGES_PER_SHEET = 2000;
export const MAX_SHEET_NAME_CHARS = 120;
export const MAX_CELL_TEXT_CHARS = 4000;
export const MAX_PREVIEW_HTML_BYTES = 4 * 1024 * 1024; // 4 MiB rendered HTML cap

const DAY_MS = 24 * 60 * 60 * 1000;

const HTML_EXTS = new Set([".html", ".htm"]);
const EXCEL_EXTS = new Set([".xlsx", ".xlsm", ".xls", ".csv", ".tsv"]);
const MARKDOWN_EXTS = new Set([".md", ".markdown"]);
const SVG_EXTS = new Set([".svg"]);
const INLINE_MIME_BY_EXT = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".svg": "image/svg+xml",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".log": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

export function classifyPreviewMode(fileName) {
  const ext = path.extname(String(fileName || "")).toLowerCase();
  if (HTML_EXTS.has(ext)) return "html";
  if (EXCEL_EXTS.has(ext)) return "excel";
  if (MARKDOWN_EXTS.has(ext)) return "markdown";
  if (SVG_EXTS.has(ext)) return "svg";
  if (Object.prototype.hasOwnProperty.call(INLINE_MIME_BY_EXT, ext)) return "inline";
  return "download";
}

export function isPreviewableFile(fileName) {
  return classifyPreviewMode(fileName) !== "download";
}

export function inlineMimeFor(fileName) {
  const ext = path.extname(String(fileName || "")).toLowerCase();
  return INLINE_MIME_BY_EXT[ext] || "application/octet-stream";
}

export function escapeHtml(value) {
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

function formatRemaining(expiresAt, now) {
  if (expiresAt === null || expiresAt === undefined) return "永久有效";
  const left = expiresAt - now;
  if (left <= 0) return "即将过期";
  const hours = Math.ceil(left / (60 * 60 * 1000));
  if (hours < 24) return `剩余 ${hours} 小时`;
  return `剩余 ${Math.ceil(left / DAY_MS)} 天`;
}

export function decodeTextBuffer(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) return "";
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString("utf8");
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString("utf16le");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    try {
      return new TextDecoder("gb18030").decode(buf);
    } catch {
      return buf.toString("utf8");
    }
  }
}

export function detectHtmlCharsetFromSample(sample, isTruncated = false) {
  if (!Buffer.isBuffer(sample) || sample.length === 0) return "utf-8";
  if (sample.length >= 3 && sample[0] === 0xef && sample[1] === 0xbb && sample[2] === 0xbf) {
    return "utf-8";
  }
  if (sample.length >= 2 && ((sample[0] === 0xff && sample[1] === 0xfe) || (sample[0] === 0xfe && sample[1] === 0xff))) {
    return "utf-16";
  }
  // When inspecting a prefix of a larger file, trim any incomplete trailing UTF-8 sequence.
  let view = sample;
  if (isTruncated && view.length > 4) {
    let trim = 0;
    while (trim < 3 && trim < view.length && (view[view.length - 1 - trim] & 0xc0) === 0x80) {
      trim++;
    }
    if (trim < view.length && (view[view.length - 1 - trim] & 0x80) !== 0) {
      const lead = view[view.length - 1 - trim];
      const expectedLen = (lead & 0xe0) === 0xc0 ? 2 : (lead & 0xf0) === 0xe0 ? 3 : (lead & 0xf8) === 0xf0 ? 4 : 1;
      if (trim + 1 < expectedLen) view = view.subarray(0, view.length - 1 - trim);
    }
  }
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(view);
    // Respect explicit GBK/GB2312/GB18030 meta declaration when prefix happened to be pure ASCII
    const head = decoded.slice(0, 4096).toLowerCase();
    if (/charset\s*=\s*["']?\s*(?:gbk|gb2312|gb18030)\b/.test(head)) return "gb18030";
    return "utf-8";
  } catch {
    return "gb18030";
  }
}

function isOle2Container(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 8
    && buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0
    && buf[4] === 0xa1 && buf[5] === 0xb1 && buf[6] === 0x1a && buf[7] === 0xe1;
}

function isZipSignature(buf) {
  return Buffer.isBuffer(buf) && buf.length >= 4
    && buf[0] === 0x50 && buf[1] === 0x4b
    && (buf[2] === 0x03 || buf[2] === 0x05 || buf[2] === 0x07);
}

// ============================================================================
// Minimal, hardened ZIP reader (supports Stored + Deflate + ZIP64 EOCD)
// ============================================================================

function readZipEntries(buf, limits = {}) {
  const maxEntryBytes = limits.maxEntryBytes ?? MAX_ZIP_ENTRY_BYTES;
  const maxTotalBytes = limits.maxTotalBytes ?? MAX_ZIP_TOTAL_BYTES;
  if (!isZipSignature(buf)) {
    throw Object.assign(new Error("Not a ZIP archive"), { code: "INVALID_ZIP" });
  }
  const minEocd = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= minEocd; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen === buf.length) {
        eocdOffset = i;
        break;
      }
    }
  }
  if (eocdOffset < 0) {
    throw Object.assign(new Error("Missing ZIP EOCD"), { code: "INVALID_ZIP" });
  }

  let entryCount = buf.readUInt16LE(eocdOffset + 10);
  let cdSize = buf.readUInt32LE(eocdOffset + 12);
  let cdOffset = buf.readUInt32LE(eocdOffset + 16);

  if ((entryCount === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) && eocdOffset >= 20) {
    const locOffset = eocdOffset - 20;
    if (buf.readUInt32LE(locOffset) === 0x07064b50) {
      const zip64EocdOffset = Number(buf.readBigUInt64LE(locOffset + 8));
      if (zip64EocdOffset >= 0 && zip64EocdOffset + 56 <= buf.length && buf.readUInt32LE(zip64EocdOffset) === 0x06064b50) {
        entryCount = Number(buf.readBigUInt64LE(zip64EocdOffset + 32));
        cdSize = Number(buf.readBigUInt64LE(zip64EocdOffset + 40));
        cdOffset = Number(buf.readBigUInt64LE(zip64EocdOffset + 48));
      }
    }
  }

  if (cdOffset < 0 || cdSize < 0 || cdOffset + cdSize > buf.length || entryCount > 20000) {
    throw Object.assign(new Error("Corrupt ZIP central directory"), { code: "INVALID_ZIP" });
  }

  const entries = new Map();
  let pos = cdOffset;
  const cdEnd = cdOffset + cdSize;
  for (let i = 0; i < entryCount && pos + 46 <= cdEnd; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const flags = buf.readUInt16LE(pos + 8);
    const method = buf.readUInt16LE(pos + 10);
    let compSize = buf.readUInt32LE(pos + 20);
    let uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    let localHeaderOffset = buf.readUInt32LE(pos + 42);
    const nameStart = pos + 46;
    const extraStart = nameStart + nameLen;
    const nextPos = extraStart + extraLen + commentLen;
    if (nextPos > cdEnd) break;

    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localHeaderOffset === 0xffffffff) {
      let ep = extraStart;
      const eEnd = extraStart + extraLen;
      while (ep + 4 <= eEnd) {
        const hdrId = buf.readUInt16LE(ep);
        const dataLen = buf.readUInt16LE(ep + 2);
        ep += 4;
        if (ep + dataLen > eEnd) break;
        if (hdrId === 0x0001) {
          let zp = ep;
          if (uncompSize === 0xffffffff && zp + 8 <= ep + dataLen) { uncompSize = Number(buf.readBigUInt64LE(zp)); zp += 8; }
          if (compSize === 0xffffffff && zp + 8 <= ep + dataLen) { compSize = Number(buf.readBigUInt64LE(zp)); zp += 8; }
          if (localHeaderOffset === 0xffffffff && zp + 8 <= ep + dataLen) { localHeaderOffset = Number(buf.readBigUInt64LE(zp)); zp += 8; }
          break;
        }
        ep += dataLen;
      }
    }

    const rawName = buf.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const normName = rawName.replace(/\\/g, "/").replace(/^\/+/, "");
    entries.set(normName.toLowerCase(), {
      name: normName,
      flags,
      method,
      compSize,
      uncompSize,
      localHeaderOffset,
    });
    pos = nextPos;
  }

  let totalDecompressed = 0;
  function readEntryText(targetPath) {
    const key = String(targetPath || "").replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
    const entry = entries.get(key);
    if (!entry) return null;
    if ((entry.flags & 0x01) !== 0) {
      throw Object.assign(new Error("ZIP entry is encrypted"), { code: "ENCRYPTED" });
    }
    if (entry.uncompSize > maxEntryBytes) {
      throw Object.assign(new Error("ZIP entry exceeds preview limit"), { code: "PREVIEW_LIMIT" });
    }
    const lh = entry.localHeaderOffset;
    if (lh < 0 || lh + 30 > buf.length || buf.readUInt32LE(lh) !== 0x04034b50) {
      throw Object.assign(new Error("Invalid ZIP local header"), { code: "INVALID_ZIP" });
    }
    const lNameLen = buf.readUInt16LE(lh + 26);
    const lExtraLen = buf.readUInt16LE(lh + 28);
    const dataStart = lh + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + entry.compSize;
    if (dataEnd > buf.length || dataStart < 0) {
      throw Object.assign(new Error("ZIP entry out of bounds"), { code: "INVALID_ZIP" });
    }
    const remainingBudget = maxTotalBytes - totalDecompressed;
    if (remainingBudget <= 0) {
      throw Object.assign(new Error("ZIP total decompressed size exceeds limit"), { code: "PREVIEW_LIMIT" });
    }
    const cap = Math.min(maxEntryBytes, remainingBudget);
    const slice = buf.subarray(dataStart, dataEnd);
    let out;
    if (entry.method === 0) {
      if (slice.length > cap) {
        throw Object.assign(new Error("ZIP entry exceeds preview limit"), { code: "PREVIEW_LIMIT" });
      }
      out = slice;
    } else if (entry.method === 8) {
      try {
        out = zlib.inflateRawSync(slice, { maxOutputLength: cap });
      } catch (err) {
        if (err?.code === "ERR_BUFFER_TOO_LARGE" || /maxOutputLength/i.test(String(err?.message || ""))) {
          throw Object.assign(new Error("ZIP entry exceeds preview limit"), { code: "PREVIEW_LIMIT" });
        }
        throw Object.assign(new Error("Failed to decompress ZIP entry"), { code: "INVALID_ZIP" });
      }
    } else {
      throw Object.assign(new Error(`Unsupported ZIP compression method ${entry.method}`), { code: "UNSUPPORTED_ZIP" });
    }
    totalDecompressed += out.length;
    return out.toString("utf8");
  }

  return { entries, readEntryText };
}

// ============================================================================
// Strictly linear O(N) XML scanner (namespace-prefix tolerant, zero ReDoS)
// ============================================================================

function isXmlNameChar(code) {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
    || (code >= 48 && code <= 57) || code === 95 || code === 45 || code === 58 || code === 46;
}

function localTagName(rawName) {
  const colon = rawName.indexOf(":");
  return colon >= 0 ? rawName.slice(colon + 1) : rawName;
}

// Single-pass forward scan of XML tags. Guaranteed O(xml.length) even on
// adversarial malformed inputs with unclosed tags, quotes, or repeated tokens.
function scanXmlTags(xml, onOpen, onClose) {
  const len = xml.length;
  let pos = 0;
  while (pos < len) {
    const lt = xml.indexOf("<", pos);
    if (lt < 0) break;
    const next = lt + 1 < len ? xml.charCodeAt(lt + 1) : 0;

    // Comment or CDATA or DOCTYPE: <!
    if (next === 33) {
      if (xml.startsWith("<!--", lt)) {
        const end = xml.indexOf("-->", lt + 4);
        if (end < 0) break;
        pos = end + 3;
        continue;
      }
      if (xml.startsWith("<![CDATA[", lt)) {
        const end = xml.indexOf("]]>", lt + 9);
        if (end < 0) break;
        pos = end + 3;
        continue;
      }
      const end = xml.indexOf(">", lt + 2);
      if (end < 0) break;
      pos = end + 1;
      continue;
    }

    // Processing instruction: <?
    if (next === 63) {
      const end = xml.indexOf("?>", lt + 2);
      if (end < 0) break;
      pos = end + 2;
      continue;
    }

    // Closing tag: </name>
    if (next === 47) {
      let nameEnd = lt + 2;
      while (nameEnd < len && isXmlNameChar(xml.charCodeAt(nameEnd))) nameEnd++;
      const gt = xml.indexOf(">", nameEnd);
      if (gt < 0) break;
      if (onClose && nameEnd > lt + 2) {
        onClose(localTagName(xml.slice(lt + 2, nameEnd)), lt, gt + 1);
      }
      pos = gt + 1;
      continue;
    }

    // Opening or self-closing tag: <name attrs... /?>
    let nameEnd = lt + 1;
    while (nameEnd < len && isXmlNameChar(xml.charCodeAt(nameEnd))) nameEnd++;
    if (nameEnd === lt + 1) {
      pos = lt + 1;
      continue;
    }
    // Find closing '>' while skipping quoted attribute values; strictly single-pass.
    let quote = 0;
    let gt = -1;
    for (let i = nameEnd; i < len; i++) {
      const ch = xml.charCodeAt(i);
      if (quote) {
        if (ch === quote) quote = 0;
      } else if (ch === 34 || ch === 39) {
        quote = ch;
      } else if (ch === 62) {
        gt = i;
        break;
      }
    }
    if (gt < 0) break; // Unclosed tag to EOF — terminate immediately in O(N)
    const selfClosing = xml.charCodeAt(gt - 1) === 47; // '/'
    if (onOpen) {
      const attrEnd = selfClosing ? gt - 1 : gt;
      onOpen(localTagName(xml.slice(lt + 1, nameEnd)), nameEnd, attrEnd, selfClosing, lt, gt + 1);
    }
    pos = gt + 1;
  }
}

function decodeXmlEntities(text) {
  if (!text) return "";
  let out = text;
  if (out.includes("&")) {
    out = out.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, entity) => {
      if (entity === "amp") return "&";
      if (entity === "lt") return "<";
      if (entity === "gt") return ">";
      if (entity === "quot") return '"';
      if (entity === "apos") return "'";
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const cp = parseInt(entity.slice(2), 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
      }
      if (entity.startsWith("#")) {
        const cp = parseInt(entity.slice(1), 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
      }
      return "";
    });
  }
  if (out.includes("_x")) {
    out = out.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex) => {
      const code = parseInt(hex, 16);
      if (code === 0x000d) return "";
      if (code === 0x000a) return "\n";
      if (code === 0x0009) return "\t";
      return code >= 0x20 ? String.fromCharCode(code) : "";
    });
  }
  return out;
}

// Linear-time XML attribute parser over slice [start, end)
function parseXmlAttrsSlice(xml, start, end) {
  const attrs = {};
  let i = start;
  while (i < end) {
    while (i < end && xml.charCodeAt(i) <= 32) i++;
    const nameStart = i;
    while (i < end && isXmlNameChar(xml.charCodeAt(i))) i++;
    if (i === nameStart) { i++; continue; }
    const name = xml.slice(nameStart, i);
    while (i < end && xml.charCodeAt(i) <= 32) i++;
    if (i >= end || xml.charCodeAt(i) !== 61) continue; // '='
    i++;
    while (i < end && xml.charCodeAt(i) <= 32) i++;
    if (i >= end) break;
    const q = xml.charCodeAt(i);
    if (q !== 34 && q !== 39) continue;
    i++;
    const valStart = i;
    const valEnd = xml.indexOf(q === 34 ? '"' : "'", valStart);
    if (valEnd < 0 || valEnd >= end) break;
    attrs[name] = decodeXmlEntities(xml.slice(valStart, valEnd));
    i = valEnd + 1;
  }
  return attrs;
}

function clampCellText(text, maxChars = MAX_CELL_TEXT_CHARS) {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars) + "…";
}

// ============================================================================
// OOXML (.xlsx / .xlsm) parser
// ============================================================================

function parseSharedStrings(xml, maxChars = MAX_CELL_TEXT_CHARS) {
  if (!xml) return [];
  const strings = [];
  let inSi = false;
  let rPhDepth = 0;
  let inT = false;
  let tStart = 0;
  let chunks = [];
  let curLen = 0;

  scanXmlTags(
    xml,
    (name, _aStart, _aEnd, selfClosing, _tagStart, tagEnd) => {
      if (name === "si") {
        if (selfClosing) {
          strings.push("");
          inSi = false;
        } else {
          inSi = true;
          rPhDepth = 0;
          inT = false;
          chunks = [];
          curLen = 0;
        }
      } else if (inSi && name === "rPh" && !selfClosing) {
        rPhDepth++;
      } else if (inSi && rPhDepth === 0 && name === "t" && !selfClosing) {
        inT = true;
        tStart = tagEnd;
      }
    },
    (name, tagStart) => {
      if (name === "t" && inSi && rPhDepth === 0 && inT) {
        if (curLen <= maxChars) {
          const decoded = decodeXmlEntities(xml.slice(tStart, tagStart));
          const budget = maxChars + 1 - curLen;
          const part = decoded.length > budget ? decoded.slice(0, budget) : decoded;
          chunks.push(part);
          curLen += part.length;
        }
        inT = false;
      } else if (name === "rPh" && rPhDepth > 0) {
        rPhDepth--;
      } else if (name === "si" && inSi) {
        strings.push(clampCellText(chunks.join(""), maxChars));
        inSi = false;
        inT = false;
        rPhDepth = 0;
      }
    },
  );
  return strings;
}

function classifyFormatCode(numFmtId, customFmt) {
  if (numFmtId === 9 || numFmtId === 10) return "percent";
  if ((numFmtId >= 14 && numFmtId <= 17) || (numFmtId >= 27 && numFmtId <= 31) || (numFmtId >= 50 && numFmtId <= 58)) return "date";
  if ((numFmtId >= 18 && numFmtId <= 21) || (numFmtId >= 32 && numFmtId <= 36) || (numFmtId >= 45 && numFmtId <= 47)) return "time";
  if (numFmtId === 22) return "datetime";
  if (!customFmt) return "general";
  const stripped = customFmt
    .split(";")[0]
    .replace(/"[^"]*"/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\\./g, "");
  if (stripped.includes("%")) return "percent";
  const hasDate = /[yYdD]/.test(stripped);
  const hasTime = /[hHsS]/.test(stripped);
  if (hasDate && hasTime) return "datetime";
  if (hasDate) return "date";
  if (hasTime) return "time";
  return "general";
}

function parseStyles(xml) {
  if (!xml) return [];
  const customFmts = new Map();
  const rawXfFmtIds = [];
  let inCellXfs = false;

  scanXmlTags(
    xml,
    (name, aStart, aEnd, selfClosing) => {
      if (name === "numFmt") {
        const attrs = parseXmlAttrsSlice(xml, aStart, aEnd);
        const id = Number(attrs.numFmtId);
        if (Number.isInteger(id) && attrs.formatCode !== undefined) {
          customFmts.set(id, attrs.formatCode);
        }
      } else if (name === "cellXfs" && !selfClosing) {
        inCellXfs = true;
      } else if (inCellXfs && name === "xf") {
        const attrs = parseXmlAttrsSlice(xml, aStart, aEnd);
        rawXfFmtIds.push(Number(attrs.numFmtId || 0));
      }
    },
    name => {
      if (name === "cellXfs") inCellXfs = false;
    },
  );
  return rawXfFmtIds.map(id => classifyFormatCode(id, customFmts.get(id)));
}

function formatExcelDate(serial, kind, date1904) {
  if (!Number.isFinite(serial)) return String(serial);
  const wholeDays = Math.floor(serial);
  const frac = serial - wholeDays;
  let totalSec = Math.round(frac * 86400);
  let carryDays = 0;
  if (totalSec >= 86400) {
    carryDays = 1;
    totalSec -= 86400;
  } else if (totalSec < 0) {
    totalSec = 0;
  }
  const pad = v => String(v).padStart(2, "0");
  const hh = Math.floor(totalSec / 3600);
  const mm = Math.floor((totalSec % 3600) / 60);
  const ss = totalSec % 60;
  if (kind === "time" && wholeDays === 0) {
    return `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
  }
  let utcMs;
  if (date1904) {
    utcMs = Date.UTC(1904, 0, 1) + (wholeDays + carryDays) * DAY_MS;
  } else {
    const adjDays = wholeDays >= 60 ? wholeDays - 1 : wholeDays;
    utcMs = Date.UTC(1899, 11, 31) + (adjDays + carryDays) * DAY_MS;
  }
  const d = new Date(utcMs);
  if (Number.isNaN(d.getTime())) return String(serial);
  const datePart = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  if (kind === "date" && totalSec === 0) return datePart;
  return `${datePart} ${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

function formatExcelNumber(rawValue, styleKind, date1904) {
  const num = Number(rawValue);
  if (!Number.isFinite(num)) return rawValue;
  if ((styleKind === "date" || styleKind === "datetime" || styleKind === "time") && num >= 0 && num < 2958466) {
    return formatExcelDate(num, styleKind, date1904);
  }
  if (styleKind === "percent") {
    const pct = Number((num * 100).toPrecision(12));
    return `${pct}%`;
  }
  if (rawValue.includes(".") || rawValue.includes("e") || rawValue.includes("E")) {
    return String(Number(num.toPrecision(15)));
  }
  return rawValue;
}

export function colRefToIndex(letters) {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    const code = letters.charCodeAt(i);
    if (code >= 65 && code <= 90) idx = idx * 26 + (code - 64);
    else if (code >= 97 && code <= 122) idx = idx * 26 + (code - 96);
    else return -1;
  }
  return idx - 1;
}

export function indexToColLetter(index) {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function parseCellRef(ref) {
  const m = /^([A-Za-z]{1,4})(\d+)$/.exec(String(ref || "").trim());
  if (!m) return null;
  const col = colRefToIndex(m[1]);
  const row = Number(m[2]) - 1;
  if (col < 0 || !Number.isInteger(row) || row < 0) return null;
  return { row, col };
}

function parseWorkbookSheets(zip) {
  const wbXml = zip.readEntryText("xl/workbook.xml");
  const relsXml = zip.readEntryText("xl/_rels/workbook.xml.rels");
  let date1904 = false;
  const rawSheets = [];

  if (wbXml) {
    scanXmlTags(wbXml, (name, aStart, aEnd) => {
      if (name === "workbookPr") {
        const attrs = parseXmlAttrsSlice(wbXml, aStart, aEnd);
        if (attrs.date1904 === "1" || attrs.date1904 === "true") date1904 = true;
      } else if (name === "sheet") {
        const attrs = parseXmlAttrsSlice(wbXml, aStart, aEnd);
        const rid = attrs["r:id"] || attrs.id || "";
        rawSheets.push({ name: clampCellText(attrs.name || "", MAX_SHEET_NAME_CHARS), rid });
      }
    });
  }

  const relTargets = new Map();
  if (relsXml) {
    scanXmlTags(relsXml, (name, aStart, aEnd) => {
      if (name === "Relationship") {
        const attrs = parseXmlAttrsSlice(relsXml, aStart, aEnd);
        if (attrs.Id && attrs.Target) {
          const rawTarget = attrs.Target.replace(/\\/g, "/");
          const resolved = rawTarget.startsWith("/")
            ? path.posix.normalize(rawTarget.slice(1))
            : path.posix.normalize(path.posix.join("xl", rawTarget));
          relTargets.set(attrs.Id, resolved);
        }
      }
    });
  }

  const sheets = [];
  for (const rs of rawSheets) {
    const target = relTargets.get(rs.rid);
    if (target && zip.entries.has(target.toLowerCase())) {
      sheets.push({ name: rs.name || `Sheet${sheets.length + 1}`, target });
    }
  }
  if (!sheets.length) {
    const found = [];
    for (const entry of zip.entries.values()) {
      const m = /^xl\/worksheets\/sheet(\d+)\.xml$/i.exec(entry.name);
      if (m) found.push({ num: Number(m[1]), name: `Sheet${m[1]}`, target: entry.name });
    }
    found.sort((a, b) => a.num - b.num);
    for (const s of found) sheets.push({ name: s.name, target: s.target });
  }
  return { sheets, date1904 };
}

function parseWorksheetXml(xml, sharedStrings, styles, date1904, limits, gridBudget) {
  const maxRows = limits.maxRows ?? MAX_PREVIEW_ROWS;
  const maxCols = limits.maxCols ?? MAX_PREVIEW_COLS;
  const maxMerges = limits.maxMerges ?? MAX_MERGES_PER_SHEET;
  const maxCellChars = limits.maxCellChars ?? MAX_CELL_TEXT_CHARS;

  const merges = [];
  const rowMap = new Map();
  let maxRowSeen = -1;
  let maxColSeen = -1;
  let storedMaxRow = -1;
  let storedMaxCol = -1;
  let truncatedRows = false;
  let truncatedCols = false;
  let storedCount = 0;
  const maxStoredNonEmpty = Math.max(gridBudget.remaining, 0);

  let inSheetData = false;
  let inMergeCells = false;
  let inRow = false;
  let curRowIdx = 0;
  let nextRowIdx = 0;
  let nextColIdx = 0;

  let inCell = false;
  let cellRow = 0;
  let cellCol = 0;
  let cellType = "";
  let cellStyleIdx = -1;
  let inV = false;
  let vStart = 0;
  let vValue = null;
  let inIs = false;
  let rPhDepth = 0;
  let inT = false;
  let tStart = 0;
  let isChunks = [];
  let isLen = 0;

  const commitCell = () => {
    let text = "";
    let isNumber = false;
    if (cellType === "inlineStr") {
      text = clampCellText(isChunks.join(""), maxCellChars);
    } else if (vValue !== null) {
      const trimmed = vValue.trim();
      if (cellType === "s") {
        if (!trimmed) return;
        const sIdx = Number(trimmed);
        text = Number.isInteger(sIdx) && sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : "";
      } else if (cellType === "str" || cellType === "e" || cellType === "d") {
        text = clampCellText(decodeXmlEntities(vValue), maxCellChars);
      } else if (cellType === "b") {
        if (!trimmed) return;
        text = trimmed === "1" || trimmed === "true" ? "TRUE" : "FALSE";
      } else {
        if (!trimmed) return;
        const styleKind = cellStyleIdx >= 0 && cellStyleIdx < styles.length ? styles[cellStyleIdx] : "general";
        text = clampCellText(formatExcelNumber(trimmed, styleKind, date1904), maxCellChars);
        isNumber = styleKind === "general" || styleKind === "percent";
      }
    } else {
      return;
    }

    if (text === "") return;
    if (cellRow > maxRowSeen) maxRowSeen = cellRow;
    if (cellCol > maxColSeen) maxColSeen = cellCol;
    if (cellRow >= maxRows) { truncatedRows = true; return; }
    if (cellCol >= maxCols) { truncatedCols = true; return; }
    if (storedCount >= maxStoredNonEmpty) { truncatedRows = true; return; }

    let rCells = rowMap.get(cellRow);
    if (!rCells) {
      rCells = new Map();
      rowMap.set(cellRow, rCells);
    }
    rCells.set(cellCol, { text, isNumber });
    storedCount++;
    if (cellRow > storedMaxRow) storedMaxRow = cellRow;
    if (cellCol > storedMaxCol) storedMaxCol = cellCol;
  };

  scanXmlTags(
    xml,
    (name, aStart, aEnd, selfClosing, _tagStart, tagEnd) => {
      if (name === "sheetData") {
        if (!selfClosing) inSheetData = true;
        return;
      }
      if (name === "mergeCells") {
        if (!selfClosing) inMergeCells = true;
        return;
      }
      if (inMergeCells && name === "mergeCell") {
        if (merges.length >= maxMerges) return;
        const attrs = parseXmlAttrsSlice(xml, aStart, aEnd);
        const parts = String(attrs.ref || "").split(":");
        if (parts.length === 2) {
          const a = parseCellRef(parts[0]);
          const b = parseCellRef(parts[1]);
          if (a && b && b.row >= a.row && b.col >= a.col && a.row < maxRows && a.col < maxCols) {
            merges.push({
              r1: a.row,
              c1: a.col,
              r2: Math.min(b.row, maxRows - 1),
              c2: Math.min(b.col, maxCols - 1),
            });
          }
        }
        return;
      }
      if (!inSheetData) return;

      if (name === "row") {
        const attrs = parseXmlAttrsSlice(xml, aStart, aEnd);
        const parsedRow = attrs.r ? Number(attrs.r) : NaN;
        curRowIdx = Number.isInteger(parsedRow) && parsedRow > 0 ? parsedRow - 1 : nextRowIdx;
        nextRowIdx = curRowIdx + 1;
        nextColIdx = 0;
        inRow = !selfClosing;
        return;
      }
      if (!inRow) return;

      if (name === "c") {
        const attrs = parseXmlAttrsSlice(xml, aStart, aEnd);
        cellRow = curRowIdx;
        cellCol = nextColIdx;
        if (attrs.r) {
          const parsedRef = parseCellRef(attrs.r);
          if (parsedRef) {
            cellRow = parsedRef.row;
            cellCol = parsedRef.col;
          }
        }
        nextColIdx = cellCol + 1;
        if (selfClosing) {
          inCell = false;
          return;
        }
        inCell = true;
        cellType = attrs.t || "";
        cellStyleIdx = attrs.s !== undefined && attrs.s !== "" ? Number(attrs.s) : -1;
        inV = false;
        vValue = null;
        inIs = false;
        rPhDepth = 0;
        inT = false;
        isChunks = [];
        isLen = 0;
        return;
      }
      if (!inCell) return;

      if (name === "v" && !inIs) {
        if (selfClosing) vValue = "";
        else { inV = true; vStart = tagEnd; }
      } else if (name === "is") {
        if (!selfClosing) { inIs = true; rPhDepth = 0; inT = false; isChunks = []; isLen = 0; }
      } else if (inIs && name === "rPh" && !selfClosing) {
        rPhDepth++;
      } else if (inIs && rPhDepth === 0 && name === "t" && !selfClosing) {
        inT = true;
        tStart = tagEnd;
      }
    },
    (name, tagStart) => {
      if (name === "sheetData") { inSheetData = false; inRow = false; inCell = false; return; }
      if (name === "mergeCells") { inMergeCells = false; return; }
      if (name === "row") { inRow = false; inCell = false; return; }
      if (!inCell) return;

      if (name === "v" && inV) {
        vValue = xml.slice(vStart, tagStart);
        inV = false;
      } else if (name === "t" && inIs && rPhDepth === 0 && inT) {
        if (isLen <= maxCellChars) {
          const decoded = decodeXmlEntities(xml.slice(tStart, tagStart));
          const budget = maxCellChars + 1 - isLen;
          const part = decoded.length > budget ? decoded.slice(0, budget) : decoded;
          isChunks.push(part);
          isLen += part.length;
        }
        inT = false;
      } else if (name === "rPh" && rPhDepth > 0) {
        rPhDepth--;
      } else if (name === "is" && inIs) {
        inIs = false;
        inT = false;
        rPhDepth = 0;
      } else if (name === "c") {
        commitCell();
        inCell = false;
        inV = false;
        inIs = false;
      }
    },
  );

  // Bounded merge expansion: only let merges whose anchor is inside data bounds expand
  // within maxRows/maxCols, and enforce total grid-slot budget across the workbook.
  for (const mg of merges) {
    if (mg.r1 <= storedMaxRow && mg.c1 <= storedMaxCol) {
      storedMaxRow = Math.min(maxRows - 1, Math.max(storedMaxRow, mg.r2));
      storedMaxCol = Math.min(maxCols - 1, Math.max(storedMaxCol, mg.c2));
    }
  }

  let rowCount = storedMaxRow >= 0 ? storedMaxRow + 1 : 0;
  let colCount = storedMaxCol >= 0 ? storedMaxCol + 1 : 0;

  if (rowCount > 0 && colCount > 0) {
    const slots = rowCount * colCount;
    if (slots > gridBudget.remaining) {
      const allowedRows = Math.floor(gridBudget.remaining / colCount);
      if (allowedRows < rowCount) {
        rowCount = Math.max(0, allowedRows);
        truncatedRows = true;
      }
      if (rowCount === 0 && gridBudget.remaining > 0) {
        colCount = Math.min(colCount, gridBudget.remaining);
        rowCount = 1;
        truncatedCols = true;
        truncatedRows = storedMaxRow > 0;
      }
    }
    gridBudget.remaining = Math.max(0, gridBudget.remaining - rowCount * colCount);
  }

  const rows = [];
  for (let r = 0; r < rowCount; r++) {
    const rCells = rowMap.get(r);
    const arr = new Array(colCount);
    for (let c = 0; c < colCount; c++) {
      arr[c] = rCells?.get(c) || null;
    }
    rows.push(arr);
  }

  // Deduplicate & discard overlapping merges so HTML table geometry stays valid and O(grid slots).
  const clippedMerges = [];
  if (rowCount > 0 && colCount > 0 && merges.length > 0) {
    const occupied = new Uint8Array(rowCount * colCount);
    for (const mg of merges) {
      if (mg.r1 >= rowCount || mg.c1 >= colCount) continue;
      const r2 = Math.min(mg.r2, rowCount - 1);
      const c2 = Math.min(mg.c2, colCount - 1);
      if (r2 === mg.r1 && c2 === mg.c1) continue;
      let conflict = false;
      for (let r = mg.r1; r <= r2 && !conflict; r++) {
        const base = r * colCount;
        for (let c = mg.c1; c <= c2; c++) {
          if (occupied[base + c]) { conflict = true; break; }
        }
      }
      if (conflict) continue;
      for (let r = mg.r1; r <= r2; r++) {
        const base = r * colCount;
        for (let c = mg.c1; c <= c2; c++) occupied[base + c] = 1;
      }
      clippedMerges.push({ r1: mg.r1, c1: mg.c1, r2, c2 });
    }
  }

  return {
    rows,
    colCount,
    totalRows: maxRowSeen >= 0 ? maxRowSeen + 1 : 0,
    totalCols: maxColSeen >= 0 ? maxColSeen + 1 : 0,
    truncatedRows,
    truncatedCols,
    merges: clippedMerges,
  };
}

export function parseXlsxBuffer(buf, limits = {}) {
  const maxSheets = limits.maxSheets ?? MAX_PREVIEW_SHEETS;
  const maxTotalCells = limits.maxTotalCells ?? MAX_PREVIEW_TOTAL_CELLS;
  const maxCellChars = limits.maxCellChars ?? MAX_CELL_TEXT_CHARS;
  const zip = readZipEntries(buf, limits);
  const { sheets: sheetDefs, date1904 } = parseWorkbookSheets(zip);
  if (!sheetDefs.length) {
    throw Object.assign(new Error("Workbook contains no worksheets"), { code: "NO_SHEETS" });
  }
  const sharedStrings = parseSharedStrings(zip.readEntryText("xl/sharedStrings.xml"), maxCellChars);
  const styles = parseStyles(zip.readEntryText("xl/styles.xml"));
  const gridBudget = { remaining: maxTotalCells };
  const truncatedSheets = sheetDefs.length > maxSheets;
  const parsedSheets = [];
  for (const def of sheetDefs.slice(0, maxSheets)) {
    const sheetXml = zip.readEntryText(def.target);
    if (!sheetXml) continue;
    const parsed = parseWorksheetXml(sheetXml, sharedStrings, styles, date1904, limits, gridBudget);
    parsedSheets.push({ name: def.name, ...parsed });
  }
  return {
    sheets: parsedSheets,
    totalSheets: sheetDefs.length,
    truncatedSheets,
  };
}

// ============================================================================
// RFC 4180 CSV / TSV parser (with UTF-8 / GB18030 auto-detection)
// ============================================================================

export function parseDelimitedBuffer(buf, delimiter = ",", limits = {}) {
  const maxRows = limits.maxRows ?? MAX_PREVIEW_ROWS;
  const maxCols = limits.maxCols ?? MAX_PREVIEW_COLS;
  const maxTotalCells = limits.maxTotalCells ?? MAX_PREVIEW_TOTAL_CELLS;
  const maxCellChars = limits.maxCellChars ?? MAX_CELL_TEXT_CHARS;
  const text = decodeTextBuffer(buf);
  const rows = [];
  let totalRows = 0;
  let totalCols = 0;
  let maxStoredCols = 0;
  let truncatedRows = false;
  let truncatedCols = false;
  let remainingSlots = maxTotalCells;

  let curRow = [];
  let field = "";
  let inQuotes = false;

  const commitRow = () => {
    curRow.push(field);
    field = "";
    totalRows++;
    if (curRow.length > totalCols) totalCols = curRow.length;
    const capCols = Math.min(curRow.length, maxCols);
    if (curRow.length > maxCols) truncatedCols = true;
    const nextCols = Math.max(capCols, maxStoredCols);
    const widenCost = Math.max(0, capCols - maxStoredCols) * rows.length;
    const addedSlots = Math.max(1, nextCols + widenCost);
    if (rows.length < maxRows && remainingSlots >= addedSlots) {
      const rowCells = new Array(capCols);
      for (let c = 0; c < capCols; c++) {
        const val = curRow[c];
        if (val === "") {
          rowCells[c] = null;
        } else {
          const clamped = clampCellText(val, maxCellChars);
          const isNumber = clamped.length <= 40 && /^-?\d+(?:\.\d+)?%?$/.test(clamped.trim());
          rowCells[c] = { text: clamped, isNumber };
        }
      }
      if (capCols > maxStoredCols) maxStoredCols = capCols;
      remainingSlots -= addedSlots;
      rows.push(rowCells);
    } else {
      truncatedRows = true;
    }
    curRow = [];
  };

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      inQuotes = true;
    } else if (ch === delimiter) {
      curRow.push(field);
      field = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      commitRow();
    } else if (ch === "\n") {
      commitRow();
    } else {
      field += ch;
    }
  }
  if (field !== "" || curRow.length > 0) {
    commitRow();
  }

  for (let r = 0; r < rows.length; r++) {
    while (rows[r].length < maxStoredCols) rows[r].push(null);
  }
  while (rows.length > 0 && rows[rows.length - 1].every(c => !c || c.text === "")) {
    rows.pop();
  }

  return {
    sheets: [{
      name: delimiter === "\t" ? "TSV" : "CSV",
      rows,
      colCount: maxStoredCols,
      totalRows,
      totalCols,
      truncatedRows,
      truncatedCols,
      merges: [],
    }],
    totalSheets: 1,
    truncatedSheets: false,
  };
}

export function parseSpreadsheetFile(fileName, buf, limits = {}) {
  const ext = path.extname(String(fileName || "")).toLowerCase();
  if (ext === ".csv" || ext === ".tsv") {
    if (buf.length > (limits.maxCsvBytes ?? MAX_CSV_PREVIEW_BYTES)) {
      return { errorReason: `该表格文件较大（${formatBytes(buf.length)}），已超过在线预览上限（8 MB），请直接下载原文件查看。` };
    }
    return { parsed: parseDelimitedBuffer(buf, ext === ".tsv" ? "\t" : ",", limits) };
  }
  if (buf.length > (limits.maxExcelBytes ?? MAX_EXCEL_PREVIEW_BYTES)) {
    return { errorReason: `该 Excel 文件较大（${formatBytes(buf.length)}），已超过在线预览上限（16 MB），请直接下载原文件查看。` };
  }
  if (isOle2Container(buf)) {
    if (ext === ".xls") {
      return { errorReason: "该文件为旧版二进制 .xls（Excel 97-2003）格式，暂不支持在线预览，请点击「下载原文件」使用 Excel / WPS 打开。" };
    }
    return { errorReason: "该 Excel 文件已加密受保护（或为旧版二进制格式），无法在线预览，请下载原文件后使用本地软件打开。" };
  }
  if (isZipSignature(buf)) {
    try {
      return { parsed: parseXlsxBuffer(buf, limits) };
    } catch (err) {
      if (err?.code === "ENCRYPTED") {
        return { errorReason: "该 Excel 文件已加密受保护，无法在线预览，请下载原文件后打开。" };
      }
      if (err?.code === "PREVIEW_LIMIT") {
        return { errorReason: "该 Excel 内部工作表数据体积超过在线预览安全上限，请直接下载原文件查看。" };
      }
      return { errorReason: "该 Excel 文件结构暂无法在线解析，请点击「下载原文件」使用本地软件打开。" };
    }
  }
  if (ext === ".xls" && !buf.includes(0)) {
    const sample = decodeTextBuffer(buf.subarray(0, Math.min(buf.length, 4096))).trimStart();
    if (sample && !/^<(?:!doctype|html|table|xml|\?xml)/i.test(sample)) {
      const delimiter = sample.includes("\t") ? "\t" : ",";
      return { parsed: parseDelimitedBuffer(buf, delimiter, limits) };
    }
    return { errorReason: "该 .xls 文件格式暂不支持直接在线预览，请点击「下载原文件」使用本地软件打开。" };
  }
  return { errorReason: "该表格文件格式异常或不受支持，请点击「下载原文件」使用本地软件打开。" };
}

// ============================================================================
// Spreadsheet HTML preview renderer
// ============================================================================

const PREVIEW_CSS = `
*{box-sizing:border-box}
:root{color-scheme:light dark;--bg:#f6f7f9;--card:#ffffff;--surface:#f8fafc;--text:#1b1f23;--muted:#5c6570;--border:#dde2e8;--grid-border:#e5e9ef;--header-bg:#f0f3f7;--row1-bg:#eef5ff;--row1-fg:#0d3b66;--accent:#1677ff;--accent-hover:#0958d9;--warn-bg:#fff8e6;--warn-fg:#8a5a00;--warn-border:#f2d28b;--excel-bg:#e6f4ea;--excel-fg:#137333;--md-bg:#e8f0fe;--md-fg:#1967d2;--code-bg:#f0f4f8;--hover:#f5f8fc}
@media(prefers-color-scheme:dark){:root{--bg:#121417;--card:#1c2026;--surface:#181c22;--text:#e6edf3;--muted:#8b949e;--border:#30363d;--grid-border:#2b313a;--header-bg:#222730;--row1-bg:#19283d;--row1-fg:#a5d6ff;--accent:#4493f8;--accent-hover:#6cb6ff;--warn-bg:#2d2410;--warn-fg:#f2cc60;--warn-border:#6e5415;--excel-bg:#163522;--excel-fg:#7ee787;--md-bg:#182b49;--md-fg:#79c0ff;--code-bg:#22272e;--hover:#212730}}
html,body{margin:0;padding:0;height:100%;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:var(--bg);color:var(--text);line-height:1.5}
.app{display:flex;flex-direction:column;height:100vh}
.topbar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 18px;background:var(--card);border-bottom:1px solid var(--border);flex-wrap:wrap}
.title-wrap{display:flex;align-items:center;gap:10px;min-width:0;flex:1 1 260px}
.badge{flex:none;font-size:11px;font-weight:700;padding:3px 8px;border-radius:6px;letter-spacing:.3px}
.badge-excel{background:var(--excel-bg);color:var(--excel-fg)}
.badge-md{background:var(--md-bg);color:var(--md-fg)}
.title-meta{min-width:0}
.file-title{font-weight:650;font-size:15px;word-break:break-all}
.sub-meta{font-size:12px;color:var(--muted);display:flex;flex-wrap:wrap;gap:6px 12px}
.actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.search-input{padding:7px 11px;border:1px solid var(--border);border-radius:8px;background:var(--bg);color:var(--text);font:inherit;font-size:13px;width:210px;max-width:100%}
.match-stat{font-size:12px;color:var(--muted);white-space:nowrap}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:7px 14px;border-radius:8px;border:1px solid var(--border);background:var(--card);color:var(--text);font:inherit;font-size:13px;font-weight:600;text-decoration:none;cursor:pointer;white-space:nowrap}
.btn-primary{background:var(--accent);border-color:var(--accent);color:#fff}
.btn-primary:hover{background:var(--accent-hover)}
.banner{flex:none;padding:8px 18px;font-size:12.5px;border-bottom:1px solid var(--border);background:var(--surface);color:var(--muted)}
.banner-warn{background:var(--warn-bg);color:var(--warn-fg);border-bottom-color:var(--warn-border)}
.tabs{flex:none;display:flex;align-items:center;gap:4px;padding:8px 16px 0;background:var(--surface);border-bottom:1px solid var(--border);overflow-x:auto}
.tab{flex:none;padding:7px 14px;border:1px solid transparent;border-bottom:none;border-radius:8px 8px 0 0;background:transparent;color:var(--muted);font:inherit;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap}
.tab:hover{color:var(--text);background:var(--hover)}
.tab.active{background:var(--card);color:var(--accent);border-color:var(--border);position:relative;top:1px}
.tab-count{font-size:11px;font-weight:500;opacity:.75;margin-left:5px}
.sheet-pane{flex:1;overflow:auto;background:var(--card)}
.sheet-pane[hidden]{display:none}
table.grid{border-collapse:separate;border-spacing:0;width:max-content;min-width:100%;font-size:13px}
table.grid th,table.grid td{border-right:1px solid var(--grid-border);border-bottom:1px solid var(--grid-border);padding:6px 10px;vertical-align:top;max-width:420px;white-space:pre-wrap;word-break:break-word}
table.grid thead th{position:sticky;top:0;z-index:2;background:var(--header-bg);color:var(--muted);font-weight:600;text-align:center;font-size:12px;user-select:none}
table.grid thead th.corner{left:0;z-index:3;width:44px;min-width:44px}
table.grid tbody th.rownum{position:sticky;left:0;z-index:1;background:var(--header-bg);color:var(--muted);font-weight:500;text-align:right;font-size:12px;width:44px;min-width:44px;user-select:none}
table.grid tbody tr:nth-child(even) td{background:var(--surface)}
table.grid tbody tr.first-row td{background:var(--row1-bg);color:var(--row1-fg);font-weight:600}
table.grid tbody tr:hover td{background:var(--hover)}
table.grid td.num{text-align:right;font-variant-numeric:tabular-nums}
table.grid td{cursor:copy}
.empty-state{padding:56px 20px;text-align:center;color:var(--muted)}
.fallback-card{max-width:520px;margin:56px auto;padding:28px 24px;background:var(--card);border:1px solid var(--border);border-radius:14px;text-align:center}
.fallback-card h2{margin:0 0 10px;font-size:18px}
.fallback-card p{margin:0 0 20px;color:var(--muted);font-size:14px}
.toast{position:fixed;right:18px;bottom:18px;padding:8px 14px;border-radius:8px;background:rgba(27,31,35,.92);color:#fff;font-size:12.5px;opacity:0;pointer-events:none;transition:opacity .18s}
.toast.show{opacity:1}
@media(max-width:640px){.topbar{padding:10px 12px}.search-input{width:150px}}
`;

function computeVerticalMergeGroups(rowCount, merges) {
  const rowGroup = new Int32Array(rowCount).fill(-1);
  const intervals = [];
  for (const mg of merges || []) {
    if (mg.r2 > mg.r1) intervals.push([mg.r1, mg.r2]);
  }
  if (!intervals.length) return rowGroup;
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let groupId = 0;
  let curStart = intervals[0][0];
  let curEnd = intervals[0][1];
  for (let i = 1; i < intervals.length; i++) {
    const [s, e] = intervals[i];
    if (s <= curEnd) {
      if (e > curEnd) curEnd = e;
    } else {
      for (let r = curStart; r <= curEnd && r < rowCount; r++) rowGroup[r] = groupId;
      groupId++;
      curStart = s;
      curEnd = e;
    }
  }
  for (let r = curStart; r <= curEnd && r < rowCount; r++) rowGroup[r] = groupId;
  return rowGroup;
}

function buildSheetTableHtml(sheet, htmlBudget) {
  if (!sheet.rows.length || sheet.colCount <= 0) {
    const emptyHtml = `<div class="empty-state">当前工作表「${escapeHtml(clampCellText(sheet.name, MAX_SHEET_NAME_CHARS))}」为空。</div>`;
    htmlBudget.remaining -= Buffer.byteLength(emptyHtml, "utf8");
    if (htmlBudget.remaining < 0) return { html: "", overflow: true };
    return { html: emptyHtml, overflow: false };
  }
  const rowCount = sheet.rows.length;
  const colCount = sheet.colCount;
  const anchorMap = new Map();
  const covered = new Uint8Array(rowCount * colCount);
  for (const mg of sheet.merges || []) {
    const rowspan = mg.r2 - mg.r1 + 1;
    const colspan = mg.c2 - mg.c1 + 1;
    if (rowspan === 1 && colspan === 1) continue;
    anchorMap.set(mg.r1 * colCount + mg.c1, { rowspan, colspan });
    for (let r = mg.r1; r <= mg.r2; r++) {
      const base = r * colCount;
      for (let c = mg.c1; c <= mg.c2; c++) {
        if (r === mg.r1 && c === mg.c1) continue;
        covered[base + c] = 1;
      }
    }
  }
  const hasRow1MultiRowMerge = (sheet.merges || []).some(mg => mg.r1 === 0 && mg.r2 > 0);
  const rowGroups = computeVerticalMergeGroups(rowCount, sheet.merges);

  const headCols = [];
  for (let c = 0; c < colCount; c++) {
    headCols.push(`<th>${indexToColLetter(c)}</th>`);
  }

  const bodyRows = [];
  for (let r = 0; r < rowCount; r++) {
    const row = sheet.rows[r];
    const base = r * colCount;
    const tds = [];
    for (let c = 0; c < colCount; c++) {
      const idx = base + c;
      if (covered[idx]) continue;
      const cell = row[c];
      const span = anchorMap.get(idx);
      const attrs = [];
      if (cell?.isNumber) attrs.push(`class="num"`);
      if (span?.rowspan > 1) attrs.push(`rowspan="${span.rowspan}"`);
      if (span?.colspan > 1) attrs.push(`colspan="${span.colspan}"`);
      const attrStr = attrs.length ? " " + attrs.join(" ") : "";
      tds.push(`<td${attrStr}>${cell ? escapeHtml(cell.text) : ""}</td>`);
    }
    const trAttrs = [];
    if (r === 0 && !hasRow1MultiRowMerge) trAttrs.push(`class="first-row"`);
    if (rowGroups[r] >= 0) trAttrs.push(`data-mg="${rowGroups[r]}"`);
    const trAttrStr = trAttrs.length ? " " + trAttrs.join(" ") : "";
    const rowHtml = `<tr${trAttrStr}><th class="rownum">${r + 1}</th>${tds.join("")}</tr>`;
    htmlBudget.remaining -= Buffer.byteLength(rowHtml, "utf8");
    if (htmlBudget.remaining < 0) return { html: "", overflow: true };
    bodyRows.push(rowHtml);
  }

  return {
    html: `<table class="grid"><thead><tr><th class="corner">#</th>${headCols.join("")}</tr></thead><tbody>${bodyRows.join("")}</tbody></table>`,
    overflow: false,
  };
}

export function renderSpreadsheetPreviewPage({ fileName, bytes, note, expiresAt, now, downloadHref, parsed, errorReason, maxHtmlBytes = MAX_PREVIEW_HTML_BYTES }) {
  const ext = path.extname(String(fileName || "")).toLowerCase().replace(/^\./, "").toUpperCase() || "EXCEL";
  const metaParts = [formatBytes(bytes), formatRemaining(expiresAt, now)];
  const warnings = [];
  let effectiveError = errorReason || "";

  let panesHtml = "";
  let tabsHtml = "";
  const safeSheetName = name => clampCellText(String(name || ""), MAX_SHEET_NAME_CHARS);
  if (!effectiveError && parsed?.sheets?.length) {
    metaParts.push(`共 ${parsed.totalSheets} 个工作表`);
    if (parsed.truncatedSheets) warnings.push(`仅展示前 ${parsed.sheets.length} 个工作表（共 ${parsed.totalSheets} 个）`);
    const truncRowsSheets = parsed.sheets.filter(s => s.truncatedRows).map(s => `${safeSheetName(s.name)}（展示前 ${s.rows.length} / 共 ${s.totalRows} 行）`);
    if (truncRowsSheets.length) warnings.push(`部分工作表行数超过预览上限：${truncRowsSheets.slice(0, 3).join("、")}${truncRowsSheets.length > 3 ? " 等" : ""}`);
    const truncColsSheets = parsed.sheets.filter(s => s.truncatedCols).map(s => safeSheetName(s.name));
    if (truncColsSheets.length) warnings.push(`部分工作表列数超过 ${MAX_PREVIEW_COLS} 列预览上限：${truncColsSheets.slice(0, 3).join("、")}`);

    tabsHtml = parsed.sheets.map((s, idx) =>
      `<button type="button" class="tab${idx === 0 ? " active" : ""}" data-tab="${idx}">${escapeHtml(safeSheetName(s.name))}<span class="tab-count">${s.totalRows}行</span></button>`
    ).join("");
    const chromeBytes = Buffer.byteLength(tabsHtml, "utf8") + Buffer.byteLength(warnings.join("；"), "utf8") * 2;
    const htmlBudget = { remaining: maxHtmlBytes - chromeBytes };
    if (htmlBudget.remaining < 0) {
      effectiveError = "该表格在线预览渲染内容超过安全上限，请点击「下载原文件」使用本地软件打开。";
    } else {
      const paneParts = [];
      for (let idx = 0; idx < parsed.sheets.length; idx++) {
        const built = buildSheetTableHtml(parsed.sheets[idx], htmlBudget);
        if (built.overflow) {
          effectiveError = "该表格在线预览渲染内容超过安全上限，请点击「下载原文件」使用本地软件打开。";
          break;
        }
        paneParts.push(`<section class="sheet-pane" data-pane="${idx}"${idx === 0 ? "" : " hidden"}>${built.html}</section>`);
      }
      if (!effectiveError) panesHtml = paneParts.join("");
    }
  }

  const noteHtml = note ? `<div class="banner">备注：${escapeHtml(note)}</div>` : "";
  const warnHtml = !effectiveError && warnings.length
    ? `<div class="banner banner-warn">在线预览提示：${escapeHtml(warnings.join("；"))}。如需完整数据请点击右上角「下载原文件」。</div>`
    : "";

  let contentHtml;
  let searchControls = "";
  if (effectiveError || !parsed?.sheets?.length) {
    const msg = effectiveError || "未在工作簿中找到可展示的数据表，请直接下载原文件查看。";
    contentHtml = `<div class="sheet-pane"><div class="fallback-card"><h2>暂不支持在线预览此表格</h2><p>${escapeHtml(msg)}</p><a class="btn btn-primary" href="${escapeHtml(downloadHref)}" download="${escapeHtml(fileName)}">下载原文件（${escapeHtml(formatBytes(bytes))}）</a></div></div>`;
  } else {
    searchControls = `<input id="grid-search" class="search-input" type="search" placeholder="筛选当前工作表内容..." aria-label="筛选表格"><span id="match-stat" class="match-stat"></span>`;
    contentHtml = `<div class="tabs" role="tablist">${tabsHtml}</div>${panesHtml}`;
  }

  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(fileName)} · 在线预览</title><style>${PREVIEW_CSS}</style></head>
<body><div class="app">
<header class="topbar">
<div class="title-wrap">
<span class="badge badge-excel">${escapeHtml(ext)}</span>
<div class="title-meta">
<div class="file-title">${escapeHtml(fileName)}</div>
<div class="sub-meta">${metaParts.map(p => `<span>${escapeHtml(p)}</span>`).join("")}</div>
</div>
</div>
<div class="actions">
${searchControls}
<a class="btn btn-primary" href="${escapeHtml(downloadHref)}" download="${escapeHtml(fileName)}">下载原文件</a>
</div>
</header>
${noteHtml}
${warnHtml}
${contentHtml}
</div>
<div id="toast" class="toast" role="status" aria-live="polite"></div>
<script>
(function(){
  var activeIdx=0;
  var tabs=document.querySelectorAll('.tab');
  var panes=document.querySelectorAll('.sheet-pane[data-pane]');
  var search=document.getElementById('grid-search');
  var stat=document.getElementById('match-stat');
  var toast=document.getElementById('toast');
  var toastTimer=null;
  function showToast(msg){
    if(!toast)return;
    toast.textContent=msg;
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer=setTimeout(function(){toast.classList.remove('show');},1500);
  }
  function applyFilter(){
    if(!search)return;
    var q=(search.value||'').trim().toLowerCase();
    var pane=document.querySelector('.sheet-pane[data-pane="'+activeIdx+'"]');
    if(!pane){if(stat)stat.textContent='';return;}
    var rows=pane.querySelectorAll('tbody tr');
    var shown=0,total=rows.length;
    if(!q){
      rows.forEach(function(tr){tr.style.display='';});
      if(stat)stat.textContent='';
      return;
    }
    var matchedGroups={};
    var rowHits=new Array(rows.length);
    rows.forEach(function(tr,idx){
      var txt=(tr.textContent||'').toLowerCase();
      var hit=txt.indexOf(q)>=0;
      rowHits[idx]=hit;
      if(hit){
        shown++;
        var mg=tr.getAttribute('data-mg');
        if(mg!==null)matchedGroups[mg]=true;
      }
    });
    rows.forEach(function(tr,idx){
      var mg=tr.getAttribute('data-mg');
      var keep=rowHits[idx]||(idx===0&&tr.classList.contains('first-row'))||(mg!==null&&matchedGroups[mg]);
      tr.style.display=keep?'':'none';
    });
    if(stat)stat.textContent='匹配 '+shown+' / '+total+' 行';
  }
  tabs.forEach(function(btn){
    btn.addEventListener('click',function(){
      activeIdx=Number(btn.getAttribute('data-tab'))||0;
      tabs.forEach(function(t){t.classList.toggle('active',Number(t.getAttribute('data-tab'))===activeIdx);});
      panes.forEach(function(p){p.hidden=Number(p.getAttribute('data-pane'))!==activeIdx;});
      applyFilter();
    });
  });
  if(search)search.addEventListener('input',applyFilter);
  document.addEventListener('click',function(e){
    var td=e.target&&e.target.closest?e.target.closest('table.grid td'):null;
    if(!td)return;
    var val=(td.textContent||'').trim();
    if(!val)return;
    if(navigator.clipboard&&navigator.clipboard.writeText){
      navigator.clipboard.writeText(val).then(function(){showToast('已复制单元格内容');},function(){});
    }else{
      try{
        var ta=document.createElement('textarea');
        ta.value=val;ta.style.position='fixed';ta.style.opacity='0';
        document.body.appendChild(ta);ta.select();document.execCommand('copy');
        document.body.removeChild(ta);showToast('已复制单元格内容');
      }catch(err){}
    }
  });
})();
</script></body></html>`;
}

// ============================================================================
// Safe O(N) Markdown renderer (all raw HTML escaped, strict URL whitelist)
// ============================================================================

function sanitizeHref(raw) {
  const trimmed = String(raw || "").trim();
  if (/^(?:https?:\/\/|mailto:|#)/i.test(trimmed)) return trimmed;
  return "";
}

// Linear-time delimiter formatter (e.g. **bold**, ~~del~~, *em*); guaranteed O(N).
function applyDelimitedTag(str, delim, openTag, closeTag) {
  const dLen = delim.length;
  let out = "";
  let pos = 0;
  while (pos < str.length) {
    const start = str.indexOf(delim, pos);
    if (start < 0) { out += str.slice(pos); break; }
    const end = str.indexOf(delim, start + dLen);
    if (end < 0) { out += str.slice(pos); break; }
    if (end === start + dLen) {
      out += str.slice(pos, end + dLen);
      pos = end + dLen;
      continue;
    }
    out += str.slice(pos, start) + openTag + str.slice(start + dLen, end) + closeTag;
    pos = end + dLen;
  }
  return out;
}

function applyEmphasis(escapedText) {
  let s = applyDelimitedTag(escapedText, "***", "<strong><em>", "</em></strong>");
  s = applyDelimitedTag(s, "**", "<strong>", "</strong>");
  s = applyDelimitedTag(s, "~~", "<del>", "</del>");
  s = applyDelimitedTag(s, "*", "<em>", "</em>");
  return s;
}

function renderMarkdownSegment(segment) {
  const escaped = escapeHtml(segment);
  const linkSlots = [];
  let withPlaceholders = "";
  let pos = 0;
  const len = escaped.length;

  // Strictly O(N) monotone-pointer link scanner: each cursor only advances forward,
  // preventing quadratic rescanning on nested '[' or invalid '(...' tails.
  let nextOpenB = -1;
  let nextCloseB = -1;
  let nextCloseP = -1;
  let nextSpace = -1;
  let noMoreCloseB = false;
  let noMoreCloseP = false;
  let noMoreSpace = false;

  const findNextSpace = from => {
    if (noMoreSpace) return -1;
    if (nextSpace >= from) return nextSpace;
    for (let k = Math.max(from, nextSpace + 1); k < len; k++) {
      if (escaped.charCodeAt(k) <= 32) {
        nextSpace = k;
        return k;
      }
    }
    noMoreSpace = true;
    nextSpace = -1;
    return -1;
  };

  while (pos < len) {
    const openB = nextOpenB >= pos ? nextOpenB : escaped.indexOf("[", pos);
    if (openB < 0) { withPlaceholders += escaped.slice(pos); break; }
    if (noMoreCloseB) { withPlaceholders += escaped.slice(pos); break; }
    if (nextCloseB <= openB) {
      nextCloseB = escaped.indexOf("]", openB + 1);
      if (nextCloseB < 0) { noMoreCloseB = true; withPlaceholders += escaped.slice(pos); break; }
    }
    const closeB = nextCloseB;
    if (nextOpenB <= openB) {
      nextOpenB = escaped.indexOf("[", openB + 1);
    }
    if (nextOpenB >= 0 && nextOpenB < closeB) {
      withPlaceholders += escaped.slice(pos, nextOpenB);
      pos = nextOpenB;
      continue;
    }
    if (closeB + 1 < len && escaped.charCodeAt(closeB + 1) === 40 && !noMoreCloseP) { // '('
      if (nextCloseP < closeB + 2) {
        nextCloseP = escaped.indexOf(")", closeB + 2);
        if (nextCloseP < 0) { noMoreCloseP = true; }
      }
      const closeP = nextCloseP;
      if (closeP >= closeB + 2) {
        const urlStart = closeB + 2;
        const urlLen = closeP - urlStart;
        const labelLen = closeB - openB - 1;
        const wsIdx = findNextSpace(urlStart);
        const hasWs = wsIdx >= urlStart && wsIdx < closeP;
        if (labelLen > 0 && urlLen > 0 && urlLen <= 4096 && !hasWs) {
          const rawLabel = escaped.slice(openB + 1, closeB);
          const rawUrl = escaped.slice(urlStart, closeP);
          const unescapedUrl = rawUrl.replace(/&amp;/g, "&");
          const safeUrl = sanitizeHref(unescapedUrl);
          const formattedLabel = applyEmphasis(rawLabel);
          const slotIdx = linkSlots.length;
          linkSlots.push(
            safeUrl
              ? `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">${formattedLabel}</a>`
              : formattedLabel,
          );
          withPlaceholders += escaped.slice(pos, openB) + `\x00L${slotIdx}\x00`;
          pos = closeP + 1;
          continue;
        }
      }
    }
    withPlaceholders += escaped.slice(pos, closeB + 1);
    pos = closeB + 1;
  }

  let formatted = applyEmphasis(withPlaceholders);
  if (linkSlots.length > 0) {
    formatted = formatted.replace(/\x00L(\d+)\x00/g, (_, idx) => linkSlots[Number(idx)] ?? "");
  }
  return formatted;
}

function renderInlineMarkdown(text) {
  // Strip NUL bytes so internal link placeholders can never collide with user input.
  // eslint-disable-next-line no-control-regex
  const clean = String(text || "").replace(/\x00/g, "");
  let out = "";
  let pos = 0;
  while (pos < clean.length) {
    const tick = clean.indexOf("`", pos);
    if (tick < 0) { out += renderMarkdownSegment(clean.slice(pos)); break; }
    const closeTick = clean.indexOf("`", tick + 1);
    if (closeTick < 0) { out += renderMarkdownSegment(clean.slice(pos)); break; }
    if (tick > pos) out += renderMarkdownSegment(clean.slice(pos, tick));
    if (closeTick === tick + 1) {
      out += "``";
    } else {
      out += `<code>${escapeHtml(clean.slice(tick + 1, closeTick))}</code>`;
    }
    pos = closeTick + 1;
  }
  return out;
}

function isTableSeparatorLine(line) {
  const t = line.trim();
  if (!t.includes("|")) return false;
  const cells = t.replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
  return cells.length >= 1 && cells.every(c => /^:?-{3,}:?$/.test(c));
}

function splitTableRow(line) {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map(c => c.trim());
}

export function renderMarkdownToSafeHtml(markdown) {
  const lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fenceMatch = /^```([A-Za-z0-9_-]*)\s*$/.exec(line);
    if (fenceMatch) {
      const codeLines = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    if (/^(?:---+|\*\*\*+|___+)\s*$/.test(line.trim())) {
      out.push("<hr>");
      i++;
      continue;
    }
    const hMatch = /^(#{1,6})\s+(.+)$/.exec(line);
    if (hMatch) {
      const lvl = hMatch[1].length;
      out.push(`<h${lvl}>${renderInlineMarkdown(hMatch[2].trim())}</h${lvl}>`);
      i++;
      continue;
    }
    if (/^>\s?/.test(line)) {
      const qLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        qLines.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      out.push(`<blockquote>${qLines.map(renderInlineMarkdown).join("<br>")}</blockquote>`);
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) {
      const headers = splitTableRow(line);
      const aligns = splitTableRow(lines[i + 1]).map(c =>
        c.startsWith(":") && c.endsWith(":") ? "center" : c.endsWith(":") ? "right" : "left"
      );
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        bodyRows.push(splitTableRow(lines[i]));
        i++;
      }
      const thHtml = headers.map((h, idx) => `<th style="text-align:${aligns[idx] || "left"}">${renderInlineMarkdown(h)}</th>`).join("");
      const tbHtml = bodyRows.map(r => `<tr>${headers.map((_, idx) => `<td style="text-align:${aligns[idx] || "left"}">${renderInlineMarkdown(r[idx] || "")}</td>`).join("")}</tr>`).join("");
      out.push(`<div class="md-table-wrap"><table><thead><tr>${thHtml}</tr></thead><tbody>${tbHtml}</tbody></table></div>`);
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        const rawItem = lines[i].replace(/^\s*[-*+]\s+/, "");
        const task = /^\[([ xX])\]\s+(.*)$/.exec(rawItem);
        if (task) {
          const checked = task[1].toLowerCase() === "x";
          items.push(`<li class="task"><input type="checkbox" disabled${checked ? " checked" : ""}> ${renderInlineMarkdown(task[2])}</li>`);
        } else {
          items.push(`<li>${renderInlineMarkdown(rawItem)}</li>`);
        }
        i++;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInlineMarkdown(lines[i].replace(/^\s*\d+\.\s+/, ""))}</li>`);
        i++;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }
    const pLines = [];
    while (
      i < lines.length
      && lines[i].trim()
      && !/^```/.test(lines[i])
      && !/^#{1,6}\s+/.test(lines[i])
      && !/^>\s?/.test(lines[i])
      && !/^\s*[-*+]\s+/.test(lines[i])
      && !/^\s*\d+\.\s+/.test(lines[i])
      && !/^(?:---+|\*\*\*+|___+)\s*$/.test(lines[i].trim())
    ) {
      if (lines[i].includes("|") && i + 1 < lines.length && isTableSeparatorLine(lines[i + 1])) break;
      pLines.push(lines[i]);
      i++;
    }
    out.push(`<p>${pLines.map(renderInlineMarkdown).join("<br>")}</p>`);
  }
  return out.join("\n");
}

const MARKDOWN_EXTRA_CSS = `
.md-wrap{flex:1;overflow:auto;padding:24px 16px}
.md-doc{max-width:860px;margin:0 auto;padding:28px 32px;background:var(--card);border:1px solid var(--border);border-radius:14px;font-size:15px;line-height:1.72}
.md-doc h1,.md-doc h2,.md-doc h3,.md-doc h4{margin:1.3em 0 .5em;line-height:1.3}
.md-doc h1{font-size:24px;padding-bottom:8px;border-bottom:1px solid var(--border);margin-top:0}
.md-doc h2{font-size:20px;padding-bottom:6px;border-bottom:1px solid var(--border)}
.md-doc h3{font-size:17px}
.md-doc p{margin:.75em 0}
.md-doc a{color:var(--accent);text-decoration:none}
.md-doc a:hover{text-decoration:underline}
.md-doc code{padding:2px 6px;border-radius:5px;background:var(--code-bg);font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.9em}
.md-doc pre{padding:14px 16px;border-radius:10px;background:var(--code-bg);overflow-x:auto;line-height:1.5}
.md-doc pre code{padding:0;background:transparent;font-size:13px}
.md-doc blockquote{margin:1em 0;padding:6px 14px;border-left:4px solid var(--accent);background:var(--surface);color:var(--muted);border-radius:0 8px 8px 0}
.md-doc ul,.md-doc ol{padding-left:22px;margin:.75em 0}
.md-doc li.task{list-style:none;margin-left:-18px}
.md-doc hr{border:none;border-top:1px solid var(--border);margin:20px 0}
.md-table-wrap{overflow-x:auto;margin:1em 0}
.md-doc table{border-collapse:collapse;width:100%;font-size:14px}
.md-doc th,.md-doc td{border:1px solid var(--border);padding:7px 11px}
.md-doc th{background:var(--header-bg);font-weight:600}
@media(max-width:640px){.md-wrap{padding:12px 8px}.md-doc{padding:18px 16px}}
`;

export function renderMarkdownPreviewPage({ fileName, bytes, note, expiresAt, now, downloadHref, buf }) {
  const metaParts = [formatBytes(bytes), formatRemaining(expiresAt, now)];
  const noteHtml = note ? `<div class="banner">备注：${escapeHtml(note)}</div>` : "";
  let bodyHtml;
  if (!buf || bytes > MAX_MARKDOWN_PREVIEW_BYTES || buf.length > MAX_MARKDOWN_PREVIEW_BYTES) {
    bodyHtml = `<div class="fallback-card"><h2>文档过大，暂不在线渲染</h2><p>该 Markdown 文件为 ${escapeHtml(formatBytes(bytes))}，超过在线渲染上限（2 MB），请下载原文件查看。</p><a class="btn btn-primary" href="${escapeHtml(downloadHref)}" download="${escapeHtml(fileName)}">下载原文件</a></div>`;
  } else {
    const text = decodeTextBuffer(buf);
    bodyHtml = `<article class="md-doc">${renderMarkdownToSafeHtml(text)}</article>`;
  }
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(fileName)} · 在线预览</title><style>${PREVIEW_CSS}${MARKDOWN_EXTRA_CSS}</style></head>
<body><div class="app">
<header class="topbar">
<div class="title-wrap">
<span class="badge badge-md">MD</span>
<div class="title-meta">
<div class="file-title">${escapeHtml(fileName)}</div>
<div class="sub-meta">${metaParts.map(p => `<span>${escapeHtml(p)}</span>`).join("")}</div>
</div>
</div>
<div class="actions">
<a class="btn btn-primary" href="${escapeHtml(downloadHref)}" download="${escapeHtml(fileName)}">下载原文件</a>
</div>
</header>
${noteHtml}
<main class="md-wrap">${bodyHtml}</main>
</div></body></html>`;
}
