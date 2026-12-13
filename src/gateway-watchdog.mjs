export const DEFAULT_MAX_MISSED_ACKS = 2;
export const DEFAULT_HELLO_TIMEOUT_MS = 30_000;
export const GATEWAY_OBSERVER = Symbol('qq.gatewayObserver');
export const WATCHDOG_OPTIONS = Symbol('qq.watchdogOptions');

const WATCHDOG_INSTALLED = Symbol('qq.watchdogInstalled');
const WS_OPEN = 1;

function validPositiveInt(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** Install a heartbeat ACK and HELLO timeout watchdog on GatewayConnection.prototype. */
export function installGatewayWatchdog(GatewayConnectionClass, defaults = {}) {
  const proto = GatewayConnectionClass?.prototype;
  if (!proto) throw new Error('GatewayConnection prototype is missing');
  if (proto[WATCHDOG_INSTALLED]) return GatewayConnectionClass;

  for (const method of ['cleanup', 'openSocket', 'handlePayload', 'handleHello', 'handleGatewayReconnect']) {
    if (typeof proto[method] !== 'function') {
      throw new Error(`GatewayConnection.${method} is missing`);
    }
  }

  const baseMaxMissedAcks = validPositiveInt(defaults.maxMissedAcks, DEFAULT_MAX_MISSED_ACKS);
  const baseHelloTimeoutMs = validPositiveInt(defaults.helloTimeoutMs, DEFAULT_HELLO_TIMEOUT_MS);
  const states = new WeakMap();

  const stateOf = instance => {
    let st = states.get(instance);
    if (!st) {
      st = { ws: null, unacked: 0, intervalMs: 0, helloTimer: null, awaitingHello: false, lastHeartbeatSentAt: null };
      states.set(instance, st);
    }
    return st;
  };

  const optionsOf = instance => {
    const custom = instance.opts?.log?.[WATCHDOG_OPTIONS];
    return {
      maxMissedAcks: validPositiveInt(custom?.maxMissedAcks, baseMaxMissedAcks),
      helloTimeoutMs: validPositiveInt(custom?.helloTimeoutMs, baseHelloTimeoutMs),
    };
  };

  const notify = (instance, event) => {
    const observer = instance.opts?.log?.[GATEWAY_OBSERVER];
    if (typeof observer !== 'function') return;
    try { observer(event); } catch {}
  };

  const clearHelloTimer = st => {
    if (st.helloTimer) {
      clearTimeout(st.helloTimer);
      st.helloTimer = null;
    }
  };

  const origCleanup = proto.cleanup;
  const origOpenSocket = proto.openSocket;
  const origHandleHello = proto.handleHello;
  const origHandlePayload = proto.handlePayload;

  proto.cleanup = function cleanup() {
    const st = stateOf(this);
    clearHelloTimer(st);
    st.awaitingHello = false;
    st.ws = null;
    st.unacked = 0;
    st.intervalMs = 0;
    st.lastHeartbeatSentAt = null;
    return origCleanup.call(this);
  };

  proto.openSocket = function openSocket(gatewayUrl, accessToken) {
    const result = origOpenSocket.call(this, gatewayUrl, accessToken);
    const ws = this.currentWs;
    const st = stateOf(this);
    clearHelloTimer(st);
    st.ws = ws || null;
    st.unacked = 0;
    st.intervalMs = 0;
    st.lastHeartbeatSentAt = null;
    st.awaitingHello = Boolean(ws);

    if (ws && typeof ws.on === 'function') {
      ws.on('open', () => {
        if (ws !== this.currentWs || this.isAborted || !st.awaitingHello) return;
        const { helloTimeoutMs } = optionsOf(this);
        clearHelloTimer(st);
        st.helloTimer = setTimeout(() => {
          st.helloTimer = null;
          if (ws !== this.currentWs || this.isAborted || !st.awaitingHello) return;
          st.awaitingHello = false;
          notify(this, { kind: 'hello_timeout', timeoutMs: helloTimeoutMs });
          this.opts?.log?.warn?.(`[${this.opts?.account?.accountId ?? 'qqbot'}] Gateway HELLO timeout after ${helloTimeoutMs}ms, reconnecting`);
          this.handleGatewayReconnect('Gateway HELLO timeout');
        }, helloTimeoutMs);
        st.helloTimer.unref?.();
      });
    }

    return result;
  };

  proto.handleHello = function handleHello(ws, d, accessToken) {
    // The SDK sends IDENTIFY/RESUME and starts its timer inside handleHello.
    // Reject invalid delays first, including values Node would clamp to 1 ms.
    const interval = d?.heartbeat_interval;
    if (!Number.isInteger(interval) || interval <= 0 || interval > 0x7fffffff) {
      this.handleGatewayReconnect('Invalid heartbeat interval');
      return;
    }

    const st = stateOf(this);
    clearHelloTimer(st);
    st.awaitingHello = false;
    st.ws = ws;
    st.unacked = 0;
    st.lastHeartbeatSentAt = null;

    const resuming = Boolean(this.sessionId && this.lastSeq !== null);
    origHandleHello.call(this, ws, d, accessToken);

    if (this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval);
      this.heartbeatInterval = null;
    }

    st.intervalMs = interval;
    notify(this, { kind: 'hello', resuming, intervalMs: interval });

    const { maxMissedAcks } = optionsOf(this);
    this.heartbeatInterval = setInterval(() => {
      if (ws !== this.currentWs || this.isAborted) {
        if (this.heartbeatInterval) {
          clearInterval(this.heartbeatInterval);
          this.heartbeatInterval = null;
        }
        return;
      }

      if (st.unacked >= maxMissedAcks) {
        const missedAcks = st.unacked;
        notify(this, { kind: 'heartbeat_timeout', missedAcks, intervalMs: interval });
        this.opts?.log?.warn?.(`[${this.opts?.account?.accountId ?? 'qqbot'}] Heartbeat ACK timeout (${missedAcks} missed), reconnecting`);
        this.handleGatewayReconnect(`Heartbeat ACK timeout (${missedAcks} missed)`);
        return;
      }

      st.unacked += 1;
      const sentAt = Date.now();
      st.lastHeartbeatSentAt = sentAt;
      notify(this, { kind: 'heartbeat_sent', at: sentAt, unacked: st.unacked, intervalMs: interval });

      if (ws.readyState !== WS_OPEN) return;

      const payload = JSON.stringify({ op: 1, d: this.lastSeq });
      const failSend = () => {
        if (ws !== this.currentWs || this.isAborted) return;
        notify(this, { kind: 'heartbeat_send_error', intervalMs: interval });
        this.opts?.log?.warn?.(`[${this.opts?.account?.accountId ?? 'qqbot'}] Heartbeat send failed, reconnecting`);
        this.handleGatewayReconnect('Heartbeat send failed');
      };

      try {
        ws.send(payload, err => {
          if (err) failSend();
        });
      } catch {
        failSend();
      }
    }, interval);
  };

  proto.handlePayload = function handlePayload(ws, payload, accessToken) {
    if (ws === this.currentWs && payload && typeof payload === 'object') {
      const st = stateOf(this);
      if (payload.op === 11) {
        const now = Date.now();
        const rttMs = st.lastHeartbeatSentAt !== null ? Math.max(0, now - st.lastHeartbeatSentAt) : null;
        st.unacked = 0;
        notify(this, { kind: 'heartbeat_ack', at: now, rttMs });
      } else if (payload.op === 7) {
        notify(this, { kind: 'gateway_reconnect' });
      } else if (payload.op === 9) {
        notify(this, { kind: 'invalid_session', resumable: Boolean(payload.d) });
      }
    }
    return origHandlePayload.call(this, ws, payload, accessToken);
  };

  proto[WATCHDOG_INSTALLED] = true;
  return GatewayConnectionClass;
}
