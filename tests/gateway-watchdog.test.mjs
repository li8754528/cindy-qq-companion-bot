import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { QQBot } from '@tencent-connect/qqbot-nodejs';
import { GatewayConnection } from '@tencent-connect/qqbot-nodejs/protocol';
import { QQClientBridge } from '../src/qq-client.mjs';
import { installGatewayWatchdog, WATCHDOG_OPTIONS } from '../src/gateway-watchdog.mjs';
import { MAX_RECENT_EVENTS } from '../src/gateway-diagnostics.mjs';
import { runtime } from './runtime-fixture.mjs';

installGatewayWatchdog(GatewayConnection);

const waitFor = async (predicate, timeoutMs = 4000, stepMs = 15) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise(resolve => setTimeout(resolve, stepMs));
  }
  throw new Error('Timed out waiting for condition');
};

async function startMockQQServer(onWsConnection) {
  const server = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/app/getAppAccessToken') {
      res.end(JSON.stringify({ access_token: 'local-test-token', expires_in: 7200 }));
      return;
    }
    if (req.url === '/gateway') {
      res.end(JSON.stringify({ url: `ws://127.0.0.1:${server.address().port}` }));
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  const wss = new WebSocketServer({ server });
  let connIndex = 0;
  wss.on('connection', ws => {
    const idx = connIndex++;
    onWsConnection(ws, idx);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const close = async () => {
    for (const client of wss.clients) {
      try { client.terminate(); } catch {}
    }
    await new Promise(resolve => wss.close(resolve));
    server.closeAllConnections?.();
    await new Promise(resolve => server.close(resolve));
  };
  return { base, close };
}

function groupAtDispatch(seq, id, content = 'ping') {
  return JSON.stringify({
    op: 0,
    s: seq,
    t: 'GROUP_AT_MESSAGE_CREATE',
    d: {
      id,
      group_openid: 'group-1',
      author: { member_openid: 'member-1', bot: false },
      content,
      timestamp: new Date().toISOString(),
    },
  });
}

test('watchdog keeps healthy connection alive across normal and single-missed heartbeat ACK', async () => {
  let heartbeats = 0;
  const sockets = [];
  const srv = await startMockQQServer(ws => {
    sockets.push(ws);
    ws.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 60 } }));
    ws.on('message', raw => {
      const frame = JSON.parse(raw.toString());
      if (frame.op === 2) {
        ws.send(JSON.stringify({ op: 0, s: 1, t: 'READY', d: { session_id: 'sess-healthy' } }));
      } else if (frame.op === 1) {
        heartbeats++;
        // Drop only the 3rd heartbeat ACK; 4th recovers normally.
        if (heartbeats !== 3) {
          ws.send(JSON.stringify({ op: 11 }));
        }
      }
    });
  });

  const events = [];
  const bridge = new QQClientBridge(
    opts => new QQBot({ ...opts, baseUrl: srv.base, tokenBaseUrl: srv.base, reconnect: { delays: [20, 40] } }),
    (method, params) => events.push({ method, params }),
  );

  try {
    bridge.connect({ botId: 'bot1', appId: '12345', sandbox: false, epoch: 'e1' }, 'TOP_SECRET_VALUE');
    await waitFor(() => bridge.gatewaySnapshot().counts.heartbeatAcks >= 3);
    const snap = bridge.gatewaySnapshot();
    assert.equal(sockets.length, 1);
    assert.equal(bridge.connectionState, 'connected');
    assert.equal(snap.heartbeatIntervalMs, 60);
    assert.equal(snap.counts.heartbeatTimeouts, 0);
    assert.equal(snap.missedHeartbeatAcks, 0);
    assert.ok(snap.lastHeartbeatAckAt > 0);
    assert.ok(snap.lastHeartbeatRttMs !== null && snap.lastHeartbeatRttMs >= 0);
  } finally {
    bridge.disconnect();
    await srv.close();
  }
});

