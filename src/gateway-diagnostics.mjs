export const MAX_RECENT_EVENTS = 20;
export const MAX_MAP_KEYS = 32;

const ALLOWLISTED_EVENT_TYPE_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const ALLOWLISTED_REASON_RE = /^[a-z0-9_]{1,48}$/;
const ALLOWLISTED_ERROR_CODE_RE = /^(E[A-Z0-9_]{2,31}|ERR_[A-Z0-9_]{2,40}|GATEWAY_[A-Z0-9_]{2,31}|UNABLE_TO_VERIFY_[A-Z0-9_]{1,32}|CERT_[A-Z0-9_]{1,32}|DEPTH_ZERO_SELF_SIGNED_CERT)$/;

const KNOWN_CLOSE_REASONS = new Map([
  [1000, 'normal_close'],
  [1001, 'going_away'],
  [1006, 'abnormal_close'],
  [4004, 'invalid_token'],
  [4006, 'invalid_session'],
  [4007, 'seq_out_of_range'],
  [4008, 'rate_limited'],
  [4009, 'session_timeout'],
  [4914, 'insufficient_intents'],
  [4915, 'disallowed_intents'],
]);

const VALID_KINDS = new Set(['group', 'c2c', 'guild', 'dm']);

/** Normalize a raw gateway event type into a bounded, safe identifier. */
export function sanitizeEventType(value) {
  if (typeof value !== 'string') return 'UNKNOWN';
  const trimmed = value.trim();
  return ALLOWLISTED_EVENT_TYPE_RE.test(trimmed) ? trimmed : 'UNKNOWN';
}

/** Normalize a filter or diagnostic reason into an allowlisted lowercase key. */
export function sanitizeReason(value) {
  if (typeof value !== 'string') return 'unknown';
  const normalized = value.trim().toLowerCase();
  return ALLOWLISTED_REASON_RE.test(normalized) ? normalized : 'unknown';
}

/** Increment a bounded counter map, folding overflow keys into OTHER. */
export function bumpMap(map, key, maxKeys = MAX_MAP_KEYS, delta = 1) {
  if (!map || typeof map !== 'object' || !Number.isInteger(delta) || delta <= 0) return;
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

/** Map WebSocket close codes and internal disconnect reasons to allowlisted tags. */
export function classifyCloseReason(code, rawReason) {
  if (typeof rawReason === 'string') {
    if (/^Heartbeat ACK timeout/i.test(rawReason)) return 'heartbeat_ack_timeout';
    if (/^Gateway HELLO timeout/i.test(rawReason)) return 'hello_timeout';
    if (rawReason === 'Invalid heartbeat interval') return 'invalid_heartbeat_interval';
    if (/^Heartbeat send failed/i.test(rawReason)) return 'heartbeat_send_failed';
    if (/^Gateway requested reconnect/i.test(rawReason)) return 'gateway_requested_reconnect';
    if (/^Invalid gateway session/i.test(rawReason)) return 'invalid_gateway_session';
  }
  if (Number.isInteger(code)) {
    if (KNOWN_CLOSE_REASONS.has(code)) return KNOWN_CLOSE_REASONS.get(code);
    if (code >= 4900 && code <= 4913) return 'server_internal_error';
    if (code >= 0 && code <= 9999) return 'close_code_' + code;
  }
  return 'disconnected';
}

/** Classify a gateway or socket error without echoing arbitrary error messages. */
export function classifyGatewayError(error) {
  const rawCode = typeof error?.code === 'string' ? error.code
    : typeof error?.cause?.code === 'string' ? error.cause.code : '';
  const code = ALLOWLISTED_ERROR_CODE_RE.test(rawCode) ? rawCode : undefined;
  const closeCode = Number.isInteger(error?.closeCode) && error.closeCode >= 1000 && error.closeCode <= 9999
    ? error.closeCode : undefined;
  const message = typeof error?.message === 'string' ? error.message : '';
  const responseMatch = /Unexpected server response:\s*(\d{3})/.exec(message);
  const parsedHttp = responseMatch ? Number(responseMatch[1]) : undefined;
  const httpStatus = Number.isInteger(error?.httpStatus) && error.httpStatus >= 100 && error.httpStatus <= 599
    ? error.httpStatus
    : Number.isInteger(parsedHttp) && parsedHttp >= 100 && parsedHttp <= 599 ? parsedHttp : undefined;
  const bizCode = Number.isSafeInteger(error?.bizCode) && error.bizCode >= 1 && error.bizCode < 1e10
    ? error.bizCode : undefined;

  let reason = 'gateway_error';
  if (code === 'GATEWAY_FATAL_CLOSE') reason = 'fatal_close';
  else if (code === 'GATEWAY_RETRY_EXHAUSTED') reason = 'retry_exhausted';
  else if (/Opening handshake has timed out/i.test(message)) reason = 'handshake_timeout';
  else if (/Too many requests|100001/i.test(message)) reason = 'rate_limited';
  else if (httpStatus !== undefined) reason = 'http_' + httpStatus;
  else if (code) reason = 'socket_error';

  return {
    reason,
    ...(code ? { code } : {}),
    ...(closeCode !== undefined ? { closeCode } : {}),
    ...(httpStatus !== undefined ? { httpStatus } : {}),
    ...(bizCode !== undefined ? { bizCode } : {}),
  };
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
    filteredByReason: {},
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
    recentEvents: [],
  };
}

