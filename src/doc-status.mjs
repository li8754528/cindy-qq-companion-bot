import fs from "node:fs";
import path from "node:path";

const MAX_ITEMS = 200;
const MAX_INDEX_BYTES = 2 * 1024 * 1024;
const clean = (value, max = 120) =>
  typeof value === "string"
    ? value.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max)
    : "";

function isWithinDir(parentReal, childReal) {
  const rel = path.relative(parentReal, childReal);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function safeReadIndexFile(projectDir) {
  let realProject;
  try {
    realProject = fs.realpathSync(projectDir);
  } catch {
    return { status: "missing" };
  }
  const proposalsDir = path.join(realProject, "proposals");
  let proposalsStat;
  try {
    proposalsStat = fs.lstatSync(proposalsDir);
  } catch {
    return { status: "missing" };
  }
  if (proposalsStat.isSymbolicLink() || !proposalsStat.isDirectory()) {
    return { status: "blocked" };
  }
  let realProposals;
  try {
    realProposals = fs.realpathSync(proposalsDir);
  } catch {
    return { status: "missing" };
  }
  if (!isWithinDir(realProject, realProposals)) {
    return { status: "blocked" };
  }
  const indexPath = path.join(realProposals, "index.json");
  let indexStat;
  try {
    indexStat = fs.lstatSync(indexPath);
  } catch {
    return { status: "missing" };
  }
  if (indexStat.isSymbolicLink() || !indexStat.isFile()) {
    return { status: "blocked" };
  }
  let realIndex;
  try {
    realIndex = fs.realpathSync(indexPath);
  } catch {
    return { status: "missing" };
  }
  if (!isWithinDir(realProposals, realIndex) || !isWithinDir(realProject, realIndex)) {
    return { status: "blocked" };
  }
  let fd;
  try {
    fd = fs.openSync(realIndex, "r");
    const fstat = fs.fstatSync(fd);
    if (!fstat.isFile()) {
      return { status: "blocked" };
    }
    if (fstat.size > MAX_INDEX_BYTES) {
      return { status: "error", code: "INDEX_TOO_LARGE" };
    }
    const chunks = [];
    let totalRead = 0;
    const buf = Buffer.allocUnsafe(65536);
    while (true) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n <= 0) break;
      totalRead += n;
      if (totalRead > MAX_INDEX_BYTES) {
        return { status: "error", code: "INDEX_TOO_LARGE" };
      }
      chunks.push(Buffer.from(buf.subarray(0, n)));
    }
    const rawText = Buffer.concat(chunks, totalRead).toString("utf8");
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !Array.isArray(parsed.items)) {
      return { status: "error", code: "INDEX_INVALID" };
    }
    return { status: "ok", parsed };
  } catch {
    return { status: "error", code: "INDEX_INVALID" };
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

export function readProposalsFromProjects(params = {}) {
  const projects = Array.isArray(params?.projects) ? params.projects : [];
  const query = clean(params?.query, 80).toLowerCase();
  const seenProjects = new Set();
  const byProjectAndId = new Map();
  let indexFound = 0;
  let indexErrors = 0;
  let matchedProjects = 0;

  for (const entry of projects) {
    const rawDir = typeof entry === "string" ? entry : entry?.projectId;
    if (typeof rawDir !== "string" || !rawDir.trim() || rawDir.includes("\u0000")) continue;
    const normalized = path.resolve(rawDir.trim());
    const projKey = process.platform === "win32" ? normalized.toLowerCase() : normalized;
    if (seenProjects.has(projKey)) continue;
    seenProjects.add(projKey);

    const readRes = safeReadIndexFile(normalized);
    if (readRes.status === "missing") continue;
    if (readRes.status === "error" || readRes.status === "blocked") {
      indexErrors += 1;
      continue;
    }
    indexFound += 1;
    matchedProjects += 1;
    const groupLabel = typeof entry === "object" ? clean(entry?.groupLabel, 60) : "";

    for (const item of readRes.parsed.items) {
      if (!item || typeof item !== "object") continue;
      const id = clean(item.id, 64);
      if (!id) continue;
      const rec = {
        id,
        title: clean(item.title, 80) || "(未命名)",
        status: clean(item.status, 32) || "策划定稿中",
        version: clean(item.version, 24),
        domain: clean(item.domain, 16) || "BY",
        source: clean(item.source, 160),
        updatedAt: clean(item.updatedAt, 32),
        branch: clean(item.branch, 80),
        svnRev: clean(item.svnRev, 32),
        groupLabel,
      };
      const compositeKey = `${projKey}::${id}`;
      const prev = byProjectAndId.get(compositeKey);
      if (!prev || rec.updatedAt > prev.updatedAt) {
        byProjectAndId.set(compositeKey, rec);
      }
    }
  }

  let all = [...byProjectAndId.values()].sort((a, b) => {
    const cmp = (b.updatedAt || "").localeCompare(a.updatedAt || "");
    if (cmp !== 0) return cmp;
    const idCmp = (b.id || "").localeCompare(a.id || "");
    return idCmp !== 0 ? idCmp : (a.groupLabel || "").localeCompare(b.groupLabel || "");
  });

  if (query) {
    all = all.filter(
      item =>
        item.id.toLowerCase().includes(query) ||
        item.title.toLowerCase().includes(query) ||
        item.status.toLowerCase().includes(query) ||
        (item.groupLabel && item.groupLabel.toLowerCase().includes(query))
    );
  }

  return {
    indexFound,
    indexErrors,
    projectCount: matchedProjects,
    total: all.length,
    items: all.slice(0, MAX_ITEMS),
  };
}

export { formatDocListReply } from "./doc-format.mjs";