test('two consecutive missed ACKs terminate half-open socket and reconnect via RESUME with preserved session and seq', async () => {
  const resumePayloads = [];
  const sockets = [];
  const srv = await startMockQQServer((ws, idx) => {
    sockets.push(ws);
    ws.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 60 } }));
    ws.on('message', raw => {
      const frame = JSON.parse(raw.toString());
      if (idx === 0) {
        if (frame.op === 2) {
          ws.send(JSON.stringify({ op: 0, s: 1, t: 'READY', d: { session_id: 'sess-resume-1' } }));
          ws.send(groupAtDispatch(2, 'msg-before-hang', 'before'));
        }
        // Silently ignore op=1 HEARTBEAT on socket 0 (simulates half-open TCP).
      } else if (idx === 1) {
        if (frame.op === 6) {
          resumePayloads.push(frame.d);
          ws.send(groupAtDispatch(3, 'msg-replayed-on-resume', 'after'));
          ws.send(JSON.stringify({ op: 0, s: 4, t: 'RESUMED', d: {} }));
        } else if (frame.op === 1) {
          ws.send(JSON.stringify({ op: 11 }));
        }
      }
    });
  });

  const events = [];
  const bridge = new QQClientBridge(
    opts => new QQBot({ ...opts, baseUrl: srv.base, tokenBaseUrl: srv.base, reconnect: { delays: [20, 40] } }),
    (method, params) => events.push({ method, params }),
  );

  try {
    bridge.connect({ botId: 'bot1', appId: '12345', sandbox: false, epoch: 'e1' }, 'TOP_SECRET_VALUE');
    await waitFor(() => bridge.gatewaySnapshot().counts.resumed === 1 && events.filter(e => e.method === 'qq/message').length === 2);

    assert.equal(sockets.length, 2);
    assert.equal(resumePayloads.length, 1);
    assert.equal(resumePayloads[0].session_id, 'sess-resume-1');
    assert.equal(resumePayloads[0].seq, 2);

    const msgs = events.filter(e => e.method === 'qq/message').map(e => e.params.messageId);
    assert.deepEqual(msgs, ['msg-before-hang', 'msg-replayed-on-resume']);

    const snap = bridge.gatewaySnapshot();
    assert.equal(snap.counts.heartbeatTimeouts, 1);
    assert.equal(snap.counts.resumed, 1);
    assert.equal(snap.counts.disconnected, 1);
    assert.equal(snap.lastDisconnectReason, 'heartbeat_ack_timeout');
    assert.ok(snap.recentEvents.some(e => e.type === 'heartbeat_timeout' && e.missedAcks === 2));
    assert.ok(snap.recentEvents.some(e => e.type === 'disconnected' && e.reason === 'heartbeat_ack_timeout' && e.willReconnect === true));
    assert.ok(snap.recentEvents.some(e => e.type === 'hello' && e.resuming === true));
    assert.ok(snap.recentEvents.some(e => e.type === 'resumed'));
  } finally {
    bridge.disconnect();
    await srv.close();
  }
});

test('invalid HELLO reconnects before identification and restores heartbeat monitoring', async t => {
  for (const data of [{}, null, ...[0, -1, 1.5, true, '25', 2 ** 31].map(heartbeat_interval => ({ heartbeat_interval }))]) {
    await t.test(JSON.stringify(data), async () => {
      const frames = [];
      const srv = await startMockQQServer((ws, idx) => {
        frames.push([]);
        ws.on('message', raw => {
          const { op } = JSON.parse(raw.toString());
          frames[idx].push(op);
          if (op === 2) {
            ws.send(JSON.stringify({ op: 0, s: 1, t: 'READY', d: { session_id: 'recovered' } }));
          } else if (op === 1) {
            ws.send(JSON.stringify({ op: 11 }));
          }
        });
        ws.send(JSON.stringify({ op: 10, d: idx === 0 ? data : { heartbeat_interval: 40 } }));
      });
      const bridge = new QQClientBridge(
        opts => new QQBot({ ...opts, baseUrl: srv.base, tokenBaseUrl: srv.base, reconnect: { delays: [20] } }),
        () => {},
      );
      try {
        bridge.connect({ botId: 'bot1', appId: '12345', epoch: 'e1' }, 'local-test-secret');
        await waitFor(() => frames[0]?.length || frames.length > 1);
        assert.deepEqual(frames[0], [], 'no IDENTIFY, RESUME or heartbeat on invalid HELLO');
        await waitFor(() => bridge.gatewaySnapshot().counts.heartbeatAcks > 0);
        const snap = bridge.gatewaySnapshot();
        assert.equal(frames.length, 2);
        assert.equal(snap.lastDisconnectReason, 'invalid_heartbeat_interval');
        assert.equal(snap.counts.ready, 1);
        assert.equal(snap.counts.disconnected, 1);
        assert.equal(snap.heartbeatIntervalMs, 40);
      } finally {
        bridge.disconnect();
        await srv.close();
      }
    });
  }
});

