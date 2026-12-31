export const BOT_IDS = ['bot1','bot2','bot3','bot4'];
export const DEFAULT_LAN_PORT = 18765;
export const DEFAULT_LAN_RETENTION_DAYS = 7;
export const DEFAULT_WAKEUP_THRESHOLD_MINUTES = 60;
export const secretKey = id => id === 'bot1' ? 'qq_app_secret' : 'qq_app_secret_' + id.slice(3);
export const connectMethod = id => id === 'bot1' ? 'qq/connect' : 'qq/connect/' + id.slice(3);
const invalid = message => { throw Object.assign(new Error(message), {code:'BOT_CONFIG_INVALID'}); };
export function wakeupNoticeFrom(raw) {
  if (raw == null) return { enabled: true, thresholdMinutes: DEFAULT_WAKEUP_THRESHOLD_MINUTES };
  if (typeof raw !== 'object' || Array.isArray(raw)) invalid('停机唤醒播报配置无效。');
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') invalid('停机唤醒播报总开关无效。');
  const thresholdMinutes = raw.thresholdMinutes === undefined ? DEFAULT_WAKEUP_THRESHOLD_MINUTES : raw.thresholdMinutes;
  if (!Number.isInteger(thresholdMinutes) || thresholdMinutes < 10 || thresholdMinutes > 1440) {
    invalid('停机唤醒间隔须为 10 到 1440 之间的整数分钟。');
  }
  return {
    enabled: raw.enabled !== false,
    thresholdMinutes,
  };
}
export function lanDownloadFrom(raw) {
  if (raw == null) return { enabled: true, port: DEFAULT_LAN_PORT, publicHost: '', retentionDays: DEFAULT_LAN_RETENTION_DAYS };
  if (typeof raw !== 'object' || Array.isArray(raw)) invalid('内网下载配置无效。');
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') invalid('内网下载总开关无效。');
  const port = raw.port === undefined ? DEFAULT_LAN_PORT : raw.port;
  if (!Number.isInteger(port) || port < 1024 || port > 65535) invalid('内网下载端口须为 1024 到 65535 之间的整数。');
  const retentionDays = raw.retentionDays === undefined ? DEFAULT_LAN_RETENTION_DAYS : raw.retentionDays;
  if (!Number.isInteger(retentionDays) || retentionDays < 0 || retentionDays > 30) invalid('文件保留天数须为 0 到 30 之间的整数（0 表示永久有效）。');
  if (raw.publicHost !== undefined && typeof raw.publicHost !== 'string') invalid('对外访问地址无效。');
  const publicHost = typeof raw.publicHost === 'string' ? raw.publicHost.trim() : '';
  if (publicHost.length > 253 || /[\s/\\?#@\u0000-\u001f\u007f]/.test(publicHost) || (publicHost.includes(':') && !/^[0-9a-fA-F:]+$/.test(publicHost))) {
    invalid('对外访问地址格式无效，请仅填写 IP 或主机名（不含协议和端口）。');
  }
  return {
    enabled: raw.enabled !== false,
    port,
    publicHost,
    retentionDays,
  };
}
export function idleMinutesFrom(value = 120) {
  if (!Number.isInteger(value) || value < 5 || value > 1200) invalid('会话时长须为 5 到 1200 之间的整数分钟。');
  return value;
}
export function waitAttentionMinutesFrom(value = 20) {
  if (!Number.isInteger(value) || value < 10 || value > 60) invalid('等待提醒时长须为 10 到 60 之间的整数分钟。');
  return value;
}
const ROUTE_KEYS = ['agentKind','providerId','model','effort','fastMode','agentDeviceId','modelGroup'];
const OPENID_RE = /^[A-Za-z0-9_-]{1,160}$/;
export const OWNER_PRIVATE_OPENID = '772942C8F9863DACC365E4C47F32DAE7';
export const DEFAULT_LOCKED_PRIVATE_ADMIN_OPENIDS = Object.freeze([OWNER_PRIVATE_OPENID]);
export function effectivePrivateAdminOpenids(privateChat) {
  if (privateChat?.enabled !== true) return [];
  return [OWNER_PRIVATE_OPENID];
}
export function privateAdmin(privateChat, senderId) {
  if (privateChat?.enabled !== true || typeof senderId !== 'string') return false;
  return senderId === OWNER_PRIVATE_OPENID;
}
export function routeFrom(value) {
  if (value == null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) invalid('请选择可用的完整模型与推理强度。');
  if (Object.keys(value).some(k => !ROUTE_KEYS.includes(k))) invalid('模型配置包含不支持的字段。');
  const text = (k, max) => typeof value[k] === 'string' && value[k].trim().length > 0 && value[k].length <= max;
  const acpValid = value.agentKind !== 'acp' || (typeof value.providerId === 'string' && value.providerId.startsWith('acp-plugin:') && value.fastMode === false);
  if (!['cc','codex','pi','acp'].includes(value.agentKind) || !acpValid || !text('providerId', 128) || !text('model', 256) || typeof value.effort !== 'string' || value.effort.length > 32 || ![true,false,'ultrafast'].includes(value.fastMode) || (value.agentDeviceId !== undefined && (!text('agentDeviceId', 128) || value.agentDeviceId === 'local')) || (value.modelGroup !== undefined && !text('modelGroup', 128))) invalid('请选择可用的完整模型与推理强度。');
  return {
    agentKind: value.agentKind,
    providerId: value.providerId,
    model: value.model,
    effort: value.effort,
    fastMode: value.fastMode,
    ...(value.agentDeviceId !== undefined ? { agentDeviceId: value.agentDeviceId } : {}),
    ...(value.modelGroup !== undefined ? { modelGroup: value.modelGroup } : {}),
  };
}
export function privateChatFrom(raw) {
  if (raw == null) return {enabled:false,projectId:'',route:null,allowSendImages:true,allowSendFiles:true,quiet:false,quietPermission:'follow',adminOpenids:[]};
  if (typeof raw !== 'object' || Array.isArray(raw)) invalid('私聊配置无效。');
  const projectId = raw.projectId || '';
  if (typeof projectId !== 'string' || projectId.length > 4096 || projectId.includes('\u0000')) invalid('私聊项目标识无效。');
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') invalid('私聊开关无效。');
  if (raw.allowSendImages !== undefined && typeof raw.allowSendImages !== 'boolean') invalid('私聊图片发送开关无效。');
  if (raw.allowSendFiles !== undefined && typeof raw.allowSendFiles !== 'boolean') invalid('私聊文件发送开关无效。');
  if (raw.quiet !== undefined && typeof raw.quiet !== 'boolean') invalid('私聊静默运行设置无效。');
  if (raw.quietPermission !== undefined && !['follow','ask','auto','bypassPermissions'].includes(raw.quietPermission)) invalid('私聊静默任务权限无效。');
  if (raw.quietGrant !== undefined && (typeof raw.quietGrant !== 'string' || !/^[A-Za-z0-9-]{1,128}$/.test(raw.quietGrant))) invalid('私聊静默任务授权无效。');
  const rawAdmins = raw.adminOpenids === undefined ? [] : raw.adminOpenids;
  if (!Array.isArray(rawAdmins) || rawAdmins.length > 40) invalid('私聊管理员白名单最多 40 个。');
  const seen = new Set(), adminOpenids = [];
  for (const item of rawAdmins) {
    if (typeof item !== 'string') invalid('私聊管理员 user_openid 无效。');
    const id = item.trim();
    if (!OPENID_RE.test(id)) invalid('私聊管理员 user_openid 格式无效。');
    if (!seen.has(id)) { seen.add(id); adminOpenids.push(id); }
  }
  return {
    enabled: raw.enabled === true,
    projectId,
    route: routeFrom(raw.route),
    allowSendImages: raw.allowSendImages !== false,
    allowSendFiles: raw.allowSendFiles !== false,
    quiet: raw.quiet === true,
    quietPermission: raw.quietPermission || 'follow',
    ...(raw.quietGrant ? { quietGrant: raw.quietGrant } : {}),
    adminOpenids,
  };
}
export function groupBtwAdmin(group, senderId) {
  if (!group || typeof senderId !== 'string' || !OPENID_RE.test(senderId)) return false;
  const admins = Array.isArray(group.btwAdminOpenids) ? group.btwAdminOpenids : [];
  return admins.length > 0 && admins.includes(senderId);
}
export function groupsFrom(raw) {
  const groups = Array.isArray(raw) ? raw : [];
  if (groups.length > 40) invalid('每个机器人最多配置 40 个群。');
  const seen = new Set();
  return groups.map(g => {
    if (!g || typeof g.groupOpenid !== 'string' || !OPENID_RE.test(g.groupOpenid) || seen.has(g.groupOpenid)) invalid('群标识无效或重复。');
    seen.add(g.groupOpenid);
    const projectId = g.projectId || '';
    if (typeof projectId !== 'string' || projectId.length > 4096 || projectId.includes('\u0000')) invalid('项目标识无效。');
    if (g.allowLanDownload !== undefined && typeof g.allowLanDownload !== 'boolean') invalid('群内网下载开关无效。');
    if (g.allowWakeupNotice !== undefined && typeof g.allowWakeupNotice !== 'boolean') invalid('群停机唤醒播报开关无效。');
    if (g.requireRealName !== undefined && typeof g.requireRealName !== 'boolean') invalid('群实名准入开关无效。');
    if (g.allowProdAggregateStats !== undefined && typeof g.allowProdAggregateStats !== 'boolean') invalid('群正式服聚合统计开关无效。');
    if (g.quiet !== undefined && typeof g.quiet !== 'boolean') invalid('静默运行设置无效。');
    if (g.quietPermission !== undefined && !['follow','ask','auto','bypassPermissions'].includes(g.quietPermission)) invalid('静默任务权限无效。');
    if (g.quietGrant !== undefined && (typeof g.quietGrant !== 'string' || !/^[A-Za-z0-9-]{1,128}$/.test(g.quietGrant))) invalid('静默任务授权无效。');
    const rawBtwAdmins = g.btwAdminOpenids === undefined ? [] : g.btwAdminOpenids;
    if (!Array.isArray(rawBtwAdmins) || rawBtwAdmins.length > 40) invalid('群 /btw 管理员白名单最多 40 个。');
    const btwSeen = new Set(), btwAdminOpenids = [];
    for (const item of rawBtwAdmins) {
      if (typeof item !== 'string') invalid('群 /btw 管理员 member_openid 无效。');
      const id = item.trim();
      if (!OPENID_RE.test(id)) invalid('群 /btw 管理员 member_openid 格式无效。');
      if (!btwSeen.has(id)) { btwSeen.add(id); btwAdminOpenids.push(id); }
    }
    // Missing outbound switches and prod aggregate stats stay closed; LAN download, wakeup notice and real-name gate default to enabled per group.
    return {groupOpenid:g.groupOpenid,label:typeof g.label==='string'?g.label.slice(0,60):'',projectId,route:routeFrom(g.route),allowSendImages:g.allowSendImages===true,allowSendFiles:g.allowSendFiles===true,allowLanDownload:g.allowLanDownload!==false,allowWakeupNotice:g.allowWakeupNotice!==false,requireRealName:g.requireRealName!==false,allowProdAggregateStats:g.allowProdAggregateStats===true,quiet:g.quiet===true,quietPermission:g.quietPermission||'follow',...(g.quietGrant?{quietGrant:g.quietGrant}:{}),btwAdminOpenids};
  });
}
export function fleetConfig(raw = {}, options = {}) {
  if(raw.schema!==undefined&&![1,2,3].includes(raw.schema))throw Object.assign(new Error('群配置来自不兼容版本，已保留原配置，未降级覆盖。'),{code:'CONFIG_UNSUPPORTED'});
  const input = Array.isArray(raw.bots) ? raw.bots : [{...raw,id:'bot1',name:'机器人 1'}];
  if (input.length > 4) throw Object.assign(new Error('最多配置 4 个机器人。'), {code:'BOT_LIMIT'});
  const ids = new Set(), apps = new Set();
  const bots = input.map((b,index) => {
    if (!b || !BOT_IDS.includes(b.id) || ids.has(b.id)) invalid('机器人编号无效或重复。');
    ids.add(b.id);
    const appId = typeof b.appId === 'string' ? b.appId.trim() : '';
    if (appId && apps.has(appId)) throw Object.assign(new Error('同一个 AppID 只能配置一次。'),{code:'BOT_APP_DUPLICATE'});
    if (appId) apps.add(appId);
    const paused = b.paused === true || (b.paused !== false && b.enabled === false && !!appId && !!b.targetId);
    const privateChat = raw.schema === 3 && b.privateChat !== undefined ? privateChatFrom(b.privateChat) : undefined;
    return {id:b.id,idleMinutes:idleMinutesFrom(b.idleMinutes),waitAttentionMinutes:waitAttentionMinutesFrom(b.waitAttentionMinutes),name:typeof b.name==='string'&&b.name.trim()?b.name.trim().slice(0,60):'机器人 '+(index+1),appId,enabled:b.enabled===true&&!paused,paused,sandbox:b.sandbox===true,groupMode:'all',groups:raw.schema===3?groupsFrom(b.groups):[],...(privateChat?{privateChat}:{})};
  });
  const lanDownload = lanDownloadFrom(raw.lanDownload);
  const wakeupNotice = wakeupNoticeFrom(raw.wakeupNotice);
  const config={schema:3,bots,lanDownload,wakeupNotice};
  if (options.enforceSizeLimit !== false && new TextEncoder().encode(JSON.stringify(config)).length > 64000) invalid('群配置超过存储上限，请减少配置后保存；原配置未覆盖。');
  return config;
}
