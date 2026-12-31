import { fault } from './controller.mjs';

const ID_RE = /^[A-Za-z0-9_-]{1,160}$/;
const APP_ID_RE = /^\d{4,30}$/;
const MAX_OWNERS = 10000;
const MAX_MEMBERS = 5000;
const MAX_COMMITTED_COMMANDS = 500;
const MAX_DAILY_KEYS = 62;
const MAX_MONTHLY_KEYS = 24;
const MAX_SEEN_USAGE_IDS = 4096;
const MAX_QQ_TEXT = 1800;
const SEEN_FLUSH_INTERVAL_MS = 5 * 60 * 1000;

export function nonNegInt(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export const REAL_NAME_RE = /^[\u3400-\u4dbf\u4e00-\u9fff]{2,4}$/;

export function isValidRealName(value) {
  if (typeof value !== 'string') return false;
  return REAL_NAME_RE.test(value.trim());
}

export function sanitizeDisplayName(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30);
}

export function dayKey(ms) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function monthKey(ms) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function formatTokens(count) {
  const safe = nonNegInt(count);
  return safe.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

function rowTokens(row) {
  if (!row || typeof row !== 'object') return 0;
  return (
    nonNegInt(row.inputTokens) +
    nonNegInt(row.outputTokens) +
    nonNegInt(row.cacheReadTokens) +
    nonNegInt(row.cacheCreationTokens)
  );
}

function claimUsageId(seen, sessionId, usageId) {
  if (typeof usageId !== 'string' || !usageId) return true;
  const key = `${sessionId}:${usageId}`;
  if (seen.has(key)) return false;
  seen.add(key);
  if (seen.size > MAX_SEEN_USAGE_IDS) {
    seen.delete(seen.values().next().value);
  }
  return true;
}

export function extractTurnTokens(sessionId, usage, seenUsageIds) {
  if (!usage || typeof usage !== 'object') return 0;
  const top = rowTokens(usage);
  const requests = Array.isArray(usage.requests) ? usage.requests : [];
  if (top === 0) {
    if (!requests.length) return 0;
    let sum = 0;
    for (const row of requests) {
      if (!row || typeof row !== 'object' || row.complete === false) continue;
      if (!claimUsageId(seenUsageIds, sessionId, row.usageId)) continue;
      sum += rowTokens(row);
    }
    return sum;
  }
  let extra = 0;
  for (const row of requests) {
    if (!row || typeof row !== 'object') continue;
    if (row.includedInTurnTotal !== false || row.complete === false) continue;
    if (!claimUsageId(seenUsageIds, sessionId, row.usageId)) continue;
    extra += rowTokens(row);
  }
  return top + extra;
}

export function extractSubagentTokens(sessionId, requests, seenUsageIds) {
  if (!Array.isArray(requests) || !requests.length) return 0;
  let sum = 0;
  for (const row of requests) {
    if (!row || typeof row !== 'object') continue;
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
  return !!identity && typeof identity.appId === 'string' && APP_ID_RE.test(identity.appId);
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
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (keyRe.test(k) && Number.isSafeInteger(v) && v >= 0) out[k] = v;
  }
  return out;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

function normalizeStored(raw) {
  if (!raw) return { schema: 1, owners: {}, members: {}, names: {}, seen: {}, committedCommands: {} };
  if (raw.schema !== 1 || typeof raw !== 'object') {
    throw fault('USAGE_STATE_UNSUPPORTED', '用量统计数据版本不兼容，已保留原文件。');
  }
  const owners = {};
  if (raw.owners && typeof raw.owners === 'object' && !Array.isArray(raw.owners)) {
    for (const [taskId, info] of Object.entries(raw.owners)) {
      if (
        typeof taskId !== 'string' ||
        !taskId ||
        taskId.length > 160 ||
        !info ||
        typeof info !== 'object' ||
        !ID_RE.test(info.botId || '') ||
        !ID_RE.test(info.groupId || '') ||
        !ID_RE.test(info.senderId || '')
      ) continue;
      owners[taskId] = {
        botId: info.botId,
        groupId: info.groupId,
        senderId: info.senderId,
        boundAt: Number.isSafeInteger(info.boundAt) && info.boundAt >= 0 ? info.boundAt : 0,
      };
    }
  }
  const members = {};
  if (raw.members && typeof raw.members === 'object' && !Array.isArray(raw.members)) {
    for (const entry of Object.values(raw.members)) {
      if (
        !entry ||
        typeof entry !== 'object' ||
        !ID_RE.test(entry.botId || '') ||
        !ID_RE.test(entry.groupId || '') ||
        !ID_RE.test(entry.senderId || '')
      ) continue;
      const key = memberKey(entry.botId, entry.groupId, entry.senderId);
      members[key] = {
        botId: entry.botId,
        groupId: entry.groupId,
        senderId: entry.senderId,
        total: Number.isSafeInteger(entry.total) && entry.total >= 0 ? entry.total : 0,
        daily: pruneMapKeys(validateBucketMap(entry.daily, DAY_RE), MAX_DAILY_KEYS),
        monthly: pruneMapKeys(validateBucketMap(entry.monthly, MONTH_RE), MAX_MONTHLY_KEYS),
        updatedAt: Number.isSafeInteger(entry.updatedAt) && entry.updatedAt >= 0 ? entry.updatedAt : 0,
      };
    }
  }
  const names = {};
  if (raw.names && typeof raw.names === 'object' && !Array.isArray(raw.names)) {
    for (const [key, entry] of Object.entries(raw.names)) {
      if (!entry || typeof entry !== 'object') continue;
      const alias = sanitizeDisplayName(entry.alias);
      const observed = sanitizeDisplayName(entry.observed);
      if (!alias && !observed) continue;
      const hasIdentity = typeof entry.appId === 'string' && APP_ID_RE.test(entry.appId) && typeof entry.sandbox === 'boolean';
      names[key] = {
        ...(alias ? { alias } : {}),
        ...(observed ? { observed } : {}),
        ...(hasIdentity ? { appId: entry.appId, sandbox: entry.sandbox } : {}),
        updatedAt: Number.isSafeInteger(entry.updatedAt) && entry.updatedAt >= 0 ? entry.updatedAt : 0,
      };
    }
  }
  const seen = {};
  if (raw.seen && typeof raw.seen === 'object' && !Array.isArray(raw.seen)) {
    for (const [key, entry] of Object.entries(raw.seen)) {
      const parts = key.split(':');
      if (parts.length !== 5 || !ID_RE.test(parts[0]) || !APP_ID_RE.test(parts[1]) || (parts[2] !== '0' && parts[2] !== '1') || !ID_RE.test(parts[3]) || !ID_RE.test(parts[4])) continue;
      const ts = typeof entry === 'number' ? entry : entry?.ts;
      if (!Number.isSafeInteger(ts) || ts < 0) continue;
      const observed = typeof entry === 'object' && entry ? sanitizeDisplayName(entry.observed) : '';
      const alias = typeof entry === 'object' && entry ? sanitizeDisplayName(entry.alias) : '';
      seen[key] = { ts, ...(observed ? { observed } : {}), ...(alias ? { alias } : {}) };
    }
    const seenKeys = Object.keys(seen);
    if (seenKeys.length > MAX_MEMBERS) {
      seenKeys.sort((a, b) => (seen[a].ts || 0) - (seen[b].ts || 0));
      const drop = seenKeys.length - MAX_MEMBERS;
      for (let i = 0; i < drop; i++) delete seen[seenKeys[i]];
    }
  }
  const committedCommands = {};
  if (raw.committedCommands && typeof raw.committedCommands === 'object' && !Array.isArray(raw.committedCommands)) {
    for (const [cmdId, entry] of Object.entries(raw.committedCommands)) {
      if (typeof cmdId !== 'string' || cmdId.length === 0 || cmdId.length > 160) continue;
      if (Number.isSafeInteger(entry) && entry >= 0) {
        committedCommands[cmdId] = { ts: entry, confirmed: false };
      } else if (entry && typeof entry === 'object' && !Array.isArray(entry) && Number.isSafeInteger(entry.ts) && entry.ts >= 0) {
        committedCommands[cmdId] = { ts: entry.ts, confirmed: entry.confirmed === true };
      }
    }
    const confirmedKeys = Object.keys(committedCommands).filter(k => committedCommands[k].confirmed === true);
    if (confirmedKeys.length > MAX_COMMITTED_COMMANDS) {
      const drop = confirmedKeys.length - MAX_COMMITTED_COMMANDS;
      for (let i = 0; i < drop; i++) delete committedCommands[confirmedKeys[i]];
    }
  }
  return { schema: 1, owners, members, names, seen, committedCommands };
}

export class UsageLedger {
  constructor(io) {
    this.io = io;
    this.data = { schema: 1, owners: {}, members: {}, names: {}, seen: {}, committedCommands: {} };
    this.seenUsageIds = new Set();
    this.persistedSeen = new Map();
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
    const snapshot = JSON.parse(JSON.stringify(this.data));
    const run = this.writeChain.then(async () => {
      await this.io.write(snapshot);
      this.persistedSeen.clear();
      for (const [key, entry] of Object.entries(snapshot.seen || {})) {
        this.persistedSeen.set(key, entry.ts || 0);
      }
    });
    this.writeChain = run.catch(() => {});
    return run;
  }

  scheduleSeenSave() {
    if (this.savingSeen) {
      this.seenSaveQueued = true;
      return;
    }
    this.savingSeen = true;
    void this.save().catch(() => {}).finally(() => {
      this.savingSeen = false;
      if (this.seenSaveQueued) {
        this.seenSaveQueued = false;
        this.scheduleSeenSave();
      }
    });
  }

  bindSession(taskId, { botId, groupId, senderId }, persist = true) {
    if (
      typeof taskId !== 'string' ||
      !taskId ||
      taskId.length > 160 ||
      !ID_RE.test(botId || '') ||
      !ID_RE.test(groupId || '') ||
      !ID_RE.test(senderId || '')
    ) {
      return false;
    }
    const existing = this.data.owners[taskId];
    if (
      existing &&
      existing.botId === botId &&
      existing.groupId === groupId &&
      existing.senderId === senderId
    ) {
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
    const out = new Set();
    if (!ID_RE.test(botId || '')) return out;
    const prefix = `${botId}:`;
    for (const key of Object.keys(this.data.seen || {})) {
      if (!key.startsWith(prefix)) continue;
      const parts = key.split(':');
      if (parts.length === 5 && APP_ID_RE.test(parts[1]) && (parts[2] === '0' || parts[2] === '1')) {
        out.add(`${parts[1]}:${parts[2]}`);
      }
    }
    for (const [key, entry] of Object.entries(this.data.names || {})) {
      if (!key.startsWith(prefix) || !entry || typeof entry !== 'object') continue;
      if (typeof entry.appId === 'string' && APP_ID_RE.test(entry.appId) && typeof entry.sandbox === 'boolean') {
        out.add(`${entry.appId}:${entry.sandbox ? 1 : 0}`);
      }
    }
    return out;
  }

  observeMember(botId, groupId, senderId, rawName = '', seenAt = this.now(), persist = true, identity = null, options = null) {
    if (!ID_RE.test(botId || '') || !ID_RE.test(groupId || '') || !ID_RE.test(senderId || '')) return false;
    const observed = sanitizeDisplayName(rawName);
    const ts = Number.isSafeInteger(seenAt) && seenAt >= 0 ? seenAt : this.now();
    let shouldPersist = false;
    if (validIdentity(identity)) {
      const idKey = identityMemberKey(botId, identity.appId, !!identity.sandbox, groupId, senderId);
      this.data.seen ??= {};
      const existing = this.data.seen[idKey];
      const isNew = existing === undefined;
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
      let legacyAlias = '', legacyObserved = '', migratedLegacyName = false;
      if (options?.migrateLegacyName === true) {
        const legacyKey = memberKey(botId, groupId, senderId);
        const legacyEntry = this.data.names[legacyKey];
        if (legacyEntry && legacyEntry.appId === undefined) {
          legacyAlias = legacyEntry.alias || '';
          legacyObserved = legacyEntry.observed || '';
          // Persist ownership on the original names entry so a later AppID on the same slot can never re-claim it.
          this.data.names[legacyKey] = {
            ...legacyEntry,
            appId: identity.appId,
            sandbox: !!identity.sandbox,
          };
          migratedLegacyName = true;
        }
      }
      const prevObserved = existing?.observed || '';
      const prevAlias = existing?.alias || '';
      const nextObserved = observed || prevObserved || legacyObserved;
      const nextAlias = prevAlias || legacyAlias;
      const seenEntryChanged = isNew || migratedLegacyName || nextObserved !== prevObserved || nextAlias !== prevAlias;
      this.data.seen[idKey] = {
        ts: nextTs,
        ...(nextObserved ? { observed: nextObserved } : {}),
        ...(nextAlias ? { alias: nextAlias } : {}),
      };
      const persistedTs = this.persistedSeen.get(idKey);
      const seenAdvanced = persistedTs === undefined || nextTs - persistedTs >= SEEN_FLUSH_INTERVAL_MS;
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
            ...(sameIdentity && current.alias ? { alias: current.alias } : {}),
            observed,
            appId: identity.appId,
            sandbox: !!identity.sandbox,
            updatedAt: this.now(),
          };
          shouldPersist = true;
        }
      } else if (current.observed !== observed) {
        this.data.names[key] = {
          ...current,
          observed,
          updatedAt: this.now(),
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
    if (!ID_RE.test(botId || '') || !ID_RE.test(groupId || '')) {
      throw fault('INVALID_MEMBER_QUERY', '机器人或群标识无效。');
    }
    const appId = typeof options.appId === 'string' && APP_ID_RE.test(options.appId) ? options.appId : '';
    const sandbox = options.sandbox === true;
    const byId = new Map();
    const touch = (sId, ts, entry = null) => {
      if (!ID_RE.test(sId || '')) return;
      const safeTs = Number.isSafeInteger(ts) && ts > 0 ? ts : 0;
      const prev = byId.get(sId);
      if (!prev) {
        byId.set(sId, { ts: safeTs, observed: entry?.observed || '', alias: entry?.alias || '' });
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
        if (extra && typeof extra.senderId === 'string') touch(extra.senderId, extra.lastSeenAt || 0);
      }
    }
    const rows = [];
    for (const [sId, info] of byId.entries()) {
      const alias = info.alias || '';
      const observed = info.observed || '';
      const name = alias || observed || '';
      rows.push({
        member_openid: sId,
        name,
        alias,
        observed_name: observed,
        last_seen_at: info.ts || null,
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
    const limit = Number.isInteger(options.limit) && options.limit > 0 && options.limit <= 5000 ? options.limit : 5000;
    return rows.slice(0, limit);
  }

  listGroupMembers(botId, groupId, options = {}) {
    const query = typeof options.query === 'string' ? options.query.trim() : '';
    const queryLower = query.toLowerCase();
    const limit = Number.isInteger(options.limit) && options.limit > 0 && options.limit <= 200 ? options.limit : 50;
    const groupLabel = typeof options.groupLabel === 'string' ? options.groupLabel : '';
    const rows = [];
    for (const row of this.collectGroupMembers(botId, groupId, options)) {
      if (queryLower) {
        const matched = row.member_openid.toLowerCase().includes(queryLower)
          || row.name.toLowerCase().includes(queryLower)
          || row.alias.toLowerCase().includes(queryLower)
          || row.observed_name.toLowerCase().includes(queryLower);
        if (!matched) continue;
      }
      rows.push(row);
    }
    return {
      bot_id: botId,
      group_openid: groupId,
      group_label: groupLabel,
      ...(query ? { query } : {}),
      total_count: rows.length,
      members: rows.slice(0, limit),
    };
  }

  hasCommittedCommand(commandId) {
    return typeof commandId === 'string' && !!commandId && Object.prototype.hasOwnProperty.call(this.data.committedCommands || {}, commandId);
  }

  pruneConfirmedCommands() {
    const map = this.data.committedCommands;
    if (!map) return false;
    const confirmedKeys = Object.keys(map).filter(k => map[k]?.confirmed === true);
    if (confirmedKeys.length <= MAX_COMMITTED_COMMANDS) return false;
    const drop = confirmedKeys.length - MAX_COMMITTED_COMMANDS;
    for (let i = 0; i < drop; i++) delete map[confirmedKeys[i]];
    return true;
  }

  confirmCommittedCommand(commandId, persist = true) {
    if (typeof commandId !== 'string' || !commandId || !this.data.committedCommands) return false;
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
    if (!ID_RE.test(botId || '') || !ID_RE.test(groupId || '') || !ID_RE.test(senderId || '')) {
      throw fault('INVALID_USAGE_TARGET', '成员或群标识无效。');
    }
    if (rawAlias !== undefined && typeof rawAlias !== 'string') {
      throw fault('INVALID_MEMBER_ALIAS', '成员备注格式无效。');
    }
    const alias = sanitizeDisplayName(rawAlias || '');
    const key = memberKey(botId, groupId, senderId);
    const current = this.data.names[key] || {};
    const hasId = validIdentity(identity);
    const sameIdentity = hasId && current.appId === identity.appId && !!current.sandbox === !!identity.sandbox;
    let preservedObserved = '';
    if (hasId) {
      const idKey = identityMemberKey(botId, identity.appId, !!identity.sandbox, groupId, senderId);
      preservedObserved = this.data.seen?.[idKey]?.observed || (sameIdentity ? current.observed || '' : '');
    } else {
      preservedObserved = current.observed || '';
    }
    const next = {
      ...(alias ? { alias } : {}),
      ...(preservedObserved ? { observed: preservedObserved } : {}),
      ...(hasId ? { appId: identity.appId, sandbox: !!identity.sandbox } : (current.appId ? { appId: current.appId, sandbox: !!current.sandbox } : {})),
      updatedAt: this.now(),
    };
    if (!next.alias && !next.observed) delete this.data.names[key];
    else this.data.names[key] = next;
    if (hasId) {
      const idKey = identityMemberKey(botId, identity.appId, !!identity.sandbox, groupId, senderId);
      this.data.seen ??= {};
      const existing = this.data.seen[idKey];
      if (existing) {
        const nextSeen = { ts: existing.ts || 0, ...(existing.observed ? { observed: existing.observed } : {}), ...(alias ? { alias } : {}) };
        this.data.seen[idKey] = nextSeen;
      } else if (alias) {
        const existingKeys = Object.keys(this.data.seen);
        if (existingKeys.length < MAX_MEMBERS) {
          this.data.seen[idKey] = { ts: 0, alias };
        }
      }
    }
    if (typeof options?.commandId === 'string' && options.commandId.length > 0 && options.commandId.length <= 160) {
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
      name: this.displayName(botId, groupId, senderId),
    };
  }

  getMemberAlias(botId, groupId, senderId, identity = null) {
    if (!ID_RE.test(botId || '') || !ID_RE.test(groupId || '') || !ID_RE.test(senderId || '')) return '';
    if (validIdentity(identity)) {
      const idKey = identityMemberKey(botId, identity.appId, !!identity.sandbox, groupId, senderId);
      const seenEntry = this.data.seen?.[idKey];
      if (seenEntry?.alias) return seenEntry.alias;
      const legacyEntry = this.data.names?.[memberKey(botId, groupId, senderId)];
      if (!legacyEntry?.alias) return '';
      if (legacyEntry.appId !== undefined) {
        return legacyEntry.appId === identity.appId && !!legacyEntry.sandbox === !!identity.sandbox
          ? legacyEntry.alias
          : '';
      }
      return legacyEntry.alias;
    }
    return this.data.names?.[memberKey(botId, groupId, senderId)]?.alias || '';
  }

  displayName(botId, groupId, senderId) {
    const entry = this.data.names[memberKey(botId, groupId, senderId)];
    return entry?.alias || entry?.observed || '';
  }

  nameMeta(botId, groupId, senderId) {
    const entry = this.data.names[memberKey(botId, groupId, senderId)];
    return {
      alias: entry?.alias || '',
      observed: entry?.observed || '',
      name: entry?.alias || entry?.observed || '',
    };
  }

  addTokens(sessionId, tokens, timestampMs = this.now()) {
    if (typeof sessionId !== 'string' || !sessionId || !Number.isSafeInteger(tokens) || tokens <= 0) {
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
        updatedAt: timestampMs,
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
    if (!data || typeof data !== 'object' || typeof data.sessionId !== 'string') return 0;
    if (!this.data.owners[data.sessionId]) return 0;
    const tokens = extractTurnTokens(data.sessionId, data.usage, this.seenUsageIds);
    if (tokens <= 0) return 0;
    this.addTokens(data.sessionId, tokens, this.now());
    try { await this.save(); } catch {}
    return tokens;
  }

  async recordSubagentUsage(data) {
    if (!data || typeof data !== 'object' || typeof data.sessionId !== 'string') return 0;
    if (!this.data.owners[data.sessionId]) return 0;
    const tokens = extractSubagentTokens(data.sessionId, data.requests, this.seenUsageIds);
    if (tokens <= 0) return 0;
    this.addTokens(data.sessionId, tokens, this.now());
    try { await this.save(); } catch {}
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
      ...(name ? { name } : {}),
      day,
      month,
      today_tokens: record?.daily?.[day] || 0,
      month_tokens: record?.monthly?.[month] || 0,
      total_tokens: record?.total || 0,
    };
  }

  formatMemberUsageReply(botId, groupId, senderId, groupLabel = '', nowMs = this.now()) {
    const stats = this.memberUsage(botId, groupId, senderId, nowMs);
    const header = groupLabel ? `本群（${groupLabel}）个人 Token 用量` : '当前群个人 Token 用量';
    const lines = [
      header,
      ...(stats.name ? [`成员：${stats.name}`] : []),
      `今日（${stats.day}）：${formatTokens(stats.today_tokens)} tokens`,
      `本月（${stats.month}）：${formatTokens(stats.month_tokens)} tokens`,
      `累计：${formatTokens(stats.total_tokens)} tokens`,
    ];
    return lines.join('\n').slice(0, MAX_QQ_TEXT);
  }

  ranking(botId, options = {}, nowMs = this.now()) {
    const period = ['day', 'month', 'total'].includes(options.period) ? options.period : 'total';
    const groupId = typeof options.groupId === 'string' && options.groupId ? options.groupId : '';
    const limit = Number.isInteger(options.limit) && options.limit > 0 && options.limit <= 200 ? options.limit : 50;
    const groupLabels = options.groupLabels || {};
    const day = dayKey(nowMs);
    const month = monthKey(nowMs);
    const rows = [];
    const seenKeys = new Set();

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
        group_label: groupLabels[gId] || '',
        member_openid: sId,
        name: meta.name,
        alias: meta.alias,
        observed_name: meta.observed,
        today_tokens: todayTokens,
        month_tokens: monthTokens,
        total_tokens: totalTokens,
      });
    };

    for (const record of Object.values(this.data.members)) {
      if (record.botId !== botId) continue;
      if (groupId && record.groupId !== groupId) continue;
      addRow(record.botId, record.groupId, record.senderId, record);
    }
    if (options.includeNamedZero === true) {
      for (const [key] of Object.entries(this.data.names)) {
        const [bId, gId, sId] = key.split(':');
        if (bId !== botId) continue;
        if (groupId && gId !== groupId) continue;
        addRow(bId, gId, sId, null);
      }
    }

    const metric = row => (period === 'day' ? row.today_tokens : period === 'month' ? row.month_tokens : row.total_tokens);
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
      member_count: rows.length,
    };

    return {
      bot_id: botId,
      ...(groupId ? { group_openid: groupId, group_label: groupLabels[groupId] || '' } : {}),
      period,
      day,
      month,
      summary,
      members: rows.slice(0, limit),
    };
  }

  formatAdminRankingReply(botId, options = {}, nowMs = this.now()) {
    const period = ['day', 'month', 'total'].includes(options.period) ? options.period : 'total';
    const knownGroups = Array.isArray(options.knownGroups) ? options.knownGroups : [];
    const groupLabels = Object.fromEntries(knownGroups.map(g => [g.groupOpenid, g.label || '']));
    let groupId = '';
    const query = typeof options.groupQuery === 'string' ? options.groupQuery.trim() : '';
    if (query) {
      const exact = knownGroups.find(g => g.groupOpenid === query || (g.label && g.label === query));
      const partial = exact || knownGroups.find(g => g.groupOpenid.startsWith(query) || (g.label && g.label.includes(query)));
      if (!partial) {
        const list = knownGroups.length
          ? knownGroups.slice(0, 10).map(g => `- ${g.label ? `${g.label}（${g.groupOpenid}）` : g.groupOpenid}`).join('\n')
          : '（当前机器人暂无已知群）';
        return `未找到匹配「${query}」的群。\n当前机器人已知群：\n${list}`.slice(0, MAX_QQ_TEXT);
      }
      groupId = partial.groupOpenid;
    }

    const report = this.ranking(botId, { groupId, period, limit: 30, groupLabels }, nowMs);
    const periodLabel = period === 'day' ? `今日（${report.day}）` : period === 'month' ? `本月（${report.month}）` : '累计';
    const scopeLabel = groupId ? (groupLabels[groupId] ? `群「${groupLabels[groupId]}」` : `群 ${groupId}`) : '本机器人全部群';
    const lines = [
      `${scopeLabel} Token 排行（按${periodLabel}排序）`,
      `汇总：今日 ${formatTokens(report.summary.today_tokens)} · 本月 ${formatTokens(report.summary.month_tokens)} · 累计 ${formatTokens(report.summary.total_tokens)} tokens（共 ${report.summary.member_count} 人）`,
    ];
    if (!report.members.length) {
      lines.push('暂无成员 Token 用量记录。');
      return lines.join('\n');
    }

    let shown = 0;
    for (let i = 0; i < report.members.length; i++) {
      const m = report.members[i];
      const shortId = m.member_openid.length > 12 ? `${m.member_openid.slice(0, 6)}…${m.member_openid.slice(-4)}` : m.member_openid;
      const who = m.name ? `${m.name}（${shortId}）` : shortId;
      const groupPrefix = !groupId ? `[${m.group_label || m.group_openid.slice(0, 8)}] ` : '';
      const line = `${i + 1}. ${groupPrefix}${who}：今 ${formatTokens(m.today_tokens)} / 月 ${formatTokens(m.month_tokens)} / 累 ${formatTokens(m.total_tokens)}`;
      const candidate = [...lines, line].join('\n');
      if (candidate.length > MAX_QQ_TEXT - 40) {
        lines.push(`…其余 ${report.summary.member_count - shown} 位成员可在插件设置面板查看`);
        break;
      }
      lines.push(line);
      shown++;
    }
    return lines.join('\n').slice(0, MAX_QQ_TEXT);
  }
}
