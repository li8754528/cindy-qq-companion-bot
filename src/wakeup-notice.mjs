import { BOT_IDS, DEFAULT_WAKEUP_THRESHOLD_MINUTES } from './config.mjs';
import { fault } from './controller.mjs';

export const WAKEUP_HEARTBEAT_WRITE_MS = 60 * 1000;
export const WAKEUP_PENDING_WINDOW_MS = 15 * 60 * 1000;
export const WAKEUP_MAX_RECENT_CYCLES = 10;
const MAX_DEFERRED_RETRIES = 3;
const TARGET_KEY_RE = /^bot[1-4]:\d{4,30}:[01]:[A-Za-z0-9_-]{1,160}$/;
const CYCLE_ID_RE = /^[A-Za-z0-9_-]{1,48}$/;
const WORKER_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

export const WAKEUP_TEMPLATES = Object.freeze([
  '伸个懒腰上线啦～休息了 {duration}，电量满格，随时可以干活，有事直接 @我！⚡',
  '叮咚！满血复活报道～停机充电 {duration} 完毕，工位已就绪，放马过来吧 💪',
  '呼——睡了个好觉，脑子里的缓存都清干净了！我已就绪待命，今天先从哪件活开刀？🚀',
  '系统自检全绿，咖啡已续杯 ☕ 本助手回来啦，随时 @我 开工！',
  '久等啦各位！消失 {duration} 只是去偷偷升级装备了，现在已就位，欢迎随时 @我 派活 ✨',
  '叮！打工人已刷卡上线，键盘热好了、思路拉满了，随时可以开干！⌨️',
  '重启完成，精气神 100%！休整了 {duration}，现在脑子转得飞快，有需求尽管砸过来 🎯',
  '报告群里各位：我已经就绪，状态极佳，随时准备接单干活，直接 @我 就行～🫡',
  '休眠结束，精神抖擞归队！离线 {duration} 后满格上线，需要帮忙随时喊我 🔋',
  '咳咳，清清嗓子——本助手已就位！灵感在线、工具齐全，随时可以开始搬砖 🧱',
  '我又回来啦！歇了 {duration} 能量满满，现在全速待命，有事随时 @我！🌟',
  '开机音乐响起 🎵 各位久等，我已进入工作状态，随时欢迎 @我 安排任务！',
  '拉伸完毕，工位亮灯 💡 离线 {duration} 后已顺利返岗，今天也要高效出活！',
  '信号满格，大脑在线！充电 {duration} 归来，已完全就绪，有活尽管 @我 派发 📡',
]);

export function formatDowntimeLabel(downtimeMs) {
  const safeMs = Number.isFinite(downtimeMs) && downtimeMs > 0 ? downtimeMs : 60 * 60 * 1000;
  const totalMinutes = Math.max(1, Math.floor(safeMs / 60000));
  if (totalMinutes < 60) return `${totalMinutes} 分钟`;
  if (totalMinutes < 24 * 60) {
    const hours = Math.floor(totalMinutes / 60);
    const remMin = totalMinutes % 60;
    return remMin >= 20 ? `${hours} 个多小时` : `${hours} 小时`;
  }
  const days = Math.floor(totalMinutes / (24 * 60));
  const remHours = Math.floor((totalMinutes % (24 * 60)) / 60);
  return remHours >= 2 ? `${days} 天 ${remHours} 小时` : `${days} 天`;
}

export function pickWakeupMessage({ downtimeMs, avoidIndices = [], random = Math.random } = {}) {
  const count = WAKEUP_TEMPLATES.length;
  const avoid = new Set(Array.isArray(avoidIndices) ? avoidIndices.filter(i => Number.isInteger(i) && i >= 0 && i < count) : []);
  const candidates = [];
  for (let i = 0; i < count; i++) {
    if (!avoid.has(i)) candidates.push(i);
  }
  const pool = candidates.length ? candidates : Array.from({ length: count }, (_, i) => i);
  const raw = Number(random());
  const normalized = Number.isFinite(raw) && raw >= 0 && raw < 1 ? raw : 0;
  const index = pool[Math.floor(normalized * pool.length) % pool.length];
  const duration = formatDowntimeLabel(downtimeMs);
  const text = WAKEUP_TEMPLATES[index].replaceAll('{duration}', duration);
  return { index, text };
}

