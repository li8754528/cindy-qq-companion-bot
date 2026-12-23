import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { QQBot } from "@tencent-connect/qqbot-nodejs";
import { MessageApi, ApiClient } from "@tencent-connect/qqbot-nodejs/protocol";
import { QQClientBridge } from "../src/qq-client.mjs";
import { QQBotFleet } from "../src/qq-fleet.mjs";
import { rejectedMessage } from '../src/delivery-policy.mjs';
function setup() {
  const bots = [], bridge = new QQClientBridge(() => {
    const handlers = {}, bot = { handlers, calls: [], sendCalls: [], on(name, fn) { handlers[name] = fn; }, start() {}, stop() {},
      async send(opts) { this.sendCalls.push(opts); return { id: "md-out-id", timestamp: "time" }; },
      async sendText(target, text) { this.calls.push({ target, text }); return { id: "out-id", timestamp: "time" }; } };
    bots.push(bot); return bot;
  }, () => {});
  bridge.connect({ appId: "23456", epoch: "epoch" }, "fake-secret"); bots[0].handlers.ready(); return { bots, bridge };
}
const send = { appId: "23456", epoch: "epoch", groupId: "group_2", requestId: "outbound-1", text: "公告" };
test('actual pinned SDK transmits group reference independently of msg_id and exposes structured rejection',async()=>{
  const requests=[];const server=http.createServer(async(req,res)=>{let text='';for await(const c of req)text+=c;requests.push(JSON.parse(text));res.writeHead(400,{'Content-Type':'application/json'});res.end(JSON.stringify({code:40034005,message:'expired'}));});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{const api=new MessageApi(new ApiClient({baseUrl:'http://127.0.0.1:'+server.address().port}),{async getAccessToken(){return 'fixture-token';}},{markdownSupport:false});let failure;try{await api.sendRaw('group','group',{appId:'12345',clientSecret:'fixture-secret'},{msg_type:0,content:'final',msg_id:'ROBOT_original',msg_seq:1,message_reference:{message_id:'REFIDX_original'}});}catch(e){failure=e;}assert.equal(rejectedMessage(failure,'/v2/groups/group/messages').outcome,'rejected');assert.equal(requests.length,1);assert.deepEqual(requests[0],{msg_type:0,content:'final',msg_id:'ROBOT_original',msg_seq:1,message_reference:{message_id:'REFIDX_original'}});}finally{await new Promise(r=>server.close(r));}
});
test("worker proactive bridge sends without passive identifiers and protects its request key", async () => {
  const { bots, bridge } = setup(); const result = await bridge.sendGroup(send);
  assert.deepEqual(bots[0].calls, [{ target: { scope: "group", targetId: "group_2" }, text: "公告" }]);
  assert.equal(result.messageId, "out-id"); assert.deepEqual(await bridge.sendGroup(send), result); assert.equal(bots[0].calls.length, 1);
  await assert.rejects(bridge.sendGroup({ ...send, text: "different" }), { code: "GROUP_MESSAGE_CONFLICT" });
  await assert.rejects(bridge.sendGroup({ ...send, epoch: "old" }), { code: "QQ_NOT_CONNECTED" });
  await assert.rejects(bridge.sendGroup({ ...send, appId: "99999" }), { code: "QQ_NOT_CONNECTED" });
});
test("worker strips SDK secrets, recognizes explicit 4xx rejection, and preserves uncertain writes", async () => {
  for (const [error, code] of [[{ httpStatus: 403, bizCode: 40034105 }, "QQ_API_40034105"], [{ httpStatus: 429 }, "QQ_HTTP_429"], [{ httpStatus: 503, bizCode: 50055001 }, "QQ_SEND_UNCERTAIN"], [{ httpStatus: 0 }, "QQ_SEND_UNCERTAIN"]]) {
    const { bots, bridge } = setup(); bots[0].sendText = async () => { bots[0].calls.push({}); throw Object.assign(new Error("fake-secret response body"), error); };
    await assert.rejects(bridge.sendGroup(send), e => e.code === code && !e.message.includes("fake-secret"));
    await assert.rejects(bridge.sendGroup(send), { code: "QQ_SEND_UNCERTAIN" }); assert.equal(bots[0].calls.length, 1);
  }
});
test("worker missing receipt and replaced connection are uncertain", async () => {
  const { bots, bridge } = setup(); let finish; bots[0].sendText = () => new Promise(r => finish = r);
  const pending = bridge.sendGroup(send); bridge.connect({ appId: "23456", epoch: "new" }, "fake-secret"); finish({ id: "late" });
  await assert.rejects(pending, { code: "QQ_SEND_UNCERTAIN" });
  const other = setup(); other.bots[0].sendText = async () => ({}); await assert.rejects(other.bridge.sendGroup(send), { code: "QQ_SEND_UNCERTAIN" });
});
test("QQ bot fleet routes proactive calls to the explicitly selected bot", async () => {
  const bots = [], fleet = new QQBotFleet(opts => { const handlers = {}; const bot = { opts, handlers, on(n, fn) { handlers[n] = fn; }, start() {}, stop() {}, calls: [], async sendText(target, text) { this.calls.push({ target, text }); return { id: "receipt" }; } }; bots.push(bot); return bot; }, () => {});
  await fleet.request("qq/connect", { botId: "bot1", appId: "12345", epoch: "one" }, { qq_app_secret: "fake-1" });
  await fleet.request("qq/connect/2", { botId: "bot2", appId: "23456", epoch: "epoch" }, { qq_app_secret_2: "fake-2" }); bots.forEach(b => b.handlers.ready());
  await fleet.request("qq/send-group", { ...send, botId: "bot2" }); assert.equal(bots[0].calls.length, 0); assert.equal(bots[1].calls.length, 1);
  await assert.rejects(fleet.request("qq/send-group", { ...send, botId: "bot1" }), { code: "QQ_NOT_CONNECTED" });
});
test("pinned QQ SDK issues one proactive POST with text body and no msg_id/event_id/msg_seq", async () => {
  const requests = []; const server = http.createServer((req, res) => {
    let body = ""; req.on("data", b => body += b); req.on("end", () => { requests.push({ method: req.method, path: req.url, body: JSON.parse(body) }); res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ id: "local-receipt", timestamp: "time" })); });
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  try {
    const api = new MessageApi(new ApiClient({ baseUrl: "http://127.0.0.1:" + server.address().port }), { async getAccessToken() { return "local-test-token"; } }, { markdownSupport: false });
    const result = await api.sendProactiveMessage("group", "group_2", "公告", { appId: "23456", clientSecret: "fake-secret" });
    assert.equal(result.id, "local-receipt"); assert.deepEqual(requests, [{ method: "POST", path: "/v2/groups/group_2/messages", body: { content: "公告", msg_type: 0 } }]);
  } finally { await new Promise(r => server.close(r)); }
});
test("worker proactive bridge sends Markdown @ mentions, deduplicates, checks conflicts, and falls back only on 40054010", async () => {
  const { bots, bridge } = setup();
  const res1 = await bridge.sendGroup({ ...send, requestId: "m-1", mentionOpenids: ["u1", "u2", "u1"], mentionAll: true });
  assert.equal(res1.sent, true);
  assert.equal(res1.mentionsApplied, true);
  assert.equal(res1.mentionFallback, undefined);
  assert.equal(bots[0].calls.length, 0);
  assert.deepEqual(bots[0].sendCalls, [{
    target: { scope: "group", targetId: "group_2" },
    msgType: 2,
    markdown: { content: '<qqbot-at-everyone /> <qqbot-at-user id="u1" /> <qqbot-at-user id="u2" /> 公告' },
    extra: { msg_seq: 1 },
  }]);
  // Same requestId with different mentions conflicts.
  await assert.rejects(bridge.sendGroup({ ...send, requestId: "m-1", mentionOpenids: ["u1"] }), { code: "GROUP_MESSAGE_CONFLICT" });
  // Media-only with mentions fails before sending.
  await assert.rejects(bridge.sendGroup({ ...send, requestId: "m-bad", text: "", mentionOpenids: ["u1"], media: [{ kind: "image", fileInfo: "FI", fileName: "a.png", sha256: "a".repeat(64) }] }), { code: "INVALID_GROUP_MESSAGE" });

  // 40054010 URL rejection on Markdown falls back once to plain text without @.
  const urlReject = setup();
  urlReject.bots[0].send = async opts => {
    urlReject.bots[0].sendCalls.push(opts);
    throw Object.assign(new Error("url blocked"), { name: "ApiError", httpStatus: 400, path: "/v2/groups/group_2/messages", bizCode: 40054010 });
  };
  const fallback = await urlReject.bridge.sendGroup({ ...send, requestId: "m-url", text: "下载 http://10.0.0.8:18765/a", mentionOpenids: ["u1"] });
  assert.equal(fallback.sent, true);
  assert.equal(fallback.mentionsApplied, false);
  assert.equal(fallback.mentionFallback, "plain_text_url_rejected");
  assert.equal(urlReject.bots[0].sendCalls.length, 1);
  assert.equal(urlReject.bots[0].calls.length, 1);
  assert.equal(urlReject.bots[0].calls[0].text, "下载 http://10.0.0.8:18765/a");

  // Non-40054010 4xx (e.g., permission denied for @everyone) must NOT silently strip @ and retry plain text.
  const permReject = setup();
  permReject.bots[0].send = async opts => {
    permReject.bots[0].sendCalls.push(opts);
    throw Object.assign(new Error("forbidden"), { name: "ApiError", httpStatus: 403, path: "/v2/groups/group_2/messages", bizCode: 40034105 });
  };
  await assert.rejects(permReject.bridge.sendGroup({ ...send, requestId: "m-perm", mentionAll: true }), { code: "QQ_API_40034105" });
  assert.equal(permReject.bots[0].sendCalls.length, 1);
  assert.equal(permReject.bots[0].calls.length, 0);
});
test("real pinned QQBot SDK transmits proactive Markdown @ payload with no msg_id", async () => {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", chunk => body += chunk);
    req.on("end", () => {
      requests.push({ method: req.method, path: req.url, body: JSON.parse(body) });
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/app/getAppAccessToken") {
        res.end(JSON.stringify({ access_token: "local-token", expires_in: 7200 }));
        return;
      }
      res.end(JSON.stringify({ id: "real-md-id", timestamp: "2026-12-23T16:30:00+08:00" }));
    });
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  const baseUrl = "http://127.0.0.1:" + server.address().port;
  try {
    const bridge = new QQClientBridge(
      opts => {
        const bot = new QQBot({ ...opts, baseUrl, tokenBaseUrl: baseUrl });
        bot.start = async () => {};
        return bot;
      },
      () => {},
    );
    bridge.connect({ appId: "23456", epoch: "epoch", sandbox: false }, "fake-secret");
    bridge.status("connected");
    const result = await bridge.sendGroup({
      appId: "23456",
      epoch: "epoch",
      groupId: "group_2",
      requestId: "real-sdk-mention",
      text: "请查收发布通知",
      mentionOpenids: ["MEM_001", "MEM_002"],
    });
    assert.equal(result.sent, true);
    assert.equal(result.messageId, "real-md-id");
    assert.equal(result.mentionsApplied, true);
    const msgReq = requests.find(r => r.path === "/v2/groups/group_2/messages");
    assert.ok(msgReq);
    assert.equal(msgReq.method, "POST");
    assert.deepEqual(msgReq.body, {
      msg_type: 2,
      markdown: { content: '<qqbot-at-user id="MEM_001" /> <qqbot-at-user id="MEM_002" /> 请查收发布通知' },
      msg_seq: 1,
    });
    assert.equal(msgReq.body.msg_id, undefined);
  } finally {
    await new Promise(r => server.close(r));
  }
});
test("worker keeps in-flight proactive dedup across >200 completions, checks sandbox conflicts, and rejects raw qqbot-at tags", async () => {
  const { bots, bridge } = setup();
  let releaseFirst;
  let firstStarted;
  const firstGate = new Promise(r => firstStarted = r);
  const origSendText = bots[0].sendText.bind(bots[0]);
  bots[0].sendText = async (target, text) => {
    if (text === "INFLIGHT_FIRST") {
      firstStarted();
      return new Promise(r => releaseFirst = () => r({ id: "first-done" }));
    }
    return origSendText(target, text);
  };
  const pending = bridge.sendGroup({ ...send, requestId: "req-inflight", text: "INFLIGHT_FIRST" });
  await firstGate;
  for (let i = 0; i < 205; i++) {
    await bridge.sendGroup({ ...send, requestId: "req-other-" + i, text: "msg-" + i });
  }
  // First in-flight requestId must NOT have been evicted; resubmitting stays uncertain without second SDK send.
  await assert.rejects(bridge.sendGroup({ ...send, requestId: "req-inflight", text: "INFLIGHT_FIRST" }), { code: "QQ_SEND_UNCERTAIN" });
  assert.equal(bots[0].calls.filter(c => c.text === "INFLIGHT_FIRST").length, 0);
  releaseFirst();
  assert.equal((await pending).messageId, "first-done");

  // Sandbox mismatch and raw <qqbot-at-*> in text are rejected.
  await assert.rejects(bridge.sendGroup({ ...send, requestId: "req-sb", sandbox: true }), { code: "QQ_NOT_CONNECTED" });
  await assert.rejects(bridge.sendGroup({ ...send, requestId: "req-tag", text: 'hi <qqbot-at-user id="u1" />' }), { code: "INVALID_GROUP_MESSAGE" });
  bridge.connect({ appId: "23456", epoch: "epoch-sb", sandbox: true }, "fake-secret");
  bots[1].handlers.ready();
  await assert.rejects(bridge.sendGroup({ ...send, epoch: "epoch-sb", sandbox: true, requestId: "req-inflight", text: "INFLIGHT_FIRST" }), { code: "GROUP_MESSAGE_CONFLICT" });
});
test("real pinned QQBot SDK handles mixed Markdown+media, double 40054010 rejection, quota rejection, and mid-stream media failure", async () => {
  const scenarios = [
    {
      name: "mixed-md-media",
      responder: (reqIdx) => ({ status: 200, body: { id: "mix-" + reqIdx } }),
      run: async (bridge, requests) => {
        const res = await bridge.sendGroup({
          appId: "23456", epoch: "epoch", sandbox: false, groupId: "group_2", requestId: "mix-1",
          text: "附件查收", mentionOpenids: ["U1"],
          media: [
            { kind: "image", fileInfo: "FI-IMG", fileName: "a.png", sha256: "a".repeat(64) },
            { kind: "file", fileInfo: "FI-FILE", fileName: "b.pdf", sha256: "b".repeat(64) },
          ],
        });
        assert.equal(res.sent, true);
        assert.equal(res.mentionsApplied, true);
        const posts = requests.filter(r => r.path === "/v2/groups/group_2/messages").map(r => r.body);
        assert.equal(posts.length, 3);
        assert.equal(posts[0].msg_type, 2);
        assert.equal(posts[0].msg_seq, 1);
        assert.equal(posts[0].msg_id, undefined);
        assert.equal(posts[1].msg_type, 7);
        assert.equal(posts[1].msg_seq, 2);
        assert.equal(posts[2].msg_type, 7);
        assert.equal(posts[2].msg_seq, 3);
      },
    },
    {
      name: "double-40054010",
      responder: () => ({ status: 400, body: { code: 40054010, message: "url blocked" } }),
      run: async (bridge, requests) => {
        await assert.rejects(bridge.sendGroup({
          appId: "23456", epoch: "epoch", sandbox: false, groupId: "group_2", requestId: "url-2x",
          text: "http://10.0.0.8:18765/x", mentionOpenids: ["U1"],
        }), { code: "QQ_API_40054010" });
        const posts = requests.filter(r => r.path === "/v2/groups/group_2/messages").map(r => r.body);
        assert.equal(posts.length, 2);
        assert.equal(posts[0].msg_type, 2);
        assert.equal(posts[1].msg_type, 0);
      },
    },
    {
      name: "quota-40034100-no-fallback",
      responder: () => ({ status: 400, body: { code: 40034100, message: "rate limit" } }),
      run: async (bridge, requests) => {
        await assert.rejects(bridge.sendGroup({
          appId: "23456", epoch: "epoch", sandbox: false, groupId: "group_2", requestId: "quota-1",
          text: "全体通知", mentionAll: true,
        }), { code: "QQ_API_40034100" });
        const posts = requests.filter(r => r.path === "/v2/groups/group_2/messages");
        assert.equal(posts.length, 1);
      },
    },
    {
      name: "first-ok-second-media-4xx-uncertain",
      responder: (reqIdx) => reqIdx === 1
        ? { status: 200, body: { id: "first-md" } }
        : { status: 400, body: { code: 40034105, message: "media rejected" } },
      run: async (bridge) => {
        await assert.rejects(bridge.sendGroup({
          appId: "23456", epoch: "epoch", sandbox: false, groupId: "group_2", requestId: "mid-fail",
          text: "带图通知", mentionOpenids: ["U1"],
          media: [{ kind: "image", fileInfo: "FI-IMG", fileName: "a.png", sha256: "a".repeat(64) }],
        }), { code: "QQ_SEND_UNCERTAIN" });
      },
    },
  ];
  for (const scenario of scenarios) {
    const requests = [];
    let msgIdx = 0;
    const server = http.createServer((req, res) => {
      let body = "";
      req.on("data", chunk => body += chunk);
      req.on("end", () => {
        requests.push({ method: req.method, path: req.url, body: JSON.parse(body) });
        res.setHeader("Content-Type", "application/json");
        if (req.url === "/app/getAppAccessToken") {
          res.end(JSON.stringify({ access_token: "local-token", expires_in: 7200 }));
          return;
        }
        msgIdx++;
        const reply = scenario.responder(msgIdx);
        res.writeHead(reply.status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(reply.body));
      });
    });
    await new Promise(r => server.listen(0, "127.0.0.1", r));
    const baseUrl = "http://127.0.0.1:" + server.address().port;
    try {
      const bridge = new QQClientBridge(
        opts => {
          const bot = new QQBot({ ...opts, baseUrl, tokenBaseUrl: baseUrl });
          bot.start = async () => {};
          return bot;
        },
        () => {},
      );
      bridge.connect({ appId: "23456", epoch: "epoch", sandbox: false }, "fake-secret");
      bridge.status("connected");
      await scenario.run(bridge, requests);
    } finally {
      await new Promise(r => server.close(r));
    }
  }
});
