import {groupsFrom,idleMinutesFrom,waitAttentionMinutesFrom,privateChatFrom,privateAdmin,groupBtwAdmin} from './config.mjs';
import {lanDownloadAllowed,mediaErrorMessage,outboundCatalog,outboundPolicy,privateOutboundPolicy,preparedItems} from './attachments.mjs';
import {bumpMap,MAX_RECENT_EVENTS,mergeGatewaySnapshots,sanitizeEventType,sanitizeReason} from './gateway-diagnostics.mjs';
export const PLUGIN_ID='qq-companion-bot',PLUGIN_VERSION='1.21.0',TALK_IDLE_MS=2*60*60*1000;
export const BTW_COMMAND_RE=/^\/btw(?:\s|$)/i;
const PERIOD_ALIASES={day:'day',today:'day','日':'day','今日':'day',month:'month','月':'month','本月':'month',total:'total',all:'total','累计':'total','总':'total','总计':'total'};
export function parseGroupLocalCommand(commandText){
  const text=typeof commandText==='string'?commandText.trim():'';
  if(!text)return null;
  if(/^\/(?:usage|tokens|用量)(?:\s|$)/i.test(text))return {kind:'usage-self'};
  if(/^\/(?:rank|ranking|排行|排行榜|stats|统计)(?:\s+.*)?$/i.test(text))return {kind:'usage-forbidden'};
  if(/^\/(?:files|downloads?|文件|下载)(?:\s+.*)?$/i.test(text))return {kind:'lan-files'};
  const dm=/^\/(?:doc|docs|需求)(?:\s+(.*))?$/i.exec(text);
  if(dm)return {kind:'doc-list',query:(dm[1]||'').trim()};
  const m=/^\/(?:name|alias|昵称)(?:\s+(.*))?$/i.exec(text);
  if(m)return {kind:'set-self-name',rawName:(m[1]||'').trim()};
  return null;
}
export function parseAdminLocalCommand(rawText){
  const text=typeof rawText==='string'?rawText.trim():'';
  if(!text)return null;
  let m=/^\/(?:rank|ranking|排行|排行榜|usage|tokens|用量|stats|统计)(?:\s+(.*))?$/i.exec(text);
  if(m){
    const rest=(m[1]||'').trim();
    if(!rest)return {kind:'rank',period:'total',groupQuery:''};
    const parts=rest.split(/\s+/);
    const first=PERIOD_ALIASES[parts[0].toLowerCase()]||PERIOD_ALIASES[parts[0]];
    if(first)return {kind:'rank',period:first,groupQuery:parts.slice(1).join(' ').trim()};
    const last=PERIOD_ALIASES[parts[parts.length-1].toLowerCase()]||PERIOD_ALIASES[parts[parts.length-1]];
    if(last)return {kind:'rank',period:last,groupQuery:parts.slice(0,-1).join(' ').trim()};
    return {kind:'rank',period:'total',groupQuery:rest};
  }
  m=/^\/(?:doc|docs|需求)(?:\s+(.*))?$/i.exec(text);
  if(m)return {kind:'doc-list',query:(m[1]||'').trim()};
  m=/^\/(?:name|alias|昵称)(?:\s+(.*))?$/i.exec(text);
  if(m)return {kind:'set-member-name',rawArgs:(m[1]||'').trim()};
  return null;
}
const BTW_ID_RE=/^[A-Za-z0-9_-]{1,160}$/;
const cleanBtwName=value=>typeof value==='string'?value.replace(/[\u0000-\u001f\u007f<>]/g,'').replace(/\s+/g,' ').trim().slice(0,30):'';
const btwBoundary=(text,index)=>index>=text.length||/[\s:：]/.test(text[index]);
const stripBtwSeparator=text=>text.replace(/^\s*[:：]?\s*/,'').trim();
function normalizeBtwMember(m){
  if(!m||typeof m!=='object')return null;
  const id=typeof m.member_openid==='string'?m.member_openid:(typeof m.memberOpenid==='string'?m.memberOpenid:'');
  if(!BTW_ID_RE.test(id))return null;
  const alias=cleanBtwName(m.alias),observed=cleanBtwName(m.observed_name??m.observed),name=cleanBtwName(m.name)||alias||observed;
  return {member_openid:id,name,alias,observed_name:observed};
}
function btwAmbiguous(candidates){
  const unique=[],seen=new Set();
  for(const c of candidates)if(c&&!seen.has(c.member_openid)){seen.add(c.member_openid);unique.push(c);}
  const shown=unique.slice(0,5).map(c=>`${c.name||c.alias||c.observed_name||c.member_openid}（${c.member_openid}）`).join('、');
  return {ok:false,code:'BTW_TARGET_AMBIGUOUS',message:`目标匹配到多名成员：${shown}${unique.length>5?` 等 ${unique.length} 人`:''}。请使用完整 member_openid 或 @ 指定。`,candidates:unique.map(c=>({name:c.name||c.alias||c.observed_name||'',member_openid:c.member_openid}))};
}
function cleanBtwMentions(raw,eventAppId){
  if(!Array.isArray(raw))return [];
  const out=[];
  for(const item of raw.slice(0,20)){
    if(!item||typeof item!=='object'||Array.isArray(item))continue;
    const rawOpenid=typeof item.memberOpenid==='string'?item.memberOpenid:(typeof item.member_openid==='string'?item.member_openid:'');
    const memberOpenid=BTW_ID_RE.test(rawOpenid)?rawOpenid:'';
    const rawId=typeof item.id==='string'?item.id:(typeof item.id==='number'&&Number.isSafeInteger(item.id)?String(item.id):'');
    const id=BTW_ID_RE.test(rawId)?rawId:'';
    const name=cleanBtwName(item.name);
    const isBot=item.isBot===true||item.bot===true,isYou=item.isYou===true||item.is_you===true;
    if(isBot||isYou)continue;
    if((memberOpenid&&memberOpenid===eventAppId)||(id&&id===eventAppId))continue;
    if(!memberOpenid&&!id&&!name)continue;
    out.push({...(memberOpenid?{memberOpenid}:{}),...(id?{id}:{}),...(name?{name}:{}),isBot:false,isYou:false});
  }
  return out;
}
function resolveBtwExact(members,targetName){
  const lower=targetName.toLowerCase();
  const levels=[
    m=>m.member_openid===targetName,
    m=>!!m.alias&&m.alias.toLowerCase()===lower,
    m=>!!m.observed_name&&m.observed_name.toLowerCase()===lower,
  ];
  for(const matches of levels){
    const found=members.filter(matches);
    if(!found.length)continue;
    const unique=[],seen=new Set();
    for(const m of found)if(!seen.has(m.member_openid)){seen.add(m.member_openid);unique.push(m);}
    if(unique.length>1)return btwAmbiguous(unique);
    return {ok:true,target:unique[0]};
  }
  return {ok:false,code:'BTW_TARGET_NOT_FOUND',message:`未找到目标成员「${targetName.slice(0,30)}」。请使用 @ 或本群已知成员昵称/备注。`};
}
function resolveBtwPrefix(members,rest,offset){
  const search=rest.slice(offset);
  let bestLen=0;const matches=[];
  for(const m of members){
    for(const [priority,value] of [[0,m.member_openid],[1,m.alias],[2,m.observed_name]]){
      if(!value)continue;
      const len=value.length;
      if(!len||search.length<len||search.slice(0,len).toLowerCase()!==value.toLowerCase()||!btwBoundary(search,len))continue;
      if(len>bestLen){bestLen=len;matches.length=0;}
      if(len===bestLen)matches.push({priority,member:m});
    }
  }
  if(!bestLen)return null;
  const bestPriority=Math.min(...matches.map(x=>x.priority));
  const unique=[],seen=new Set();
  for(const x of matches)if(x.priority===bestPriority&&!seen.has(x.member.member_openid)){seen.add(x.member.member_openid);unique.push(x.member);}
  if(unique.length>1)return btwAmbiguous(unique);
  return {ok:true,target:unique[0],consumed:offset+bestLen};
}
function parseQuotedBtwTarget(rest){
  let i=0;
  if(rest[i]==='@'){i++;while(rest[i]===' ')i++;}
  const quote=rest[i];
  if(quote!=='"'&&quote!=="'")return null;
  const end=rest.indexOf(quote,i+1);
  if(end<0)return {ok:false,code:'BTW_INVALID',message:'目标昵称引号未闭合；用法：/btw "昵称" 内容。'};
  let name=rest.slice(i+1,end).trim();
  if(name.startsWith('@'))name=name.slice(1).trim();
  if(!name)return {ok:false,code:'BTW_INVALID',message:'请提供目标成员昵称或 member_openid。'};
  if(!btwBoundary(rest,end+1))return {ok:false,code:'BTW_INVALID',message:'目标昵称后需使用空格或冒号分隔正文。'};
  return {ok:true,targetName:name,body:stripBtwSeparator(rest.slice(end+1))};
}
export function resolveBtwCommand({commandText,mentions=[],members=[],eventAppId='',hasImage=false}={}){
  if(typeof commandText!=='string'||!BTW_COMMAND_RE.test(commandText))return {ok:false,code:'BTW_INVALID',message:'不是有效的 /btw 指令。'};
  const rest=commandText.slice(4).trimStart();
  if(!rest||/^@\s*$/.test(rest))return {ok:false,code:'BTW_INVALID',message:'用法：/btw @成员 或群昵称 内容（可附图片）。'};
  const cleanMembers=members.map(normalizeBtwMember).filter(Boolean);
  const cleanMentions=cleanBtwMentions(mentions,eventAppId);
  const notFound=target=>({ok:false,code:'BTW_TARGET_NOT_FOUND',message:`未找到目标成员「${(target.name||'').slice(0,30)}」。请使用 @ 或本群已知成员昵称/备注。`});
  const finish=(target,body)=>{
    const trimmed=stripBtwSeparator(body).trim();
    if(!trimmed&&!hasImage)return {ok:false,code:'BTW_INVALID',message:'/btw 需要提供正文内容或图片。'};
    return {ok:true,target,body:trimmed};
  };
  const marker=/^<@!?([A-Za-z0-9_-]{1,160})>/.exec(rest);
  if(marker){
    const token=marker[1];
    if(token===eventAppId)return notFound({name:token});
    const mention=cleanMentions.find(m=>m.memberOpenid===token||m.id===token);
    const row=cleanMembers.find(m=>m.member_openid===token)||(mention&&cleanMembers.find(m=>m.member_openid===(mention.memberOpenid||mention.id)));
    if(!mention&&!row)return notFound({name:token});
    const target=row?{...row}: {member_openid:mention.memberOpenid||mention.id,name:mention.name||'',alias:'',observed_name:''};
    if(!BTW_ID_RE.test(target.member_openid)||target.member_openid===eventAppId)return notFound({name:token});
    return finish(target,rest.slice(marker[0].length));
  }
  if(rest.startsWith('@')&&cleanMentions.length){
    const matches=[];
    for(const mn of cleanMentions){
      const targetId=mn.memberOpenid||mn.id;
      if(!targetId||targetId===eventAppId)continue;
      for(const token of new Set([mn.name,mn.memberOpenid,mn.id].filter(Boolean))){
        const prefix='@'+token;
        if(rest.length>=prefix.length&&rest.slice(0,prefix.length).toLowerCase()===prefix.toLowerCase()&&btwBoundary(rest,prefix.length))matches.push({len:token.length,prefixLen:prefix.length,mention:mn,targetId});
      }
    }
    if(matches.length){
      const maxLen=Math.max(...matches.map(x=>x.len));
      const best=matches.filter(x=>x.len===maxLen);
      const unique=[],seen=new Set();
      for(const x of best)if(!seen.has(x.targetId)){seen.add(x.targetId);unique.push(x);}
      if(unique.length>1)return btwAmbiguous(unique.map(x=>{const row=cleanMembers.find(m=>m.member_openid===x.targetId);return row||{member_openid:x.targetId,name:x.mention.name||'',alias:'',observed_name:''};}));
      const chosen=unique[0],row=cleanMembers.find(m=>m.member_openid===chosen.targetId);
      const target=row?{...row}:{member_openid:chosen.targetId,name:chosen.mention.name||'',alias:'',observed_name:''};
      return finish(target,rest.slice(chosen.prefixLen));
    }
  }
  const quoted=parseQuotedBtwTarget(rest);
  if(quoted){
    if(!quoted.ok)return quoted;
    const exact=resolveBtwExact(cleanMembers,quoted.targetName);
    if(!exact.ok)return exact;
    if(exact.target.member_openid===eventAppId)return notFound({name:quoted.targetName});
    return finish(exact.target,quoted.body);
  }
  const offset=rest.startsWith('@')?1:0;
  const prefix=resolveBtwPrefix(cleanMembers,rest,offset);
  if(!prefix||!prefix.ok)return prefix||{ok:false,code:'BTW_TARGET_NOT_FOUND',message:`未找到目标成员「${rest.slice(0,30)}」。请使用 @ 或本群已知成员昵称/备注。`};
  if(prefix.target.member_openid===eventAppId)return notFound({name:prefix.target.member_openid});
  return finish(prefix.target,rest.slice(prefix.consumed));
}
const DONE=new Set(['replied','failed','cancelled','expired','no_reply','uncertain']);
const SEND_STATES=new Set(['replying','proactive_sending']);
const STATES=new Set([...DONE,'queued','sending','waiting','replying','reply_rejected','proactive_sending']);
const identifier=x=>typeof x==='string'&&x.length>0&&x.length<=256;
const MESSAGE_ID_MAX=512;
const messageIdValid=x=>typeof x==='string'&&x.trim().length>0&&x.length<=MESSAGE_ID_MAX;
const CHAT_ID_RE=/^[A-Za-z0-9_-]{1,160}$/;
// Preserve legacy conversation keys for groups that have not enabled quiet mode.
const groupKey=g=>JSON.stringify(g?.quiet?[g.projectId,g.route,true,g.quietPermission,g.quietGrant||'']:[g?.projectId,g?.route]);
const privateKey=p=>JSON.stringify([p?.enabled===true,p?.projectId||'',p?.route||null,p?.quiet===true,p?.quietPermission||'follow',p?.quietGrant||'']);
// A stored send intent carries either trimmed text or a count of prepared media.
const sendContent=j=>(typeof j.finalText==='string'&&j.finalText.trim().length>0)||(Number.isSafeInteger(j.finalMediaCount)&&j.finalMediaCount>0);
function validateCurrentState(d){
  if(!Array.isArray(d.histories)||d.histories.length>80||new Set(d.jobs.map(j=>j?.id)).size!==d.jobs.length)throw fault('STATE_INVALID','会话或请求身份损坏。');
  for(const j of d.jobs){
    if(!j||!identifier(j.id)||!STATES.has(j.state)||!Number.isSafeInteger(j.createdAt)||j.createdAt<0||j.taskId!==undefined&&!identifier(j.taskId)||j.errorDetail!==undefined&&(typeof j.errorDetail!=='string'||j.errorDetail.length>300)||j.finalFingerprint!==undefined&&!/^[a-f0-9]{64}$/.test(j.finalFingerprint)||j.finalCatalogKey!==undefined&&!/^[a-f0-9]{64}$/.test(j.finalCatalogKey)||j.finalText!==undefined&&(typeof j.finalText!=='string'||!j.finalText.trim()||j.finalText.length>1800)||j.finalMediaCount!==undefined&&(!Number.isSafeInteger(j.finalMediaCount)||j.finalMediaCount<0||j.finalMediaCount>4)||j.memberObserved!==undefined&&typeof j.memberObserved!=='boolean'||j.commandCommitted!==undefined&&typeof j.commandCommitted!=='boolean'||j.btw!==undefined&&typeof j.btw!=='boolean'||j.actorSenderId!==undefined&&!identifier(j.actorSenderId))throw fault('STATE_INVALID','发送状态损坏，未覆盖或重放。');
    if(j.btw===true&&(j.chatType!=='group'||!identifier(j.actorSenderId)))throw fault('STATE_INVALID','请求身份损坏，未覆盖或重放。');
    if(!j.legacy&&(!identifier(j.appId)||!['group','c2c'].includes(j.chatType)||!identifier(j.senderId)||!messageIdValid(j.messageId)||(j.chatType==='group'&&!identifier(j.groupId))||(j.chatType==='c2c'&&j.groupId!==undefined)||typeof j.finalEligible!=='boolean'||j.finalEligible&&(!identifier(j.taskId)||!identifier(j.talkId))))throw fault('STATE_INVALID','原请求绑定损坏。');
    if(SEND_STATES.has(j.state)&&(!j.finalFingerprint||!sendContent(j)))throw fault('STATE_INVALID','发送意图不完整，未重放。');
  }
  for(const h of d.histories)if(!identifier(h.id)||typeof h.key!=='string'||h.key.length>16000||!Number.isSafeInteger(h.updatedAt)||h.updatedAt<0||h.taskId!==undefined&&!identifier(h.taskId)||h.chatType!==undefined&&!['group','c2c'].includes(h.chatType)||h.chatType==='c2c'&&!identifier(h.senderId)||h.chatType!=='c2c'&&h.groupId!==undefined&&!identifier(h.groupId))throw fault('STATE_INVALID','成员会话映射损坏。');
}
export function fault(code,message) {return Object.assign(new Error(message),{code});}
// Host messages may echo headers, request bodies or private paths. Keep only a
// recognized status and reason, never the free-form remainder of a response.
export function sanitizeErrorDetail(value) {
  if (typeof value !== 'string') return '';
  const text = value.slice(0, 512).replace(/\s+/g, ' ').trim();
  const status = /^(API error: |HTTP )([45]\d\d)\b(?: (upstream unreachable|Bad Gateway|Gateway Timeout|Service Unavailable|Internal Server Error|Too Many Requests|Unauthorized|Forbidden|Not Found|Bad Request|Request Timeout)\b)?/i.exec(text);
  if (status) return status[0];
  return /^(?:TypeError: )?(?:fetch failed|network error|connection refused|request timed out|IPC closed|ECONNRESET|ETIMEDOUT|ECONNREFUSED|ENOTFOUND)\b/i.exec(text)?.[0] || '';
}
function deliveryCode(code, unknown) {
  const value=typeof code==='string'?code.trim():'';
  return /^[A-Z][A-Z0-9_]{0,79}$/.test(value)?value:(unknown?'DELIVERY_UNCERTAIN':'DELIVERY_FAILED');
}
export function configFrom(raw={}) {return {idleMinutes:idleMinutesFrom(raw.idleMinutes),waitAttentionMinutes:waitAttentionMinutesFrom(raw.waitAttentionMinutes),appId:typeof raw.appId==='string'?raw.appId.trim():'',enabled:raw.enabled===true,sandbox:raw.sandbox===true,groupMode:'all',groups:groupsFrom(raw.groups),privateChat:privateChatFrom(raw.privateChat)};}
async function digest(value) {const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');}
export class BridgeController {
  constructor(host) {this.host=host;this.cfg=configFrom();this.jobs=[];this.groups=[];this.histories=[];this.connection='idle';this.connectionCode='';this.writeChain=Promise.resolve();this.receiving=Promise.resolve();this.pumping=false;this.targetFlight=null;this.runtimeGeneration=0;this.connectionEpoch=null;this.workerGateway=null;this.localGateway={filteredByReason:{},recentEvents:[]};}
  now(){return this.host.now?.()??Date.now();}
  updateGateway(gateway,epoch){if(epoch!==undefined&&epoch!==this.connectionEpoch)return;if(!gateway||typeof gateway!=='object')return;this.workerGateway=gateway;}
  recordLocalFilter(rawEventType,reason){const type=sanitizeEventType(rawEventType),safeReason=sanitizeReason(reason);bumpMap(this.localGateway.filteredByReason,safeReason);this.localGateway.recentEvents.push({at:this.now(),type:'controller_filtered',rawEventType:type,reason:safeReason});if(this.localGateway.recentEvents.length>MAX_RECENT_EVENTS)this.localGateway.recentEvents=this.localGateway.recentEvents.slice(-MAX_RECENT_EVENTS);}
  recordDeliveryFailure(j){
    const entry={at:this.now(),type:'delivery_failed',chatType:this.chatType(j),code:j.code||'DELIVERY_FAILED',beforeSend:!j.nativeSubmissionUnknown,...(j.errorDetail?{detail:j.errorDetail}:{})};
    this.localGateway.recentEvents.push(entry);
    if(this.localGateway.recentEvents.length>MAX_RECENT_EVENTS)this.localGateway.recentEvents=this.localGateway.recentEvents.slice(-MAX_RECENT_EVENTS);
    this.host.logError?.({botId:this.host.botId||'bot1',requestId:j.id,state:j.state,...entry});
  }
  snapshot(){return {version:PLUGIN_VERSION,connection:this.connection,connectionCode:this.connectionCode,config:this.cfg,groups:this.groups,conversationCount:this.histories.filter(h=>this.now()-h.updatedAt<this.cfg.idleMinutes*60000).length,gateway:mergeGatewaySnapshots(this.workerGateway,this.localGateway),jobs:this.jobs.filter(j=>j.finalEligible||j.state==='queued').concat(this.jobs.filter(j=>!j.finalEligible&&j.state!=='queued').slice(-24)).reverse().map(({id,chatType,groupId,senderId,imageCount,state,createdAt,code,errorDetail,slotReleased,finalEligible,taskId,runId,delivery,commandCommitted,btw,actorSenderId})=>{const type=chatType==='c2c'?'c2c':'group';return {id,chatType:type,groupId:type==='group'?groupId:undefined,userId:type==='c2c'?senderId:undefined,targetId:type==='c2c'?senderId:groupId,senderId,imageCount,state,createdAt,code,...(errorDetail?{errorDetail}:{}),...(commandCommitted===true?{commandCommitted:true}:{}),...(btw===true?{btw:true,actorSenderId}:{}),slotReleased,finalEligible,taskId,runId,delivery,mode:'member'};})};}
  changed(){this.host.changed?.(this.snapshot());}
  save(){
    // Prepared file_info entries stay in memory for the current send only and
    // never reach the state store.
    const jobs=this.jobs.map(({text,preview,questionContent,preparedMedia,priorSentItems,claim,commandDispatched,actorDisplayName,targetDisplayName,...j})=>j);
    const data=JSON.parse(JSON.stringify({schema:6,jobs,groups:this.groups,histories:this.histories}));
    const run=this.writeChain.then(()=>this.host.write(data));this.writeChain=run.catch(()=>{});return run;
  }
  async init(){
    const d=await this.host.read();if(!d){this.changed();return;}
    if(![1,2,3,5,6].includes(d.schema)||!Array.isArray(d.jobs)||!Array.isArray(d.groups)||d.jobs.length>200)throw fault('STATE_UNSUPPORTED','插件数据不兼容，未覆盖或重放。');
    this.jobs=d.jobs;this.groups=d.groups.slice(-40);
    if(d.schema===5||d.schema===6) {
      for(const j of this.jobs)if(j.chatType===undefined)j.chatType='group';
      for(const h of d.histories||[])if(h.chatType===undefined)h.chatType='group';
      validateCurrentState(d);
      this.histories=d.histories;
      for(const j of this.jobs) {
        if(j.errorDetail!==undefined){
          const detail=sanitizeErrorDetail(j.errorDetail);
          if(detail)j.errorDetail=detail;else delete j.errorDetail;
          if(j.code)j.code=deliveryCode(j.code,j.nativeSubmissionUnknown);
        }
        if(SEND_STATES.has(j.state)) {j.state='uncertain';j.code='QQ_SEND_UNCERTAIN';j.finalEligible=false;delete j.finalText;delete j.finalMediaCount;delete j.finalCatalogKey;}
        else if(j.state==='sending') {j.state='uncertain';j.code='DELIVERY_UNCERTAIN';j.finalEligible=false;j.nativeSubmissionUnknown=true;j.blockMember=true;delete j.finalMediaCount;delete j.finalCatalogKey;}
        else if(j.state==='reply_rejected') {j.state='failed';j.code='HOST_RESTARTED_BEFORE_FALLBACK';j.finalEligible=false;delete j.finalText;delete j.finalMediaCount;delete j.finalCatalogKey;}
        else if(j.state==='queued') {j.state='cancelled';j.code='HOST_RESTARTED';j.finalEligible=false;}
        else if(j.state==='waiting') {j.slotReleased=true;j.blockMember=false;j.code='HOST_RESTARTED_WAITING';}
      }
    } else {
      this.histories=[];
      for(const j of this.jobs) {j.chatType='group';j.legacy=true;j.finalEligible=false;if(!DONE.has(j.state)){j.state='uncertain';j.code='MIGRATED_LEGACY_REQUEST';}delete j.text;delete j.questionContent;delete j.preview;delete j.finalText;}
    }
    await this.save();this.changed();
  }
  allows(){return true;}
  matches(j){if(!this.cfg.enabled||j.appId!==this.cfg.appId||!!j.sandbox!==this.cfg.sandbox)return false;if(this.chatType(j)==='c2c')return privateAdmin(this.cfg.privateChat,j.senderId);if(j.btw===true)return groupBtwAdmin(this.groupConfig(j.groupId),j.actorSenderId);return true;}
  privateRevoked(j){return this.chatType(j)==='c2c'&&(!this.cfg.privateChat.enabled||!privateAdmin(this.cfg.privateChat,j.senderId));}
  btwRevoked(j){return j.btw===true&&!groupBtwAdmin(this.groupConfig(j.groupId),j.actorSenderId);}
  revokedCode(j){return this.btwRevoked(j)?'BTW_ADMIN_REVOKED':this.chatType(j)==='c2c'?(this.privateRevoked(j)?'PRIVATE_ADMIN_REVOKED':'CONFIG_CHANGED'):'CONFIG_CHANGED';}
  revokedMessage(j){return this.btwRevoked(j)?'管理员 /btw 授权已撤销，未发送。':this.chatType(j)==='c2c'?(this.privateRevoked(j)?'私聊 Admin 授权已撤销，未发送。':'原机器人已暂停或更换，未发送。'):'原机器人配置已改变，未发送。';}
  groupConfig(id){return this.cfg.groups.find(g=>g.groupOpenid===id);}
  chatType(j){return j.chatType==='c2c'?'c2c':'group';}
  configKeyFor(j){return this.chatType(j)==='c2c'?privateKey(this.cfg.privateChat):groupKey(this.groupConfig(j.groupId));}
  conversationKey(j){return this.chatType(j)==='c2c'?JSON.stringify([this.host.botId||'bot1',j.appId,!!j.sandbox,'c2c',j.senderId,j.configKey]):JSON.stringify([this.host.botId||'bot1',j.appId,!!j.sandbox,j.groupId,j.senderId,j.configKey]);}
  bindTalk(j){
    const key=this.conversationKey(j), now=this.now(), idleMs=this.cfg.idleMinutes*60000;
    let h=this.histories.findLast(h=>h.key===key);
    if(!h||now-h.updatedAt>=idleMs||this.jobs.some(x=>x.talkId===h.id&&x.nativeSubmissionUnknown)){
      // Retire the old routing entry, not the previous task or its QQ requests.
      const remaining=this.histories.filter(h=>h.key!==key&&(now-h.updatedAt<idleMs||this.jobs.some(j=>j.talkId===h.id&&j.finalEligible)));
      if(remaining.length>=80)throw fault('SESSION_LIMIT','连续会话已满，未创建任务；请结束闲置会话。');
      h={id:crypto.randomUUID(),key,chatType:this.chatType(j),appId:j.appId,sandbox:!!j.sandbox,groupId:this.chatType(j)==='group'?j.groupId:undefined,senderId:j.senderId,updatedAt:now,accepted:false};
      this.histories=[...remaining,h];
    }
    j.talkId=h.id;return h;
  }
  activeBtwTargetTalk(j){
    const key=this.conversationKey(j),now=this.now(),idleMs=this.cfg.idleMinutes*60000;
    const h=this.histories.findLast(h=>h.key===key&&typeof h.taskId==='string'&&!!h.taskId
      &&!this.jobs.some(x=>x.talkId===h.id&&x.nativeSubmissionUnknown)
      &&(now-h.updatedAt<idleMs||this.jobs.some(x=>x.talkId===h.id&&x.finalEligible)));
    return h||null;
  }
  hasActiveTargetSession(j){
    const sameTarget=x=>x!==j&&this.chatType(x)==='group'&&x.appId===j.appId&&!!x.sandbox===!!j.sandbox&&x.groupId===j.groupId&&x.senderId===j.senderId&&x.configKey===j.configKey&&['queued','sending'].includes(x.state);
    const pendingReset=this.jobs.some(x=>sameTarget(x)&&x.newSession===true&&!x.text&&!x.imageCount);
    if(!pendingReset&&this.activeBtwTargetTalk(j))return true;
    return this.jobs.some(x=>sameTarget(x)&&!(x.newSession===true&&!x.text&&!x.imageCount));
  }
  talkFor(j){return this.histories.find(h=>h.id===j.talkId);}
  isPrivateAdmin(senderId){return privateAdmin(this.cfg.privateChat,senderId);}
  historyIdentity(h){
    if(h.appId!==undefined&&h.sandbox!==undefined)return {appId:h.appId,sandbox:!!h.sandbox};
    try{const key=JSON.parse(h.key);if(Array.isArray(key)&&typeof key[1]==='string'&&typeof key[2]==='boolean')return {appId:key[1],sandbox:key[2]};}catch{}
    return null;
  }
  taskScope(taskId){
    if(!this.cfg.enabled)return null;
    const job=this.jobs.find(j=>j.taskId===taskId&&j.chatType==='c2c');
    if(job&&this.matches(job))return {kind:'private-admin',botId:this.host.botId||'bot1',senderId:job.senderId,taskId};
    const hist=this.histories.find(h=>h.taskId===taskId&&h.chatType==='c2c');
    if(hist){const id=this.historyIdentity(hist);if(id&&id.appId===this.cfg.appId&&!!id.sandbox===!!this.cfg.sandbox&&privateAdmin(this.cfg.privateChat,hist.senderId))return {kind:'private-admin',botId:this.host.botId||'bot1',senderId:hist.senderId,taskId};}
    return null;
  }
  taskIdentity(taskId){
    const job=this.jobs.find(j=>j.taskId===taskId&&j.chatType==='c2c');
    if(job)return {appId:job.appId,sandbox:!!job.sandbox,senderId:job.senderId};
    const hist=this.histories.find(h=>h.taskId===taskId&&h.chatType==='c2c');
    if(!hist)return null;
    const id=this.historyIdentity(hist);
    return id?{...id,senderId:hist.senderId}:null;
  }
  async endGroupSession(groupOpenid){
    if(typeof groupOpenid!=='string'||!CHAT_ID_RE.test(groupOpenid))throw fault('INVALID_GROUP_MESSAGE','群标识无效。');
    const before=this.histories.length;
    this.histories=this.histories.filter(h=>h.chatType==='c2c'||h.groupId!==groupOpenid);
    let queued_failed=0;
    for(const j of this.jobs)if(j.state==='queued'&&j.chatType!=='c2c'&&j.groupId===groupOpenid){j.state='failed';j.code='SESSION_UNAVAILABLE';delete j.text;queued_failed++;}
    await this.save();this.changed();await this.pump();
    return {bot_id:this.host.botId||'bot1',group_openid:groupOpenid,ended:before-this.histories.length,queued_failed};
  }
  async configure(raw,reconnect=false){
    const old=this.cfg;this.cfg=configFrom(raw);const generation=++this.runtimeGeneration;
    for(const j of this.jobs)if(!this.matches(j)&&!DONE.has(j.state)&&!j.commandDispatched){j.state='cancelled';j.code=this.revokedCode(j);j.finalEligible=false;delete j.finalText;delete j.text;delete j.actorDisplayName;delete j.targetDisplayName;}
    await this.save();if(generation!==this.runtimeGeneration)return this.snapshot();
    if(!this.cfg.enabled||!/^[0-9]{4,30}$/.test(this.cfg.appId)) {
      try{if(old.enabled||this.connectionEpoch)await this.host.node('qq/disconnect',{});this.connectionEpoch=null;this.connection=this.cfg.enabled?'needs_config':'idle';this.connectionCode=this.cfg.enabled?'CONFIG_REQUIRED':'';}catch(e){this.connection='error';this.connectionCode=e.code||'NODE_REQUEST_FAILED';}
    } else if(reconnect||!old.enabled||old.appId!==this.cfg.appId||old.sandbox!==this.cfg.sandbox||this.connection!=='connected'){
      this.connection='connecting';this.connectionCode='';this.changed();
      try{await this.host.defaultSupport?.();if(generation!==this.runtimeGeneration)return this.snapshot();this.connectionEpoch=this.now()+':'+generation;await this.host.node('qq/connect',{appId:this.cfg.appId,sandbox:this.cfg.sandbox,epoch:this.connectionEpoch});}
      catch(e){if(generation===this.runtimeGeneration){this.connection=['QQ_SECRET_REQUIRED','PERMISSION_DENIED','HOST_UNSUPPORTED'].includes(e.code)?'needs_config':'error';this.connectionCode=e.code||'CONNECT_FAILED';}}
    }
    this.changed();await this.pump();return this.snapshot();
  }
  receive(m){const run=this.receiving.then(()=>this.accept(m));this.receiving=run.catch(()=>{});return run;}
  async acceptGroupBtw(m,ctx){
    const {cfg,id,messageAt,commandText,imageCount,eventAppId,eventSandbox,cmdEpoch,stillCurrent,recordObserved,eventRawType}=ctx;
    const groupStillConfigured=()=>{const latest=this.groupConfig(m.groupId);return !!latest?.projectId&&!!latest.route;};
    recordObserved();
    const msgIdx=typeof m.msgIdx==='string'&&m.msgIdx.trim()&&m.msgIdx.length<=256?m.msgIdx:undefined;
    const reject=async(code,message)=>{
      if(!stillCurrent()||!groupStillConfigured()){this.recordLocalFilter(eventRawType,'config_changed_mid_accept');this.changed();return;}
      const j={id,chatType:'group',appId:eventAppId,sandbox:eventSandbox,groupId:m.groupId,messageId:m.messageId,senderId:m.senderId,msgIdx,createdAt:messageAt,imageCount:0,state:'failed',code,delivery:'passive',finalEligible:false,memberObserved:true};
      const text=typeof message==='string'?message.trim().slice(0,1800):'';
      if(!text){this.jobs.push(j);await this.save();this.changed();return;}
      if(this.connection!=='connected'||!this.matches(j)){this.jobs.push(j);await this.save();this.changed();return;}
      j.state='replying';j.finalText=text;j.finalFingerprint=await digest(text);
      if(!stillCurrent()||!groupStillConfigured()){this.recordLocalFilter(eventRawType,'config_changed_mid_accept');this.changed();return;}
      this.jobs.push(j);await this.save();this.changed();
      if(!stillCurrent()||this.connection!=='connected'||!this.matches(j)||!groupStillConfigured()){
        j.state='failed';j.code=this.connection!=='connected'?'QQ_NOT_CONNECTED':'CONFIG_CHANGED';delete j.finalText;delete j.finalFingerprint;await this.save();this.changed();return;
      }
      j.commandDispatched=true;
      try{
        const res=await this.host.node('qq/command-reply',{appId:j.appId,sandbox:j.sandbox,epoch:cmdEpoch,chatType:'group',groupId:j.groupId,senderId:j.senderId,messageId:j.messageId,msgIdx:j.msgIdx,text:j.finalText});
        if(res?.sent===true){j.state='replied';if(typeof res.messageId==='string'&&res.messageId)j.replyId=res.messageId;}
        else if(res?.outcome==='rejected'){j.state='failed';j.code=res.code||'QQ_COMMAND_REJECTED';}
        else{j.state='uncertain';j.code=res?.code||'QQ_SEND_UNCERTAIN';}
      }catch(e){
        j.state=['QQ_NOT_CONNECTED','INVALID_REPLY'].includes(e?.code)?'failed':'uncertain';
        j.code=e?.code||'QQ_SEND_UNCERTAIN';
      }finally{delete j.commandDispatched;}
      delete j.finalText;delete j.finalFingerprint;
      await this.save();this.changed();
    };
    if(!groupBtwAdmin(cfg,m.senderId)){await reject('BTW_FORBIDDEN','你不在本群 /btw 管理员白名单中，无权切入其他成员会话。');return;}
    if(m.hasAttachments&&(!imageCount||m.attachmentCode)){await reject(m.attachmentCode||'QUESTION_CONTENT_INVALID','图片附件无效或格式不受支持，/btw 未执行。');return;}
    if(typeof m.text==='string'&&m.text.length>12000){await reject('BTW_INVALID','/btw 消息过长，未执行。');return;}
    let members=[];
    try{if(typeof this.host.btwMembers==='function')members=await this.host.btwMembers({botId:this.host.botId||'bot1',groupId:m.groupId,appId:eventAppId,sandbox:eventSandbox})||[];}catch{members=[];}
    if(!stillCurrent()||!groupStillConfigured()){this.recordLocalFilter(eventRawType,'config_changed_mid_accept');this.changed();return;}
    const resolved=resolveBtwCommand({commandText,mentions:Array.isArray(m.mentions)?m.mentions:[],members,eventAppId,hasImage:imageCount>0});
    if(!resolved.ok){await reject(resolved.code,resolved.message);return;}
    const target=resolved.target,targetDisplay=target.name||target.alias||target.observed_name||'';
    const actorRow=members.find(item=>item&&item.member_openid===m.senderId);
    const actorDisplay=cleanBtwName(m.senderName)||cleanBtwName(actorRow?.name)||'';
    const job={id,chatType:'group',appId:eventAppId,sandbox:eventSandbox,groupId:m.groupId,messageId:m.messageId,senderId:target.member_openid,msgIdx,createdAt:messageAt,imageCount,text:resolved.body,btw:true,actorSenderId:m.senderId,...(actorDisplay?{actorDisplayName:actorDisplay}:{}),...(targetDisplay?{targetDisplayName:targetDisplay}:{}),state:'queued',finalEligible:false,memberObserved:false,projectId:cfg.projectId,route:cfg.route,quiet:cfg.quiet,quietPermission:cfg.quietPermission,...(cfg.quietGrant?{quietGrant:cfg.quietGrant}:{}),configKey:groupKey(cfg)};
    if(!this.hasActiveTargetSession(job)){await reject('BTW_NO_ACTIVE_SESSION','目标成员当前没有活跃会话，无法切入。');return;}
    if(this.jobs.filter(x=>['queued','sending'].includes(x.state)).length>=12){await reject('QUEUE_FULL','当前排队消息较多，请稍后再试。');return;}
    this.jobs.push(job);await this.save();this.changed();await this.pump();
  }
  async accept(m){
    if(!this.cfg.enabled){this.recordLocalFilter(m?.rawEventType,'bot_disabled');this.changed();return;}
    if(m.appId!==this.cfg.appId){this.recordLocalFilter(m?.rawEventType,'app_id_mismatch');this.changed();return;}
    if(m.sandbox!==undefined&&!!m.sandbox!==!!this.cfg.sandbox){this.recordLocalFilter(m?.rawEventType,'sandbox_mismatch');this.changed();return;}
    if(m.epoch!==undefined&&this.connectionEpoch!==null&&m.epoch!==this.connectionEpoch){this.recordLocalFilter(m?.rawEventType,'epoch_mismatch');this.changed();return;}
    if(m.senderIsBot){this.recordLocalFilter(m?.rawEventType,'sender_is_bot');this.changed();return;}
    if(m.kind==='c2c'){await this.acceptPrivate(m);return;}
    if(m.kind!=='group'){this.recordLocalFilter(m?.rawEventType,'non_group');this.changed();return;}
    if(m.rawEventType!=='GROUP_AT_MESSAGE_CREATE'){this.recordLocalFilter(m?.rawEventType,'unsupported_event_type');this.changed();return;}
    if(!messageIdValid(m.messageId)||![m.groupId,m.senderId].every(x=>typeof x==='string'&&x.length>0&&x.length<=160)){this.recordLocalFilter(m.rawEventType,'invalid_identifiers');this.changed();return;}
    const messageAt=Date.parse(m.timestamp);
    if(!Number.isFinite(messageAt)||messageAt<this.now()-86400000||messageAt>this.now()+60000){this.recordLocalFilter(m.rawEventType,'event_time_invalid');this.connectionCode='EVENT_TIME_INVALID';this.changed();return;}
    const eventAppId=m.appId,eventSandbox=m.sandbox!==undefined?!!m.sandbox:!!this.cfg.sandbox,eventEpoch=m.epoch,cmdEpoch=eventEpoch!==undefined?eventEpoch:this.connectionEpoch,runtimeGen=this.runtimeGeneration;
    const stillCurrent=()=>this.cfg.enabled&&this.runtimeGeneration===runtimeGen&&this.cfg.appId===eventAppId&&!!this.cfg.sandbox===eventSandbox&&(cmdEpoch===null||this.connectionEpoch===cmdEpoch);
    this.jobs=this.jobs.filter(j=>j.finalEligible||j.state==='uncertain'||!DONE.has(j.state)||j.createdAt>=this.now()-86400000);
    const id='qq:'+await digest([this.host.botId||'bot1',eventAppId,eventSandbox,m.groupId,m.messageId]);
    if(!stillCurrent()){this.recordLocalFilter(m.rawEventType,'config_changed_mid_accept');this.changed();return;}
    // Keep identities rather than evicting unresolved or confirmed sends. At the
    // bounded limit fail closed; clearing history never releases an identity.
    if(this.jobs.some(j=>j.id===id)||this.jobs.some(j=>j.legacy&&j.appId===eventAppId&&j.messageId===m.messageId)){this.recordLocalFilter(m.rawEventType,'duplicate_message');this.changed();return;}
    const recordObserved=()=>{
      const isNewGroup=!this.groups.some(g=>g.id===m.groupId);
      if(isNewGroup){this.groups.push({id:m.groupId,firstSeenAt:this.now()});this.host.onGroupObserved?.(m.groupId);}
      this.groups=this.groups.slice(-40);
      if(typeof this.host.observeMember==='function')this.host.observeMember(m.groupId,m.senderId,typeof m.senderName==='string'?m.senderName:'',messageAt,{appId:eventAppId,sandbox:eventSandbox});
      else if(typeof m.senderName==='string'&&m.senderName.trim())this.host.observeName?.(m.groupId,m.senderId,m.senderName);
    };
    if(this.jobs.length>=200){recordObserved();this.recordLocalFilter(m.rawEventType,'inbox_full');this.connectionCode='INBOX_FULL';this.changed();await this.save();return;}
    const cfg=this.groupConfig(m.groupId),rawText=typeof m.text==='string'?m.text.trim():'';
    // QQ can include its own leading @ marker in the text of a trusted group-at event.
    const mention=/^<@!?(\d+)>/.exec(rawText);
    const commandText=mention?.[1]===eventAppId?rawText.slice(mention[0].length).trimStart():rawText;
    const imageCount=Number.isInteger(m.imageCount)&&m.imageCount>0&&m.imageCount<=4?m.imageCount:0;
    const parsedGroupCmd=parseGroupLocalCommand(commandText);
    const isSelfNameCmd=parsedGroupCmd?.kind==='set-self-name';
    const isDocCmd=parsedGroupCmd?.kind==='doc-list';
    const isConfiguredForCommand=isSelfNameCmd||isDocCmd?!!cfg?.projectId:(!!cfg?.projectId&&!!cfg.route);
    if(isConfiguredForCommand&&!isSelfNameCmd&&cfg.requireRealName!==false&&typeof this.host.checkRealName==='function'){
      const gate=await this.host.checkRealName({groupId:m.groupId,groupLabel:cfg.label||'',senderId:m.senderId,identity:{appId:eventAppId,sandbox:eventSandbox}});
      const groupStillReady=()=>{const latest=this.groupConfig(m.groupId);return isDocCmd?!!latest?.projectId:(!!latest?.projectId&&!!latest.route);};
      if(!stillCurrent()||!groupStillReady()){this.recordLocalFilter(m.rawEventType,'config_changed_mid_accept');this.changed();return;}
      if(gate&&gate.allowed===false){
        recordObserved();
        const gateCode=typeof gate.code==='string'&&/^[A-Z][A-Z0-9_]{0,79}$/.test(gate.code)?gate.code:'REAL_NAME_REQUIRED';
        this.recordLocalFilter(m.rawEventType,gateCode.toLowerCase());
        const gateText=typeof gate.message==='string'?gate.message.trim().slice(0,1800):'';
        const msgIdx=typeof m.msgIdx==='string'&&m.msgIdx.trim()&&m.msgIdx.length<=256?m.msgIdx:undefined;
        const j={id,chatType:'group',appId:eventAppId,sandbox:eventSandbox,groupId:m.groupId,messageId:m.messageId,senderId:m.senderId,msgIdx,createdAt:messageAt,imageCount:0,state:'failed',code:gateCode,delivery:'passive',finalEligible:false,memberObserved:true};
        if(!gateText||this.connection!=='connected'||!this.matches(j)){
          if(gateText&&this.connection!=='connected')j.code='QQ_NOT_CONNECTED';
          this.jobs.push(j);await this.save();this.changed();return;
        }
        j.state='replying';j.finalText=gateText;j.finalFingerprint=await digest(gateText);
        if(!stillCurrent()||!groupStillReady()){this.recordLocalFilter(m.rawEventType,'config_changed_mid_accept');this.changed();return;}
        this.jobs.push(j);await this.save();this.changed();
        if(!stillCurrent()||this.connection!=='connected'||!this.matches(j)||!groupStillReady()){
          j.state='failed';j.code=this.connection!=='connected'?'QQ_NOT_CONNECTED':'CONFIG_CHANGED';delete j.finalText;delete j.finalFingerprint;await this.save();this.changed();return;
        }
        j.commandDispatched=true;
        try{
          const res=await this.host.node('qq/command-reply',{appId:j.appId,sandbox:j.sandbox,epoch:cmdEpoch,chatType:'group',groupId:j.groupId,senderId:j.senderId,messageId:j.messageId,msgIdx:j.msgIdx,text:j.finalText});
          if(res?.sent===true){j.state='replied';j.code=gateCode;if(typeof res.messageId==='string'&&res.messageId)j.replyId=res.messageId;}
          else if(res?.outcome==='rejected'){j.state='failed';j.code=res.code||'QQ_COMMAND_REJECTED';}
          else{j.state='uncertain';j.code=res?.code||'QQ_SEND_UNCERTAIN';}
        }catch(e){
          j.state=['QQ_NOT_CONNECTED','INVALID_REPLY'].includes(e?.code)?'failed':'uncertain';
          j.code=e?.code||'QQ_SEND_UNCERTAIN';
        }finally{delete j.commandDispatched;}
        delete j.finalText;delete j.finalFingerprint;
        await this.save();this.changed();
        return;
      }
    }
    if(cfg?.projectId&&cfg.route&&BTW_COMMAND_RE.test(commandText)){
      await this.acceptGroupBtw(m,{cfg,id,messageAt,commandText,imageCount,eventAppId,eventSandbox,cmdEpoch,stillCurrent,recordObserved,eventRawType:m.rawEventType});
      return;
    }
    const localCmd=isDocCmd
      ?(cfg?.projectId?(m.hasAttachments||imageCount?{kind:'doc-invalid-media'}:parsedGroupCmd):null)
      :isSelfNameCmd
        ?(cfg?.projectId?(m.hasAttachments||imageCount?{kind:'set-self-name-invalid-media'}:parsedGroupCmd):null)
        :(cfg?.projectId&&cfg.route&&!m.hasAttachments&&!imageCount?parsedGroupCmd:null);
    if(localCmd&&typeof this.host.handleGroupCommand==='function'){
      const code=localCmd.kind==='usage-forbidden'?'USAGE_ADMIN_ONLY':localCmd.kind==='set-self-name'||localCmd.kind==='set-self-name-invalid-media'?'MEMBER_ALIAS_UPDATED':localCmd.kind==='lan-files'?'LAN_FILES_QUERY':localCmd.kind==='doc-list'||localCmd.kind==='doc-invalid-media'?'DOC_STATUS_QUERY':'USAGE_QUERY';
      const replySpec=await this.host.handleGroupCommand(localCmd,{groupId:m.groupId,groupLabel:cfg.label||'',senderId:m.senderId,commandId:id,identity:{appId:eventAppId,sandbox:eventSandbox},requireRealName:cfg.requireRealName!==false});
      const groupStillConfigured=()=>{const latest=this.groupConfig(m.groupId);return localCmd.kind==='doc-list'||localCmd.kind==='doc-invalid-media'||localCmd.kind==='set-self-name'||localCmd.kind==='set-self-name-invalid-media'?!!latest?.projectId:(!!latest?.projectId&&!!latest.route);};
      if(!stillCurrent()||!groupStillConfigured()){this.recordLocalFilter(m.rawEventType,'config_changed_mid_accept');this.changed();return;}
      const replyText=typeof replySpec==='string'?replySpec.trim():typeof replySpec?.text==='string'?replySpec.text.trim():'';
      const fallbackText=typeof replySpec==='object'&&typeof replySpec?.fallbackText==='string'?replySpec.fallbackText.trim():'';
      const commitFn=typeof replySpec==='object'&&typeof replySpec?.commit==='function'?replySpec.commit:null;
      const j={id,chatType:'group',appId:eventAppId,sandbox:eventSandbox,groupId:m.groupId,messageId:m.messageId,senderId:m.senderId,msgIdx:typeof m.msgIdx==='string'&&m.msgIdx.trim()&&m.msgIdx.length<=256?m.msgIdx:undefined,createdAt:messageAt,imageCount:0,state:'failed',code,delivery:'passive',finalEligible:false,memberObserved:false};
      if(!replyText){recordObserved();j.memberObserved=true;this.jobs.push(j);await this.save();this.changed();return;}
      if(this.connection!=='connected'||!this.matches(j)){j.code='QQ_NOT_CONNECTED';this.jobs.push(j);await this.save();this.changed();return;}
      j.state='replying';j.finalText=replyText.slice(0,1800);j.finalFingerprint=await digest(j.finalText);
      if(!stillCurrent()||!groupStillConfigured()){this.recordLocalFilter(m.rawEventType,'config_changed_mid_accept');this.changed();return;}
      this.jobs.push(j);await this.save();this.changed();
      const applyCommit=async()=>{
        if(!stillCurrent()||this.connection!=='connected'||!this.matches(j)||!groupStillConfigured())return false;
        if(commitFn){
          await commitFn();
          j.commandCommitted=true;
          if(!stillCurrent()||this.connection!=='connected'||!this.matches(j)||!groupStillConfigured())return true;
        }
        recordObserved();
        j.memberObserved=true;
        return true;
      };
      const committed=await (typeof this.host.serializeWithConfig==='function'?this.host.serializeWithConfig(applyCommit):applyCommit());
      if(!committed){
        j.state='cancelled';j.code='CONFIG_CHANGED';delete j.finalText;delete j.finalFingerprint;
        await this.save();this.changed();return;
      }
      if(!stillCurrent()||this.connection!=='connected'||!this.matches(j)||!groupStillConfigured()){
        j.state='failed';j.code=this.connection!=='connected'?'QQ_NOT_CONNECTED':'CONFIG_CHANGED';delete j.finalText;delete j.finalFingerprint;
        await this.save();if(j.commandCommitted)this.host.confirmCommittedCommand?.(j.id);this.changed();return;
      }
      j.commandDispatched=true;
      try{
        const res=await this.host.node('qq/command-reply',{appId:j.appId,sandbox:j.sandbox,epoch:cmdEpoch,chatType:'group',groupId:j.groupId,senderId:j.senderId,messageId:j.messageId,msgIdx:j.msgIdx,text:j.finalText,...(fallbackText?{fallbackText:fallbackText.slice(0,1800)}:{})});
        if(res?.sent===true){j.state='replied';j.code=code;if(typeof res.messageId==='string'&&res.messageId)j.replyId=res.messageId;}
        else if(res?.outcome==='rejected'){j.state='failed';j.code=res.code||'QQ_COMMAND_REJECTED';}
        else{j.state='uncertain';j.code=res?.code||'QQ_SEND_UNCERTAIN';}
      }catch(e){
        j.state=['QQ_NOT_CONNECTED','INVALID_REPLY'].includes(e?.code)?'failed':'uncertain';
        j.code=e?.code||'QQ_SEND_UNCERTAIN';
      }finally{delete j.commandDispatched;}
      delete j.finalText;delete j.finalFingerprint;
      await this.save();if(j.commandCommitted)this.host.confirmCommittedCommand?.(j.id);this.changed();
      return;
    }
    recordObserved();
    const newSession=/^\/new(?:\s|$)/.test(commandText);
    const text=newSession?commandText.slice(4).trim():rawText;
    const j={id,chatType:'group',appId:eventAppId,sandbox:eventSandbox,groupId:m.groupId,messageId:m.messageId,senderId:m.senderId,msgIdx:typeof m.msgIdx==='string'&&m.msgIdx.trim()&&m.msgIdx.length<=256?m.msgIdx:undefined,createdAt:messageAt,imageCount,text,...newSession?{newSession}: {},state:'queued',finalEligible:false,...cfg?{projectId:cfg.projectId,route:cfg.route,quiet:cfg.quiet,quietPermission:cfg.quietPermission,...cfg.quietGrant?{quietGrant:cfg.quietGrant}:{},configKey:groupKey(cfg)}:{}};
    if(!cfg?.projectId||!cfg.route){j.state='failed';j.code='GROUP_CONFIG_REQUIRED';this.recordLocalFilter(m.rawEventType,'group_config_required');}
    else if((!newSession&&!text&&!imageCount)||rawText.length>12000||(m.hasAttachments&&(!imageCount||m.attachmentCode))){j.state='failed';j.code=m.attachmentCode||'QUESTION_CONTENT_INVALID';this.recordLocalFilter(m.rawEventType,j.code.toLowerCase());}
    else if(this.jobs.filter(j=>['queued','sending'].includes(j.state)).length>=12){j.state='failed';j.code='QUEUE_FULL';this.recordLocalFilter(m.rawEventType,'queue_full');}
    this.jobs.push(j);await this.save();this.changed();await this.pump();
  }
  async acceptPrivate(m){
    if(!this.cfg.enabled){this.recordLocalFilter(m?.rawEventType,'bot_disabled');this.changed();return;}
    if(m.appId!==this.cfg.appId){this.recordLocalFilter(m?.rawEventType,'app_id_mismatch');this.changed();return;}
    if(m.sandbox!==undefined&&!!m.sandbox!==!!this.cfg.sandbox){this.recordLocalFilter(m?.rawEventType,'sandbox_mismatch');this.changed();return;}
    if(m.epoch!==undefined&&this.connectionEpoch!==null&&m.epoch!==this.connectionEpoch){this.recordLocalFilter(m?.rawEventType,'epoch_mismatch');this.changed();return;}
    if(m.senderIsBot){this.recordLocalFilter(m?.rawEventType,'sender_is_bot');this.changed();return;}
    if(m.rawEventType!=='C2C_MESSAGE_CREATE'){this.recordLocalFilter(m?.rawEventType,'unsupported_event_type');this.changed();return;}
    if(!messageIdValid(m.messageId)||typeof m.senderId!=='string'||!CHAT_ID_RE.test(m.senderId)){this.recordLocalFilter(m.rawEventType,'invalid_identifiers');this.changed();return;}
    if(!this.cfg.privateChat.enabled){this.recordLocalFilter(m.rawEventType,'private_chat_disabled');this.changed();return;}
    if(!privateAdmin(this.cfg.privateChat,m.senderId)){this.recordLocalFilter(m.rawEventType,'private_admin_denied');this.changed();return;}
    const messageAt=Date.parse(m.timestamp);
    if(!Number.isFinite(messageAt)||messageAt<this.now()-86400000||messageAt>this.now()+60000){this.recordLocalFilter(m.rawEventType,'event_time_invalid');this.connectionCode='EVENT_TIME_INVALID';this.changed();return;}
    const eventAppId=m.appId,eventSandbox=m.sandbox!==undefined?!!m.sandbox:!!this.cfg.sandbox,eventEpoch=m.epoch,cmdEpoch=eventEpoch!==undefined?eventEpoch:this.connectionEpoch,runtimeGen=this.runtimeGeneration;
    const stillCurrent=()=>this.cfg.enabled&&this.runtimeGeneration===runtimeGen&&this.cfg.appId===eventAppId&&!!this.cfg.sandbox===eventSandbox&&this.cfg.privateChat.enabled&&privateAdmin(this.cfg.privateChat,m.senderId)&&(cmdEpoch===null||this.connectionEpoch===cmdEpoch);
    this.jobs=this.jobs.filter(j=>j.finalEligible||j.state==='uncertain'||!DONE.has(j.state)||j.createdAt>=this.now()-86400000);
    const id='qq:'+await digest([this.host.botId||'bot1',eventAppId,eventSandbox,'c2c',m.senderId,m.messageId]);
    if(!stillCurrent()){this.recordLocalFilter(m.rawEventType,'config_changed_mid_accept');this.changed();return;}
    if(this.jobs.some(j=>j.id===id)){this.recordLocalFilter(m.rawEventType,'duplicate_message');this.changed();return;}
    if(this.jobs.length>=200){this.recordLocalFilter(m.rawEventType,'inbox_full');this.connectionCode='INBOX_FULL';this.changed();await this.save();return;}
    const pc=this.cfg.privateChat,rawText=typeof m.text==='string'?m.text.trim():'';
    const imageCount=Number.isInteger(m.imageCount)&&m.imageCount>0&&m.imageCount<=4?m.imageCount:0;
    const parsedAdminCmd=parseAdminLocalCommand(rawText);
    const localCmd=parsedAdminCmd?.kind==='doc-list'
      ?(m.hasAttachments||imageCount?{kind:'doc-invalid-media'}:parsedAdminCmd)
      :(!m.hasAttachments&&!imageCount?parsedAdminCmd:null);
    if(localCmd&&typeof this.host.handleAdminCommand==='function'){
      const code=localCmd.kind==='set-member-name'?'MEMBER_ALIAS_UPDATED':localCmd.kind==='doc-list'||localCmd.kind==='doc-invalid-media'?'ADMIN_DOC_QUERY':'ADMIN_USAGE_QUERY';
      const replySpec=await this.host.handleAdminCommand(localCmd,{senderId:m.senderId,commandId:id,identity:{appId:eventAppId,sandbox:eventSandbox}});
      if(!stillCurrent()){this.recordLocalFilter(m.rawEventType,'config_changed_mid_accept');this.changed();return;}
      const replyText=typeof replySpec==='string'?replySpec.trim():typeof replySpec?.text==='string'?replySpec.text.trim():'';
      const commitFn=typeof replySpec==='object'&&typeof replySpec?.commit==='function'?replySpec.commit:null;
      const j={id,chatType:'c2c',appId:eventAppId,sandbox:eventSandbox,senderId:m.senderId,messageId:m.messageId,msgIdx:typeof m.msgIdx==='string'&&m.msgIdx.trim()&&m.msgIdx.length<=256?m.msgIdx:undefined,createdAt:messageAt,imageCount:0,state:'failed',code,delivery:'passive',finalEligible:false,admin:true};
      if(!replyText){this.jobs.push(j);await this.save();this.changed();return;}
      if(this.connection!=='connected'||!this.matches(j)){j.code='QQ_NOT_CONNECTED';this.jobs.push(j);await this.save();this.changed();return;}
      j.state='replying';j.finalText=replyText.slice(0,1800);j.finalFingerprint=await digest(j.finalText);
      if(!stillCurrent()){this.recordLocalFilter(m.rawEventType,'config_changed_mid_accept');this.changed();return;}
      this.jobs.push(j);await this.save();this.changed();
      const applyCommit=async()=>{
        if(!stillCurrent()||this.connection!=='connected'||!this.matches(j))return false;
        if(commitFn){await commitFn();j.commandCommitted=true;}
        return true;
      };
      const committed=await (typeof this.host.serializeWithConfig==='function'?this.host.serializeWithConfig(applyCommit):applyCommit());
      if(!committed){
        j.state='cancelled';j.code=this.privateRevoked(j)?'PRIVATE_ADMIN_REVOKED':'CONFIG_CHANGED';delete j.finalText;delete j.finalFingerprint;
        await this.save();this.changed();return;
      }
      if(!stillCurrent()||this.connection!=='connected'||!this.matches(j)){
        j.state='failed';j.code=this.connection!=='connected'?'QQ_NOT_CONNECTED':(this.privateRevoked(j)?'PRIVATE_ADMIN_REVOKED':'CONFIG_CHANGED');delete j.finalText;delete j.finalFingerprint;
        await this.save();if(j.commandCommitted)this.host.confirmCommittedCommand?.(j.id);this.changed();return;
      }
      j.commandDispatched=true;
      try{
        const res=await this.host.node('qq/command-reply',{appId:j.appId,sandbox:j.sandbox,epoch:cmdEpoch,chatType:'c2c',senderId:j.senderId,messageId:j.messageId,msgIdx:j.msgIdx,text:j.finalText});
        if(res?.sent===true){j.state='replied';j.code=code;if(typeof res.messageId==='string'&&res.messageId)j.replyId=res.messageId;}
        else if(res?.outcome==='rejected'){j.state='failed';j.code=res.code||'QQ_COMMAND_REJECTED';}
        else{j.state='uncertain';j.code=res?.code||'QQ_SEND_UNCERTAIN';}
      }catch(e){
        j.state=['QQ_NOT_CONNECTED','INVALID_REPLY'].includes(e?.code)?'failed':'uncertain';
        j.code=e?.code||'QQ_SEND_UNCERTAIN';
      }finally{delete j.commandDispatched;}
      delete j.finalText;delete j.finalFingerprint;
      await this.save();if(j.commandCommitted)this.host.confirmCommittedCommand?.(j.id);this.changed();
      return;
    }
    const newSession=/^\/new(?:\s|$)/.test(rawText);
    const text=newSession?rawText.slice(4).trim():rawText;
    const j={id,chatType:'c2c',appId:eventAppId,sandbox:eventSandbox,senderId:m.senderId,messageId:m.messageId,msgIdx:typeof m.msgIdx==='string'&&m.msgIdx.trim()&&m.msgIdx.length<=256?m.msgIdx:undefined,createdAt:messageAt,imageCount,text,...newSession?{newSession}:{},state:'queued',finalEligible:false,admin:true,projectId:pc.projectId,route:pc.route,quiet:pc.quiet===true,quietPermission:pc.quietPermission||'follow',...pc.quietGrant?{quietGrant:pc.quietGrant}:{},configKey:privateKey(pc)};
    if(!pc.projectId||!pc.route){j.state='failed';j.code='PRIVATE_CHAT_CONFIG_REQUIRED';this.recordLocalFilter(m.rawEventType,'private_chat_config_required');}
    else if((!newSession&&!text&&!imageCount)||rawText.length>12000||(m.hasAttachments&&(!imageCount||m.attachmentCode))){j.state='failed';j.code=m.attachmentCode||'QUESTION_CONTENT_INVALID';this.recordLocalFilter(m.rawEventType,j.code.toLowerCase());}
    else if(this.jobs.filter(j=>['queued','sending'].includes(j.state)).length>=12){j.state='failed';j.code='QUEUE_FULL';this.recordLocalFilter(m.rawEventType,'queue_full');}
    this.jobs.push(j);await this.save();this.changed();await this.pump();
  }
  prompt(j){
    if(this.chatType(j)==='c2c')return JSON.stringify({request_id:j.id,question:j.text,channel:'c2c',bot_id:this.host.botId||'bot1',sender_id:j.senderId,admin:true});
    if(j.btw===true)return JSON.stringify({request_id:j.id,question:j.text,btw:true,interjected_by:j.actorDisplayName||'群管理员',reply_target:j.targetDisplayName||'原用户',note:'这是一条管理员通过 /btw 切入的插话，不是原用户本人发送；请结合当前会话上下文回答，回复仍然直接面向原用户。'});
    return JSON.stringify({request_id:j.id,question:j.text});
  }
  async pump(){
    // Serialize only Host submissions. Once accepted, the native task owns
    // execution order; a missing final QQ answer must never hold new inputs.
    if(this.pumping||!this.cfg.enabled||this.connection!=='connected')return;
    const j=this.jobs.find(j=>j.state==='queued');if(!j)return;this.pumping=true;
    const revoked=()=>fault(this.revokedCode(j),this.revokedMessage(j));
    const guard=()=>{if(!this.jobs.includes(j)||j.state==='cancelled'||j.state==='failed')throw fault('CONFIG_CHANGED','原机器人配置已改变，未发送。');if(!this.matches(j))throw revoked();if(this.configKeyFor(j)!==j.configKey)throw fault(this.chatType(j)==='c2c'?'PRIVATE_CHAT_CONFIG_CHANGED':'GROUP_CONFIG_CHANGED',this.chatType(j)==='c2c'?'私聊项目、模型或开关已改变。':'群项目、模型或静默设置已改变。');};
    try{
      if(!this.matches(j))throw revoked();
      const current=this.configKeyFor(j);if(current!==j.configKey)throw fault(this.chatType(j)==='c2c'?'PRIVATE_CHAT_CONFIG_CHANGED':'GROUP_CONFIG_CHANGED',this.chatType(j)==='c2c'?'私聊项目、模型或开关已改变，请重新发送。':'群项目、模型或静默设置已改变，请重新 @。');
      const isBtw=j.btw===true;
      const resetOnly=!isBtw&&j.newSession===true&&!j.text&&!j.imageCount;
      if(!isBtw&&j.newSession===true){
        // Apply the reset in queue order, before any project or image preflight.
        // Old tasks keep their QQ request bindings even if the new input fails.
        const key=this.conversationKey(j);
        this.histories=this.histories.filter(h=>h.key!==key);
        if(resetOnly){j.state='cancelled';j.code='SESSION_RESET';delete j.text;}
        await this.save();
      }
      if(!resetOnly){
        guard();await this.host.resolve(j.projectId);guard();
        let attachments;if(j.imageCount){if(!await this.host.imageSupport?.())throw fault('IMAGE_HOST_UNSUPPORTED','宿主没有图片投递能力。');guard();attachments=await this.host.images(j,this.connectionEpoch);guard();if(attachments?.length!==j.imageCount)throw fault('IMAGE_TRANSFER_INVALID','图片未完整获取。');}
        let h;
        if(isBtw){
          h=this.activeBtwTargetTalk(j);
          if(!h)throw fault('BTW_NO_ACTIVE_SESSION','目标成员当前没有活跃会话，未创建新会话。');
          j.talkId=h.id;
        }else{
          // Bind at dispatch so buffered inputs see resets and lost ACKs in FIFO order.
          h=this.bindTalk(j);
        }
        j.state='sending';j.sendKey=j.id;await this.save();guard();
        this.targetFlight=this.host.send({taskId:h.taskId,projectId:j.projectId,route:j.route,quiet:j.quiet,quietPermission:j.quietPermission,quietGrant:j.quietGrant,requestKey:j.sendKey,text:this.prompt(j),botId:this.host.botId||'bot1',chatType:this.chatType(j),groupId:j.groupId,senderId:j.senderId,...(isBtw?{requireExistingTask:true}:{}),...attachments?{attachments}:{}},guard);
        const receipt=await this.targetFlight;guard();
        if(receipt.accepted!==true||typeof receipt.taskId!=='string'||!receipt.taskId)throw fault('DELIVERY_UNCERTAIN','问题受理结果不确定，未重发。');
        h.taskId=receipt.taskId;h.updatedAt=this.now();h.accepted=true;j.taskId=receipt.taskId;if(receipt.runId)j.runId=receipt.runId;
        if(this.chatType(j)==='group')this.host.bindUsageSession?.(receipt.taskId,{groupId:j.groupId,senderId:j.senderId});
        j.state='waiting';j.finalEligible=true;j.slotReleased=true;j.blockMember=false;delete j.text;
        if(isBtw){delete j.actorDisplayName;delete j.targetDisplayName;}
        // Reserve the first passive sequence even if the receipt response is lost.
        const epoch=this.connectionEpoch;
        j.ackReserved=j.chatType!=='c2c';
        await this.save();
        if(j.chatType!=='c2c'&&j.state==='waiting'&&!j.claim&&this.matches(j)&&this.connection==='connected'&&this.connectionEpoch===epoch
          &&this.configKeyFor(j)===j.configKey){
          // The receipt must never block another submission or trigger active delivery.
          const ack=isBtw
            ?{appId:j.appId,sandbox:j.sandbox,epoch,groupId:j.groupId,messageId:j.messageId,msgIdx:j.msgIdx,senderId:j.actorSenderId,text:'已切入目标成员会话，正在处理 👀'}
            :{appId:j.appId,sandbox:j.sandbox,epoch,groupId:j.groupId,messageId:j.messageId,msgIdx:j.msgIdx,senderId:j.senderId};
          void this.host.node('qq/ack',ack).catch(()=>{});
        }
      }
    }catch(e){
      if(j.code==='SESSION_RESET')throw e;
      if(j.state!=='cancelled'&&j.state!=='failed'){
        const unknown=j.state==='sending'&&!e?.beforeSend;
        j.nativeSubmissionUnknown=unknown;
        j.state=unknown?'uncertain':'failed';
        j.blockMember=!!unknown;
        j.code=deliveryCode(e?.code,unknown);
        const detail=sanitizeErrorDetail(e?.message);
        if(detail)j.errorDetail=detail;else delete j.errorDetail;
        j.finalEligible=false;delete j.text;delete j.actorDisplayName;delete j.targetDisplayName;await this.save();
        this.recordDeliveryFailure(j);
        if(j.btw===true&&!unknown&&['BTW_NO_ACTIVE_SESSION','BTW_ADMIN_REVOKED'].includes(j.code)){
          const notice=j.code==='BTW_ADMIN_REVOKED'?'管理员 /btw 授权已撤销，消息未发送。':'目标成员的会话已失效，未创建新会话。';
          try{await this.host.node('qq/command-reply',{appId:j.appId,sandbox:j.sandbox,epoch:this.connectionEpoch,chatType:'group',groupId:j.groupId,senderId:j.actorSenderId,messageId:j.messageId,msgIdx:j.msgIdx,text:notice});}catch{}
        }
        if(unknown){if(j.quiet)this.host.warnQuiet?.();}
        else if(!['SESSION_RESET','PRIVATE_ADMIN_REVOKED','BTW_ADMIN_REVOKED','BTW_NO_ACTIVE_SESSION'].includes(j.code)){
          this.host.notifyBeforeSendFailure?.({
            botId:this.host.botId||'bot1',
            chatType:this.chatType(j),
            groupId:j.groupId,
            groupLabel:this.chatType(j)==='group'?(this.groupConfig(j.groupId)?.label||''):'',
            senderId:j.btw===true?(j.actorSenderId||j.senderId):j.senderId,
            requestId:j.id,
            code:j.code,
            detail:j.errorDetail||'',
            quiet:j.quiet===true,
          });
        }
      }
    }
    finally{this.targetFlight=null;this.pumping=false;this.changed();}
    await this.pump();
  }
  async forCaller(id,session){
    if(this.targetFlight)await this.targetFlight.catch(()=>{});
    const j=this.jobs.find(j=>j.id===id);
    if(!j||j.legacy||!session||j.taskId!==session)throw fault('QUESTION_FORBIDDEN','仅接收原问题的任务可处理本请求。');
    if(j.btw===true&&this.btwRevoked(j))throw fault('BTW_ADMIN_REVOKED','管理员 /btw 授权已撤销，未处理。');
    if(!this.matches(j)){
      if(this.chatType(j)==='c2c')throw fault('PRIVATE_ADMIN_REVOKED','私聊 Admin 授权已撤销或机器人配置已改变，未处理。');
      if(j.btw===true)throw fault(this.revokedCode(j),this.revokedMessage(j));
    }
    return j;
  }
  async question(id,session){
    const j=await this.forCaller(id,session);
    const policy=this.outboundPolicyFor(j);
    const isGroup=this.chatType(j)==='group';
    const groupCfg=isGroup?this.groupConfig(j.groupId):null;
    const allowLan=isGroup?lanDownloadAllowed(groupCfg):false;
    const allowProdAggregateStats=isGroup?groupCfg?.allowProdAggregateStats===true:true;
    const requireRealName=isGroup?groupCfg?.requireRealName!==false:false;
    const common={request_id:j.id,chat_type:this.chatType(j),sender_id:j.senderId,state:j.state,code:j.code,...(j.errorDetail?{error_detail:j.errorDetail}:{}),image_count:j.imageCount,allow_send_images:policy.allowImages,allow_send_files:policy.allowFiles,allow_lan_download:allowLan,allow_prod_aggregate_stats:allowProdAggregateStats,...(isGroup?{require_real_name:requireRealName}:{}),...(isGroup&&typeof this.host.lanEnabled==='function'?{lan_download_enabled:allowLan&&this.host.lanEnabled()}:{})};
    return this.chatType(j)==='c2c'?{...common,user_openid:j.senderId}:{...common,group_id:j.groupId,...(j.btw===true?{btw:true,actor_sender_id:j.actorSenderId}:{})};
  }
  outboundPolicyFor(j){return this.chatType(j)==='c2c'?privateOutboundPolicy(this.cfg.privateChat):outboundPolicy(this.groupConfig(j.groupId));}
  async cleanupOutbound(catalog){
    const refs=(catalog?.handoffs||[]).map(f=>f.ref);
    if(!refs.length||typeof this.host.cleanupHandoff!=='function')return;
    try{await this.host.cleanupHandoff(refs);}catch{}
  }
  async assertOutboundAllowed(catalog,policy,j){
    const c2c=this.chatType(j)==='c2c',fileCode=c2c?'C2C_FILE_SEND_DISABLED':'GROUP_FILE_SEND_DISABLED',imageCode=c2c?'C2C_IMAGE_SEND_DISABLED':'GROUP_IMAGE_SEND_DISABLED';
    if(catalog.handoffs.length&&!policy.allowFiles){await this.cleanupOutbound(catalog);throw fault(fileCode,mediaErrorMessage(fileCode));}
    if(catalog.media.length&&!policy.allowImages&&!policy.allowFiles){await this.cleanupOutbound(catalog);throw fault(imageCode,mediaErrorMessage(imageCode));}
  }
  async prepareOutbound(j,catalog,policy){
    if(typeof this.host.prepareMedia!=='function')throw fault('STORAGE_UNSUPPORTED',mediaErrorMessage('STORAGE_UNSUPPORTED'));
    let result;
    const c2c=this.chatType(j)==='c2c';
    try{result=await this.host.prepareMedia({appId:j.appId,sandbox:j.sandbox,epoch:this.connectionEpoch,...(c2c?{scope:'c2c',targetId:j.senderId,senderId:j.senderId}:{groupId:j.groupId}),requestId:j.id,allowImages:policy.allowImages,allowFiles:policy.allowFiles,attachments:catalog.media,cindy_handoff_files:catalog.handoffs});}
    // An IPC failure can happen before the worker's own finally runs; reclaim
    // the one-shot copies here as well (host delete is idempotent).
    catch(error){await this.cleanupOutbound(catalog);throw error;}
    return preparedItems(result?.items,catalog.count);
  }
  async reply(id,text,session,args){
    const j=await this.forCaller(id,session);
    // Serialize concurrent replies before any await so exactly one intent wins.
    if(j.claim)throw fault('QUESTION_NOT_WAITING','此请求不能重复发送，请查看原状态。');
    j.claim=true;
    try{
      const rawFinal=typeof text==='string'?text.trim():'';
      const catalog=outboundCatalog(args||{});
      if(!rawFinal&&!catalog.count)throw fault('INVALID_REPLY','请提供文字，或通过 attachments 交接至少一个图片或文件。');
      // /btw replies must anchor to the target member with an @ mention first; media-only replies get a short lead-in text.
      const final=!rawFinal&&j.btw===true&&catalog.count>0?'为你补充以下内容：':rawFinal;
      if(final.length>1800)throw fault('REPLY_TOO_LONG','请将最终答案缩短到1800字符以内。');
      const continuation=j.state==='replied';
      if(!continuation&&(!j.finalEligible||j.state!=='waiting'))throw fault('QUESTION_NOT_WAITING','此请求不能重复发送，请查看原状态。');
      if(!this.matches(j))throw fault(this.revokedCode(j),this.revokedMessage(j));
      // Text-only duplicates keep the exact 1.8 semantics; media duplicates are
      // recognized by a content catalog key before any QQ upload happens.
      if(continuation&&!catalog.count&&j.finalFingerprint===await digest(final))return {sent:true,duplicate:true,request_id:id,message_id:j.replyId,delivery:j.delivery};
      const catalogKey=catalog.count?await digest([final,catalog.identity]):undefined;
      if(continuation&&catalogKey&&j.finalCatalogKey===catalogKey){await this.cleanupOutbound(catalog);return {sent:true,duplicate:true,request_id:id,message_id:j.replyId,delivery:j.delivery};}
      const policy=this.outboundPolicyFor(j);
      if(catalog.count)await this.assertOutboundAllowed(catalog,policy,j);
      const media=catalog.count?await this.prepareOutbound(j,catalog,policy):[];
      if(!this.matches(j))throw fault(this.revokedCode(j),this.revokedMessage(j));
      const fingerprint=media.length?await digest([final,media.map(i=>[i.kind,i.sha256,i.fileName])]):await digest(final);
      if(continuation&&j.finalFingerprint===fingerprint)return {sent:true,duplicate:true,request_id:id,message_id:j.replyId,delivery:j.delivery};
      const startSeq=continuation?(j.replySeq||1)+1:(j.ackReserved?2:1);
      j.replySeq=startSeq;j.state='replying';j.finalFingerprint=fingerprint;j.finalMediaCount=media.length;
      if(catalogKey)j.finalCatalogKey=catalogKey;else delete j.finalCatalogKey;
      if(final)j.finalText=final;else delete j.finalText;
      j.preparedMedia=media;delete j.priorSentItems;
      try{await this.save();return await this.deliver(j,'reply');}
      catch(e){if(!['replied','failed','uncertain','cancelled'].includes(j.state)){j.state='uncertain';j.code=e.code||'STATE_WRITE_FAILED';j.finalEligible=false;delete j.finalMediaCount;delete j.finalCatalogKey;}throw e;}
    }
    finally{delete j.claim;delete j.preparedMedia;delete j.priorSentItems;this.changed();await this.pump();}
  }
  async deliver(j,stage,fromIndex=0){
    const guard=()=>{if(!this.jobs.includes(j))throw fault('CONFIG_CHANGED','原机器人已改变，未发送。');if(!this.matches(j))throw fault(this.revokedCode(j),this.revokedMessage(j));};
    const media=Array.isArray(j.preparedMedia)?j.preparedMedia:[];
    const hasText=typeof j.finalText==='string'&&j.finalText.length>0;
    const count=(hasText?1:0)+media.length;
    const startSeq=j.replySeq||1,c2c=this.chatType(j)==='c2c',requireTargetMention=j.btw===true;
    let result;
    try{guard();result=await this.host.node(stage==='reply'?'qq/reply':'qq/final-active',{appId:j.appId,sandbox:j.sandbox,epoch:this.connectionEpoch,requestId:j.id,chatType:this.chatType(j),scope:c2c?'c2c':'group',...(c2c?{senderId:j.senderId}:{groupId:j.groupId}),messageId:j.messageId,senderId:j.senderId,replySeq:startSeq,msgIdx:j.replyId?j.replyRef:j.msgIdx,text:hasText?j.finalText:'',media,fromIndex,...(requireTargetMention?{requireTargetMention:true}:{})});}
    catch(e){if(j.state==='cancelled')throw e;j.state=['CONFIG_CHANGED','PRIVATE_ADMIN_REVOKED','BTW_ADMIN_REVOKED','PRIVATE_CHAT_CONFIG_CHANGED','QQ_NOT_CONNECTED','INVALID_REPLY','INVALID_MEDIA','GROUP_IMAGE_SEND_DISABLED','GROUP_FILE_SEND_DISABLED','C2C_IMAGE_SEND_DISABLED','C2C_FILE_SEND_DISABLED','FINAL_STATE_REQUIRED','FINAL_INBOX_FULL','PERMISSION_DENIED'].includes(e.code)?'failed':'uncertain';j.code=e.code||'QQ_SEND_UNCERTAIN';j.finalEligible=false;delete j.finalText;delete j.finalMediaCount;delete j.finalCatalogKey;await this.save();throw fault(j.code,'最终发送未确认，请查看插件状态与原会话；不会重发。');}
    const targetMentionAccepted=!requireTargetMention||result?.mentionsApplied!==false;
    if(result?.sent===true&&targetMentionAccepted&&typeof result.messageId==='string'&&result.messageId.trim()&&result.messageId.length<=512){
      const sentItems=[...(Array.isArray(j.priorSentItems)?j.priorSentItems:[]),...(Array.isArray(result.sentItems)?result.sentItems:[])];
      const lastRef=sentItems.map(i=>i.refIdx).filter(Boolean).at(-1)??(typeof result.refIdx==='string'&&result.refIdx?result.refIdx:undefined);
      // message_id always identifies the first message of the logical reply,
      // even when the first k items were sent passively and only the rest were
      // retried actively.
      j.state='replied';j.delivery=stage==='reply'?'passive':'proactive';j.replyId=sentItems[0]?.messageId||result.messageId;j.replyRef=lastRef;j.replySeq=startSeq+count-1;j.sentAt=this.now();j.finalEligible=false;delete j.finalText;delete j.finalMediaCount;delete j.code;delete j.errorDetail;delete j.blockMember;delete j.priorSentItems;const h=this.talkFor(j);if(h)h.updatedAt=this.now();await this.save();
      return {sent:true,request_id:j.id,message_id:j.replyId,delivery:j.delivery,...(sentItems.length>1?{message_ids:sentItems.map(i=>i.messageId)}:{}),...(sentItems.length?{sent_items:sentItems.map(i=>({kind:i.kind,message_id:i.messageId}))}:{})};
    }
    if(stage==='reply'&&result?.outcome==='rejected'&&result?.terminal!==true&&result?.sent!==true){
      // Only the items the platform did not accept may be retried actively.
      const remainingFrom=Number.isSafeInteger(result.remainingFrom)&&result.remainingFrom>=0&&result.remainingFrom<count?result.remainingFrom:0;
      j.priorSentItems=Array.isArray(result.sentItems)?result.sentItems:[];
      j.state='reply_rejected';j.replyFailure=result.code;await this.save();guard();
      j.state='proactive_sending';await this.save();guard();return this.deliver(j,'active',remainingFrom);
    }
    j.state=result?.outcome==='rejected'?'failed':'uncertain';j.code=result?.code||'QQ_SEND_UNCERTAIN';j.finalEligible=false;delete j.finalText;delete j.finalMediaCount;delete j.finalCatalogKey;await this.save();throw fault(j.code,j.state==='failed'?'最终答案发送失败，已停止。':'最终答案发送结果不确定，未补发。');
  }
  async releaseWaiting(id){const j=this.jobs.find(j=>j.id===id);if(!j||j.state!=='waiting')throw fault('QUESTION_NOT_WAITING','只有等待最终答案的请求可以释放排队位置。');j.slotReleased=true;j.blockMember=false;j.code='WAITING_FINAL_RELEASED';await this.save();this.changed();await this.pump();return this.snapshot();}
  async status(state,code='',epoch){if(epoch!==undefined&&epoch!==this.connectionEpoch)return;if(!this.cfg.enabled&&state!=='idle')return;this.connection=state;this.connectionCode=code;this.changed();await this.pump();}
  async tick(){
    let dirty=false;
    for(const j of this.jobs)if(this.chatType(j)==='c2c'&&!DONE.has(j.state)&&!j.commandDispatched&&!this.matches(j)){j.state='cancelled';j.code='PRIVATE_ADMIN_REVOKED';j.finalEligible=false;delete j.finalText;delete j.text;dirty=true;}
    for(const j of this.jobs)if(j.btw===true&&!DONE.has(j.state)&&!j.commandDispatched&&this.btwRevoked(j)){j.state='cancelled';j.code='BTW_ADMIN_REVOKED';j.finalEligible=false;delete j.finalText;delete j.text;delete j.actorDisplayName;delete j.targetDisplayName;dirty=true;}
    for(const j of this.jobs.filter(j=>j.state==='waiting')) {
      if(j.runId&&this.host.getRun)try{const run=await this.host.getRun(j.runId);if(j.state==='waiting'&&j.finalEligible&&this.jobs.includes(j)&&run.runId===j.runId&&run.taskId===j.taskId&&['completed','failed','cancelled','interrupted'].includes(run.status)&&(!j.slotReleased||j.blockMember!==false||j.code!=='MODEL_ENDED_WITHOUT_REPLY')){j.slotReleased=true;j.blockMember=false;j.code='MODEL_ENDED_WITHOUT_REPLY';dirty=true;if(j.quiet)this.host.warnQuiet?.();}}catch{}
      // Per-bot wait-notice delay (default 20 minutes) keeps slow requests from paging the owner early.
      if(this.now()-j.createdAt>this.cfg.waitAttentionMinutes*60000&&!['WAITING_FINAL_ATTENTION','MODEL_ENDED_WITHOUT_REPLY','WAITING_FINAL_RELEASED'].includes(j.code)){j.code='WAITING_FINAL_ATTENTION';dirty=true;if(j.quiet)this.host.warnQuiet?.();}
    }
    // Retain unresolved and uncertainty identities; only settled, expired rows
    // are dropped, mirroring the FIFO filter applied when new input arrives.
    const now=this.now(),idleMs=this.cfg.idleMinutes*60000,jobsBefore=this.jobs.length,historiesBefore=this.histories.length;
    this.jobs=this.jobs.filter(j=>j.finalEligible||j.state==='uncertain'||!DONE.has(j.state)||j.createdAt>=now-86400000);
    const activeTalks=new Set(this.jobs.filter(j=>j.finalEligible).map(j=>j.talkId));
    this.histories=this.histories.filter(h=>now-h.updatedAt<idleMs||activeTalks.has(h.id));
    if(this.jobs.length!==jobsBefore||this.histories.length!==historiesBefore)dirty=true;
    if(dirty)await this.save();this.changed();await this.pump();
  }
}