function targetKeyOf({ botId, appId, sandbox, groupId }) {
  return `${botId}:${appId}:${sandbox ? 1 : 0}:${groupId}`;
}

function validTargetRecord(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) return false;
  if (!BOT_IDS.includes(r.botId)) return false;
  if (typeof r.appId !== 'string' || !/^\d{4,30}$/.test(r.appId)) return false;
  if (typeof r.sandbox !== 'boolean') return false;
  if (typeof r.groupId !== 'string' || !/^[A-Za-z0-9_-]{1,160}$/.test(r.groupId)) return false;
  if (typeof r.workerId !== 'string' || !WORKER_ID_RE.test(r.workerId)) return false;
  if (!['sending', 'sent', 'failed', 'uncertain'].includes(r.state)) return false;
  if (typeof r.text !== 'string' || !r.text || r.text.length > 1800) return false;
  if (!Number.isSafeInteger(r.createdAt) || r.createdAt < 0) return false;
  if (r.finishedAt !== undefined && (!Number.isSafeInteger(r.finishedAt) || r.finishedAt < 0)) return false;
  if (r.messageId !== undefined && (typeof r.messageId !== 'string' || !r.messageId || r.messageId.length > 512)) return false;
  if (r.code !== undefined && (typeof r.code !== 'string' || !r.code || r.code.length > 80)) return false;
  if (r.templateIndex !== undefined && (!Number.isInteger(r.templateIndex) || r.templateIndex < 0 || r.templateIndex >= WAKEUP_TEMPLATES.length)) return false;
  return true;
}

function validPendingCycle(c) {
  if (c === null || c === undefined) return true;
  if (typeof c !== 'object' || Array.isArray(c)) return false;
  if (typeof c.id !== 'string' || !CYCLE_ID_RE.test(c.id)) return false;
  if (!Number.isSafeInteger(c.detectedAt) || c.detectedAt < 0) return false;
  if (!Number.isSafeInteger(c.expiresAt) || c.expiresAt < c.detectedAt) return false;
  if (!Number.isSafeInteger(c.lastAliveAt) || c.lastAliveAt < 0) return false;
  if (!Number.isSafeInteger(c.downtimeMs) || c.downtimeMs < 0) return false;
  if (!['restart', 'sleep_resume'].includes(c.reason)) return false;
  if (!c.targets || typeof c.targets !== 'object' || Array.isArray(c.targets)) return false;
  for (const [k, v] of Object.entries(c.targets)) {
    if (!TARGET_KEY_RE.test(k) || !validTargetRecord(v)) return false;
  }
  return true;
}

function validRecentCycle(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return false;
  if (typeof c.id !== 'string' || !CYCLE_ID_RE.test(c.id)) return false;
  if (!Number.isSafeInteger(c.detectedAt) || c.detectedAt < 0) return false;
  if (!Number.isSafeInteger(c.downtimeMs) || c.downtimeMs < 0) return false;
  if (!['restart', 'sleep_resume'].includes(c.reason)) return false;
  if (!Number.isSafeInteger(c.sentCount) || c.sentCount < 0) return false;
  if (!Number.isSafeInteger(c.failedCount) || c.failedCount < 0) return false;
  if (!Number.isSafeInteger(c.uncertainCount) || c.uncertainCount < 0) return false;
  return true;
}

function summarizeCycle(cycle) {
  let sentCount = 0, failedCount = 0, uncertainCount = 0;
  for (const t of Object.values(cycle.targets || {})) {
    if (t.state === 'sent') sentCount++;
    else if (t.state === 'failed') failedCount++;
    else if (t.state === 'uncertain' || t.state === 'sending') uncertainCount++;
  }
  return {
    id: cycle.id,
    detectedAt: cycle.detectedAt,
    downtimeMs: cycle.downtimeMs,
    reason: cycle.reason,
    sentCount,
    failedCount,
    uncertainCount,
  };
}

function sanitizeTargetForSnapshot(t) {
  return {
    botId: t.botId,
    groupId: t.groupId,
    state: t.state,
    text: t.text,
    createdAt: t.createdAt,
    ...(t.finishedAt !== undefined ? { finishedAt: t.finishedAt } : {}),
    ...(t.messageId ? { messageId: t.messageId } : {}),
    ...(t.code ? { code: t.code } : {}),
  };
}