/** Tracks sanitized gateway lifecycle events, heartbeats, and inbound counters per bot. */
export class GatewayDiagnostics {
  constructor(now = () => Date.now()) {
    this.now = now;
    this.heartbeatIntervalMs = null;
    this.lastReadyAt = null;
    this.lastResumedAt = null;
    this.lastDisconnectedAt = null;
    this.lastDisconnectCode = null;
    this.lastDisconnectReason = null;
    this.lastHeartbeatSentAt = null;
    this.lastHeartbeatAckAt = null;
    this.lastHeartbeatRttMs = null;
    this.missedHeartbeatAcks = 0;
    this.lastInboundAt = null;
    this.counts = emptyCounts();
    this.recentEvents = [];
  }

  pushEvent(type, details = {}) {
    const clean = { at: this.now(), type };
    if (details && typeof details === 'object') {
      for (const [k, v] of Object.entries(details)) {
        if (v !== undefined) clean[k] = v;
      }
    }
    this.recentEvents.push(clean);
    if (this.recentEvents.length > MAX_RECENT_EVENTS) {
      this.recentEvents = this.recentEvents.slice(-MAX_RECENT_EVENTS);
    }
  }

  recordConnectStarted(sandbox) {
    this.pushEvent('connect_started', { sandbox: !!sandbox });
  }

  recordWsOpen() {
    this.pushEvent('ws_open');
  }

  recordHello({ resuming, intervalMs } = {}) {
    const validInterval = Number.isFinite(intervalMs) && intervalMs > 0 ? Math.round(intervalMs) : null;
    this.heartbeatIntervalMs = validInterval;
    this.missedHeartbeatAcks = 0;
    this.pushEvent('hello', {
      resuming: !!resuming,
      ...(validInterval !== null ? { heartbeatIntervalMs: validInterval } : {}),
    });
  }

  recordReady() {
    this.lastReadyAt = this.now();
    this.counts.ready++;
    this.missedHeartbeatAcks = 0;
    this.pushEvent('ready');
  }

  recordResumed() {
    this.lastResumedAt = this.now();
    this.counts.resumed++;
    this.missedHeartbeatAcks = 0;
    this.pushEvent('resumed');
  }

  recordDisconnected(event) {
    const code = Number.isInteger(event?.code) && event.code >= 0 && event.code <= 9999 ? event.code : null;
    const reason = classifyCloseReason(code, event?.reason);
    const willReconnect = typeof event?.willReconnect === 'boolean' ? event.willReconnect : undefined;
    this.lastDisconnectedAt = this.now();
    this.lastDisconnectCode = code;
    this.lastDisconnectReason = reason;
    this.counts.disconnected++;
    this.missedHeartbeatAcks = 0;
    this.pushEvent('disconnected', {
      ...(code !== null ? { code } : {}),
      reason,
      ...(willReconnect !== undefined ? { willReconnect } : {}),
    });
  }

  recordError(err) {
    this.counts.errors++;
    this.pushEvent('error', classifyGatewayError(err));
  }