test('HELLO timeout disconnects hung handshake socket and recovers; disconnect stops timers cleanly', async () => {
  const sockets = [];
  const srv = await startMockQQServer((ws, idx) => {
    sockets.push(ws);
    if (idx === 0) {
      // Open socket 0 and send nothing -> trigger hello_timeout.
      return;
    }
    ws.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 60 } }));
    ws.on('message', raw => {
      const frame = JSON.parse(raw.toString());
      if (frame.op === 2) {
        ws.send(JSON.stringify({ op: 0, s: 1, t: 'READY', d: { session_id: 'sess-after-hello-timeout' } }));
      } else if (frame.op === 1) {
        ws.send(JSON.stringify({ op: 11 }));
      }
    });
  });

  const events = [];
  const bridge = new QQClientBridge(
    opts => {
      opts.logger[WATCHDOG_OPTIONS] = { helloTimeoutMs: 60 };
      return new QQBot({ ...opts, baseUrl: srv.base, tokenBaseUrl: srv.base, reconnect: { delays: [20, 40] } });
    },
    (method, params) => events.push({ method, params }),
  );

  try {
    bridge.connect({ botId: 'bot1', appId: '12345', sandbox: false, epoch: 'e1' }, 'TOP_SECRET_VALUE');
    await waitFor(() => bridge.gatewaySnapshot().counts.ready === 1);
    const snap = bridge.gatewaySnapshot();
    assert.equal(sockets.length, 2);
    assert.equal(snap.counts.helloTimeouts, 1);
    assert.equal(snap.lastDisconnectReason, 'hello_timeout');
    assert.ok(snap.recentEvents.some(e => e.type === 'hello_timeout' && e.timeoutMs === 60));

    bridge.disconnect();
    const countAfterDisconnect = events.length;
    const socketsAfterDisconnect = sockets.length;
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal(events.length, countAfterDisconnect);
    assert.equal(sockets.length, socketsAfterDisconnect);
  } finally {
    bridge.disconnect();
    await srv.close();
  }
});

