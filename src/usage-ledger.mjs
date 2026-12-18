import { fault } from './controller.mjs';

const ID_RE = /^[A-Za-z0-9_-]{1,160}$/;
const MAX_OWNERS = 10000;
const MAX_MEMBERS = 5000;
const MAX_DAILY_KEYS = 62;
const MAX_MONTHLY_KEYS = 24;
const MAX_SEEN_USAGE_IDS = 4096;
const MAX_QQ_TEXT = 1800;

export function nonNegInt(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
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
  if (!raw) return { schema: 1, owners: {}, members: {}, names: {} };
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
      names[key] = {
        ...(alias ? { alias } : {}),
        ...(observed ? { observed } : {}),
        updatedAt: Number.isSafeInteger(entry.updatedAt) && entry.updatedAt >= 0 ? entry.updatedAt : 0,
      };
    }
  }
  return { schema: 1, owners, members, names };
}

export class UsageLedger {
  constructor(io) {
    this.io = io;
    this.data = { schema: 1, owners: {}, members: {}, names: {} };
    this.seenUsageIds = new Set();
    this.writeChain = Promise.resolve();
    this.dirty = false;
  }

  now() {
    return this.io.now?.() ?? Date.now();
  }

  async init() {
    const raw = await this.io.read();
    this.data = normalizeStored(raw);
    this.dirty = false;
  }

  save() {
    const snapshot = JSON.parse(JSON.stringify(this.data));
    const run = this.writeChain.then(() => this.io.write(snapshot));
    this.writeChain = run.catch(() => {});
    return run;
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

  observeName(botId, groupId, senderId, rawName) {
    if (!ID_RE.test(botId || '') || !ID_RE.test(groupId || '') || !ID_RE.test(senderId || '')) return false;
    const observed = sanitizeDisplayName(rawName);
    if (!observed) return false;
    const key = memberKey(botId, groupId, senderId);
    const current = this.data.names[key] || {};
    if (current.observed === observed) return false;
    this.data.names[key] = { ...current, observed, updatedAt: this.now() };
    this.dirty = true;
    void this.save().catch(() => {});
    return true;
  }

  async setAlias(botId, groupId, senderId, rawAlias) {
    if (!ID_RE.test(botId || '') || !ID_RE.test(groupId || '') || !ID_RE.test(senderId || '')) {
      throw fault('INVALID_USAGE_TARGET', '成员或群标识无效。');
    }
    if (rawAlias !== undefined && typeof rawAlias !== 'string') {
      throw fault('INVALID_MEMBER_ALIAS', '成员备注格式无效。');
    }
    const alias = sanitizeDisplayName(rawAlias || '');
    const key = memberKey(botId, groupId, senderId);
    const current = this.data.names[key] || {};
    const next = {
      ...(alias ? { alias } : {}),
      ...(current.observed ? { observed: current.observed } : {}),
      updatedAt: this.now(),
    };
    if (!next.alias && !next.observed) delete this.data.names[key];
    else this.data.names[key] = next;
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
