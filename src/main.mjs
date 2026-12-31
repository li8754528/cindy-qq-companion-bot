import { fault, sanitizeErrorDetail } from "./controller.mjs";
import { lanDownloadAllowed, mediaErrorCode, mediaErrorMessage, outboundCatalog } from "./attachments.mjs";
import { BridgeFleet } from "./fleet.mjs";
import { BOT_IDS, OWNER_PRIVATE_OPENID, effectivePrivateAdminOpenids, fleetConfig, lanDownloadFrom, privateAdmin, secretKey } from "./config.mjs";
import { formatDocListReply } from "./doc-format.mjs";
import { collectImages } from "./image-transfer.mjs";
import { ProactiveSender, sendErrorMessage } from "./proactive.mjs";
import { WakeupNoticeManager } from "./wakeup-notice.mjs";
import { StateStore } from './state-store.mjs';
import { getHostTask, routeMatchesTask, setHostTaskModel } from './host-task.mjs';
import { UsageLedger, isValidRealName, sanitizeDisplayName } from './usage-ledger.mjs';
const channel = new BroadcastChannel("qq-companion-bot-ui");
async function readState(path) {
  const result = await cindy.fs({ op: "read", root: "data", path });
  if (!result.ok) {
    if (new RegExp("not found|不存在|ENOENT", "i").test(result.message || "") || ["NOT_FOUND", "FILE_NOT_FOUND", "ENOENT"].includes(result.errorCode)) return null;
    throw fault("STATE_READ_FAILED", "无法读取插件数据，请保留数据并检查插件状态。");
  }
  try {
    const parsed = JSON.parse(result.content);
    if (parsed === null) throw new Error("null root");
    return parsed;
  } catch { throw fault("STATE_INVALID", "插件数据损坏，请保留原数据并联系作者。"); }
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
const quietSubmittingTasks = new Set();
let ownerNoticeTimer, ownerNoticeInFlight=false, pendingOwnerNotice=null;
function sanitizeNotifyText(text) {
  if (typeof text !== 'string') return '';
  const cleaned = text.replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').replace(/[ \t]+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.length > 200 ? cleaned.slice(0, 199) + '…' : cleaned;
}
function queuePendingNotice(tone, text) {
  if (pendingOwnerNotice?.tone === 'error' && tone !== 'error') return;
  pendingOwnerNotice = { tone, text };
}
async function sendOwnerNotice(tone, rawText) {
  const text = sanitizeNotifyText(rawText);
  if (!text) return;
  if (ownerNoticeInFlight || ownerNoticeTimer !== undefined) {
    queuePendingNotice(tone, text);
    return;
  }
  ownerNoticeInFlight = true;
  try {
    const result = await cindy.send({ type: 'notify', tone, text });
    if (result?.ok === false && typeof result.message === 'string' && result.message.startsWith('提示过于频繁')) {
      queuePendingNotice(tone, text);
    }
  } catch {
    // A failed notification must not strand a notice queued during this call.
  } finally {
    ownerNoticeInFlight = false;
  }
  ownerNoticeTimer = setTimeout(() => {
    ownerNoticeTimer = undefined;
    if (pendingOwnerNotice) {
      const next = pendingOwnerNotice;
      pendingOwnerNotice = null;
      void sendOwnerNotice(next.tone, next.text);
    }
  }, 5100);
}
function warnQuiet() {
  return sendOwnerNotice('warning', 'QQ 群消息需要处理，请查看 QQ 群伙伴状态或插件详情的「后台任务」。');
}
function notifyBeforeSendFailure(info) {
  const bot = controller.config.bots.find(b => b.id === info?.botId);
  const botName = bot?.name || info?.botId || 'bot1';
  const target = info?.chatType === 'c2c'
    ? '私聊'
    : ('群 ' + (info?.groupLabel || (typeof info?.groupId === 'string' ? info.groupId.slice(0, 8) : '未知')));
  const code = info?.code || 'DELIVERY_FAILED';
  const detail = sanitizeErrorDetail(info?.detail);
  const text = `QQ 消息投递前失败（${botName} · ${target}）：${code}${detail ? ' — ' + detail : ''}`;
  return sendOwnerNotice('error', text);
}
function logDeliveryError(entry) {
  if (typeof console !== 'undefined' && typeof console.error === 'function') {
    try { console.error('[qq-companion-bot] delivery failed', JSON.stringify(entry)); } catch {}
  }
}
async function quietProject(projectId) {
  const caps = await cindy.tasks.capabilities();
  if (caps?.hiddenTasks !== true || caps?.imProjects !== true || caps?.imProjectOverrides !== true ||
      !['create','get','send'].every(op=>caps.operations?.includes(op) && typeof cindy.tasks?.[op] === 'function') ||
      typeof cindy.tasks.imProjects !== 'function')
    throw fault('QUIET_UNAVAILABLE','当前 Cindy 不支持静默后台任务，请更新宿主或关闭静默运行。');
  const normalize = path => /^[a-z]:[\\/]|^\\\\/i.test(path) ? path.replaceAll('\\','/').replace(/\/+$/,'').toLowerCase() : path.replace(/\/+$/,'');
  const projects = await cindy.tasks.imProjects({});
  const project = projects?.projects?.find(p=>typeof p.directory==='string' && normalize(p.directory)===normalize(projectId));
  if (!project?.id) throw fault('QUIET_PROJECT_UNAVAILABLE','项目不在 Cindy 的 IM 项目列表中，请先登记项目。');
  return project.id;
}
async function sendQuestion(params, assertCurrent) {
  // Creating/configuring a task cannot submit the question. Once either send
  // starts, a lost response must keep the original request eligible for lookup.
  let submitted=false;
  const submit=(api,request)=>{
    submitted=true;
    return api.send(request);
  };
  try {
    return await dispatchQuestion(params,assertCurrent,submit);
  } catch(error) {
    throw Object.assign(fault(error?.code,error?.message),{beforeSend:!submitted});
  }
}
async function dispatchQuestion(params, assertCurrent, submit) {
  assertCurrent();await defaultSupport();assertCurrent();
  if(params.requireExistingTask&&!params.taskId)throw fault('BTW_NO_ACTIVE_SESSION','目标成员当前没有活跃会话，未创建新会话。');
  let task;
  if(params.taskId)try {
    task=await getHostTask(params.taskId);assertCurrent();
    if(task.status!=='active'||(params.quiet && task.hidden!==true))task=null;
  } catch(error) {if(error?.code==='TASK_NOT_FOUND')task=null;else throw error;}
  if(params.requireExistingTask&&!task)throw fault('BTW_NO_ACTIVE_SESSION','目标成员的会话已失效，未创建新会话。');
  if(task) {
    if(!routeMatchesTask(task, params.route)) {
      const caps=await cindy.tasks.capabilities();
      if(!caps.operations?.includes('setModel')||typeof cindy.tasks.setModel!=='function')throw fault('HOST_UNSUPPORTED','宿主缺少群模型同步能力。');
      const selected=await setHostTaskModel({taskId:task.taskId,expectedRevision:task.revision,route:params.route});
      task=selected?.task;
      assertCurrent();
    }
    if(!task||task.taskId!==params.taskId)throw fault('TASK_SOURCE_CONFLICT','任务回执不匹配。');
    if(params.quiet && task.hidden!==true)throw fault('TARGET_NOT_HIDDEN','任务已显示到列表，请重新发送群消息。');
    if(params.chatType==='group')void usageLedger.bindSession(task.taskId,{botId:params.botId,groupId:params.groupId,senderId:params.senderId},true);
    const sendTaskQueue=async targetTask=>{
      if(params.quiet)quietSubmittingTasks.add(targetTask.taskId);
      let run;try {run=await submit(cindy.tasks,{taskId:targetTask.taskId,expectedRevision:targetTask.revision,requestKey:params.requestKey,text:params.text,...(params.attachments?{attachments:params.attachments}:{})});}finally{if(params.quiet)quietSubmittingTasks.delete(targetTask.taskId);}
      if(!run?.runId)throw fault('DELIVERY_UNCERTAIN','任务受理结果不确定，未重发。');
      return {accepted:true,taskId:targetTask.taskId,runId:run.runId};
    };
    if(params.quiet || task.hidden===true) return sendTaskQueue(task);
    try {
      const receipt=await submit(cindy.targets,{target:{kind:'task',id:task.taskId},requestKey:params.requestKey,text:params.text,delivery:'steer',...(params.attachments?{attachments:params.attachments}:{})});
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
    if(!created?.taskId||created.hidden!==true||!Number.isInteger(created.revision))throw fault('TARGET_NOT_HIDDEN','未取得后台任务，群消息尚未投递。');
    await recordSource(created.taskId);assertCurrent();
    if(params.chatType==='group')void usageLedger.bindSession(created.taskId,{botId:params.botId,groupId:params.groupId,senderId:params.senderId},true);
    const current=await getHostTask(created.taskId);assertCurrent();
    if(current.hidden!==true||current.status!=='active'||current.revision!==created.revision)throw fault('TARGET_NOT_HIDDEN','后台任务已改变，群消息尚未投递。');
    quietSubmittingTasks.add(created.taskId);
    let run;try {run=await submit(cindy.tasks,{taskId:created.taskId,expectedRevision:created.revision,requestKey:params.requestKey,text:params.text,...(params.attachments?{attachments:params.attachments}:{})});}finally{quietSubmittingTasks.delete(created.taskId);}
    if(!run?.runId||run.taskId!==created.taskId)throw fault('DELIVERY_UNCERTAIN','后台任务受理结果不确定，未重发。');
    return {accepted:true,taskId:created.taskId,runId:run.runId};
  }
  const receipt=await submit(cindy.targets,{target:{kind:'project',id:params.projectId},requestKey:params.requestKey,text:params.text,title:'QQ 成员连续会话',route:params.route,delivery:'queue',...(params.attachments?{attachments:params.attachments}:{})});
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
function botIdentityFor(botId){
  const cfg=controller.config.bots.find(b=>b.id===botId);
  return cfg&&/^\d{4,30}$/.test(cfg.appId||'')?{appId:cfg.appId,sandbox:!!cfg.sandbox}:null;
}
function formatFileSize(bytes){const n=Number(bytes)||0;if(n<1024)return n+' B';if(n<1024*1024)return (n/1024).toFixed(1)+' KB';return (n/(1024*1024)).toFixed(2)+' MB';}
function formatRemainingDays(expiresAt,now=Date.now()){if(expiresAt===null||expiresAt===undefined)return '永久有效';const left=expiresAt-now;if(left<=0)return '即将过期';const hours=Math.ceil(left/(60*60*1000));if(hours<24)return '剩余 '+hours+' 小时';return '剩余 '+Math.ceil(left/(24*60*60*1000))+' 天';}
function isGroupLanEnabled(botId,groupId){
  if(controller.config.lanDownload?.enabled===false)return false;
  const bot=controller.config.bots.find(b=>b.id===botId);
  if(!bot)return false;
  const group=bot.groups?.find(g=>g.groupOpenid===groupId);
  return group?lanDownloadAllowed(group):true;
}
function lanConfigPayload(){
  const lan=lanDownloadFrom(controller.config.lanDownload);
  const groups=[];
  for(const bot of controller.config.bots){
    const seen=new Set();
    for(const g of bot.groups||[]){
      seen.add(g.groupOpenid);
      groups.push({botId:bot.id,groupOpenid:g.groupOpenid,label:g.label||'',allowed:g.allowLanDownload!==false});
    }
    for(const g of controller.controllers.get(bot.id)?.groups||[]){
      if(seen.has(g.id))continue;
      groups.push({botId:bot.id,groupOpenid:g.id,label:'',allowed:true});
    }
  }
  return {...lan,groups};
}
let lanStatus=null,lanNeedsSync=true,lanSyncChain=Promise.resolve();
function syncLanConfig(){
  const run=lanSyncChain.then(async()=>{
    try{
      const res=await cindy.node.request({method:'lan/configure',params:lanConfigPayload(),timeoutMs:30000});
      if(res?.ok&&res.result&&typeof res.result.state==='string'){
        lanStatus=res.result;
        lanNeedsSync=controller.config.lanDownload?.enabled!==false&&res.result.state==='error'&&res.result.code==='LAN_STORAGE_ERROR';
        channel.postMessage({type:'snapshot',snapshot:snapshot()});
      }else{
        lanNeedsSync=true;
        if(controller.config.lanDownload?.enabled!==false){
          lanStatus=null;
          channel.postMessage({type:'snapshot',snapshot:snapshot()});
        }
      }
      return lanStatus;
    }catch{
      lanNeedsSync=true;
      if(controller.config.lanDownload?.enabled!==false){
        lanStatus=null;
        channel.postMessage({type:'snapshot',snapshot:snapshot()});
      }
      return lanStatus;
    }
  });
  lanSyncChain=run.catch(()=>{});
  return run;
}
async function refreshLanStatus(){
  try{
    const res=await cindy.node.request({method:'lan/status',params:{},timeoutMs:15000});
    if(res?.ok&&res.result&&typeof res.result.state==='string'){
      lanStatus=res.result;
      channel.postMessage({type:'snapshot',snapshot:snapshot()});
    }
  }catch{}
  return lanStatus;
}
function scopedLanStatus(scope){
  if(!lanStatus)return null;
  if(scope.kind==='owner')return lanStatus;
  if(scope.kind==='private-admin'){
    const groups={};
    let totalFiles=0,totalBytes=0;
    for(const [k,g] of Object.entries(lanStatus.groups||{})){
      if(g.botId===scope.botId&&controller.configuredGroup(scope.botId,g.groupOpenid)){
        groups[k]=g;
        totalFiles+=g.fileCount||0;
        totalBytes+=g.totalBytes||0;
      }
    }
    return {...lanStatus,totalFiles,totalBytes,groups};
  }
  return null;
}
async function handleGroupCommand(botId,cmd,ctx){
  if(cmd.kind==='usage-self')return usageLedger.formatMemberUsageReply(botId,ctx.groupId,ctx.senderId,ctx.groupLabel);
  if(cmd.kind==='usage-forbidden')return '群内仅支持查询个人 Token 用量（发送 /usage）；排行与全群统计仅限管理员在私聊或插件面板查看。';
  if(cmd.kind==='lan-files'){
    if(!isGroupLanEnabled(botId,ctx.groupId))return '本群暂未开启内网文件下载。';
    if(lanNeedsSync||!lanStatus?.running)await syncLanConfig();
    let res;
    try{res=await cindy.node.request({method:'lan/list',params:{botId,groupOpenid:ctx.groupId,limit:10},timeoutMs:15000});}catch{lanNeedsSync=true;lanStatus=null;return '内网文件下载服务暂不可用，请联系管理员检查插件设置。';}
    if(!res?.ok||!res.result){lanNeedsSync=true;return '内网文件下载服务暂不可用，请联系管理员检查插件设置。';}
    const data=res.result;
    if(!data.lan_enabled||!data.allow_lan_download)return '本群暂未开启内网文件下载。';
    if(!data.server_running)return '内网文件下载服务暂未就绪，请联系管理员检查插件设置。';
    const files=Array.isArray(data.files)?data.files:[];
    if(!files.length)return '本群暂无可下载的内网文件。';
    const items=[],fallbackItems=[];
    let used=64,fbUsed=64,itemsFull=false,fbFull=false;
    for(const [idx,f] of files.entries()){
      if(!itemsFull){
        const header=(idx+1)+'、'+f.file_name+'（'+formatFileSize(f.bytes)+' | '+formatRemainingDays(f.expires_at)+'）';
        const item=f.download_url?header+'\n'+f.download_url:header+' | 提取码：'+f.pickup_code;
        if(items.length>0&&used+item.length+1>1680)itemsFull=true;
        else {items.push(item);used+=item.length+1;}
      }
      if(!fbFull){
        const fbItem=(idx+1)+'、'+f.file_name+'（'+formatFileSize(f.bytes)+'）| 提取码：'+f.pickup_code+' | '+formatRemainingDays(f.expires_at);
        if(fallbackItems.length>0&&fbUsed+fbItem.length+1>1680)fbFull=true;
        else {fallbackItems.push(fbItem);fbUsed+=fbItem.length+1;}
      }
    }
    const text=['本群内网文件列表（共 '+data.total_count+' 个，展示最新 '+items.length+' 个）：',...items,'点击或复制上方完整链接到浏览器即可直接在线预览（HTML/Excel/Markdown/PDF/图片等支持直接打开；Excel/Markdown 预览页自带下载按钮，任意直链附 ?download=1 也可强制下载原文件，仅限公司内网，按群隔离，请勿转发给其他群）。'].join('\n').slice(0,1800);
    const fallbackText=['本群内网文件列表（共 '+data.total_count+' 个，展示最新 '+fallbackItems.length+' 个）：',...fallbackItems,'当前通道受链接策略限制，已自动转为提取码清单；请在公司内网打开本群页面或提取码页面在线查看/下载。'].join('\n').slice(0,1800);
    return {text,fallbackText};
  }
  if(cmd.kind==='doc-invalid-media')return '发送 /doc 查询需求状态时无需附带图片。';
  if(cmd.kind==='doc-list'){
    const botCfg=controller.config.bots.find(b=>b.id===botId);
    const groupCfg=botCfg?.groups?.find(g=>g.groupOpenid===ctx.groupId);
    const projectId=groupCfg?.projectId||'';
    if(!projectId)return '当前群尚未绑定项目，无法查询需求清单。';
    let res;
    try{res=await cindy.node.request({method:'doc/list',params:{projects:[{projectId,groupLabel:groupCfg.label||ctx.groupLabel||''}],query:cmd.query||''},timeoutMs:10000});}catch{return '需求清单暂时无法读取，请稍后重试或联系管理员。';}
    if(!res?.ok||!res.result)return '需求清单暂时无法读取，请稍后重试或联系管理员。';
    return formatDocListReply(res.result,cmd.query||'');
  }
  if(cmd.kind==='set-self-name-invalid-media')return '发送 /name 登记姓名时无需附带图片，请发送纯文字，例如：/name 张三。';
  if(cmd.kind==='set-self-name'){
    const requireRealName=ctx.requireRealName!==false;
    if(!cmd.rawName){
      return requireRealName
        ?'用法：/name 你的真实姓名（2～4 位纯中文，例如：/name 张三），登记完成后即可正常使用机器人；发送 /name - 可清除。'
        :'用法：/name 你的昵称（最多 30 字），用于在统计中展示名称；发送 /name - 可清除。';
    }
    const identity=ctx.identity||botIdentityFor(botId);
    const opts=ctx.commandId?{commandId:ctx.commandId}:null;
    if(cmd.rawName==='-'){
      const clearText=requireRealName
        ?'已清除你在本群的实名登记。清除后需重新发送 /name 真实姓名 才能继续使用机器人。'
        :'已清除你在本群的自定义统计名称。';
      return {text:clearText,commit:async()=>{await usageLedger.setAlias(botId,ctx.groupId,ctx.senderId,'',identity,opts);channel.postMessage({type:'usage-updated'});}};
    }
    const clean=sanitizeDisplayName(cmd.rawName);
    if(requireRealName){
      if(!isValidRealName(clean))return '本群已开启实名登记，名称须为 2～4 位纯中文真实姓名（不含空格、数字或符号），例如：/name 张三。';
      return {text:'已完成实名登记：'+clean+'。现在可以正常 @ 机器人提问啦！',commit:async()=>{await usageLedger.setAlias(botId,ctx.groupId,ctx.senderId,clean,identity,opts);channel.postMessage({type:'usage-updated'});}};
    }
    if(!clean)return '名称无效，请使用普通文字（最多 30 字，不能包含尖括号或控制字符）。';
    return {text:'已将你在本群的统计名称设为：'+clean,commit:async()=>{await usageLedger.setAlias(botId,ctx.groupId,ctx.senderId,clean,identity,opts);channel.postMessage({type:'usage-updated'});}};
  }
  return '';
}
async function handleAdminCommand(botId,cmd,ctx={}){
  if(cmd.kind==='rank')return usageLedger.formatAdminRankingReply(botId,{period:cmd.period,groupQuery:cmd.groupQuery,knownGroups:knownGroupsForBot(botId)});
  if(cmd.kind==='doc-invalid-media')return '发送 /doc 查询需求状态时无需附带图片。';
  if(cmd.kind==='doc-list'){
    const botCfg=controller.config.bots.find(b=>b.id===botId);
    const projects=[];
    for(const g of botCfg?.groups||[])if(g.projectId)projects.push({projectId:g.projectId,groupLabel:g.label||''});
    if(!projects.length)return '当前机器人暂无已绑定项目的配置群。';
    let res;
    try{res=await cindy.node.request({method:'doc/list',params:{projects,query:cmd.query||''},timeoutMs:10000});}catch{return '需求清单暂时无法读取，请稍后重试。';}
    if(!res?.ok||!res.result)return '需求清单暂时无法读取，请稍后重试。';
    return formatDocListReply(res.result,cmd.query||'');
  }
  if(cmd.kind==='set-member-name'){
    const parts=cmd.rawArgs?cmd.rawArgs.split(/\s+/):[];
    if(parts.length<3)return '用法：/name <group_openid> <member_openid> <备注名>（传 - 可清除）。';
    const [groupId,memberId,...rest]=parts;
    if(!controller.knowsGroup(botId,groupId))return '该群不属于当前机器人，未修改备注。';
    if(!CHAT_ID_RE.test(memberId))return 'member_openid 格式无效，未修改备注。';
    const identity=ctx.identity||botIdentityFor(botId);
    const opts=ctx.commandId?{commandId:ctx.commandId}:null;
    const rawAlias=rest.join(' ').trim();
    if(rawAlias==='-')return {text:'已清除该成员的统计名称。',commit:async()=>{await usageLedger.setAlias(botId,groupId,memberId,'',identity,opts);channel.postMessage({type:'usage-updated'});}};
    const clean=sanitizeDisplayName(rawAlias);
    if(!clean)return '名称无效，请使用普通文字（最多 30 字，不能包含尖括号或控制字符）。';
    return {text:'已设置成员统计名称：'+clean,commit:async()=>{await usageLedger.setAlias(botId,groupId,memberId,clean,identity,opts);channel.postMessage({type:'usage-updated'});}};
  }
  return '';
}
async function recordSource(id){if(typeof id!=='string'||!id||id.length>160)throw fault('TASK_SOURCE_CONFLICT','任务身份无效。');migratedQQSessions.add(id);const run=sourceWrite.then(()=>{if(migratedQQSessions.size>10000)throw fault('SOURCE_CAPACITY_FULL','来源记录已满，未发送。');return sourceStore.write({schema:1,sessionIds:[...migratedQQSessions]});});sourceWrite=run.catch(()=>{});await run;}
const controller = new BridgeFleet({forBot:id=>({
  botId:id,read:()=>stores.get(id).read(),write:state=>stores.get(id).write(state),
  resolve:projectId=>cindy.targets.resolve({target:{kind:'project',id:projectId}}),
  send:sendQuestion,defaultSupport,imageSupport,warnQuiet,notifyBeforeSendFailure,logError:logDeliveryError,
  observeMember:(groupId,senderId,name,seenAt,identity)=>usageLedger.observeMember(id,groupId,senderId,name,seenAt,true,identity),
  observeName:(groupId,senderId,name)=>usageLedger.observeName(id,groupId,senderId,name,botIdentityFor(id)),
  btwMembers:async({groupId,appId,sandbox})=>{
    const bridge=controller.controllers.get(id);
    const identity=typeof appId==='string'&&/^\d{4,30}$/.test(appId)?{appId,sandbox:sandbox===true}:null;
    const extraMembers=collectExtraGroupMembers(bridge,identity,groupId);
    return usageLedger.listKnownGroupMembers(id,groupId,{...(identity?{appId:identity.appId,sandbox:identity.sandbox}:{}),extraMembers});
  },
  onGroupObserved:()=>{void syncLanConfig();},
  lanEnabled:()=>controller.config.lanDownload?.enabled!==false&&(lanStatus?lanStatus.running===true:true),
  bindUsageSession:(taskId,info)=>usageLedger.bindSession(taskId,{botId:id,groupId:info.groupId,senderId:info.senderId},true),
  checkRealName:({groupId,senderId,identity})=>{
    if(senderId===OWNER_PRIVATE_OPENID)return {allowed:true,exempt:true};
    if(usageError)return {allowed:false,code:'USAGE_STATE_INVALID',message:'实名登记状态暂时不可用，请稍后重试或联系管理员。'};
    const alias=usageLedger.getMemberAlias(id,groupId,senderId,identity||botIdentityFor(id));
    if(alias)return {allowed:true,alias};
    return {
      allowed:false,
      code:'REAL_NAME_REQUIRED',
      message:'请先完成实名登记后再使用机器人。\n请发送：@机器人 /name 你的真实姓名（2～4 位纯中文，例如：/name 张三）\n登记完成后即可正常提问。',
    };
  },
  handleGroupCommand:(cmd,ctx)=>handleGroupCommand(id,cmd,ctx),
  handleAdminCommand:(cmd,ctx)=>handleAdminCommand(id,cmd,ctx),
  confirmCommittedCommand:cmdId=>usageLedger.confirmCommittedCommand(cmdId,true),
  serializeWithConfig:fn=>controller.serializeWithConfig(fn),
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
  authorize: async (args, sessionId) => {
    const scope = await callerScope(sessionId);
    if (scope.kind !== 'owner' && scope.kind !== 'private-admin') {
      throw fault("PROACTIVE_FORBIDDEN", "群问答只能回复原请求，不能主动选择群发送。");
    }
    if (scope.kind === 'private-admin') {
      await assertPrivateAdminActive(scope);
      if (args.bot_id !== scope.botId || !controller.configuredGroup(scope.botId, args.group_openid)) {
        throw fault('PRIVATE_ADMIN_FORBIDDEN', '私聊 Admin 只能向本机器人已在设置中配置的群发送。');
      }
    }
  },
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
const wakeupNotice = new WakeupNoticeManager({
  read: () => readState("wakeup-notice-state.json"),
  write: async state => {
    const result = await cindy.fs({ op: "write", root: "data", path: "wakeup-notice-state.json", content: JSON.stringify(state) });
    if (!result.ok) throw fault("WAKEUP_STATE_WRITE_FAILED", "无法保存停机唤醒状态，请检查插件数据。");
  },
  config: () => controller.config,
  configuredGroup: (botId, groupId) => controller.configuredGroup(botId, groupId),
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
  send: async params => {
    const result = await cindy.node.request({ method: "qq/send-group", params, timeoutMs: 30000 });
    if (!result.ok) {
      const code = result.errorCode === "PERMISSION_DENIED" ? "PERMISSION_DENIED" : /^(QQ_API_\d{3,10}|QQ_HTTP_4\d\d|QQ_NOT_CONNECTED|QQ_SEND_UNCERTAIN|BOT_CONFIG_INVALID|INVALID_GROUP_MESSAGE|GROUP_MESSAGE_CONFLICT)$/.test(result.message || "") ? result.message : "QQ_SEND_UNCERTAIN";
      throw fault(code, sendErrorMessage(code));
    }
    return result.result;
  },
  changed: () => channel.postMessage({ type: 'snapshot', snapshot: snapshot() }),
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
function normalizeBtwAdminOpenidsInput(value){
  if(!Array.isArray(value)||value.length>40)throw fault('INVALID_GROUP_SETTINGS','btw_admin_openids 须为最多 40 个群成员 member_openid 的数组。');
  const seen=new Set(),out=[];
  for(const item of value){
    if(typeof item!=='string')throw fault('INVALID_GROUP_SETTINGS','btw_admin_openids 包含无效的 member_openid。');
    const id=item.trim();
    if(!/^[A-Za-z0-9_-]{1,160}$/.test(id))throw fault('INVALID_GROUP_SETTINGS','btw_admin_openids 包含无效的 member_openid。');
    if(!seen.has(id)){seen.add(id);out.push(id);}
  }
  return out;
}
async function updateGroupSettings(args,sessionId){
  const scope=await callerScope(sessionId);
  if(!['owner','private-admin'].includes(scope.kind))throw fault('PROACTIVE_FORBIDDEN','群问答任务不能修改机器人配置。');
  const botId=args.bot_id,groupId=args.group_openid;
  if(!BOT_IDS.includes(botId)||typeof groupId!=='string'||!CHAT_ID_RE.test(groupId))throw fault('INVALID_GROUP_SETTINGS','请指定有效的机器人和群标识。');
  const hasLabel=args.label!==undefined,hasImages=args.allow_send_images!==undefined,hasFiles=args.allow_send_files!==undefined,hasLan=args.allow_lan_download!==undefined,hasWakeup=args.allow_wakeup_notice!==undefined,hasRealName=args.require_real_name!==undefined,hasProdStats=args.allow_prod_aggregate_stats!==undefined,hasBtw=args.btw_admin_openids!==undefined;
  if(!hasLabel&&!hasImages&&!hasFiles&&!hasLan&&!hasWakeup&&!hasRealName&&!hasProdStats&&!hasBtw)throw fault('INVALID_GROUP_SETTINGS','请至少提供备注、图片开关、文件开关、内网下载开关、停机唤醒开关、实名准入开关、正式服聚合统计开关或 /btw 管理员列表之一。');
  if(hasLabel&&(typeof args.label!=='string'||args.label.length>60))throw fault('INVALID_GROUP_SETTINGS','群备注最多 60 字。');
  if(hasImages&&typeof args.allow_send_images!=='boolean'||hasFiles&&typeof args.allow_send_files!=='boolean'||hasLan&&typeof args.allow_lan_download!=='boolean'||hasWakeup&&typeof args.allow_wakeup_notice!=='boolean'||hasRealName&&typeof args.require_real_name!=='boolean'||hasProdStats&&typeof args.allow_prod_aggregate_stats!=='boolean')throw fault('INVALID_GROUP_SETTINGS','群开关必须是布尔值。');
  const btwAdminOpenids=hasBtw?normalizeBtwAdminOpenidsInput(args.btw_admin_openids):undefined;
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
    if(!group){group={groupOpenid:groupId,label:'',projectId:'',route:null,allowSendImages:false,allowSendFiles:false,allowLanDownload:true,allowWakeupNotice:true,requireRealName:true,allowProdAggregateStats:false,quiet:false,quietPermission:'follow',btwAdminOpenids:[]};bot.groups=[...bot.groups,group];}
    const next={...group,...(hasLabel?{label:args.label.trim()}:{}),...(hasImages?{allowSendImages:args.allow_send_images}:{}),...(hasFiles?{allowSendFiles:args.allow_send_files}:{}),...(hasLan?{allowLanDownload:args.allow_lan_download}:{}),...(hasWakeup?{allowWakeupNotice:args.allow_wakeup_notice}:{}),...(hasRealName?{requireRealName:args.require_real_name}:{}),...(hasProdStats?{allowProdAggregateStats:args.allow_prod_aggregate_stats}:{}),...(hasBtw?{btwAdminOpenids}:{})};
    bot.groups=bot.groups.map(g=>g.groupOpenid===groupId?next:g);
    const saved=fleetConfig(cfg);
    const put=await fetch('/kv',{method:'PUT',body:JSON.stringify(saved)});
    if(!put.ok)throw fault('CONFIG_SAVE_FAILED','群配置保存失败，原配置未被替换。');
    await put.json().catch(()=>{});
    await controller.configure(saved);
    await syncLanConfig();
    return {ok:true,bot_id:botId,group_openid:groupId,label:next.label,allow_send_images:next.allowSendImages===true,allow_send_files:next.allowSendFiles===true,allow_lan_download:next.allowLanDownload!==false,allow_wakeup_notice:next.allowWakeupNotice!==false,require_real_name:next.requireRealName!==false,allow_prod_aggregate_stats:next.allowProdAggregateStats===true,btw_admin_openids:Array.isArray(next.btwAdminOpenids)?[...next.btwAdminOpenids]:[]};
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
function isMemberSourceJob(item){
  if(!item||item.legacy||item.chatType==='c2c')return false;
  if(item.memberObserved===false)return false;
  if(item.delivery==='passive'&&(item.state==='cancelled'||item.state==='replying'))return false;
  return typeof item.groupId==='string'&&!!item.groupId&&typeof item.senderId==='string'&&!!item.senderId&&typeof item.appId==='string'&&/^\d{4,30}$/.test(item.appId);
}
function collectExtraGroupMembers(bridge,identity,groupId){
  const extraMembers=[];
  if(!identity)return extraMembers;
  for(const item of bridge?.jobs||[]){
    if(isMemberSourceJob(item)&&item.groupId===groupId&&item.appId===identity.appId&&!!item.sandbox===identity.sandbox){
      extraMembers.push({senderId:item.senderId,lastSeenAt:Number.isSafeInteger(item.createdAt)?item.createdAt:0});
    }
  }
  for(const hist of bridge?.histories||[]){
    if(hist.chatType==='c2c'||hist.groupId!==groupId||typeof hist.senderId!=='string'||!hist.senderId)continue;
    const histId=bridge.historyIdentity(hist);
    if(histId&&histId.appId===identity.appId&&!!histId.sandbox===identity.sandbox){
      extraMembers.push({senderId:hist.senderId,lastSeenAt:0});
    }
  }
  return extraMembers;
}
function knownGroupMembersPayload(botId,groupId){
  const bridge=controller.controllers.get(botId),identity=botIdentityFor(botId);
  const extraMembers=collectExtraGroupMembers(bridge,identity,groupId);
  return {bot_id:botId,group_openid:groupId,group_label:groupLabelsForBot(botId)[groupId]||'',members:usageLedger.listKnownGroupMembers(botId,groupId,{...(identity?{appId:identity.appId,sandbox:identity.sandbox}:{}),extraMembers})};
}
async function listGroupMembersTool(args,sessionId){
  const scope=await callerScope(sessionId);
  if(!['owner','private-admin'].includes(scope.kind))throw fault('PROACTIVE_FORBIDDEN','群问答任务无权查看群成员列表。');
  if(usageError)throw fault(usageError.code,usageError.message);
  const groupId=args.group_openid;
  if(typeof groupId!=='string'||!CHAT_ID_RE.test(groupId))throw fault('INVALID_MEMBER_QUERY','请提供有效的 group_openid。');
  const query=args.query===undefined?'':args.query;
  if(typeof query!=='string'||query.length>80)throw fault('INVALID_MEMBER_QUERY','query 须为不超过 80 字的字符串。');
  const limit=args.limit===undefined?50:args.limit;
  if(!Number.isInteger(limit)||limit<1||limit>200)throw fault('INVALID_MEMBER_QUERY','limit 须为 1 到 200 的整数。');
  let botId;
  if(scope.kind==='private-admin'){
    await assertPrivateAdminActive(scope);
    botId=args.bot_id===undefined?scope.botId:args.bot_id;
    if(botId!==scope.botId||!controller.configuredGroup(scope.botId,groupId))throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 只能查看本机器人已在设置中配置群的已知成员。');
  }else{
    botId=args.bot_id;
    if(!BOT_IDS.includes(botId))throw fault('BOT_CONFIG_INVALID','机器人编号无效。');
    if(!controller.knowsGroup(botId,groupId))throw fault('GROUP_NOT_FOUND','该群不属于此机器人。');
  }
  const bridge=controller.controllers.get(botId);
  const identity=botIdentityFor(botId);
  const extraMembers=collectExtraGroupMembers(bridge,identity,groupId);
  return usageLedger.listGroupMembers(botId,groupId,{
    query,
    limit,
    groupLabel:groupLabelsForBot(botId)[groupId]||'',
    ...(identity?{appId:identity.appId,sandbox:identity.sandbox}:{}),
    extraMembers,
  });
}
const LAN_FILE_ID_RE=/^[a-f0-9]{24}$/;
async function cleanupHandoffRefs(args){
  const files=Array.isArray(args?.cindy_handoff_files)?args.cindy_handoff_files:[];
  const refs=files.map(f=>f?.ref).filter(ref=>typeof ref==='string');
  if(!refs.length)return;
  try{await cindy.node.request({method:'qq/cleanup-handoff',params:{refs},timeoutMs:30000});}catch{}
}
async function assertPrivateAdminActive(scope){
  const bot=controller.config.bots.find(b=>b.id===scope.botId);
  const identity=controller.taskIdentity(scope.taskId);
  if(!bot||!bot.enabled||!identity||identity.appId!==bot.appId||!!identity.sandbox!==!!bot.sandbox||!privateAdmin(bot.privateChat,scope.senderId)){
    throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 授权已撤销或机器人配置已变更，未执行。');
  }
}
async function publishLanFileTool(args,sessionId,callId){
  let catalog;
  try{
    let botId,groupId,requestId='',uploadedBy='';
    if(args.request_id!==undefined){
      if(typeof args.request_id!=='string'||!args.request_id.trim())throw fault('INVALID_LAN_TARGET','request_id 无效。');
      const ownerBot=controller.owner(args.request_id);
      const job=await ownerBot.forCaller(args.request_id,sessionId);
      if(ownerBot.chatType(job)!=='group')throw fault('INVALID_LAN_TARGET','私聊任务发布群内网下载文件时请传 bot_id 与 group_openid 指定目标群，勿传私聊 request_id。');
      botId=ownerBot.host.botId||'bot1';
      groupId=job.groupId;
      if((args.bot_id!==undefined&&args.bot_id!==botId)||(args.group_openid!==undefined&&args.group_openid!==groupId)){
        throw fault('QUESTION_FORBIDDEN','群问答任务只能将文件发布到原问题所在的群，禁止跨群发布。');
      }
      requestId=job.id;
      uploadedBy=job.senderId||'';
    }else{
      const scope=await callerScope(sessionId);
      if(!['owner','private-admin'].includes(scope.kind))throw fault('PROACTIVE_FORBIDDEN','群问答任务发布内网文件必须传入原问题 request_id，且仅限发布到原群。');
      botId=args.bot_id;
      groupId=args.group_openid;
      if(!BOT_IDS.includes(botId)||typeof groupId!=='string'||!CHAT_ID_RE.test(groupId))throw fault('INVALID_LAN_TARGET','请指定有效的 bot_id 与 group_openid。');
      if(scope.kind==='private-admin'){
        await assertPrivateAdminActive(scope);
        if(botId!==scope.botId||!controller.configuredGroup(scope.botId,groupId))throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 只能向本机器人已在设置中配置的群发布内网文件。');
        uploadedBy=scope.senderId||'';
      }else{
        if(!controller.knowsGroup(botId,groupId))throw fault('GROUP_NOT_FOUND','该群不属于此机器人，未发布文件。');
        uploadedBy='owner';
      }
    }
    if(args.note!==undefined&&(typeof args.note!=='string'||args.note.length>120))throw fault('INVALID_MEDIA','文件备注不能超过 120 字。');
    if(args.retention_days!==undefined&&(!Number.isInteger(args.retention_days)||args.retention_days<0||args.retention_days>30))throw fault('INVALID_MEDIA','retention_days 须为 0 到 30 之间的整数（0 表示永久有效）。');
    catalog=outboundCatalog(args);
    if(!catalog.count)throw fault('INVALID_MEDIA','请通过 ghost_call 顶层 attachments 交接至少一个要发布的文件（最多 4 项，单个最大 64 MiB）。');
    if(controller.config.lanDownload?.enabled===false)throw fault('LAN_DOWNLOAD_DISABLED',mediaErrorMessage('LAN_DOWNLOAD_DISABLED'));
    if(!isGroupLanEnabled(botId,groupId))throw fault('GROUP_LAN_DOWNLOAD_DISABLED',mediaErrorMessage('GROUP_LAN_DOWNLOAD_DISABLED'));
    if(lanNeedsSync||!lanStatus?.running)await syncLanConfig();
    const botCfg=controller.config.bots.find(b=>b.id===botId);
    const groupCfg=botCfg?.groups?.find(g=>g.groupOpenid===groupId);
    const res=await cindy.node.request({
      method:'lan/publish',
      callId,
      params:{
        botId,
        groupId,
        groupLabel:groupCfg?.label||'',
        attachments:catalog.media,
        cindy_handoff_files:catalog.handoffs,
        note:typeof args.note==='string'?args.note.trim():'',
        ...(args.retention_days!==undefined?{retentionDays:args.retention_days}:{}),
        requestId,
        uploadedBy,
      },
      timeoutMs:120000,
      maxTotalMs:300000,
    });
    if(!res?.ok){
      const code=mediaErrorCode(res?.errorCode==='PERMISSION_DENIED'?'PERMISSION_DENIED':res?.message);
      if(code==='LAN_SERVER_UNAVAILABLE'){lanNeedsSync=true;lanStatus=null;}
      throw fault(code,mediaErrorMessage(code));
    }
    void refreshLanStatus();
    channel.postMessage({type:'lan-updated',botId,groupId});
    return {
      ...res.result,
      qq_reply_tip:'文件已发布到本群专属隔离的内网服务。请使用 reply_to_qq（或 send_group_message）直接把每个文件的完整单文件直链 files[].download_url（单独成行，含本群隔离 token，请提醒勿转发跨群）连同文件名、大小与有效期（expires_at 为 null 时注明“永久有效，本地文件未删除前持续有效”）发给玩家，打开链接即可在浏览器直接预览展示（HTML/PDF/图片等直接内联打开，Excel/CSV/Markdown 渲染为带一键下载原文件的预览页，任意直链后加 ?download=1 或在本群文件列表页也可直接下载原文件），不要只发提取码让玩家手动输入（多文件超 1800 字时按完整条目分段发送；也可提示群内发 /files 随时重查本群直链列表）。若群 Markdown 通道触发 QQ 外链拦截 40054010，插件会自动尝试纯文本通道（不带 @）降级一次；若仍返回 QQ_API_40054010，插件会直接终止且不主动补发，请立即停止发送不要用同 request_id 重试，并在 Cindy 说明失败原因（玩家可在群内发 /files 自动回退提取码清单）。',
    };
  }catch(error){
    await cleanupHandoffRefs(args);
    throw error;
  }
}
async function listLanFilesTool(args,sessionId){
  const limit=args.limit===undefined?50:args.limit;
  if(!Number.isInteger(limit)||limit<1||limit>200)throw fault('INVALID_LAN_QUERY','limit 须为 1 到 200 之间的整数。');
  const offset=args.offset===undefined?0:args.offset;
  if(!Number.isInteger(offset)||offset<0)throw fault('INVALID_LAN_QUERY','offset 须为不小于 0 的整数。');
  if(controller.config.lanDownload?.enabled!==false&&(lanNeedsSync||!lanStatus?.running))await syncLanConfig();
  if(args.request_id!==undefined){
    if(typeof args.request_id!=='string'||!args.request_id.trim())throw fault('INVALID_LAN_QUERY','request_id 无效。');
    const ownerBot=controller.owner(args.request_id);
    const job=await ownerBot.forCaller(args.request_id,sessionId);
    if(ownerBot.chatType(job)!=='group')throw fault('INVALID_LAN_QUERY','私聊任务请通过 bot_id 与 group_openid 查询群文件。');
    const botId=ownerBot.host.botId||'bot1',groupId=job.groupId;
    if((args.bot_id!==undefined&&args.bot_id!==botId)||(args.group_openid!==undefined&&args.group_openid!==groupId)){
      throw fault('QUESTION_FORBIDDEN','群问答任务仅可查看原问题所在群的内网文件，禁止跨群查看。');
    }
    const res=await cindy.node.request({method:'lan/list',params:{botId,groupOpenid:groupId,limit,offset},timeoutMs:15000});
    if(!res?.ok){const code=mediaErrorCode(res?.message);throw fault(code,mediaErrorMessage(code));}
    return res.result;
  }
  const scope=await callerScope(sessionId);
  if(!['owner','private-admin'].includes(scope.kind))throw fault('PROACTIVE_FORBIDDEN','群问答任务查看内网文件必须传入原问题 request_id，且仅限查看本群。');
  const groupId=args.group_openid===undefined?'':args.group_openid;
  if(groupId&&(typeof groupId!=='string'||!CHAT_ID_RE.test(groupId)))throw fault('INVALID_LAN_QUERY','群标识无效。');
  if(scope.kind==='private-admin'){
    await assertPrivateAdminActive(scope);
    const botId=args.bot_id===undefined?scope.botId:args.bot_id;
    if(botId!==scope.botId)throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 只能查看本机器人的内网文件。');
    if(groupId){
      if(!controller.configuredGroup(scope.botId,groupId))throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 只能查看本机器人已在设置中配置的群。');
      const res=await cindy.node.request({method:'lan/list',params:{botId,groupOpenid:groupId,limit,offset},timeoutMs:15000});
      if(!res?.ok){const code=mediaErrorCode(res?.message);throw fault(code,mediaErrorMessage(code));}
      return res.result;
    }
    const botCfg=controller.config.bots.find(b=>b.id===botId);
    const groups=[];
    for(const g of botCfg?.groups||[]){
      const res=await cindy.node.request({method:'lan/list',params:{botId,groupOpenid:g.groupOpenid,limit,offset},timeoutMs:15000});
      if(res?.ok&&res.result)groups.push(res.result);
    }
    return {bot_id:botId,lan:scopedLanStatus(scope),groups};
  }
  if(args.bot_id!==undefined){
    if(!BOT_IDS.includes(args.bot_id))throw fault('BOT_CONFIG_INVALID','机器人编号无效。');
    if(groupId){
      if(!controller.knowsGroup(args.bot_id,groupId))throw fault('GROUP_NOT_FOUND','该群不属于此机器人。');
      const res=await cindy.node.request({method:'lan/list',params:{botId:args.bot_id,groupOpenid:groupId,limit,offset},timeoutMs:15000});
      if(!res?.ok){const code=mediaErrorCode(res?.message);throw fault(code,mediaErrorMessage(code));}
      return res.result;
    }
    const groups=[];
    for(const g of knownGroupsForBot(args.bot_id)){
      const res=await cindy.node.request({method:'lan/list',params:{botId:args.bot_id,groupOpenid:g.groupOpenid,limit,offset},timeoutMs:15000});
      if(res?.ok&&res.result)groups.push(res.result);
    }
    return {bot_id:args.bot_id,lan:lanStatus,groups};
  }
  if(groupId)throw fault('INVALID_LAN_QUERY','按群筛选时请同时指定 bot_id。');
  await refreshLanStatus();
  return {lan:lanStatus};
}
async function deleteLanFileTool(args,sessionId){
  const scope=await callerScope(sessionId);
  if(!['owner','private-admin'].includes(scope.kind))throw fault('PROACTIVE_FORBIDDEN','群问答任务无权删除内网下载文件；仅主人或私聊 Admin 可删除。');
  const botId=args.bot_id,groupId=args.group_openid,fileId=args.file_id;
  if(!BOT_IDS.includes(botId)||typeof groupId!=='string'||!CHAT_ID_RE.test(groupId)||typeof fileId!=='string'||!LAN_FILE_ID_RE.test(fileId)){
    throw fault('LAN_FILE_NOT_FOUND','请提供有效的 bot_id、group_openid 与 file_id。');
  }
  if(scope.kind==='private-admin'){
    await assertPrivateAdminActive(scope);
    if(botId!==scope.botId||!controller.configuredGroup(scope.botId,groupId))throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 只能删除本机器人已在设置中配置群的文件。');
  }else if(!controller.knowsGroup(botId,groupId)){
    throw fault('GROUP_NOT_FOUND','该群不属于此机器人。');
  }
  const res=await cindy.node.request({method:'lan/delete',params:{botId,groupOpenid:groupId,fileId},timeoutMs:15000});
  if(!res?.ok){const code=mediaErrorCode(res?.message);throw fault(code,mediaErrorMessage(code));}
  await refreshLanStatus();
  channel.postMessage({type:'lan-updated',botId,groupId});
  return res.result;
}
const ADMIN_NOTICE_KEY_RE=/^[A-Za-z0-9_-]{1,80}$/;
const ADMIN_NOTICE_PROPOSAL_RE=/^REQ-\d{8}-\d{2,4}$/;
const ADMIN_NOTICE_AT_RE=/<\/?qqbot-at-[a-z0-9_-]*\b/i;
const ADMIN_NOTICE_RETENTION_MS=7*24*60*60*1000;
const ADMIN_NOTICE_MAX_RECORDS=2000;
const ADMIN_NOTICE_VALID_STATES=new Set(['sending','sent','failed','uncertain']);
const adminNoticeRecords=new Map();
let adminNoticeLoadPromise=null,adminNoticeWrite=Promise.resolve();
function adminNoticeScopeKey({botId,appId,sandbox,sourceGroupId,requestKey}){
  return JSON.stringify([botId,appId,!!sandbox,sourceGroupId||'',requestKey]);
}
async function sha256Hex(value){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
function adminNoticeErrorMessage(code){
  if(code==='QQ_NOT_CONNECTED')return '所选机器人连接不可用，私聊提醒未发送，请检查连接状态（不要换编号重发）。';
  if(code==='PERMISSION_DENIED')return 'Cindy 未批准此机器人的连接权限，私聊提醒未发送。';
  if(code==='CONFIG_CHANGED'||code==='PRIVATE_ADMIN_REVOKED'||code==='PRIVATE_ADMIN_FORBIDDEN')return '机器人配置或私聊管理员授权已变更，私聊提醒未发送。';
  if(code==='ADMIN_NOTICE_INBOX_FULL')return '私聊提醒记录已达上限，为保护未决记录已停止发送。';
  if(code==='QQ_API_40034100'||code==='QQ_HTTP_429')return 'QQ 主动私聊配额或频率已达上限，私聊提醒未发出；请通知管理员直接在私聊发 /doc 查看，不要换编号重试。';
  if(code==='QQ_API_40054010')return 'QQ 拦截了提醒中的外链（QQ_API_40054010），私聊提醒未发出，请去掉链接后审慎处理。';
  if(/^QQ_(API_\d+|HTTP_4\d\d)$/.test(code))return 'QQ 拒绝私聊主动提醒（'+code+'），未发出；请通知管理员在私聊发 /doc 查看。';
  return '私聊提醒发送结果不确定，请核实私聊记录，严禁换编号重发。';
}
async function loadAdminNotices(){
  if(!adminNoticeLoadPromise){
    adminNoticeLoadPromise=(async()=>{
      const saved=await readState('private-notice-state.json');
      if(saved!==null){
        if(saved.schema!==1||!Array.isArray(saved.records)){
          throw fault('STATE_INVALID','私聊提醒状态记录损坏，请保留数据并检查插件状态。');
        }
        const cutoff=Date.now()-ADMIN_NOTICE_RETENTION_MS;
        for(const r of saved.records){
          if(!r||typeof r!=='object'||!ADMIN_NOTICE_KEY_RE.test(r.requestKey||'')||!BOT_IDS.includes(r.botId)||typeof r.appId!=='string'||!r.appId||typeof r.userId!=='string'||!CHAT_ID_RE.test(r.userId)||typeof r.text!=='string'||!ADMIN_NOTICE_VALID_STATES.has(r.state)||!Number.isSafeInteger(r.createdAt)||r.createdAt<0){
            throw fault('STATE_INVALID','私聊提醒状态条目损坏，请保留数据并检查插件状态。');
          }
          if(r.createdAt>cutoff||r.state==='sending'||r.state==='uncertain'){
            const key=adminNoticeScopeKey(r);
            adminNoticeRecords.set(key,r);
          }
        }
      }
    })().catch(err=>{adminNoticeLoadPromise=null;throw err;});
  }
  await adminNoticeLoadPromise;
}
async function saveAdminNotices(){
  const next=adminNoticeWrite.then(async()=>{
    const cutoff=Date.now()-ADMIN_NOTICE_RETENTION_MS;
    for(const [k,v] of adminNoticeRecords){
      if(v.createdAt<=cutoff&&v.state!=='sending'&&v.state!=='uncertain')adminNoticeRecords.delete(k);
    }
    if(adminNoticeRecords.size>ADMIN_NOTICE_MAX_RECORDS){
      throw fault('ADMIN_NOTICE_INBOX_FULL','私聊提醒持久记录已达上限，未淘汰未过期记录，已停止发送。');
    }
    const snapshotPayload=JSON.stringify({schema:1,records:[...adminNoticeRecords.values()]});
    const res=await cindy.fs({op:'write',root:'data',path:'private-notice-state.json',content:snapshotPayload});
    if(!res?.ok)throw fault('STATE_WRITE_FAILED','无法保存私聊提醒去重状态，未发送。');
  });
  adminNoticeWrite=next.catch(()=>{});
  await next;
}
async function notifyPrivateAdminTool(args,sessionId){
  await loadAdminNotices();
  let botId,sourceGroupId='',sourceJob=null,ownerBot=null,callerKind='owner',callerScopeObj=null,proposalId='';
  if(args.request_id!==undefined){
    if(typeof args.request_id!=='string'||!args.request_id.trim())throw fault('INVALID_ADMIN_NOTICE','request_id 无效。');
    ownerBot=controller.owner(args.request_id);
    sourceJob=await ownerBot.forCaller(args.request_id,sessionId);
    if(ownerBot.chatType(sourceJob)!=='group')throw fault('INVALID_ADMIN_NOTICE','私聊任务通知管理员请传 bot_id，勿传私聊 request_id。');
    callerKind='group';
    botId=ownerBot.host.botId||'bot1';
    sourceGroupId=sourceJob.groupId||'';
    if(args.bot_id!==undefined&&args.bot_id!==botId)throw fault('QUESTION_FORBIDDEN','群问答任务仅可向本机器人的锁定私聊管理员发送提醒。');
    proposalId=typeof args.proposal_id==='string'?args.proposal_id.trim():'';
    if(!ADMIN_NOTICE_PROPOSAL_RE.test(proposalId))throw fault('INVALID_ADMIN_NOTICE','群问答任务发送私聊提醒必须提供已冻结的 proposal_id（格式 REQ-YYYYMMDD-NN）。');
  }else{
    callerScopeObj=await callerScope(sessionId);
    callerKind=callerScopeObj.kind;
    if(!['owner','private-admin'].includes(callerKind))throw fault('PROACTIVE_FORBIDDEN','群问答任务发送私聊提醒必须传入原问题 request_id 与 proposal_id。');
    if(callerKind==='private-admin'){
      await assertPrivateAdminActive(callerScopeObj);
      botId=args.bot_id===undefined?callerScopeObj.botId:args.bot_id;
      if(botId!==callerScopeObj.botId)throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊 Admin 只能通过本机器人发送提醒。');
    }else{
      botId=args.bot_id;
      if(!BOT_IDS.includes(botId))throw fault('BOT_CONFIG_INVALID','请指定有效的 bot_id。');
    }
    if(args.proposal_id!==undefined){
      proposalId=typeof args.proposal_id==='string'?args.proposal_id.trim():'';
      if(proposalId&&!ADMIN_NOTICE_PROPOSAL_RE.test(proposalId))throw fault('INVALID_ADMIN_NOTICE','proposal_id 格式无效。');
    }
  }
  const requestKey=typeof args.request_key==='string'?args.request_key.trim():'';
  if(!ADMIN_NOTICE_KEY_RE.test(requestKey))throw fault('INVALID_ADMIN_NOTICE','request_key 须为 1 到 80 位字母、数字、下划线或短横线。');
  const text=typeof args.text==='string'?args.text.trim():'';
  if(!text||text.length>600||ADMIN_NOTICE_AT_RE.test(text))throw fault('INVALID_ADMIN_NOTICE','text 须为 1 到 600 字纯文本提醒，且不能包含 @ 标签。');

  const resolveAndVerifyTarget=async(expectedUserId=null,expectedEpoch=null)=>{
    const botCfg=controller.config.bots.find(b=>b.id===botId);
    if(!botCfg||!botCfg.enabled)throw fault('QQ_NOT_CONNECTED','目标机器人未启用，未发送私聊提醒。');
    if(botCfg.privateChat?.enabled!==true)throw fault('PRIVATE_CHAT_DISABLED','目标机器人未开启私聊 Admin，无法发送私聊提醒。');
    const admins=effectivePrivateAdminOpenids(botCfg.privateChat);
    if(admins.length!==1)throw fault('PRIVATE_ADMIN_FORBIDDEN','私聊提醒仅支持唯一锁定的私聊管理员，当前白名单人数不为 1，已拒绝发送。');
    const targetUserId=admins[0];
    if(expectedUserId&&targetUserId!==expectedUserId)throw fault('PRIVATE_ADMIN_REVOKED','私聊管理员白名单在发送前发生变更，已停止发送。');
    const conn=connectionScopes.get(botId);
    const bridge=controller.controllers.get(botId);
    if(!conn||!bridge||bridge.connection!=='connected'||conn.appId!==botCfg.appId||!!conn.sandbox!==!!botCfg.sandbox){
      throw fault('QQ_NOT_CONNECTED','所选机器人当前未连接，未发送私聊提醒。');
    }
    if(expectedEpoch!==null&&conn.epoch!==expectedEpoch)throw fault('QQ_NOT_CONNECTED','机器人连接会话在发送前已重建，已停止发送。');
    if(callerKind==='group'){
      if(!ownerBot.matches(sourceJob)||sourceJob.finalEligible!==true||sourceJob.state==='cancelled'||sourceJob.state==='failed'){
        throw fault('CONFIG_CHANGED','原群请求已失效、撤权或机器人配置已变更，禁止发送私聊提醒。');
      }
      const groupCfg=botCfg.groups?.find(g=>g.groupOpenid===sourceGroupId);
      if(!groupCfg||!groupCfg.projectId||(sourceJob.projectId&&groupCfg.projectId!==sourceJob.projectId)){
        throw fault('CONFIG_CHANGED','原策划群项目绑定已变更或取消，禁止发送私聊提醒。');
      }
      return {botCfg,groupCfg,conn,targetUserId};
    }
    if(callerKind==='private-admin')await assertPrivateAdminActive(callerScopeObj);
    return {botCfg,groupCfg:null,conn,targetUserId};
  };

  const verifyFrozenProposal=async(groupCfg,expectedSnap=null)=>{
    let docRes;
    try{docRes=await cindy.node.request({method:'doc/list',params:{projects:[{projectId:groupCfg.projectId,groupLabel:groupCfg.label||''}],query:proposalId},timeoutMs:10000});}catch{docRes=null;}
    const matched=docRes?.ok&&Array.isArray(docRes.result?.items)?docRes.result.items.find(it=>it&&it.id===proposalId):null;
    if(!matched||matched.status!=='等待程序确认'){
      throw fault('ADMIN_NOTICE_FORBIDDEN','仅当本群绑定项目的需求单已冻结为「等待程序确认」时才可发送私聊提醒。');
    }
    const snap={version:matched.version||'',updatedAt:matched.updatedAt||''};
    if(expectedSnap&&(snap.version!==expectedSnap.version||snap.updatedAt!==expectedSnap.updatedAt)){
      throw fault('ADMIN_NOTICE_FORBIDDEN','需求冻结状态在发送前已发生变化，已停止发送私聊提醒。');
    }
    return snap;
  };

  const pre=await resolveAndVerifyTarget();
  const frozenSnap=callerKind==='group'?await verifyFrozenProposal(pre.groupCfg):null;

  const scopeKey=adminNoticeScopeKey({botId,appId:pre.conn.appId,sandbox:pre.conn.sandbox,sourceGroupId,requestKey});
  const workerRequestId='notice:'+await sha256Hex(scopeKey);
  const existing=adminNoticeRecords.get(scopeKey);
  const formatResult=(deduplicated,rec)=>callerKind==='group'
    ?{ok:true,deduplicated,bot_id:botId,proposal_id:proposalId,request_key:requestKey,message_id:rec.messageId,...(rec.timestamp?{timestamp:rec.timestamp}:{})}
    :{ok:true,deduplicated,bot_id:botId,user_openid:rec.userId,...(proposalId?{proposal_id:proposalId}:{}),request_key:requestKey,message_id:rec.messageId,...(rec.timestamp?{timestamp:rec.timestamp}:{})};

  if(existing&&(existing.createdAt>Date.now()-ADMIN_NOTICE_RETENTION_MS||existing.state==='sending'||existing.state==='uncertain')){
    if(existing.userId!==pre.targetUserId||existing.text!==text||(existing.proposalId||'')!==(proposalId||'')){
      throw fault('ADMIN_NOTICE_CONFLICT','同一 request_key 已用于不同内容的私聊提醒。');
    }
    if(existing.state==='sent')return formatResult(true,existing);
    if(existing.state==='uncertain'||existing.state==='sending'){
      throw fault('QQ_SEND_UNCERTAIN','该提醒编号此前发送结果不确定，请核实私聊记录，不要换编号重发。');
    }
    if(existing.state==='failed'){
      const prevCode=existing.code||'QQ_REQUEST_FAILED';
      throw fault(prevCode,adminNoticeErrorMessage(prevCode));
    }
  }
  if(callerKind==='group'){
    // Prevent a single group request from sending multiple notices or retrying with a new key after failure.
    for(const rec of adminNoticeRecords.values()){
      if(rec.sourceRequestId&&rec.sourceRequestId===sourceJob.id){
        throw fault('ADMIN_NOTICE_CONFLICT','同一群请求仅允许发起一次私聊提醒（失败后不得换编号重发），请复用原 request_key 核对状态。');
      }
    }
  }
  if(adminNoticeRecords.size>=ADMIN_NOTICE_MAX_RECORDS){
    const cutoff=Date.now()-ADMIN_NOTICE_RETENTION_MS;
    for(const [k,v] of adminNoticeRecords)if(v.createdAt<=cutoff&&v.state!=='sending'&&v.state!=='uncertain')adminNoticeRecords.delete(k);
    if(adminNoticeRecords.size>=ADMIN_NOTICE_MAX_RECORDS){
      throw fault('ADMIN_NOTICE_INBOX_FULL','私聊提醒持久记录已达上限，未淘汰未过期记录，已停止发送。');
    }
  }

  const record={
    requestKey,botId,appId:pre.conn.appId,sandbox:!!pre.conn.sandbox,userId:pre.targetUserId,
    sourceGroupId,sourceRequestId:sourceJob?.id||'',proposalId,text,createdAt:Date.now(),state:'sending',
  };
  adminNoticeRecords.set(scopeKey,record);
  try{
    await saveAdminNotices();
  }catch(saveErr){
    adminNoticeRecords.delete(scopeKey);
    throw saveErr;
  }

  // Re-verify frozen proposal state first, then synchronously re-verify authorization & recipient right before IPC dispatch.
  try{
    if(callerKind==='group')await verifyFrozenProposal(pre.groupCfg,frozenSnap);
    await resolveAndVerifyTarget(pre.targetUserId,pre.conn.epoch);
  }catch(err){
    record.state='failed';record.code=err.code||'CONFIG_CHANGED';
    try{await saveAdminNotices();}catch{}
    throw err;
  }

  let res;
  try{
    res=await cindy.node.request({
      method:'qq/send-private-notice',
      params:{botId,appId:pre.conn.appId,sandbox:!!pre.conn.sandbox,epoch:pre.conn.epoch,userId:pre.targetUserId,text,requestId:workerRequestId},
      timeoutMs:30000,
    });
  }catch{
    record.state='uncertain';record.code='QQ_SEND_UNCERTAIN';
    try{await saveAdminNotices();}catch{}
    throw fault('QQ_SEND_UNCERTAIN',adminNoticeErrorMessage('QQ_SEND_UNCERTAIN'));
  }
  if(!res?.ok){
    const code=res?.errorCode==='PERMISSION_DENIED'?'PERMISSION_DENIED':(/^(QQ_NOT_CONNECTED|INVALID_ADMIN_NOTICE|ADMIN_NOTICE_CONFLICT|ADMIN_NOTICE_INBOX_FULL|QQ_API_\d{3,10}|QQ_HTTP_4\d\d)$/.test(res?.message||'')?res.message:'QQ_SEND_UNCERTAIN');
    record.state=code==='QQ_SEND_UNCERTAIN'?'uncertain':'failed';
    record.code=code;
    try{await saveAdminNotices();}catch{}
    throw fault(code,adminNoticeErrorMessage(code));
  }
  if(res.result?.sent!==true||typeof res.result?.messageId!=='string'||!res.result.messageId.trim()){
    record.state='uncertain';record.code='QQ_SEND_UNCERTAIN';
    try{await saveAdminNotices();}catch{}
    throw fault('QQ_SEND_UNCERTAIN',adminNoticeErrorMessage('QQ_SEND_UNCERTAIN'));
  }
  record.state='sent';
  record.messageId=res.result.messageId.trim();
  if(typeof res.result?.timestamp==='string'&&res.result.timestamp)record.timestamp=res.result.timestamp;
  try{await saveAdminNotices();}catch{}
  return formatResult(false,record);
}
let bootError = null, checkedAt = null, proactiveError = null, wakeupError = null, lastHandoffSweepAt = 0;
const HANDOFF_SWEEP_MS = 15 * 60 * 1000;
// Maintenance only: a missing worker or an unsupported host must never fail boot.
async function sweepHandoffs(force = false) {
  const now = Date.now();
  if (!force && now - lastHandoffSweepAt < HANDOFF_SWEEP_MS) return;
  lastHandoffSweepAt = now;
  try { await cindy.node.request({ method: "qq/sweep-handoff", params: {}, timeoutMs: 30000 }); } catch {}
}
const snapshot = () => ({ ...controller.snapshot(), lanDownload: lanStatus, bootError, checkedAt, proactiveMessages: proactive.snapshot(), proactiveError, wakeupNotice: wakeupNotice.snapshot(), wakeupError });
function failBoot(error, message) {
  bootError = { code: error.code || "BOOT_FAILED", message }; checkedAt = Date.now();
  channel.postMessage({ type: "boot-error", error: bootError });
  channel.postMessage({ type: "snapshot", snapshot: snapshot() });
}
const ready = (async () => {
  if (typeof cindy.targets?.send !== "function") throw fault("HOST_UNSUPPORTED", "当前 Cindy 缺少项目投递接口。");
  const raw = await (await fetch("/kv")).json(), config = fleetConfig(raw, { enforceSizeLimit: false });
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
      const slotIdentities=usageLedger.slotIdentities(botId);
      let hasUnverifiableGroupHistory=false;
      const cfgBot=config.bots.find(item=>item.id===botId);
      if(cfgBot&&typeof cfgBot.appId==='string'&&/^\d{4,30}$/.test(cfgBot.appId))slotIdentities.add(cfgBot.appId+':'+(cfgBot.sandbox?1:0));
      for(const item of b.jobs)if(item.chatType!=='c2c'){
        if(!item.legacy&&item.groupId&&item.senderId&&typeof item.appId==='string'&&/^\d{4,30}$/.test(item.appId))slotIdentities.add(item.appId+':'+(item.sandbox?1:0));
        else hasUnverifiableGroupHistory=true;
      }
      for(const hist of b.histories)if(hist.chatType!=='c2c'){
        const histId=b.historyIdentity(hist);
        if(hist.groupId&&hist.senderId&&histId&&/^\d{4,30}$/.test(histId.appId||''))slotIdentities.add(histId.appId+':'+(histId.sandbox?1:0));
        else hasUnverifiableGroupHistory=true;
      }
      const uniqueSlotIdentity=!hasUnverifiableGroupHistory&&slotIdentities.size===1;
      const recoveredIds=[];
      for(const item of b.jobs){
        if(usageLedger.hasCommittedCommand(item.id)){
          if(item.commandCommitted!==true){
            item.commandCommitted=true;
            recoveredIds.push(item.id);
          }else{
            usageLedger.confirmCommittedCommand(item.id,false);
          }
        }
        if(item.chatType!=='c2c'&&item.groupId&&item.senderId){
          if(item.taskId)usageLedger.bindSession(item.taskId,{botId,groupId:item.groupId,senderId:item.senderId},false);
          if(isMemberSourceJob(item)){
            usageLedger.observeMember(botId,item.groupId,item.senderId,'',Number.isSafeInteger(item.createdAt)?item.createdAt:0,false,{appId:item.appId,sandbox:!!item.sandbox},{migrateLegacyName:uniqueSlotIdentity});
          }
        }
      }
      if(recoveredIds.length){
        await b.save();
        for(const cmdId of recoveredIds)usageLedger.confirmCommittedCommand(cmdId,false);
      }
      for(const hist of b.histories)if(hist.chatType!=='c2c'&&hist.groupId&&hist.senderId){
        if(hist.taskId)usageLedger.bindSession(hist.taskId,{botId,groupId:hist.groupId,senderId:hist.senderId},false);
        const histId=b.historyIdentity(hist);
        if(histId&&/^\d{4,30}$/.test(histId.appId||'')){
          usageLedger.observeMember(botId,hist.groupId,hist.senderId,'',0,false,{appId:histId.appId,sandbox:!!histId.sandbox},{migrateLegacyName:uniqueSlotIdentity});
        }
      }
    }
    if(usageLedger.dirty)await usageLedger.save();
  } catch (error) { usageError = { code: error.code || 'USAGE_STATE_INVALID', message: error.message || '用量统计数据无法读取。' }; }
  try { await wakeupNotice.init(config); } catch (error) { wakeupError = { code: error.code || "WAKEUP_STATE_INVALID", message: error.message || "停机唤醒状态无法读取，已停止自动播报。" }; }
  await controller.configure(config, undefined, { enforceSizeLimit: false }); await syncLanConfig(); checkedAt=Date.now();
  try { await proactive.init(); } catch (error) { proactiveError = { code: error.code || "PROACTIVE_STATE_INVALID", message: error.message || "主动消息记录无法读取，请检查插件数据。" }; }
})().catch(error => { failBoot(error, "插件启动自检未通过，请检查权限或保存的数据；修复后重新启用插件。"); });
const uiRequests = new Map();
setInterval(async () => { await ready; if (!bootError) { try { await controller.tick(); } catch (error) { failBoot(error, "状态保存失败，已停止发送，请检查插件数据。"); } if (!bootError) { try { if (lanNeedsSync || (controller.config.lanDownload?.enabled !== false && !lanStatus)) await syncLanConfig(); await sweepHandoffs(); if (!proactiveError) await proactive.prune(); if (!wakeupError) { await wakeupNotice.heartbeat(); await wakeupNotice.dispatchConnected(); } } catch {} } } }, 15000);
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
          await recordSource(receipt.taskId);j.taskId=receipt.taskId;j.state='waiting';j.finalEligible=true;j.slotReleased=true;j.blockMember=false;j.nativeSubmissionUnknown=false;j.code='HOST_RECEIPT_RECOVERED';delete j.errorDetail;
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
    await syncLanConfig();
    await sweepHandoffs(true);
    if (!proactiveError) { try { await proactive.prune(); } catch {} }
    await controller.tick();
    if (!wakeupError) { try { await wakeupNotice.heartbeat({ forcePersist: true }); await wakeupNotice.dispatchConnected(); } catch {} }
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
          if (msg.action === "reload") { await controller.configure(await (await fetch("/kv")).json(), msg.botId); await syncLanConfig(); data = snapshot(); }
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
          else if (msg.action === "clear-bot") { await controller.clearBot(msg.botId); await syncLanConfig(); data = snapshot(); }
          else if (msg.action === "lan-list-files") {
            if (!BOT_IDS.includes(msg.botId) || typeof msg.groupId !== 'string' || !CHAT_ID_RE.test(msg.groupId)) throw fault('INVALID_LAN_QUERY', '群标识无效。');
            const limit = Number.isInteger(msg.limit) && msg.limit >= 1 && msg.limit <= 200 ? msg.limit : 200;
            const offset = Number.isInteger(msg.offset) && msg.offset >= 0 ? msg.offset : 0;
            const res = await cindy.node.request({ method: 'lan/list', params: { botId: msg.botId, groupOpenid: msg.groupId, limit, offset }, timeoutMs: 15000 });
            if (!res?.ok) { const code = mediaErrorCode(res?.message); throw fault(code, mediaErrorMessage(code)); }
            data = res.result;
          }
          else if (msg.action === "lan-delete-file") {
            if (!BOT_IDS.includes(msg.botId) || typeof msg.groupId !== 'string' || !CHAT_ID_RE.test(msg.groupId) || typeof msg.fileId !== 'string' || !LAN_FILE_ID_RE.test(msg.fileId)) throw fault('LAN_FILE_NOT_FOUND', '文件或群标识无效。');
            const res = await cindy.node.request({ method: 'lan/delete', params: { botId: msg.botId, groupOpenid: msg.groupId, fileId: msg.fileId }, timeoutMs: 15000 });
            if (!res?.ok) { const code = mediaErrorCode(res?.message); throw fault(code, mediaErrorMessage(code)); }
            await refreshLanStatus();
            data = { deleted: res.result, snapshot: snapshot() };
          }
          else if (msg.action === "lan-clear-group") {
            if (!BOT_IDS.includes(msg.botId) || typeof msg.groupId !== 'string' || !CHAT_ID_RE.test(msg.groupId)) throw fault('INVALID_LAN_QUERY', '群标识无效。');
            const res = await cindy.node.request({ method: 'lan/clear-group', params: { botId: msg.botId, groupOpenid: msg.groupId }, timeoutMs: 15000 });
            if (!res?.ok) { const code = mediaErrorCode(res?.message); throw fault(code, mediaErrorMessage(code)); }
            await refreshLanStatus();
            data = { cleared: res.result, snapshot: snapshot() };
          }
          else if (msg.action === "lan-rotate-token") {
            if (!BOT_IDS.includes(msg.botId) || typeof msg.groupId !== 'string' || !CHAT_ID_RE.test(msg.groupId)) throw fault('INVALID_LAN_QUERY', '群标识无效。');
            const res = await cindy.node.request({ method: 'lan/rotate-token', params: { botId: msg.botId, groupOpenid: msg.groupId }, timeoutMs: 15000 });
            if (!res?.ok) { const code = mediaErrorCode(res?.message); throw fault(code, mediaErrorMessage(code)); }
            await refreshLanStatus();
            data = { rotated: res.result, snapshot: snapshot() };
          }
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
            const updated = await usageLedger.setAlias(msg.botId, msg.groupId, msg.memberId, msg.alias, botIdentityFor(msg.botId));
            const groupId = typeof msg.filterGroupId === 'string' && msg.filterGroupId ? msg.filterGroupId : '';
            const period = ['day', 'month', 'total'].includes(msg.period) ? msg.period : 'total';
            data = { updated, stats: { ...usageLedger.ranking(msg.botId, { groupId, period, limit: 200, groupLabels: groupLabelsForBot(msg.botId), includeNamedZero: true }), groups: knownGroupsForBot(msg.botId) } };
          }
          else if (msg.action === "group-members") {
            if (!BOT_IDS.includes(msg.botId)) throw fault('BOT_CONFIG_INVALID', '机器人编号无效。');
            if (typeof msg.groupId !== 'string' || !CHAT_ID_RE.test(msg.groupId)) throw fault('INVALID_MEMBER_QUERY', '群标识无效。');
            if (usageError) throw fault(usageError.code, usageError.message);
            if (!controller.knowsGroup(msg.botId, msg.groupId)) throw fault('GROUP_NOT_FOUND', '该群不属于此机器人。');
            data = knownGroupMembersPayload(msg.botId, msg.groupId);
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
      else if (msg.method === "qq/status") {
        await controller.status(msg.params);
        if (msg.params?.state === "connected" && !wakeupError) {
          try { await wakeupNotice.dispatchConnected(msg.params.botId || "bot1"); } catch {}
        }
      }
      else if (msg.method === "qq/gateway") controller.gateway(msg.params);
      else if (msg.method === "qq/tick") {
        controller.syncGateways(msg.params?.bots);
        await controller.tick();
        if (lanNeedsSync || (controller.config.lanDownload?.enabled !== false && !lanStatus)) void syncLanConfig();
        if (!wakeupError) {
          try { await wakeupNotice.heartbeat(); await wakeupNotice.dispatchConnected(); } catch {}
        }
      }
    } catch (error) { failBoot(error, "消息处理或保存失败，已停止发送，请保留数据检查；未自动重发。"); }
  }
  if (msg.type === "event" && msg.name === "node-status" && ["stopped", "crashed"].includes(msg.state) && !bootError) {
    lanNeedsSync = true;
    lanStatus = null;
    await controller.stopped();
    setTimeout(async () => { if (!bootError) { try { await controller.recover(); await syncLanConfig(); } catch {} } }, 2000);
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
        view.lanDownload=scopedLanStatus(scope);
        view.proactiveMessages=(view.proactiveMessages||[]).filter(r=>r.botId===scope.botId);
        view.proactiveError=null;
        view.wakeupNotice=wakeupNotice.snapshot(scope);
        view.wakeupError=null;
      } else if(!isOwner){
        view.bots=view.bots.map(b=>{const scoped=scope.kind==='qq-request'?b.jobs.filter(j=>j.taskId===caller):[],groups=new Set(scoped.map(j=>j.groupId));return {...b,jobs:scoped,groups:(b.groups||[]).filter(g=>groups.has(g.id)),config:{appId:b.config?.appId,enabled:b.config?.enabled,sandbox:b.config?.sandbox},conversationCount:undefined,gateway:undefined};}).filter(b=>b.jobs.length);
        // This is a caller-scoped request view, not the persisted global KV.
        // An empty visible request list must never impersonate bots:[] in KV.
        delete view.config;
        delete view.lanDownload;
        delete view.wakeupNotice;
        delete view.wakeupError;
      }
      result = { ...view, caller_scope:isAdmin?{kind:'private-admin',bot_id:scope.botId}:scope, config_visibility:isOwner?'full':isAdmin?'scoped':'not-included', ...(!isOwner && !isAdmin ? { proactiveMessages: [], proactiveError: null, scope_message:scope.kind==='unverified'?'调用来源未核实，未提供全局机器人配置；空的可见请求列表不代表账号或凭证被删除。':'仅显示本任务请求；未提供全局机器人配置。' } : isAdmin ? { scope_message:'仅显示本机器人状态与群列表；不读取成员会话历史或其它机器人配置。' } : {}), hostImageAttachments: await imageSupport().catch(() => false),
        ...(isOwner || isAdmin ? { hostTaskCapabilities: await (async () => cindy.tasks?.capabilities?.())().catch(() => null) } : {}) };
    }
    else if (bootError) throw fault(bootError.code, bootError.message);
    else if (msg.tool === "get_question") result = await controller.question(args.request_id, args.session_context?.session_id);
    else if (msg.tool === "reply_to_qq") result = await controller.reply(args.request_id, args.text, args.session_context?.session_id, args);
    else if (msg.tool === "send_group_message") {
      if (proactiveError) throw fault(proactiveError.code, proactiveError.message);
      result = await proactive.send(args, args.session_context?.session_id, msg.callId);
    }
    else if (msg.tool === "update_group_settings") result = await updateGroupSettings(args,args.session_context?.session_id);
    else if (msg.tool === "end_group_session") result = await endGroupSession(args,args.session_context?.session_id);
    else if (msg.tool === "get_usage_stats") result = await getUsageStatsTool(args,args.session_context?.session_id);
    else if (msg.tool === "list_group_members") result = await listGroupMembersTool(args,args.session_context?.session_id);
    else if (msg.tool === "publish_lan_file") result = await publishLanFileTool(args,args.session_context?.session_id,msg.callId);
    else if (msg.tool === "list_lan_files") result = await listLanFilesTool(args,args.session_context?.session_id);
    else if (msg.tool === "delete_lan_file") result = await deleteLanFileTool(args,args.session_context?.session_id);
    else if (msg.tool === "notify_private_admin") result = await notifyPrivateAdminTool(args,args.session_context?.session_id);
    else throw fault("UNKNOWN_TOOL", "不支持的工具。");
    await cindy.send({ type: "tool-result", callId: msg.callId, ok: true, result });
  } catch (error) { await cindy.send({ type: "tool-result", callId: msg.callId, ok: false, errorCode: error.code || "QQ_PLUGIN_FAILED", message: error.message || "操作失败，请查看插件设置。" }); }
});