  recordParseError() {
    this.counts.parseErrors++;
    this.pushEvent('parse_error');
  }

  recordHeartbeatSent({ at, unacked } = {}) {
    this.lastHeartbeatSentAt = Number.isFinite(at) ? at : this.now();
    this.missedHeartbeatAcks = Math.max(0, (Number.isInteger(unacked) ? unacked : 1) - 1);
  }

  recordHeartbeatAck({ at, rttMs } = {}) {
    this.lastHeartbeatAckAt = Number.isFinite(at) ? at : this.now();
    this.lastHeartbeatRttMs = Number.isFinite(rttMs) && rttMs >= 0 ? Math.round(rttMs) : null;
    this.missedHeartbeatAcks = 0;
    this.counts.heartbeatAcks++;
  }

  recordHeartbeatTimeout({ missedAcks, intervalMs } = {}) {
    const missed = Number.isInteger(missedAcks) && missedAcks >= 0 ? missedAcks : 0;
    const interval = Number.isFinite(intervalMs) && intervalMs > 0 ? Math.round(intervalMs) : undefined;
    this.counts.heartbeatTimeouts++;
    this.missedHeartbeatAcks = missed;
    this.pushEvent('heartbeat_timeout', {
      missedAcks: missed,
      ...(interval !== undefined ? { intervalMs: interval } : {}),
    });
  }

  recordHeartbeatSendError({ intervalMs } = {}) {
    const interval = Number.isFinite(intervalMs) && intervalMs > 0 ? Math.round(intervalMs) : undefined;
    this.counts.errors++;
    this.pushEvent('heartbeat_send_error', {
      ...(interval !== undefined ? { intervalMs: interval } : {}),
    });
  }

  recordHelloTimeout({ timeoutMs } = {}) {
    const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.round(timeoutMs) : undefined;
    this.counts.helloTimeouts++;
    this.pushEvent('hello_timeout', {
      ...(timeout !== undefined ? { timeoutMs: timeout } : {}),
    });
  }

  recordGatewayReconnect() {
    this.pushEvent('gateway_reconnect');
  }

  recordInvalidSession({ resumable } = {}) {
    if (!resumable) this.counts.sessionResets++;
    this.pushEvent('invalid_session', { resumable: !!resumable });
  }

  recordSessionReset(code) {
    this.counts.sessionResets++;
    this.pushEvent('session_reset', {
      ...(Number.isInteger(code) && code >= 0 && code <= 9999 ? { code } : {}),
    });
  }

  recordReconnectScheduled({ delayMs, attempt } = {}) {
    this.pushEvent('reconnect_scheduled', {
      ...(Number.isFinite(delayMs) && delayMs >= 0 ? { delayMs: Math.round(delayMs) } : {}),
      ...(Number.isInteger(attempt) && attempt >= 0 ? { attempt } : {}),
    });
  }

  recordQuickDisconnect({ durationMs, count } = {}) {
    this.pushEvent('quick_disconnect', {
      ...(Number.isFinite(durationMs) && durationMs >= 0 ? { durationMs: Math.round(durationMs) } : {}),
      ...(Number.isInteger(count) && count >= 0 ? { count } : {}),
    });
  }

  recordInboundForwarded(rawEventType) {
    bumpMap(this.counts.inboundByType, sanitizeEventType(rawEventType));
    this.counts.inboundForwarded++;
    this.lastInboundAt = this.now();
  }

  recordInboundFiltered(rawEventType, reason, kind) {
    const type = sanitizeEventType(rawEventType);
    const safeReason = sanitizeReason(reason);
    const validKind = VALID_KINDS.has(kind) ? kind : undefined;
    bumpMap(this.counts.inboundByType, type);
    bumpMap(this.counts.filteredByReason, safeReason);
    this.lastInboundAt = this.now();
    this.pushEvent('message_filtered', {
      rawEventType: type,
      reason: safeReason,
      ...(validKind ? { kind: validKind } : {}),
    });
  }

  recordRawEvent(rawEventType) {
    const type = sanitizeEventType(rawEventType);
    bumpMap(this.counts.inboundByType, type);
    bumpMap(this.counts.filteredByReason, 'raw_event');
    this.pushEvent('raw_event', { rawEventType: type });
  }

