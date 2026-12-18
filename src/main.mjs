import { fault } from "./controller.mjs";
import { mediaErrorCode, mediaErrorMessage } from "./attachments.mjs";
import { BridgeFleet } from "./fleet.mjs";
import { BOT_IDS, fleetConfig, privateAdmin, secretKey } from "./config.mjs";
import { collectImages } from "./image-transfer.mjs";
import { ProactiveSender, sendErrorMessage } from "./proactive.mjs";
import { StateStore } from './state-store.mjs';
import { getHostTask } from './host-task.mjs';
import { UsageLedger, sanitizeDisplayName } from './usage-ledger.mjs';
const channel = new BroadcastChannel("qq-companion-bot-ui");
async function readState(path) {
  const result = await cindy.fs({ op: "read", root: "data", path });
  if (!result.ok) {
    if (new RegExp("not found|不存在|ENOENT", "i").test(result.message || "") || ["NOT_FOUND", "FILE_NOT_FOUND", "ENOENT"].includes(result.errorCode)) return null;
    throw fault("STATE_READ_FAILED", "无法读取插件数据，请保留数据并检查插件状态。");
  }
  try { return JSON.parse(result.content); } catch { throw fault("STATE_INVALID", "插件数据损坏，请保留原数据并联系作者。"); }
}
const imageSupport = async () => {
  if (typeof cindy.tasks?.capabilities !== "function") return false;
  const caps = await cindy.tasks.capabilities();
  return Array.isArray(caps?.messageAttachments?.kinds) && caps.messageAttachments.kinds.includes("image");
};
const defaultSupport = async () => {
  const caps = await cindy.tasks?.capabilities?.();
  if (!['get','send'].every(op=>caps?.operations?.includes(op)&&typeof cindy.tasks?.[op]==='function') || !['list','resolve','send','get'].every(op=>typeof cindy.targets?.[op]==='function')) throw fault('HOST_UNSUPPORTED','当前 Cindy 缺少项目投递或独立任务续聊能力。');
};
const beforeSendFault = (code, message) => Object.assign(fault(code, message), {beforeSend:true});
const quietSubmittingTasks = new Set();
let quietNoticeTimer, quietNoticePending=false;
async function warnQuiet() {
  if(quietNoticeTimer!==undefined){quietNoticePending=true;return;}
  try {
    const result=await cindy.send({type:'notify',tone:'warning',text:'QQ 群消息需要处理，请查看 QQ 群伙伴状态或插件详情的「后台任务」。'});
    if(result?.ok===false && typeof result.message==='string' && result.message.startsWith('提示过于频繁'))quietNoticePending=true;
  } catch { return; }
  quietNoticeTimer=setTimeout(()=>{quietNoticeTimer=undefined;if(quietNoticePending){quietNoticePending=false;void warnQuiet();}},5100);
}
async function quietProject(projectId) {
  const caps = await cindy.tasks.capabilities();
  if (caps?.hiddenTasks !== true || caps?.imProjects !== true || caps?.imProjectOverrides !== true ||
      !['create','get','send'].every(op=>caps.operations?.includes(op) && typeof cindy.tasks?.[op] === 'function') ||
      typeof cindy.tasks.imProjects !== 'function')
    throw beforeSendFault('QUIET_UNAVAILABLE','当前 Cindy 不支持静默后台任务，请更新宿主或关闭静默运行。');
  const normalize = path => /^[a-z]:[\\/]|^\\\\/i.test(path) ? path.replaceAll('\\','/').replace(/\/+$/,'').toLowerCase() : path.replace(/\/+$/,'');
  const projects = await cindy.tasks.imProjects({});
  const project = projects?.projects?.find(p=>typeof p.directory==='string' && normalize(p.directory)===normalize(projectId));
  if (!project?.id) throw beforeSendFault('QUIET_PROJECT_UNAVAILABLE','项目不在 Cindy 的 IM 项目列表中，请先登记项目。');
  return project.id;
}
// Omit creation permission so the Host applies the owner's task preference.
async function sendQuestion(params, assertCurrent) {
  assertCurrent();await defaultSupport();assertCurrent();
  let task;
  if(params.taskId)try {
    task=await getHostTask(params.taskId);assertCurrent();
    if(task.status!=='active'||(params.quiet && task.hidden!==true))task=null;
  } catch(error) {if(error.code==='TASK_NOT_FOUND')task=null;else {error.beforeSend=true;throw error;}}
  if(task) {
    const caps=await cindy.tasks.capabilities();
    if(!caps.operations?.includes('setModel')||typeof cindy.tasks.setModel!=='function')throw Object.assign(fault('HOST_UNSUPPORTED','宿主缺少群模型同步能力。'),{beforeSend:true});
    try {const selected=await cindy.tasks.setModel({taskId:task.taskId,expectedRevision:task.revision,route:params.route});task=selected.task;assertCurrent();}
    catch(error) {error.beforeSend=true;throw error;}
    if(!task||task.taskId!==params.taskId)throw Object.assign(fault('TASK_SOURCE_CONFLICT','任务回执不匹配。'),{beforeSend:true});
    if(params.quiet && task.hidden!==true)throw beforeSendFault('TARGET_NOT_HIDDEN','任务已显示到列表，请重新发送群消息。');
    if(params.chatType==='group')void usageLedger.bindSession(task.taskId,{botId:params.botId,groupId:params.groupId,senderId:params.senderId},true);
    const sendTaskQueue=async targetTask=>{
      if(params.quiet)quietSubmittingTasks.add(targetTask.taskId);
      let run;try {run=await cindy.tasks.send({taskId:targetTask.taskId,expectedRevision:targetTask.revision,requestKey:params.requestKey,text:params.text,...(params.attachments?{attachments:params.attachments}:{})});}finally{if(params.quiet)quietSubmittingTasks.delete(targetTask.taskId);}
      if(!run?.runId)throw fault('DELIVERY_UNCERTAIN','任务受理结果不确定，未重发。');
      return {accepted:true,taskId:targetTask.taskId,runId:run.runId};
    };
    if(params.quiet || task.hidden===true) return sendTaskQueue(task);
    try {
      const receipt=await cindy.targets.send({target:{kind:'task',id:task.taskId},requestKey:params.requestKey,text:params.text,delivery:'steer',...(params.attachments?{attachments:params.attachments}:{})});
      if(receipt?.accepted!==true||receipt.taskId!==task.taskId)throw fault('DELIVERY_UNCERTAIN','任务受理结果不确定，未重发。');
      return {accepted:true,taskId:task.taskId};
    } catch(error) {
      let receipt;
      try {receipt=await cindy.targets.get({requestKey:params.requestKey});}catch{throw error;}
      if(receipt?.found===true){
        if(receipt.status==='accepted'&&receipt.target?.kind==='task'&&receipt.target.id===task.taskId&&receipt.taskId===task.taskId)return {accepted:true,taskId:task.taskId};
        throw error;
      }
      assertCurrent();
      let latest;
      try {latest=await getHostTask(task.taskId);}catch{throw error;}
      assertCurrent();
      if(latest?.status==='active'&&latest.hidden===true)return sendTaskQueue(latest);
      throw error;
    }
  }
  if(params.quiet) {
    const imProject=await quietProject(params.projectId);assertCurrent();
    const imOverride={route:params.route,...(params.quietPermission&&params.quietPermission!=='follow'?{permissionMode:params.quietPermission,...(params.quietGrant?{permissionGrant:params.quietGrant}:{})}:{})};
    const created=await cindy.tasks.create({requestKey:params.requestKey+'-task',title:'QQ 成员连续会话',hidden:true,imProject,imOverride});
    assertCurrent();
    if(!created?.taskId||created.hidden!==true||!Number.isInteger(created.revision))throw beforeSendFault('TARGET_NOT_HIDDEN','未取得后台任务，群消息尚未投递。');
    await recordSource(created.taskId);assertCurrent();
    if(params.chatType==='group')void usageLedger.bindSession(created.taskId,{botId:params.botId,groupId:params.groupId,senderId:params.senderId},true);
    const current=await getHostTask(created.taskId);assertCurrent();
    if(current.hidden!==true||current.status!=='active'||current.revision!==created.revision)throw beforeSendFault('TARGET_NOT_HIDDEN','后台任务已改变，群消息尚未投递。');
    quietSubmittingTasks.add(created.taskId);
    let run;try {run=await cindy.tasks.send({taskId:created.taskId,expectedRevision:created.revision,requestKey:params.requestKey,text:params.text,...(params.attachments?{attachments:params.attachments}:{})});}finally{quietSubmittingTasks.delete(created.taskId);}
    if(!run?.runId||run.taskId!==created.taskId)throw fault('DELIVERY_UNCERTAIN','后台任务受理结果不确定，未重发。');
    return {accepted:true,taskId:created.taskId,runId:run.runId};
  }
  const receipt=await cindy.targets.send({target:{kind:'project',id:params.projectId},requestKey:params.requestKey,text:params.text,title:'QQ 成员连续会话',route:params.route,delivery:'queue',...(params.attachments?{attachments:params.attachments}:{})});
  if(!receipt?.accepted||!receipt.taskId)throw fault('DELIVERY_UNCERTAIN','项目投递结果不确定，未重发。');
  await recordSource(receipt.taskId);assertCurrent();
  if(params.chatType==='group')void usageLedger.bindSession(receipt.taskId,{botId:params.botId,groupId:params.groupId,senderId:params.senderId},true);
  return receipt;
}
const connectionScopes = new Map(), migratedQQSessions = new Set();
const rawIO={
  read:async path=>{const value=await cindy.fs({op:'read',root:'data',path});if(value.ok)return value.content;if(['NOT_FOUND','FILE_NOT_FOUND','ENOENT'].includes(value.errorCode)||/not found|不存在|ENOENT/i.test(value.message||''))return null;throw fault('STATE_READ_FAILED','状态读取失败，未重放。');},
  write:async(path,content)=>{const value=await cindy.fs({op:'write',root:'data',path,content});if(!value.ok)throw fault('STATE_WRITE_FAILED','状态保存失败，未发送。');},
};
const stores=new Map(['bot1','bot2','bot3','bot4'].map(id=>[id,new StateStore(rawIO,'member-state-'+id,()=>readState(id==='bot1'?'bridge-state.json':'bridge-state-'+id+'.json'))]));
const sourceStore=new StateStore(rawIO,'member-sources');let sourcesReady=false,sourceWrite=Promise.resolve();
const usageStore=new StateStore(rawIO,'usage-ledger');
const usageLedger=new UsageLedger({read:()=>usageStore.read(),write:data=>usageStore.write(data),now:()=>Date.now()});
let usageError=null;
function knownGroupsForBot(botId){
  const cfg=controller.config.bots.find(b=>b.id===botId),bridge=controller.controllers.get(botId);
  const byId=new Map();
  for(const g of cfg?.groups||[])byId.set(g.groupOpenid,{groupOpenid:g.groupOpenid,label:g.label||''});
  for(const g of bridge?.groups||[])if(!byId.has(g.id))byId.set(g.id,{groupOpenid:g.id,label:''});
  return [...byId.values()];
}
function groupLabelsForBot(botId){return Object.fromEntries(knownGroupsForBot(botId).map(g=>[g.groupOpenid,g.label||'']));}
async function handleGroupCommand(botId,cmd,ctx){
  if(cmd.kind==='usage-self')return usageLedger.formatMemberUsageReply(botId,ctx.groupId,ctx.senderId,ctx.groupLabel);
  if(cmd.kind==='usage-forbidden')return '群内仅支持查询个人 Token 用量（发送 /usage）；排行与全群统计仅限管理员在私聊或插件面板查看。';
  if(cmd.kind==='set-self-name'){
    if(!cmd.rawName)return '用法：/name 你的昵称（最多 30 字），用于在统计中展示名称；发送 /name - 可清除。';
    if(cmd.rawName==='-'){await usageLedger.setAlias(botId,ctx.groupId,ctx.senderId,'');channel.postMessage({type:'usage-updated'});return '已清除你在本群的自定义统计名称。';}
    const clean=sanitizeDisplayName(cmd.rawName);
    if(!clean)return '名称无效，请使用普通文字（最多 30 字，不能包含尖括号或控制字符）。';
    await usageLedger.setAlias(botId,ctx.groupId,ctx.senderId,clean);
    channel.postMessage({type:'usage-updated'});
    return '已将你在本群的统计名称设为：'+clean;
  }
  return '';
}
async function handleAdminCommand(botId,cmd){
  if(cmd.kind==='rank')return usageLedger.formatAdminRankingReply(botId,{period:cmd.period,groupQuery:cmd.groupQuery,knownGroups:knownGroupsForBot(botId)});
  if(cmd.kind==='set-member-name'){
    const parts=cmd.rawArgs?cmd.rawArgs.split(/\s+/):[];
    if(parts.length<3)return '用法：/name <group_openid> <member_openid> <备注名>（传 - 可清除）。';
    const [groupId,memberId,...rest]=parts;
    if(!controller.knowsGroup(botId,groupId))return '该群不属于当前机器人，未修改备注。';
    if(!CHAT_ID_RE.test(memberId))return 'member_openid 格式无效，未修改备注。';
    const rawAlias=rest.join(' ').trim();
    if(rawAlias==='-'){await usageLedger.setAlias(botId,groupId,memberId,'');channel.postMessage({type:'usage-updated'});return '已清除该成员的统计名称。';}
    const clean=sanitizeDisplayName(rawAlias);
    if(!clean)return '名称无效，请使用普通文字（最多 30 字，不能包含尖括号或控制字符）。';
    await usageLedger.setAlias(botId,groupId,memberId,clean);
    channel.postMessage({type:'usage-updated'});
    return '已设置成员统计名称：'+clean;
  }
  return '';
}
async function recordSource(id){if(typeof id!=='string'||!id||id.length>160)throw fault('TASK_SOURCE_CONFLICT','任务身份无效。');migratedQQSessions.add(id);const run=sourceWrite.then(()=>{if(migratedQQSessions.size>10000)throw fault('SOURCE_CAPACITY_FULL','来源记录已满，未发送。');return sourceStore.write({schema:1,sessionIds:[...migratedQQSessions]});});sourceWrite=run.catch(()=>{});await run;}
const controller = new BridgeFleet({forBot:id=>({
  botId:id,read:()=>stores.get(id).read(),write:state=>stores.get(id).write(state),
  resolve:projectId=>cindy.targets.resolve({target:{kind:'project',id:projectId}}),
  send:sendQuestion,defaultSupport,imageSupport,warnQuiet,
  observeName:(groupId,senderId,name)=>usageLedger.observeName(id,groupId,senderId,name),
  bindUsageSession:(taskId,info)=>usageLedger.bindSession(taskId,{botId:id,groupId:info.groupId,senderId:info.senderId},true),
  handleGroupCommand:(cmd,ctx)=>handleGroupCommand(id,cmd,ctx),
  handleAdminCommand:cmd=>handleAdminCommand(id,cmd),
  getRun:async runId=>{const caps=await cindy.tasks.capabilities();if(!caps.operations?.includes('getRun')||typeof cindy.tasks.getRun!=='function')throw fault('HOST_UNSUPPORTED','缺少原生运行状态读取能力。');return cindy.tasks.getRun({runId});},
  images:(job,epoch)=>collectImages(controller.controllers.get(id).host.node,job,epoch),
  prepareMedia:async params=>{
    // Route to this bot's worker bridge; prepare needs that bridge's live client.
    const result=await cindy.node.request({method:'qq/prepare-media',params:{...params,botId:id},timeoutMs:120000,maxTotalMs:300000});
    if(!result.ok) {const code=mediaErrorCode(result.errorCode==='PERMISSION_DENIED'?'PERMISSION_DENIED':result.message);throw fault(code,mediaErrorMessage(code));}
    return result.result;
  },
  cleanupHandoff:async refs=>{
    if(!Array.isArray(refs)||!refs.length)return;
    try{await cindy.node.request({method:'qq/cleanup-handoff',params:{refs},timeoutMs:30000});}catch{}
  },
  node:async(method,params)=>{
    if(method.startsWith('qq/connect')) {const secrets=await(await fetch('/secrets')).json();if(!secrets.some(s=>s.key===secretKey(id)&&s.saved))throw fault('QQ_SECRET_REQUIRED','请保存此机器人的AppSecret。');}
    const result=await cindy.node.request({method,params,timeoutMs:method==='qq/reply'||method==='qq/final-active'?40000:30000});
    if(!result.ok) {const code=result.errorCode==='PERMISSION_DENIED'?'PERMISSION_DENIED':/^(QQ_[A-Z_]+|IMAGE_[A-Z_]+|(?:MEDIA|HANDOFF|STORAGE)_[A-Z_]+|GROUP_(?:IMAGE|FILE)_SEND_DISABLED|INVALID_MEDIA|INVALID_REPLY|REPLY_CONFLICT|FINAL_CONFLICT|FINAL_STATE_REQUIRED|FINAL_INBOX_FULL)$/.test(result.message||'')?result.message:'QQ_SEND_UNCERTAIN';throw fault(code,'QQ操作未确认，未重发。');}
    if(method.startsWith('qq/connect'))connectionScopes.set(id,{appId:params.appId,sandbox:params.sandbox===true,epoch:params.epoch});
    else if(method==='qq/disconnect')connectionScopes.delete(id);
    return result.result;
  },
}),changed:()=>channel.postMessage({type:'snapshot',snapshot:snapshot()})});
const proactive = new ProactiveSender({
  read: () => readState("proactive-state.json"),
  write: async state => { const result = await cindy.fs({ op: "write", root: "data", path: "proactive-state.json", content: JSON.stringify(state) }); if (!result.ok) throw fault("PROACTIVE_STATE_WRITE_FAILED", "无法保存主动消息状态，请检查插件数据。"); },
  isQQSession: sessionId => !sourcesReady || (!controller.taskScope(sessionId) && (migratedQQSessions.has(sessionId) || [...controller.controllers.values()].some(b => b.jobs.some(j => j.taskId === sessionId) || b.histories.some(h => h.taskId === sessionId)))),
  context: id => {
    const cfg = controller.config.bots.find(b => b.id === id), b = controller.controllers.get(id);
    return cfg && b ? { botId: id, appId: cfg.appId, sandbox: cfg.sandbox, enabled: cfg.enabled, connection: b.connection, generation: b.runtimeGeneration, epoch: b.connectionEpoch } : null;
  },
  current: context => {
    const b = controller.controllers.get(context.botId), cfg = controller.desired.bots.find(b => b.id === context.botId), connected = connectionScopes.get(context.botId);
    return !!b && !!cfg?.enabled && cfg.appId === context.appId && cfg.sandbox === context.sandbox && b.cfg.enabled
      && b.connection === "connected" && b.runtimeGeneration === context.generation && b.connectionEpoch === context.epoch
      && connected?.appId === context.appId && connected.sandbox === context.sandbox && connected.epoch === context.epoch;
  },
  // Missing or legacy group rows keep both outbound switches closed.
  groupPolicy: (botId, groupId) => {
    const bot = controller.config.bots.find(b => b.id === botId);
    const group = bot?.groups?.find(g => g.groupOpenid === groupId);
    return { allowImages: group?.allowSendImages === true, allowFiles: group?.allowSendFiles === true };
  },
  prepare: async (params, callId) => {
    const result = await cindy.node.request({ method: "qq/prepare-media", params, callId, timeoutMs: 120000, maxTotalMs: 300000 });
    if (!result.ok) {
      const code = mediaErrorCode(result.errorCode === "PERMISSION_DENIED" ? "PERMISSION_DENIED" : result.message);
      throw fault(code, mediaErrorMessage(code));
    }
    return result.result;
  },
  cleanupHandoff: async refs => {
    if (!Array.isArray(refs) || !refs.length) return;
    try { await cindy.node.request({ method: "qq/cleanup-handoff", params: { refs }, timeoutMs: 30000 }); } catch {}
  },
  send: async (params, callId) => {
    const result = await cindy.node.request({ method: "qq/send-group", params, callId, timeoutMs: 30000 });
    if (!result.ok) {
      const code = result.errorCode === "PERMISSION_DENIED" ? "PERMISSION_DENIED" : /^(QQ_API_\d{3,10}|QQ_HTTP_4\d\d|QQ_UPLOAD_[A-Z_]+|QQ_NOT_CONNECTED|QQ_SEND_UNCERTAIN|BOT_CONFIG_INVALID|INVALID_GROUP_MESSAGE|INVALID_MEDIA|GROUP_(?:IMAGE|FILE)_SEND_DISABLED|GROUP_MESSAGE_CONFLICT)$/.test(result.message || "") ? result.message : "QQ_SEND_UNCERTAIN";
      throw fault(code, sendErrorMessage(code));
    }
    return result.result;
  },
});
const CHAT_ID_RE=/^[A-Za-z0-9_-]{1,160}$/;
const anyQQTask=id=>[...controller.controllers.values()].some(b=>b.jobs.some(j=>j.taskId===id)||b.histories.some(h=>h.taskId===id));
async function callerScope(id){
  if(!sourcesReady||typeof id!=='string'||!id)throw fault('PROACTIVE_FORBIDDEN','来源未核实，主动发送不可用。');
  const admin=controller.taskScope(id);if(admin)return admin;
  if(migratedQQSessions.has(id)||anyQQTask(id))return {kind:'qq-request'};
  try{const task=await getHostTask(id);if(task?.taskId===id)return {kind:'qq-request'};throw fault('SOURCE_UNCERTAIN','任务来源不明确。');}
  catch(error){if(error.code==='TASK_NOT_FOUND')return {kind:'owner'};throw error;}
}
let configWrite=Promise.resolve();
async function updateGroupSettings(args,sessionId){
  const scope=await callerScope(sessionId);
  if(!['owner','private-admin'].includes(scope.kind))throw fault('PROACTIVE_FORBIDDEN','群问答任务不能修改机器人配置。');
  const botId=args.bot_id,groupId=args.group_openid;
  if(!BOT_IDS.includes(botId)||typeof groupId!=='string'||!CHAT_ID_RE.test(groupId))throw fault('INVALID_GROUP_SETTINGS','请指定有效的机器人和群标识。');
  const hasLabel=args.label!==undefined,hasImages=args.allow_send_images!==undefined,hasFiles=args.allow_send_files!==undefined;
  if(!hasLabel&&!hasImages&&!hasFiles)throw fault('INVALID_GROUP_SETTINGS','请至少提供备注、图片开关或文件开关之一。');
  if(hasLabel&&(typeof args.label!=='string'||args.label.length>60))throw fault('INVALID_GROUP_SETTINGS','群备注最多 60 字。');
  if(hasImages&&typeof args.allow_send_images!=='boolean'||hasFiles&&typeof args.allow_send_files!=='boolean')throw fault('INVALID_GROUP_SETTINGS','群发送开关必须是布尔值。');
  if(scope.kind==='private-admin'&&botId!==scope.botId)throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 只能管理本机器人已在设置中配置的群。');
  if(scope.kind!=='private-admin'&&!controller.knowsGroup(botId,groupId))throw fault('GROUP_NOT_FOUND','该群不属于此机器人，未修改配置。');
  const run=configWrite.then(async()=>{
    const cfg=fleetConfig(await (await fetch('/kv')).json());
    const bot=cfg.bots.find(b=>b.id===botId);if(!bot)throw fault('BOT_CONFIG_INVALID','机器人不存在。');
    if(scope.kind==='private-admin'){
      const identity=controller.taskIdentity(scope.taskId);
      if(!bot.enabled||!identity||identity.appId!==bot.appId||!!identity.sandbox!==!!bot.sandbox||!privateAdmin(bot.privateChat,scope.senderId))throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 授权已撤销或机器人配置已变更，未修改。');
    }
    if(scope.kind==='private-admin'&&!bot.groups.some(g=>g.groupOpenid===groupId))throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 只能管理本机器人已在设置中配置的群。');
    let group=bot.groups.find(g=>g.groupOpenid===groupId);
    if(!group){group={groupOpenid:groupId,label:'',projectId:'',route:null,allowSendImages:false,allowSendFiles:false,quiet:false,quietPermission:'follow'};bot.groups=[...bot.groups,group];}
    const next={...group,...(hasLabel?{label:args.label.trim()}:{}),...(hasImages?{allowSendImages:args.allow_send_images}:{}),...(hasFiles?{allowSendFiles:args.allow_send_files}:{})};
    bot.groups=bot.groups.map(g=>g.groupOpenid===groupId?next:g);
    const saved=fleetConfig(cfg);
    const put=await fetch('/kv',{method:'PUT',body:JSON.stringify(saved)});
    if(!put.ok)throw fault('CONFIG_SAVE_FAILED','群配置保存失败，原配置未被替换。');
    await put.json().catch(()=>{});
    await controller.configure(saved);
    return {ok:true,bot_id:botId,group_openid:groupId,label:next.label,allow_send_images:next.allowSendImages===true,allow_send_files:next.allowSendFiles===true};
  });
  configWrite=run.catch(()=>{});
  return run;
}
async function endGroupSession(args,sessionId){
  const scope=await callerScope(sessionId);
  if(!['owner','private-admin'].includes(scope.kind))throw fault('PROACTIVE_FORBIDDEN','群问答任务不能结束其它会话。');
  const botId=args.bot_id,groupId=args.group_openid;
  if(!BOT_IDS.includes(botId)||typeof groupId!=='string'||!CHAT_ID_RE.test(groupId))throw fault('INVALID_GROUP_SETTINGS','请指定有效的机器人和群标识。');
  if(scope.kind==='private-admin'&&(botId!==scope.botId||!controller.configuredGroup(botId,groupId)))throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 只能管理本机器人已在设置中配置的群。');
  return controller.endGroupSession(botId,groupId);
}
async function getUsageStatsTool(args,sessionId){
  const scope=await callerScope(sessionId);
  if(!['owner','private-admin'].includes(scope.kind))throw fault('USAGE_FORBIDDEN','群问答任务无权查看群内用量排行或他人统计。');
  if(usageError)throw fault(usageError.code,usageError.message);
  const period=args.period===undefined?'total':args.period;
  if(!['day','month','total'].includes(period))throw fault('INVALID_USAGE_QUERY','统计周期仅支持 day、month 或 total。');
  const limit=args.limit===undefined?50:args.limit;
  if(!Number.isInteger(limit)||limit<1||limit>200)throw fault('INVALID_USAGE_QUERY','limit 须为 1 到 200 的整数。');
  const groupId=args.group_openid===undefined?'':args.group_openid;
  if(groupId&&(typeof groupId!=='string'||!CHAT_ID_RE.test(groupId)))throw fault('INVALID_USAGE_QUERY','群标识无效。');
  if(scope.kind==='private-admin'){
    const botId=args.bot_id===undefined?scope.botId:args.bot_id;
    if(botId!==scope.botId)throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 只能查看本机器人的用量统计。');
    if(groupId&&!controller.knowsGroup(scope.botId,groupId))throw fault('PRIVATE_ADMIN_FORBIDDEN','该群不属于本机器人。');
    return usageLedger.ranking(scope.botId,{groupId,period,limit,groupLabels:groupLabelsForBot(scope.botId)});
  }
  if(args.bot_id!==undefined){
    if(!BOT_IDS.includes(args.bot_id))throw fault('BOT_CONFIG_INVALID','机器人编号无效。');
    if(groupId&&!controller.knowsGroup(args.bot_id,groupId))throw fault('GROUP_NOT_FOUND','该群不属于此机器人。');
    return usageLedger.ranking(args.bot_id,{groupId,period,limit,groupLabels:groupLabelsForBot(args.bot_id)});
  }
  if(groupId)throw fault('INVALID_USAGE_QUERY','按群筛选时请同时指定 bot_id。');
  return {period,bots:controller.config.bots.map(b=>usageLedger.ranking(b.id,{period,limit,groupLabels:groupLabelsForBot(b.id)}))};
}
let bootError = null, checkedAt = null, proactiveError = null, lastHandoffSweepAt = 0;
const HANDOFF_SWEEP_MS = 15 * 60 * 1000;
// Maintenance only: a missing worker or an unsupported host must never fail boot.
async function sweepHandoffs(force = false) {
  const now = Date.now();
  if (!force && now - lastHandoffSweepAt < HANDOFF_SWEEP_MS) return;
  lastHandoffSweepAt = now;
  try { await cindy.node.request({ method: "qq/sweep-handoff", params: {}, timeoutMs: 30000 }); } catch {}
}
const snapshot = () => ({ ...controller.snapshot(), bootError, checkedAt, proactiveMessages: proactive.snapshot(), proactiveError });
function failBoot(error, message) {
  bootError = { code: error.code || "BOOT_FAILED", message }; checkedAt = Date.now();
  channel.postMessage({ type: "boot-error", error: bootError });
  channel.postMessage({ type: "snapshot", snapshot: snapshot() });
}
const ready = (async () => {
  if (typeof cindy.targets?.send !== "function") throw fault("HOST_UNSUPPORTED", "当前 Cindy 缺少项目投递接口。");
  const raw = await (await fetch("/kv")).json(), config = fleetConfig(raw);
  // Same-source migration retains the original vault key; credentials never enter /kv.
  if (raw.schema !== 3) { if(await rawIO.read("config-legacy-1.5.1.json")===null)await rawIO.write("config-legacy-1.5.1.json",JSON.stringify(raw)); const saved = await fetch("/kv", { method: "PUT", body: JSON.stringify(config) }); if (!saved.ok) throw fault("CONFIG_SAVE_FAILED", "旧配置转换后无法保存。"); }
  const previousSessions = await readState("qq-source-session-compat.json");
  if (previousSessions) {
    if (previousSessions.schema !== 1 || !Array.isArray(previousSessions.sessionIds) || previousSessions.sessionIds.length > 10000 || previousSessions.sessionIds.some(id => typeof id !== "string" || !id || id.length > 160)) throw fault("STATE_INVALID", "原 QQ 会话权限记录损坏，请保留数据并联系作者。");
    for (const id of previousSessions.sessionIds) migratedQQSessions.add(id);
  }
  const prior=await sourceStore.read();
  if(prior){if(prior.schema!==1||!Array.isArray(prior.sessionIds)||prior.sessionIds.length>10000||prior.sessionIds.some(id=>typeof id!=='string'||!id||id.length>160))throw fault('STATE_INVALID','群请求来源记录损坏。');for(const id of prior.sessionIds)migratedQQSessions.add(id);}
  for(const id of ['bot1','bot2','bot3','bot4']){
    const legacy=await readState(id==='bot1'?'bridge-state.json':'bridge-state-'+id+'.json');
    if(legacy){if(![1,2,3].includes(legacy.schema)||!Array.isArray(legacy.jobs)||legacy.histories!==undefined&&!Array.isArray(legacy.histories))throw fault('STATE_UNSUPPORTED','旧来源数据不兼容，未清空。');for(const item of [...legacy.jobs,...(legacy.histories||[])])if(item.taskId){if(typeof item.taskId!=='string'||item.taskId.length>160)throw fault('STATE_INVALID','旧来源身份损坏。');migratedQQSessions.add(item.taskId);}}
  }
  await sourceStore.write({schema:1,sessionIds:[...migratedQQSessions]});
  await controller.init();
  for(const b of controller.controllers.values())for(const j of b.jobs)if(j.taskId)migratedQQSessions.add(j.taskId);
  await sourceStore.write({schema:1,sessionIds:[...migratedQQSessions]});sourcesReady=true;
  try {
    await usageLedger.init();
    for(const [botId,b] of controller.controllers){
      for(const item of [...b.histories,...b.jobs])if(item.chatType!=='c2c'&&item.taskId&&item.groupId&&item.senderId)usageLedger.bindSession(item.taskId,{botId,groupId:item.groupId,senderId:item.senderId},false);
    }
    if(usageLedger.dirty)await usageLedger.save();
  } catch (error) { usageError = { code: error.code || 'USAGE_STATE_INVALID', message: error.message || '用量统计数据无法读取。' }; }
  await controller.configure(config); checkedAt=Date.now();
  try { await proactive.init(); } catch (error) { proactiveError = { code: error.code || "PROACTIVE_STATE_INVALID", message: error.message || "主动消息记录无法读取，请检查插件数据。" }; }
})().catch(error => { failBoot(error, "插件启动自检未通过，请检查权限或保存的数据；修复后重新启用插件。"); });
const uiRequests = new Map();
setInterval(async () => { await ready; if (!bootError) { try { await controller.tick(); } catch (error) { failBoot(error, "状态保存失败，已停止发送，请检查插件数据。"); } if (!bootError) { try { await sweepHandoffs(); if (!proactiveError) await proactive.prune(); } catch {} } } }, 15000);
async function selfCheck() {
  await ready;
  if (!bootError) {
    // Recover only a proven accepted project receipt. found:false/pending is
    // not evidence of non-submission and never triggers a second send.
    for(const b of controller.controllers.values())for(const j of b.jobs)if(!j.legacy&&!j.quiet&&j.nativeSubmissionUnknown&&j.projectId&&j.sendKey){
      try {
        const receipt=await cindy.targets.get({requestKey:j.sendKey});
        const h=b.talkFor(j);
        const knownTaskId=h?.taskId||b.jobs.find(x=>x!==j&&x.talkId===j.talkId&&typeof x.taskId==='string'&&x.taskId)?.taskId;
        const matchesProject=receipt.target?.kind==='project'&&receipt.target.id===j.projectId;
        const matchesTask=receipt.target?.kind==='task'&&typeof knownTaskId==='string'&&receipt.target.id===knownTaskId&&receipt.taskId===knownTaskId;
        if(receipt.found===true&&receipt.status==='accepted'&&(matchesProject||matchesTask)&&typeof receipt.taskId==='string'&&receipt.taskId&&receipt.taskId.length<=160){
          await recordSource(receipt.taskId);j.taskId=receipt.taskId;j.state='waiting';j.finalEligible=true;j.slotReleased=true;j.blockMember=false;j.nativeSubmissionUnknown=false;j.code='HOST_RECEIPT_RECOVERED';
          if(j.chatType!=='c2c'&&j.groupId&&j.senderId)void usageLedger.bindSession(receipt.taskId,{botId:b.host.botId||'bot1',groupId:j.groupId,senderId:j.senderId},true);
          if(h)h.taskId=receipt.taskId;await b.save();
        }
      }catch{} // Keep the original uncertainty; no request or send is replayed.
    }
    // Only check/recover connections; never replay a question or an uncertain reply.
    for (const cfg of controller.config.bots) {
      const b = controller.controllers.get(cfg.id);
      if (!cfg.enabled) {
        if (b.connection === "error") await controller.configure(controller.desired, cfg.id);
        continue;
      }
      // Configuration failures need user input. A worker health probe cannot
      // diagnose a missing secret/permission or an unavailable selected partner.
      if (b.connection === "needs_config") continue;
      try {
        const health = await b.host.node("qq/status", { health: true });
        if (health.gateway) b.updateGateway(health.gateway, health.epoch);
        if (health.appId === b.cfg.appId && health.epoch === b.connectionEpoch && ["connected", "connecting"].includes(health.state)) await controller.status({ botId: cfg.id, state: health.state, epoch: health.epoch });
        else await controller.status({ botId: cfg.id, state: "error", code: "NODE_STOPPED", epoch: b.connectionEpoch });
      } catch (error) { await controller.status({ botId: cfg.id, state: ["PERMISSION_DENIED", "QQ_SECRET_REQUIRED"].includes(error.code) ? "needs_config" : "error", code: error.code || "NODE_REQUEST_FAILED", epoch: b.connectionEpoch }); }
    }
    await sweepHandoffs(true);
    if (!proactiveError) { try { await proactive.prune(); } catch {} }
    await controller.tick();
  }
  checkedAt = Date.now(); return snapshot();
}
ready.then(async () => {
  try { await selfCheck(); } catch (error) { failBoot(error, "启动后的自检失败，请检查插件权限和保存的数据。"); }
  channel.postMessage({ type: "snapshot", snapshot: snapshot() });
});
channel.onmessage = async event => {
  const msg = event.data; if (!msg || msg.type !== "ui-request" || typeof msg.id !== "string") return;
  if (uiRequests.has(msg.id)) { channel.postMessage(await uiRequests.get(msg.id)); return; }
  const run = (async () => {
    try {
      let data;
      if (msg.action === "targets") data = await cindy.targets.list({ targetKind: "project" });
      else {
        await ready;
        if (msg.action === "snapshot") data = snapshot();
        else if (msg.action === "self-check") data = await selfCheck();
        else {
          if (bootError) throw fault(bootError.code, bootError.message);
          if (msg.action === "reload") { await controller.configure(await (await fetch("/kv")).json(), msg.botId); data = snapshot(); }
          else if(msg.action==='quiet-prepare') {
            const group=controller.config.bots.find(b=>b.id===msg.botId)?.groups.find(g=>g.groupOpenid===msg.groupId);
            if(!group?.projectId||!group.route)throw fault('GROUP_CONFIG_REQUIRED','请先为群选择项目和模型。');
            if(!['follow','ask','auto','bypassPermissions'].includes(msg.permission))throw fault('BOT_CONFIG_INVALID','静默任务权限无效。');
            const imProject=await quietProject(group.projectId);
            if(msg.permission==='follow')data={};
            else {
              if(typeof cindy.tasks.confirmImPermission!=='function')throw fault('QUIET_UNAVAILABLE','当前 Cindy 不支持确认静默任务权限。');
              const confirmation=await cindy.tasks.confirmImPermission({imProject,permissionMode:msg.permission,conversation:{label:group.label||'QQ 群',kind:'group'},...(msg.mobilePageId?{mobilePageId:msg.mobilePageId}:{})});
              if(confirmation?.granted!==true)throw fault('CONFIRMATION_REQUIRED','未确认权限，静默运行设置未更改。');
              data=confirmation.grant?{grant:confirmation.grant}:{};
            }
            const current=controller.config.bots.find(b=>b.id===msg.botId)?.groups.find(g=>g.groupOpenid===msg.groupId);
            if(!current || current.projectId!==group.projectId || JSON.stringify(current.route)!==JSON.stringify(group.route))throw fault('GROUP_CONFIG_CHANGED','群项目或模型已改变，请重新设置静默运行。');
          }
          else if(msg.action==='pick-model'){if(typeof cindy.pickModel!=='function')throw fault('HOST_UNSUPPORTED','当前 Cindy 缺少统一模型选择器，请升级客户端。');const caps=await (async()=>{try{return await cindy.tasks?.capabilities?.();}catch{return null;}})();data=await cindy.pickModel({...(caps?.remoteRoutes===true?{allowRemote:true}:{}),...(msg.initial?{initial:msg.initial}:{}),...(msg.mobilePageId?{mobilePageId:msg.mobilePageId}:{})});}
          else if(msg.action==='release-waiting'){const b=controller.controllers.get(msg.botId);if(!b)throw fault('BOT_CONFIG_INVALID','机器人不存在。');await b.releaseWaiting(msg.requestId);data=snapshot();}
          else if (msg.action === "clear-history") { await controller.clearHistory(msg.botId); data = snapshot(); }
          else if (msg.action === "end-group-session") { data = { ...(await controller.endGroupSession(msg.botId, msg.groupId)), snapshot: snapshot() }; }
          else if (msg.action === "clear-bot") { await controller.clearBot(msg.botId); data = snapshot(); }
          else if (msg.action === "usage-stats") {
            if (!BOT_IDS.includes(msg.botId)) throw fault('BOT_CONFIG_INVALID', '机器人编号无效。');
            if (usageError) throw fault(usageError.code, usageError.message);
            const groupId = typeof msg.groupId === 'string' && msg.groupId ? msg.groupId : '';
            if (groupId && !CHAT_ID_RE.test(groupId)) throw fault('INVALID_USAGE_QUERY', '群标识无效。');
            const period = ['day', 'month', 'total'].includes(msg.period) ? msg.period : 'total';
            data = { ...usageLedger.ranking(msg.botId, { groupId, period, limit: 200, groupLabels: groupLabelsForBot(msg.botId), includeNamedZero: true }), groups: knownGroupsForBot(msg.botId) };
          }
          else if (msg.action === "set-member-alias") {
            if (!BOT_IDS.includes(msg.botId)) throw fault('BOT_CONFIG_INVALID', '机器人编号无效。');
            if (usageError) throw fault(usageError.code, usageError.message);
            const updated = await usageLedger.setAlias(msg.botId, msg.groupId, msg.memberId, msg.alias);
            const groupId = typeof msg.filterGroupId === 'string' && msg.filterGroupId ? msg.filterGroupId : '';
            const period = ['day', 'month', 'total'].includes(msg.period) ? msg.period : 'total';
            data = { updated, stats: { ...usageLedger.ranking(msg.botId, { groupId, period, limit: 200, groupLabels: groupLabelsForBot(msg.botId), includeNamedZero: true }), groups: knownGroupsForBot(msg.botId) } };
          }
          else throw fault("INVALID_UI_REQUEST", "不支持的操作。");
        }
      }
      return { type: "ui-response", id: msg.id, ok: true, data };
    } catch (error) { return { type: "ui-response", id: msg.id, ok: false, error: { code: error.code || "REQUEST_FAILED", message: error.message || "操作未完成，请检查插件权限、项目和模型配置。" } }; }
  })();
  uiRequests.set(msg.id, run); if (uiRequests.size > 64) uiRequests.delete(uiRequests.keys().next().value);
  channel.postMessage(await run);
};
cindy.onHostMessage(async msg => {
  await ready;
  if(msg.type==='event' && ['did-approval-start','did-user-input-start'].includes(msg.name)) {
    const sessionId=msg.data?.sessionId;
    if(sessionId && (quietSubmittingTasks.has(sessionId)||[...controller.controllers.values()].some(b=>b.jobs.some(j=>j.quiet&&j.taskId===sessionId&&j.finalEligible))))void warnQuiet();
    return;
  }
  if (msg.type === 'event' && msg.name === 'did-turn-end' && !bootError && !usageError) {
    const added = await usageLedger.recordTurnEnd(msg.data);
    if (added > 0) channel.postMessage({ type: 'usage-updated' });
    return;
  }
  if (msg.type === 'event' && msg.name === 'did-subagent-usage' && !bootError && !usageError) {
    const added = await usageLedger.recordSubagentUsage(msg.data);
    if (added > 0) channel.postMessage({ type: 'usage-updated' });
    return;
  }
  if (msg.type === "event" && msg.name === "node-notification" && !bootError) {
    try {
      if (msg.method === "qq/message") await controller.receive(msg.params);
      else if (msg.method === "qq/status") await controller.status(msg.params);
      else if (msg.method === "qq/gateway") controller.gateway(msg.params);
      else if (msg.method === "qq/tick") { controller.syncGateways(msg.params?.bots); await controller.tick(); }
    } catch (error) { failBoot(error, "消息处理或保存失败，已停止发送，请保留数据检查；未自动重发。"); }
  }
  if (msg.type === "event" && msg.name === "node-status" && ["stopped", "crashed"].includes(msg.state) && !bootError) {
    await controller.stopped();
    setTimeout(async () => { if (!bootError) { try { await controller.recover(); } catch {} } }, 2000);
  }
  if (msg.type !== "tool-call") return;
  try {
    let result; const args = msg.args || {};
    if (msg.tool === "get_status") {
      const view=snapshot(),caller=args.session_context?.session_id;
      let scope={kind:'unverified',code:'CALLER_CONTEXT_REQUIRED'};
      if(caller)try{scope=await callerScope(caller);}catch(error){scope={kind:'unverified',code:/^[A-Z][A-Z0-9_]{0,79}$/.test(error.code||'')?error.code:'SOURCE_UNCERTAIN'};}
      const isOwner=scope.kind==='owner',isAdmin=scope.kind==='private-admin';
      if(isAdmin){
        view.bots=[controller.adminView(scope.botId)];
        delete view.config;
        view.proactiveMessages=(view.proactiveMessages||[]).filter(r=>r.botId===scope.botId);
        view.proactiveError=null;
      } else if(!isOwner){
        view.bots=view.bots.map(b=>{const scoped=scope.kind==='qq-request'?b.jobs.filter(j=>j.taskId===caller):[],groups=new Set(scoped.map(j=>j.groupId));return {...b,jobs:scoped,groups:(b.groups||[]).filter(g=>groups.has(g.id)),config:{appId:b.config?.appId,enabled:b.config?.enabled,sandbox:b.config?.sandbox},conversationCount:undefined,gateway:undefined};}).filter(b=>b.jobs.length);
        // This is a caller-scoped request view, not the persisted global KV.
        // An empty visible request list must never impersonate bots:[] in KV.
        delete view.config;
      }
      result = { ...view, caller_scope:isAdmin?{kind:'private-admin',bot_id:scope.botId}:scope, config_visibility:isOwner?'full':isAdmin?'scoped':'not-included', ...(!isOwner && !isAdmin ? { proactiveMessages: [], proactiveError: null, scope_message:scope.kind==='unverified'?'调用来源未核实，未提供全局机器人配置；空的可见请求列表不代表账号或凭证被删除。':'仅显示本任务请求；未提供全局机器人配置。' } : isAdmin ? { scope_message:'仅显示本机器人状态与群列表；不读取成员会话历史或其它机器人配置。' } : {}), hostImageAttachments: await imageSupport().catch(() => false),
        ...(isOwner || isAdmin ? { hostTaskCapabilities: await (async () => cindy.tasks?.capabilities?.())().catch(() => null) } : {}) };
    }
    else if (bootError) throw fault(bootError.code, bootError.message);
    else if (msg.tool === "get_question") result = await controller.question(args.request_id, args.session_context?.session_id);
    else if (msg.tool === "reply_to_qq") result = await controller.reply(args.request_id, args.text, args.session_context?.session_id, args);
    else if (msg.tool === "send_group_message") {
      if (proactiveError) throw fault(proactiveError.code, proactiveError.message);
      const scope=await callerScope(args.session_context?.session_id);
      if(scope.kind!=='owner'&&scope.kind!=='private-admin')throw fault("PROACTIVE_FORBIDDEN","群问答只能回复原请求，不能主动选择群发送。");
      if(scope.kind==='private-admin'&&(args.bot_id!==scope.botId||!controller.configuredGroup(scope.botId,args.group_openid)))throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 只能向本机器人已在设置中配置的群发送。');
      result = await proactive.send(args, args.session_context?.session_id, msg.callId);
    }
    else if (msg.tool === "update_group_settings") result = await updateGroupSettings(args,args.session_context?.session_id);
    else if (msg.tool === "end_group_session") result = await endGroupSession(args,args.session_context?.session_id);
    else if (msg.tool === "get_usage_stats") result = await getUsageStatsTool(args,args.session_context?.session_id);
    else throw fault("UNKNOWN_TOOL", "不支持的工具。");
    await cindy.send({ type: "tool-result", callId: msg.callId, ok: true, result });
  } catch (error) { await cindy.send({ type: "tool-result", callId: msg.callId, ok: false, errorCode: error.code || "QQ_PLUGIN_FAILED", message: error.message || "操作失败，请查看插件设置。" }); }
});