export class WakeupNoticeManager {
  constructor(host) {
    this.host = host;
    this.initialized = false;
    this.lastAliveAt = null;
    this.lastSeenAt = null;
    this.lastPersistedAt = 0;
    this.lastMessageIndex = -1;
    this.pendingCycle = null;
    this.recentCycles = [];
    this.deferredCounts = new Map();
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
    const mins = Number.isInteger(raw?.thresholdMinutes) && raw.thresholdMinutes >= 10 && raw.thresholdMinutes <= 1440
      ? raw.thresholdMinutes
      : DEFAULT_WAKEUP_THRESHOLD_MINUTES;
    return { enabled, thresholdMinutes: mins, thresholdMs: mins * 60 * 1000 };
  }

  makeCycleId(now) {
    const rand = Math.floor(this.random() * 0x100000000).toString(16).padStart(8, '0').slice(0, 8);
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
      targets: {},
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
      recentCycles: this.recentCycles,
    }));
    const persistedAt = this.lastAliveAt;
    const run = this.writeChain.then(async () => {
      await this.host.write(payload);
      if (Number.isSafeInteger(persistedAt)) this.lastPersistedAt = persistedAt;
    });
    this.writeChain = run.catch(() => {});
    return run;
  }

  async init(overrideConfig = null) {
    const data = await this.host.read();
    const now = this.now();
    if (data === null || data === undefined) {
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
    if (
      typeof data !== 'object' || Array.isArray(data) || data.schema !== 1
      || !Number.isSafeInteger(data.lastAliveAt) || data.lastAliveAt < 0
      || (data.lastMessageIndex !== undefined && (!Number.isInteger(data.lastMessageIndex) || data.lastMessageIndex < -1 || data.lastMessageIndex >= WAKEUP_TEMPLATES.length))
      || !validPendingCycle(data.pendingCycle)
      || (data.recentCycles !== undefined && (!Array.isArray(data.recentCycles) || data.recentCycles.length > WAKEUP_MAX_RECENT_CYCLES || data.recentCycles.some(c => !validRecentCycle(c))))
    ) {
      throw fault('WAKEUP_STATE_INVALID', '停机唤醒状态记录损坏，已停止自动播报，请保留数据并检查插件状态。');
    }

    this.lastMessageIndex = Number.isInteger(data.lastMessageIndex) ? data.lastMessageIndex : -1;
    this.recentCycles = Array.isArray(data.recentCycles) ? data.recentCycles.map(c => ({ ...c })) : [];
    this.pendingCycle = data.pendingCycle ? JSON.parse(JSON.stringify(data.pendingCycle)) : null;

    // Any target left in 'sending' from a prior crash/restart becomes 'uncertain' — never retried.
    if (this.pendingCycle) {
      for (const target of Object.values(this.pendingCycle.targets)) {
        if (target.state === 'sending') {
          target.state = 'uncertain';
          target.code = 'QQ_SEND_UNCERTAIN';
          target.finishedAt = now;
        }
      }
    }

    const prevAliveAt = data.lastAliveAt;
    const gapMs = now - prevAliveAt;
    const { enabled, thresholdMs } = this.settings(overrideConfig);

    this.expireIfNeeded(now);

    if (enabled && gapMs >= thresholdMs) {
      this.startCycle({ now, lastAliveAt: prevAliveAt, downtimeMs: gapMs, reason: 'restart' });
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
        this.startCycle({ now, lastAliveAt: this.lastSeenAt, downtimeMs: gapMs, reason: 'sleep_resume' });
        dirty = true;
      }
      this.lastSeenAt = now;
    } else {
      // Clock moved backward or unset: reset baseline without triggering.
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
    this.dispatchChain = run.catch(() => {});
    return run;
  }

  async dispatchConnectedInner(onlyBotId = null) {
    if (!this.initialized || !this.pendingCycle) return;
    const now = this.now();
    if (this.expireIfNeeded(now)) {
      await this.save().catch(() => {});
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
      if (!context || !context.enabled || context.connection !== 'connected' || !this.host.current?.(context)) continue;

      const groups = Array.isArray(bot.groups) ? bot.groups : [];
      for (const group of groups) {
        if (!this.pendingCycle) return;
        if (this.now() >= this.pendingCycle.expiresAt) {
          this.archivePendingCycle();
          await this.save().catch(() => {});
          this.host.changed?.();
          return;
        }
        if (!this.settings().enabled) return;
        if (!group.projectId || !group.route || group.allowWakeupNotice === false) continue;

        const scopeKey = targetKeyOf({
          botId: bot.id,
          appId: context.appId,
          sandbox: !!context.sandbox,
          groupId: group.groupOpenid,
        });
        if (Object.hasOwn(this.pendingCycle.targets, scopeKey)) continue;

        // Re-verify live connection and latest config right before creating intent.
        if (!this.isTargetStillEligible(bot.id, group.groupOpenid, context)) continue;

        const usedInCycle = Object.values(this.pendingCycle.targets)
          .map(t => t.templateIndex)
          .filter(i => Number.isInteger(i));
        const avoidIndices = this.lastMessageIndex >= 0 ? [this.lastMessageIndex, ...usedInCycle] : usedInCycle;
        const picked = pickWakeupMessage({
          downtimeMs: this.pendingCycle.downtimeMs,
          avoidIndices,
          random: () => this.random(),
        });

        const targetIndex = Object.keys(this.pendingCycle.targets).length + 1;
        const workerId = `${this.pendingCycle.id}_g${targetIndex}`.slice(0, 80);
        const record = {
          botId: bot.id,
          appId: context.appId,
          sandbox: !!context.sandbox,
          groupId: group.groupOpenid,
          workerId,
          state: 'sending',
          text: picked.text,
          templateIndex: picked.index,
          createdAt: this.now(),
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

        // Re-verify connection & config after async durable intent write.
        if (!this.isTargetStillEligible(bot.id, group.groupOpenid, context)) {
          delete this.pendingCycle.targets[scopeKey];
          await this.save().catch(() => {});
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
            media: [],
          });
          if (result?.sent !== true || typeof result.messageId !== 'string' || !result.messageId || result.messageId.length > 512) {
            record.state = 'uncertain';
            record.code = 'QQ_SEND_UNCERTAIN';
          } else {
            record.state = 'sent';
            record.messageId = result.messageId;
          }
          record.finishedAt = this.now();
        } catch (error) {
          const code = error?.code || 'QQ_SEND_UNCERTAIN';
          // QQ_NOT_CONNECTED is thrown strictly before QQ HTTP dispatch in QQClientBridge.sendGroup.
          // Defer cleanly so a reconnecting bot can still announce within the pending window.
          if (code === 'QQ_NOT_CONNECTED') {
            const tries = (this.deferredCounts.get(scopeKey) || 0) + 1;
            this.deferredCounts.set(scopeKey, tries);
            if (tries < MAX_DEFERRED_RETRIES) {
              delete this.pendingCycle.targets[scopeKey];
              await this.save().catch(() => {});
              continue;
            }
          }
          const rejected = /^(QQ_API_\d{3,10}|QQ_HTTP_4\d\d)$/.test(code)
            || ['QQ_NOT_CONNECTED', 'CONFIG_CHANGED', 'PERMISSION_DENIED', 'BOT_CONFIG_INVALID', 'INVALID_GROUP_MESSAGE'].includes(code);
          record.state = rejected ? 'failed' : 'uncertain';
          record.code = rejected ? code : 'QQ_SEND_UNCERTAIN';
          record.finishedAt = this.now();
        }

        await this.save().catch(() => {});
      }
    }

    if (anyChanged) this.host.changed?.();
  }

  isTargetStillEligible(botId, groupId, context) {
    if (!this.settings().enabled) return false;
    if (!this.host.current?.(context)) return false;
    const cfg = this.host.config?.();
    const bot = cfg?.bots?.find(b => b.id === botId);
    if (!bot || !bot.enabled || bot.paused) return false;
    const group = bot.groups?.find(g => g.groupOpenid === groupId);
    return !!group && !!group.projectId && !!group.route && group.allowWakeupNotice !== false;
  }

  snapshot(scope = { kind: 'owner' }) {
    const { enabled, thresholdMinutes } = this.settings();
    if (scope.kind !== 'owner' && scope.kind !== 'private-admin') return null;
    const filterTargets = targets => {
      const list = Object.values(targets || {});
      if (scope.kind === 'private-admin') {
        return list
          .filter(t => t.botId === scope.botId && this.host.configuredGroup?.(scope.botId, t.groupId))
          .map(sanitizeTargetForSnapshot);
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
        targets: filterTargets(this.pendingCycle.targets),
      } : null,
      recentCycles: scope.kind === 'owner' ? this.recentCycles.map(c => ({ ...c })) : [],
    };
  }
}
