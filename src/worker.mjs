import readline from "node:readline";
import { QQBot } from "@tencent-connect/qqbot-nodejs";
import { GatewayConnection } from "@tencent-connect/qqbot-nodejs/protocol";
import { installGatewayWatchdog } from "./gateway-watchdog.mjs";
import { QQBotFleet } from "./qq-fleet.mjs";
installGatewayWatchdog(GatewayConnection);
const output = value => process.stdout.write(JSON.stringify(value) + "\n");
const bridge = new QQBotFleet(options => new QQBot(options), (method, params) => output({ jsonrpc: "2.0", method, params }));
setInterval(() => output({ jsonrpc: "2.0", method: "qq/tick", params: { bots: bridge.gatewaySnapshots() } }), 15000).unref();
readline.createInterface({ input: process.stdin }).on("line", async line => {
  let request;
  try { request = JSON.parse(line); } catch { output({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON" } }); return; }
  if (request.id === undefined) return;
  try {
    const result = await bridge.request(request.method, request.params || {}, request.cindy?.secrets);
    output({ jsonrpc: "2.0", id: request.id, result });
  } catch (error) {
    // Never serialize SDK error messages, HTTP bodies or credential values.
    if (error.code === "METHOD_NOT_FOUND") { output({ jsonrpc: "2.0", id: request.id, error: { code: -32601, message: "Method not found" } }); return; }
    const code = ["QQ_SECRET_REQUIRED", "QQ_NOT_CONNECTED", "PERMISSION_DENIED", "INVALID_REPLY", "REPLY_CONFLICT", "QQ_SEND_UNCERTAIN", "BOT_CONFIG_INVALID", "BOT_APP_DUPLICATE", "INVALID_GROUP_MESSAGE", "GROUP_MESSAGE_CONFLICT", "INVALID_ADMIN_NOTICE", "ADMIN_NOTICE_CONFLICT", "ADMIN_NOTICE_INBOX_FULL", "FINAL_STATE_REQUIRED", "FINAL_CONFLICT", "FINAL_INBOX_FULL", "GROUP_IMAGE_SEND_DISABLED", "GROUP_FILE_SEND_DISABLED", "C2C_IMAGE_SEND_DISABLED", "C2C_FILE_SEND_DISABLED", "LAN_DOWNLOAD_DISABLED", "GROUP_LAN_DOWNLOAD_DISABLED", "LAN_SERVER_UNAVAILABLE", "LAN_PORT_IN_USE", "LAN_PORT_FORBIDDEN", "LAN_FILE_NOT_FOUND", "LAN_STORAGE_ERROR", "LAN_QUOTA_EXCEEDED", "STORAGE_UNSUPPORTED", "MEDIA_UNAVAILABLE", "HANDOFF_UNAVAILABLE", "MEDIA_TOO_LARGE", "INVALID_MEDIA", "QQ_UPLOAD_FAILED", "QQ_UPLOAD_DAILY_LIMIT"].includes(error.code) || /^(IMAGE_[A-Z_]+|QQ_API_\d{3,10}|QQ_HTTP_4\d\d)$/.test(error.code || "") ? error.code : "QQ_REQUEST_FAILED";
    output({ jsonrpc: "2.0", id: request.id, error: { code: -32000, message: code } });
  }
});
process.stdin.on("end", () => { bridge.disconnect(); process.exit(0); });
process.on("SIGTERM", () => { bridge.disconnect(); process.exit(0); });