  recordSimple(type, details = {}) {
    this.pushEvent(type, details);
  }

  snapshot() {
    return JSON.parse(JSON.stringify({
      heartbeatIntervalMs: this.heartbeatIntervalMs,
      lastReadyAt: this.lastReadyAt,
      lastResumedAt: this.lastResumedAt,
      lastDisconnectedAt: this.lastDisconnectedAt,
      lastDisconnectCode: this.lastDisconnectCode,
      lastDisconnectReason: this.lastDisconnectReason,
      lastHeartbeatSentAt: this.lastHeartbeatSentAt,
      lastHeartbeatAckAt: this.lastHeartbeatAckAt,
      lastHeartbeatRttMs: this.lastHeartbeatRttMs,
      missedHeartbeatAcks: this.missedHeartbeatAcks,
      lastInboundAt: this.lastInboundAt,
      counts: this.counts,
      recentEvents: this.recentEvents,
    }));
  }
}

/** Merge worker gateway snapshot with controller-local admission/filter diagnostics. */
export function mergeGatewaySnapshots(workerSnap, localState) {
  const base = defaultSnapshot();
  if (workerSnap && typeof workerSnap === 'object') {
    for (const field of [
      'heartbeatIntervalMs',
      'lastReadyAt',
      'lastResumedAt',
      'lastDisconnectedAt',
      'lastDisconnectCode',
      'lastDisconnectReason',
      'lastHeartbeatSentAt',
      'lastHeartbeatAckAt',
      'lastHeartbeatRttMs',
      'lastInboundAt',
    ]) {
      if (workerSnap[field] !== undefined) base[field] = workerSnap[field];
    }
    if (Number.isInteger(workerSnap.missedHeartbeatAcks) && workerSnap.missedHeartbeatAcks >= 0) {
      base.missedHeartbeatAcks = workerSnap.missedHeartbeatAcks;
    }
    if (workerSnap.counts && typeof workerSnap.counts === 'object') {
      for (const field of [
        'ready',
        'resumed',
        'disconnected',
        'errors',
        'parseErrors',
        'heartbeatAcks',
        'heartbeatTimeouts',
        'helloTimeouts',
        'sessionResets',
        'inboundForwarded',
      ]) {
        if (Number.isInteger(workerSnap.counts[field]) && workerSnap.counts[field] >= 0) {
          base.counts[field] = workerSnap.counts[field];
        }
      }
      if (workerSnap.counts.inboundByType && typeof workerSnap.counts.inboundByType === 'object') {
        for (const [k, v] of Object.entries(workerSnap.counts.inboundByType)) {
          if (Number.isInteger(v) && v > 0) bumpMap(base.counts.inboundByType, sanitizeEventType(k), MAX_MAP_KEYS, v);
        }
      }
      if (workerSnap.counts.filteredByReason && typeof workerSnap.counts.filteredByReason === 'object') {
        for (const [k, v] of Object.entries(workerSnap.counts.filteredByReason)) {
          if (Number.isInteger(v) && v > 0) bumpMap(base.counts.filteredByReason, sanitizeReason(k), MAX_MAP_KEYS, v);
        }
      }
    }
    if (Array.isArray(workerSnap.recentEvents)) {
      base.recentEvents = workerSnap.recentEvents.map(ev => JSON.parse(JSON.stringify(ev)));
    }
  }

  if (localState?.filteredByReason && typeof localState.filteredByReason === 'object') {
    for (const [k, v] of Object.entries(localState.filteredByReason)) {
      if (Number.isInteger(v) && v > 0) bumpMap(base.counts.filteredByReason, sanitizeReason(k), MAX_MAP_KEYS, v);
    }
  }

  const localEvents = Array.isArray(localState?.recentEvents)
    ? localState.recentEvents.map(ev => JSON.parse(JSON.stringify(ev)))
    : [];
  if (localEvents.length) {
    base.recentEvents = [...base.recentEvents, ...localEvents]
      .sort((a, b) => (Number(a?.at) || 0) - (Number(b?.at) || 0))
      .slice(-MAX_RECENT_EVENTS);
  } else {
    base.recentEvents = base.recentEvents.slice(-MAX_RECENT_EVENTS);
  }
  return base;
}