test('sanitized logger and diagnostics never leak secrets/payloads and preserve lifecycle events under high traffic', async () => {
  let capturedLogger;
  const bot = new EventEmitter();
  bot.start = async () => bot.emit('ready');
  bot.stop = () => {};
  const events = [];
  const bridge = new QQClientBridge(
    opts => {
      capturedLogger = opts.logger;
      return bot;
    },
    (method, params) => events.push({ method, params }),
  );

  bridge.connect({ botId: 'bot1', appId: '12345', sandbox: false, epoch: 'e1' }, 'SECRET_TOKEN_XYZ');
  await Promise.resolve();

  capturedLogger.debug('Dispatch event: t=GROUP_AT_MESSAGE_CREATE payload={"secret":"DO_NOT_LEAK_PAYLOAD"}');
  capturedLogger.debug('>>> Body: {"clientSecret":"DO_NOT_LEAK_BODY"}');
  capturedLogger.error('Message parse error: PRIVATE_USER_TEXT');
  bot.emit('error', Object.assign(new Error('appSecret=DO_NOT_LEAK_ERR'), { code: 'ECONNRESET' }));

  bot.emit('message', {}, { kind: 'group', rawEventType: 'GROUP_MESSAGE_CREATE', senderIsBot: false });
  bot.emit('message', {}, { kind: 'c2c', rawEventType: 'C2C_MESSAGE_CREATE', senderIsBot: false });
  bot.emit('message', {}, { kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE', senderIsBot: true });
  bot.emit('rawEvent', { eventType: 'FRIEND_ADD' });
  bot.emit('interaction', {});

  for (let i = 0; i < 50; i++) {
    capturedLogger[Object.getOwnPropertySymbols(capturedLogger).find(s => s.description === 'qq.gatewayObserver')]({
      kind: 'heartbeat_sent',
      at: 1000 + i * 10,
      unacked: 1,
      intervalMs: 45000,
    });
    capturedLogger[Object.getOwnPropertySymbols(capturedLogger).find(s => s.description === 'qq.gatewayObserver')]({
      kind: 'heartbeat_ack',
      at: 1005 + i * 10,
      rttMs: 5,
    });
  }

  for (let i = 0; i < 30; i++) {
    bot.emit('message', {}, {
      kind: 'group',
      rawEventType: 'GROUP_AT_MESSAGE_CREATE',
      senderIsBot: false,
      groupOpenid: 'group-1',
      senderId: 'user-1',
      messageId: 'm-' + i,
      timestamp: new Date().toISOString(),
      content: 'DO_NOT_LEAK_CONTENT_' + i,
    });
  }

  const snap = bridge.gatewaySnapshot();
  const gatewayEvents = events.filter(e => e.method === 'qq/gateway');
  const serializedDiag = JSON.stringify({ snap, gatewayEvents });
  const serializedAllEvents = JSON.stringify(events);
  for (const secret of ['SECRET_TOKEN_XYZ', 'DO_NOT_LEAK_PAYLOAD', 'DO_NOT_LEAK_BODY', 'PRIVATE_USER_TEXT', 'DO_NOT_LEAK_ERR']) {
    assert.ok(!serializedAllEvents.includes(secret), `Found leaked marker in events: ${secret}`);
    assert.ok(!serializedDiag.includes(secret), `Found leaked marker in diagnostics: ${secret}`);
  }
  assert.ok(!serializedDiag.includes('DO_NOT_LEAK_CONTENT'), 'Found leaked message content in gateway diagnostics');

  assert.equal(snap.counts.parseErrors, 1);
  assert.equal(snap.counts.errors, 1);
  assert.equal(snap.counts.heartbeatAcks, 50);
  assert.equal(snap.counts.inboundForwarded, 30);
  assert.equal(snap.counts.inboundByType.GROUP_AT_MESSAGE_CREATE, 31);
  assert.equal(snap.counts.inboundByType.GROUP_MESSAGE_CREATE, 1);
  assert.equal(snap.counts.inboundByType.C2C_MESSAGE_CREATE, 1);
  assert.equal(snap.counts.inboundByType.FRIEND_ADD, 1);
  assert.deepEqual(snap.counts.filteredByReason, {
    unsupported_event_type: 1,
    non_group: 1,
    sender_is_bot: 1,
    raw_event: 1,
    interaction_ignored: 1,
  });

  // High-volume routine heartbeats & forwarded messages must not evict lifecycle events.
  assert.ok(snap.recentEvents.length <= MAX_RECENT_EVENTS);
  for (const requiredType of ['connect_started', 'ready', 'parse_error', 'error', 'raw_event']) {
    assert.ok(snap.recentEvents.some(e => e.type === requiredType), `Missing lifecycle event: ${requiredType}`);
  }

  // Overflowing >20 lifecycle events strictly caps at 20.
  for (let i = 0; i < 25; i++) {
    bot.emit('rawEvent', { eventType: 'GROUP_ADD_ROBOT' });
  }
  assert.equal(bridge.gatewaySnapshot().recentEvents.length, MAX_RECENT_EVENTS);
});

test('bundled runtime merges gateway diagnostics for owner only, strips non-owners, and never persists to disk', async () => {
  const h = await runtime();
  const a = await h.receive('valid-1', 'hello');
  const botEpoch = h.calls.findLast(c => c.kind === 'node' && c.req.method.startsWith('qq/connect'))?.req.params.epoch;

  await h.notify('qq/gateway', {
    botId: 'bot1',
    epoch: botEpoch,
    gateway: {
      heartbeatIntervalMs: 45000,
      lastReadyAt: h.clock.now,
      lastHeartbeatAckAt: h.clock.now + 5,
      lastHeartbeatRttMs: 5,
      missedHeartbeatAcks: 0,
      counts: {
        ready: 1,
        resumed: 0,
        disconnected: 0,
        errors: 0,
        parseErrors: 0,
        heartbeatAcks: 3,
        heartbeatTimeouts: 0,
        helloTimeouts: 0,
        sessionResets: 0,
        inboundForwarded: 1,
        inboundByType: { GROUP_AT_MESSAGE_CREATE: 1 },
        filteredByReason: {},
      },
      recentEvents: [{ at: h.clock.now, type: 'ready' }],
    },
  });

  // Stale epoch update must be ignored.
  await h.notify('qq/gateway', {
    botId: 'bot1',
    epoch: 'stale-epoch',
    gateway: {
      heartbeatIntervalMs: 99999,
      counts: { ready: 99 },
      recentEvents: [{ at: h.clock.now + 1, type: 'stale_event' }],
    },
  });

  // Trigger controller-level filters.
  await h.notify('qq/message', { botId: 'bot1', appId: '12345', kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE', messageId: 'expired', groupId: 'group', senderId: 'person', timestamp: new Date(h.clock.now - 90000000).toISOString(), text: 'old' });
  await h.notify('qq/message', { botId: 'bot1', appId: '12345', kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE', messageId: 'valid-1', groupId: 'group', senderId: 'person', timestamp: new Date(h.clock.now).toISOString(), text: 'dup' });
  await h.notify('qq/message', { botId: 'bot1', appId: '12345', kind: 'c2c', rawEventType: 'C2C_MESSAGE_CREATE', messageId: 'dm-1', groupId: 'group', senderId: 'person', timestamp: new Date(h.clock.now).toISOString(), text: 'dm' });
  await h.notify('qq/message', { botId: 'bot1', appId: '12345', kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE', messageId: 'bot-1', groupId: 'group', senderId: 'person', senderIsBot: true, timestamp: new Date(h.clock.now).toISOString(), text: 'bot' });
  await h.notify('qq/message', { botId: 'bot1', appId: '12345', kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE', messageId: 'unconfigured', groupId: 'unconfigured-group', senderId: 'person', timestamp: new Date(h.clock.now).toISOString(), text: 'no-cfg' });

  // Sync via qq/tick updates heartbeat stats.
  await h.notify('qq/tick', {
    bots: {
      bot1: {
        epoch: botEpoch,
        gateway: {
          heartbeatIntervalMs: 45000,
          counts: { ready: 1, heartbeatAcks: 4, inboundForwarded: 1, inboundByType: { GROUP_AT_MESSAGE_CREATE: 1 }, filteredByReason: {} },
          recentEvents: [{ at: h.clock.now, type: 'ready' }],
        },
      },
    },
  });

  const ownerStatus = await h.tool('get_status', { session_context: { session_id: 'owner' } });
  const gw = ownerStatus.result.bots[0].gateway;
  assert.equal(gw.heartbeatIntervalMs, 45000);
  assert.equal(gw.counts.ready, 1);
  assert.equal(gw.counts.heartbeatAcks, 4);
  assert.deepEqual(JSON.parse(JSON.stringify(gw.counts.filteredByReason)), {
    event_time_invalid: 1,
    duplicate_message: 1,
    non_group: 1,
    sender_is_bot: 1,
    group_config_required: 1,
  });
  assert.ok(!gw.recentEvents.some(e => e.type === 'stale_event'));
  assert.ok(gw.recentEvents.some(e => e.type === 'ready'));
  assert.ok(gw.recentEvents.some(e => e.type === 'controller_filtered' && e.reason === 'event_time_invalid'));
  assert.ok(gw.recentEvents.length <= MAX_RECENT_EVENTS);

  // Non-owner callers must not receive gateway diagnostics.
  const memberStatus = await h.tool('get_status', { session_context: { session_id: a.taskId } });
  assert.equal(memberStatus.result.bots[0].gateway, undefined);
  const unverifiedStatus = await h.tool('get_status');
  assert.equal(unverifiedStatus.result.bots.length, 0);

  // Diagnostics never reach disk.
  const diskText = JSON.stringify([...h.disk]);
  for (const key of ['workerGateway', 'localGateway', 'heartbeatTimeouts', 'recentEvents', 'heartbeatIntervalMs']) {
    assert.ok(!diskText.includes(key), `Unexpected persistence of ${key}`);
  }
});

test('bundled node/worker.cjs deduplicates GatewayConnection to a single class', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const workerBundle = fs.readFileSync(path.join(root, 'node/worker.cjs'), 'utf8');
  const matches = workerBundle.match(/(?:var\s+GatewayConnection\s*=\s*class|class\s+GatewayConnection)\b/g) || [];
  assert.equal(matches.length, 1);
});
