import {groupsFrom,idleMinutesFrom,waitAttentionMinutesFrom} from './config.mjs';
import {mediaErrorMessage,outboundCatalog,outboundPolicy,preparedItems} from './attachments.mjs';
import {bumpMap,MAX_RECENT_EVENTS,mergeGatewaySnapshots,sanitizeEventType,sanitizeReason} from './gateway-diagnostics.mjs';
export const PLUGIN_ID='qq-companion-bot',PLUGIN_VERSION='1.13.1',TALK_IDLE_MS=2*60*60*1000;
const DONE=new Set(['replied','failed','cancelled','expired','no_reply','uncertain']);
const SEND_STATES=new Set(['replying','proactive_sending']);
const STATES=new Set([...DONE,'queued','sending','waiting','replying','reply_rejected','proactive_sending']);
const identifier=x=>typeof x==='string'&&x.length>0&&x.length<=256;
// Preserve legacy conversation keys for groups that have not enabled quiet mode.
const groupKey=g=>JSON.stringify(g?.quiet?[g.projectId,g.route,true,g.quietPermission,g.quietGrant||'']:[g?.projectId,g?.route]);
// A stored send intent carries either trimmed text or a count of prepared media.
const sendContent=j=>(typeof j.finalText==='string'&&j.finalText.trim().length>0)||(Number.isSafeInteger(j.finalMediaCount)&&j.finalMediaCount>0);
function validateCurrentState(d){
  if(!Array.isArray(d.histories)||d.histories.length>80||new Set(d.jobs.map(j=>j?.id)).size!==d.jobs.length)throw fault('STATE_INVALID','会话或请求身份损坏。');
  for(const j of d.jobs){
    if(!j||!identifier(j.id)||!STATES.has(j.state)||!Number.isSafeInteger(j.createdAt)||j.createdAt<0||j.taskId!==undefined&&!identifier(j.taskId)||j.finalFingerprint!==undefined&&!/^[a-f0-9]{64}$/.test(j.finalFingerprint)||j.finalCatalogKey!==undefined&&!/^[a-f0-9]{64}$/.test(j.finalCatalogKey)||j.finalText!==undefined&&(typeof j.finalText!=='string'||!j.finalText.trim()||j.finalText.length>1800)||j.finalMediaCount!==undefined&&(!Number.isSafeInteger(j.finalMediaCount)||j.finalMediaCount<0||j.finalMediaCount>4))throw fault('STATE_INVALID','发送状态损坏，未覆盖或重放。');
    if(!j.legacy&&(!identifier(j.appId)||!identifier(j.groupId)||!identifier(j.senderId)||!identifier(j.messageId)||typeof j.finalEligible!=='boolean'||j.finalEligible&&(!identifier(j.taskId)||!identifier(j.talkId))))throw fault('STATE_INVALID','原请求绑定损坏。');
    if(SEND_STATES.has(j.state)&&(!j.finalFingerprint||!sendContent(j)))throw fault('STATE_INVALID','发送意图不完整，未重放。');
  }
  for(const h of d.histories)if(!identifier(h.id)||typeof h.key!=='string'||h.key.length>16000||!Number.isSafeInteger(h.updatedAt)||h.updatedAt<0||h.taskId!==undefined&&!identifier(h.taskId))throw fault('STATE_INVALID','成员会话映射损坏。');
}
export function fault(code,message) {return Object.assign(new Error(message),{code});}
export function configFrom(raw={}) {return {idleMinutes:idleMinutesFrom(raw.idleMinutes),waitAttentionMinutes:waitAttentionMinutesFrom(raw.waitAttentionMinutes),appId:typeof raw.appId==='string'?raw.appId.trim():'',enabled:raw.enabled===true,sandbox:raw.sandbox===true,groupMode:'all',groups:groupsFrom(raw.groups)};}
async function digest(value) {const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));return [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('');}
export class BridgeController {
  constructor(host) {this.host=host;this.cfg=configFrom();this.jobs=[];this.groups=[];this.histories=[];this.connection='idle';this.connectionCode='';this.writeChain=Promise.resolve();this.receiving=Promise.resolve();this.pumping=false;this.targetFlight=null;this.runtimeGeneration=0;this.connectionEpoch=null;this.workerGateway=null;this.localGateway={filteredByReason:{},recentEvents:[]};}
  now(){return this.host.now?.()??Date.now();}
  updateGateway(gateway,epoch){if(epoch!==undefined&&epoch!==this.connectionEpoch)return;if(!gateway||typeof gateway!=='object')return;this.workerGateway=gateway;}
  recordLocalFilter(rawEventType,reason){const type=sanitizeEventType(rawEventType),safeReason=sanitizeReason(reason);bumpMap(this.localGateway.filteredByReason,safeReason);this.localGateway.recentEvents.push({at:this.now(),type:'controller_filtered',rawEventType:type,reason:safeReason});if(this.localGateway.recentEvents.length>MAX_RECENT_EVENTS)this.localGateway.recentEvents=this.localGateway.recentEvents.slice(-MAX_RECENT_EVENTS);}
  snapshot(){return {version:PLUGIN_VERSION,connection:this.connection,connectionCode:this.connectionCode,config:this.cfg,groups:this.groups,conversationCount:this.histories.filter(h=>this.now()-h.updatedAt<this.cfg.idleMinutes*60000).length,gateway:mergeGatewaySnapshots(this.workerGateway,this.localGateway),jobs:this.jobs.filter(j=>j.finalEligible||j.state==='queued').concat(this.jobs.filter(j=>!j.finalEligible&&j.state!=='queued').slice(-24)).reverse().map(({id,groupId,senderId,imageCount,state,createdAt,code,slotReleased,finalEligible,taskId,runId,delivery})=>({id,groupId,senderId,imageCount,state,createdAt,code,slotReleased,finalEligible,taskId,runId,delivery,mode:'member'}))};}
  changed(){this.host.changed?.(this.snapshot());}
  save(){
    // Prepared file_info entries stay in memory for the current send only and
    // never reach the state store.
    const jobs=this.jobs.map(({text,preview,questionContent,preparedMedia,priorSentItems,claim,...j})=>j);
    const data=JSON.parse(JSON.stringify({schema:5,jobs,groups:this.groups,histories:this.histories}));
    const run=this.writeChain.then(()=>this.host.write(data));this.writeChain=run.catch(()=>{});return run;
  }
  async init(){
    const d=await this.host.read();if(!d){this.changed();return;}
    if(![1,2,3,5].includes(d.schema)||!Array.isArray(d.jobs)||!Array.isArray(d.groups)||d.jobs.length>200)throw fault('STATE_UNSUPPORTED','插件数据不兼容，未覆盖或重放。');
    this.jobs=d.jobs;this.groups=d.groups.slice(-40);
    if(d.schema===5) {
      validateCurrentState(d);
      this.histories=d.histories;
      for(const j of this.jobs) {
        if(SEND_STATES.has(j.state)) {j.state='uncertain';j.code='QQ_SEND_UNCERTAIN';j.finalEligible=false;delete j.finalText;delete j.finalMediaCount;delete j.finalCatalogKey;}
        else if(j.state==='sending') {j.state='uncertain';j.code='DELIVERY_UNCERTAIN';j.finalEligible=false;j.nativeSubmissionUnknown=true;j.blockMember=true;delete j.finalMediaCount;delete j.finalCatalogKey;}
        else if(j.state==='reply_rejected') {j.state='failed';j.code='HOST_RESTARTED_BEFORE_FALLBACK';j.finalEligible=false;delete j.finalText;delete j.finalMediaCount;delete j.finalCatalogKey;}
        else if(j.state==='queued') {j.state='cancelled';j.code='HOST_RESTARTED';j.finalEligible=false;}
        else if(j.state==='waiting') {j.slotReleased=true;j.blockMember=false;j.code='HOST_RESTARTED_WAITING';}
      }
    } else {
      this.histories=[];
      for(const j of this.jobs) {j.legacy=true;j.finalEligible=false;if(!DONE.has(j.state)){j.state='uncertain';j.code='MIGRATED_LEGACY_REQUEST';}delete j.text;delete j.questionContent;delete j.preview;delete j.finalText;}
    }
    await this.save();this.changed();
  }
  allows(){return true;}
  matches(j){return this.cfg.enabled&&j.appId===this.cfg.appId&&!!j.sandbox===this.cfg.sandbox;}
  groupConfig(id){return this.cfg.groups.find(g=>g.groupOpenid===id);}
  conversationKey(j){return JSON.stringify([this.host.botId||'bot1',j.appId,!!j.sandbox,j.groupId,j.senderId,j.configKey]);}
  bindTalk(j){
    const key=this.conversationKey(j), now=this.now(), idleMs=this.cfg.idleMinutes*60000;
    let h=this.histories.findLast(h=>h.key===key);
    if(!h||now-h.updatedAt>=idleMs||this.jobs.some(x=>x.talkId===h.id&&x.nativeSubmissionUnknown)){
      // Retire the old routing entry, not the previous task or its QQ requests.
      const remaining=this.histories.filter(h=>h.key!==key&&(now-h.updatedAt<idleMs||this.jobs.some(j=>j.talkId===h.id&&j.finalEligible)));
      if(remaining.length>=80)throw fault('SESSION_LIMIT','连续会话已满，未创建任务；请结束闲置会话。');
      h={id:crypto.randomUUID(),key,groupId:j.groupId,senderId:j.senderId,updatedAt:now,accepted:false};
      this.histories=[...remaining,h];
    }
    j.talkId=h.id;return h;
  }
  talkFor(j){return this.histories.find(h=>h.id===j.talkId);}
  async configure(raw,reconnect=false){
    const old=this.cfg;this.cfg=configFrom(raw);const generation=++this.runtimeGeneration;
    for(const j of this.jobs)if(!this.matches(j)&&!DONE.has(j.state)){j.state='cancelled';j.code='CONFIG_CHANGED';j.finalEligible=false;delete j.finalText;delete j.text;}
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
  async accept(m){
    if(!this.cfg.enabled){this.recordLocalFilter(m?.rawEventType,'bot_disabled');this.changed();return;}
    if(m.appId!==this.cfg.appId){this.recordLocalFilter(m?.rawEventType,'app_id_mismatch');this.changed();return;}
    if(m.senderIsBot){this.recordLocalFilter(m?.rawEventType,'sender_is_bot');this.changed();return;}
    if(m.kind!=='group'){this.recordLocalFilter(m?.rawEventType,'non_group');this.changed();return;}
    if(m.rawEventType!=='GROUP_AT_MESSAGE_CREATE'){this.recordLocalFilter(m?.rawEventType,'unsupported_event_type');this.changed();return;}
    if(![m.messageId,m.groupId,m.senderId].every(x=>typeof x==='string'&&x.length>0&&x.length<=160)){this.recordLocalFilter(m.rawEventType,'invalid_identifiers');this.changed();return;}
    const messageAt=Date.parse(m.timestamp);
    if(!Number.isFinite(messageAt)||messageAt<this.now()-86400000||messageAt>this.now()+60000){this.recordLocalFilter(m.rawEventType,'event_time_invalid');this.connectionCode='EVENT_TIME_INVALID';this.changed();return;}
    this.jobs=this.jobs.filter(j=>j.finalEligible||j.state==='uncertain'||!DONE.has(j.state)||j.createdAt>=this.now()-86400000);
    const id='qq:'+await digest([this.host.botId||'bot1',m.appId,this.cfg.sandbox,m.groupId,m.messageId]);
    // Keep identities rather than evicting unresolved or confirmed sends. At the
    // bounded limit fail closed; clearing history never releases an identity.
    if(this.jobs.some(j=>j.id===id)||this.jobs.some(j=>j.legacy&&j.appId===m.appId&&j.messageId===m.messageId)){this.recordLocalFilter(m.rawEventType,'duplicate_message');this.changed();return;}
    if(!this.groups.some(g=>g.id===m.groupId))this.groups.push({id:m.groupId,firstSeenAt:this.now()});this.groups=this.groups.slice(-40);
    if(this.jobs.length>=200){this.recordLocalFilter(m.rawEventType,'inbox_full');this.connectionCode='INBOX_FULL';this.changed();await this.save();return;}
    const cfg=this.groupConfig(m.groupId),rawText=typeof m.text==='string'?m.text.trim():'';
    // QQ can include its own leading @ marker in the text of a trusted group-at event.
    const mention=/^<@!?(\d+)>/.exec(rawText);
    const commandText=mention?.[1]===m.appId?rawText.slice(mention[0].length).trimStart():rawText;
    const newSession=/^\/new(?:\s|$)/.test(commandText);
    const text=newSession?commandText.slice(4).trim():rawText;
    const imageCount=Number.isInteger(m.imageCount)&&m.imageCount>0&&m.imageCount<=4?m.imageCount:0;
    const j={id,appId:m.appId,sandbox:this.cfg.sandbox,groupId:m.groupId,messageId:m.messageId,senderId:m.senderId,msgIdx:typeof m.msgIdx==='string'&&m.msgIdx.trim()&&m.msgIdx.length<=256?m.msgIdx:undefined,createdAt:messageAt,imageCount,text,...newSession?{newSession}: {},state:'queued',finalEligible:false,...cfg?{projectId:cfg.projectId,route:cfg.route,quiet:cfg.quiet,quietPermission:cfg.quietPermission,...cfg.quietGrant?{quietGrant:cfg.quietGrant}:{},configKey:groupKey(cfg)}:{}};
    if(!cfg?.projectId||!cfg.route){j.state='failed';j.code='GROUP_CONFIG_REQUIRED';this.recordLocalFilter(m.rawEventType,'group_config_required');}
    else if((!newSession&&!text&&!imageCount)||rawText.length>12000||(m.hasAttachments&&(!imageCount||m.attachmentCode))){j.state='failed';j.code=m.attachmentCode||'QUESTION_CONTENT_INVALID';this.recordLocalFilter(m.rawEventType,j.code.toLowerCase());}
    else if(this.jobs.filter(j=>['queued','sending'].includes(j.state)).length>=12){j.state='failed';j.code='QUEUE_FULL';this.recordLocalFilter(m.rawEventType,'queue_full');}
    this.jobs.push(j);await this.save();this.changed();await this.pump();
  }
  prompt(j){return JSON.stringify({request_id:j.id,question:j.text});}
  async pump(){
    // Serialize only Host submissions. Once accepted, the native task owns
    // execution order; a missing final QQ answer must never hold new inputs.
    if(this.pumping||!this.cfg.enabled||this.connection!=='connected')return;
    const j=this.jobs.find(j=>j.state==='queued');if(!j)return;this.pumping=true;
    const guard=()=>{if(!this.jobs.includes(j)||!this.matches(j)||j.state==='cancelled'||j.state==='failed')throw fault('CONFIG_CHANGED','原机器人配置已改变，未发送。');if(groupKey(this.groupConfig(j.groupId))!==j.configKey)throw fault('GROUP_CONFIG_CHANGED','群项目、模型或静默设置已改变。');};
    try{
      const current=this.groupConfig(j.groupId);if(groupKey(current)!==j.configKey)throw fault('GROUP_CONFIG_CHANGED','群项目、模型或静默设置已改变，请重新 @。');
      const resetOnly=j.newSession===true&&!j.text&&!j.imageCount;
      if(j.newSession===true){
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
        // Bind at dispatch so buffered inputs see resets and lost ACKs in FIFO order.
        const h=this.bindTalk(j);
        j.state='sending';j.sendKey=j.id;await this.save();guard();
        this.targetFlight=this.host.send({taskId:h.taskId,projectId:j.projectId,route:j.route,quiet:j.quiet,quietPermission:j.quietPermission,quietGrant:j.quietGrant,requestKey:j.sendKey,text:this.prompt(j),...attachments?{attachments}:{}},guard);
        const receipt=await this.targetFlight;guard();
        if(receipt.accepted!==true||typeof receipt.taskId!=='string'||!receipt.taskId)throw fault('DELIVERY_UNCERTAIN','问题受理结果不确定，未重发。');
        h.taskId=receipt.taskId;h.updatedAt=this.now();h.accepted=true;j.taskId=receipt.taskId;if(receipt.runId)j.runId=receipt.runId;
        j.state='waiting';j.finalEligible=true;j.slotReleased=true;j.blockMember=false;delete j.text;
        // Reserve the first passive sequence even if the receipt response is lost.
        const epoch=this.connectionEpoch;
        j.ackReserved=true;
        await this.save();
        if(j.state==='waiting'&&!j.claim&&this.matches(j)&&this.connection==='connected'&&this.connectionEpoch===epoch
          &&groupKey(this.groupConfig(j.groupId))===j.configKey){
          // The receipt must never block another submission or trigger active delivery.
          void this.host.node('qq/ack',{appId:j.appId,sandbox:j.sandbox,epoch,groupId:j.groupId,
            messageId:j.messageId,msgIdx:j.msgIdx,senderId:j.senderId}).catch(()=>{});
        }
      }
    }catch(e){if(j.code==='SESSION_RESET')throw e;if(j.state!=='cancelled'&&j.state!=='failed'){j.nativeSubmissionUnknown=j.state==='sending'&&!e.beforeSend;j.state=j.nativeSubmissionUnknown?'uncertain':'failed';j.blockMember=!!j.nativeSubmissionUnknown;j.code=e.code||'DELIVERY_UNCERTAIN';j.finalEligible=false;delete j.text;await this.save();if(j.quiet)this.host.warnQuiet?.();}}
    finally{this.targetFlight=null;this.pumping=false;this.changed();}
    await this.pump();
  }
  async forCaller(id,session){if(this.targetFlight)await this.targetFlight.catch(()=>{});const j=this.jobs.find(j=>j.id===id);if(!j||j.legacy||!session||j.taskId!==session)throw fault('QUESTION_FORBIDDEN','仅接收原问题的任务可处理本请求。');return j;}
  async question(id,session){const j=await this.forCaller(id,session);const policy=this.outboundPolicyFor(j.groupId);return {request_id:j.id,group_id:j.groupId,sender_id:j.senderId,state:j.state,code:j.code,image_count:j.imageCount,allow_send_images:policy.allowImages,allow_send_files:policy.allowFiles};}
  outboundPolicyFor(groupId){return outboundPolicy(this.groupConfig(groupId));}
  async cleanupOutbound(catalog){
    const refs=(catalog?.handoffs||[]).map(f=>f.ref);
    if(!refs.length||typeof this.host.cleanupHandoff!=='function')return;
    try{await this.host.cleanupHandoff(refs);}catch{}
  }
  async assertOutboundAllowed(catalog,policy){
    if(catalog.handoffs.length&&!policy.allowFiles){await this.cleanupOutbound(catalog);throw fault('GROUP_FILE_SEND_DISABLED',mediaErrorMessage('GROUP_FILE_SEND_DISABLED'));}
    if(catalog.media.length&&!policy.allowImages&&!policy.allowFiles){await this.cleanupOutbound(catalog);throw fault('GROUP_IMAGE_SEND_DISABLED',mediaErrorMessage('GROUP_IMAGE_SEND_DISABLED'));}
  }
  async prepareOutbound(j,catalog,policy){
    if(typeof this.host.prepareMedia!=='function')throw fault('STORAGE_UNSUPPORTED',mediaErrorMessage('STORAGE_UNSUPPORTED'));
    let result;
    try{result=await this.host.prepareMedia({appId:j.appId,sandbox:j.sandbox,epoch:this.connectionEpoch,groupId:j.groupId,requestId:j.id,allowImages:policy.allowImages,allowFiles:policy.allowFiles,attachments:catalog.media,cindy_handoff_files:catalog.handoffs});}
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
      const final=typeof text==='string'?text.trim():'';
      const catalog=outboundCatalog(args||{});
      if(!final&&!catalog.count)throw fault('INVALID_REPLY','请提供文字，或通过 attachments 交接至少一个图片或文件。');
      if(final.length>1800)throw fault('REPLY_TOO_LONG','请将最终答案缩短到1800字符以内。');
      const continuation=j.state==='replied';
      if(!continuation&&(!j.finalEligible||j.state!=='waiting'))throw fault('QUESTION_NOT_WAITING','此请求不能重复发送，请查看原状态。');
      if(!this.matches(j))throw fault('CONFIG_CHANGED','原机器人已暂停或更换，未发送。');
      // Text-only duplicates keep the exact 1.8 semantics; media duplicates are
      // recognized by a content catalog key before any QQ upload happens.
      if(continuation&&!catalog.count&&j.finalFingerprint===await digest(final))return {sent:true,duplicate:true,request_id:id,message_id:j.replyId,delivery:j.delivery};
      const catalogKey=catalog.count?await digest([final,catalog.identity]):undefined;
      if(continuation&&catalogKey&&j.finalCatalogKey===catalogKey){await this.cleanupOutbound(catalog);return {sent:true,duplicate:true,request_id:id,message_id:j.replyId,delivery:j.delivery};}
      const policy=this.outboundPolicyFor(j.groupId);
      if(catalog.count)await this.assertOutboundAllowed(catalog,policy);
      const media=catalog.count?await this.prepareOutbound(j,catalog,policy):[];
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
    const guard=()=>{if(!this.matches(j)||!this.jobs.includes(j))throw fault('CONFIG_CHANGED','原机器人已改变，未发送。');};
    const media=Array.isArray(j.preparedMedia)?j.preparedMedia:[];
    const hasText=typeof j.finalText==='string'&&j.finalText.length>0;
    const count=(hasText?1:0)+media.length;
    const startSeq=j.replySeq||1;
    let result;
    try{guard();result=await this.host.node(stage==='reply'?'qq/reply':'qq/final-active',{appId:j.appId,sandbox:j.sandbox,epoch:this.connectionEpoch,requestId:j.id,groupId:j.groupId,messageId:j.messageId,senderId:j.senderId,replySeq:startSeq,msgIdx:j.replyId?j.replyRef:j.msgIdx,text:hasText?j.finalText:'',media,fromIndex});}
    catch(e){j.state=['CONFIG_CHANGED','QQ_NOT_CONNECTED','INVALID_REPLY','INVALID_MEDIA','GROUP_IMAGE_SEND_DISABLED','GROUP_FILE_SEND_DISABLED','FINAL_STATE_REQUIRED','FINAL_INBOX_FULL','PERMISSION_DENIED'].includes(e.code)?'failed':'uncertain';j.code=e.code||'QQ_SEND_UNCERTAIN';j.finalEligible=false;delete j.finalText;delete j.finalMediaCount;delete j.finalCatalogKey;await this.save();throw fault(j.code,'最终发送未确认，请查看插件状态与原群；不会重发。');}
    if(result?.sent===true&&typeof result.messageId==='string'&&result.messageId.trim()&&result.messageId.length<=512){
      const sentItems=[...(Array.isArray(j.priorSentItems)?j.priorSentItems:[]),...(Array.isArray(result.sentItems)?result.sentItems:[])];
      const lastRef=sentItems.map(i=>i.refIdx).filter(Boolean).at(-1)??(typeof result.refIdx==='string'&&result.refIdx?result.refIdx:undefined);
      // message_id always identifies the first message of the logical reply,
      // even when the first k items were sent passively and only the rest were
      // retried actively.
      j.state='replied';j.delivery=stage==='reply'?'passive':'proactive';j.replyId=sentItems[0]?.messageId||result.messageId;j.replyRef=lastRef;j.replySeq=startSeq+count-1;j.sentAt=this.now();j.finalEligible=false;delete j.finalText;delete j.finalMediaCount;delete j.code;delete j.blockMember;delete j.priorSentItems;const h=this.talkFor(j);if(h)h.updatedAt=this.now();await this.save();
      return {sent:true,request_id:j.id,message_id:j.replyId,delivery:j.delivery,...(sentItems.length>1?{message_ids:sentItems.map(i=>i.messageId)}:{}),...(sentItems.length?{sent_items:sentItems.map(i=>({kind:i.kind,message_id:i.messageId}))}:{})};
    }
    if(stage==='reply'&&result?.outcome==='rejected'){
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
