import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {runtime,configuration} from './runtime-fixture.mjs';
import {StateStore} from '../src/state-store.mjs';
const args={bot_id:'bot2',group_openid:'group_2',text:'OWNER_NOTIFICATION',request_key:'notice-001',session_context:{session_id:'owner'}};
test('proactive tool retains existing declaration and permissions without granting group tasks arbitrary destinations',()=>{const manifest=JSON.parse(fs.readFileSync(new URL('../ghost.json',import.meta.url),'utf8'));assert.equal(manifest.version,'1.21.0');assert.equal(manifest.tools.length,12);assert.ok(manifest.tools.some(t=>t.name==='notify_private_admin'));assert.ok(manifest.tools.some(t=>t.name==='update_group_settings'));const updateTool=manifest.tools.find(t=>t.name==='update_group_settings');assert.equal(updateTool.parameters.properties.allow_wakeup_notice.type,'boolean');assert.equal(updateTool.parameters.properties.require_real_name.type,'boolean');assert.equal(updateTool.parameters.properties.allow_prod_aggregate_stats.type,'boolean');assert.equal(updateTool.parameters.properties.btw_admin_openids.type,'array');assert.equal(updateTool.parameters.properties.btw_admin_openids.maxItems,40);assert.equal(updateTool.parameters.properties.btw_admin_openids.items.pattern,'^[A-Za-z0-9_-]{1,160}$');assert.ok(manifest.tools.some(t=>t.name==='end_group_session'));assert.ok(manifest.tools.some(t=>t.name==='get_usage_stats'));assert.ok(manifest.tools.some(t=>t.name==='list_group_members'));assert.ok(manifest.tools.some(t=>t.name==='publish_lan_file'));assert.ok(manifest.tools.some(t=>t.name==='list_lan_files'));assert.ok(manifest.tools.some(t=>t.name==='delete_lan_file'));assert.deepEqual(manifest.subscribe.topics,['activity','turn']);const sendTool=manifest.tools.find(t=>t.name==='send_group_message'),replyTool=manifest.tools.find(t=>t.name==='reply_to_qq'),publishLanTool=manifest.tools.find(t=>t.name==='publish_lan_file');assert.deepEqual(sendTool.parameters.required,['bot_id','group_openid','request_key']);assert.equal(sendTool.parameters.properties.mention_openids.type,'array');assert.equal(sendTool.parameters.properties.mention_openids.maxItems,5);assert.equal(sendTool.parameters.properties.mention_all.type,'boolean');assert.deepEqual(replyTool.parameters.required,['request_id']);for(const tool of [sendTool,replyTool,publishLanTool])assert.equal(tool.parameters.properties.cindy_handoff_files.type,'array');assert.equal(manifest.agent.targets,true);assert.equal(manifest.agent.tasks,true);assert.deepEqual(manifest.agent.hostTools,['storage']);});
test('owner proactive send retains real destination receipt, callId and separate dedup state',async()=>{const manifest=JSON.parse(fs.readFileSync(new URL('../ghost.json',import.meta.url),'utf8'));const h=await runtime();assert.equal(h.first.result.version,manifest.version);assert.equal(h.first.result.bots[0].version,manifest.version);const value=await h.tool('send_group_message',args);assert.equal(value.ok,true);assert.equal(value.result.bot_id,'bot2');assert.equal(value.result.app_id,'67890');assert.equal(value.result.group_openid,'group_2');const node=h.calls.find(c=>c.req?.method==='qq/send-group');assert.ok(node.req.callId);assert.equal(node.req.params.botId,'bot2');assert.ok(!h.disk.get('proactive-state.json').includes('OWNER_NOTIFICATION'));assert.equal((await h.tool('send_group_message',args)).ok,true);assert.equal(h.calls.filter(c=>c.req?.method==='qq/send-group').length,1);});
test('owner send with unknown receipt does not retry across calls or restart',async()=>{const h=await runtime();h.failures.node=req=>req.method==='qq/send-group'?{ok:false,message:'QQ_SEND_UNCERTAIN'}:{ok:true,result:{}};assert.equal((await h.tool('send_group_message',args)).ok,false);assert.equal((await h.tool('send_group_message',args)).ok,false);const next=await runtime({disk:h.disk,tasks:h.tasks});assert.equal((await next.tool('send_group_message',args)).ok,false);assert.equal(next.calls.filter(c=>c.req?.method==='qq/send-group').length,0);});
test('paused bot cannot send proactive, other bot remains usable',async()=>{const config=structuredClone(configuration);config.bots[1].paused=true;config.bots[1].enabled=false;const h=await runtime({config});assert.equal((await h.tool('send_group_message',args)).ok,false);assert.equal(h.calls.filter(c=>c.req?.method==='qq/send-group').length,0);});
test('corrupt old source state stops startup and all arbitrary sends instead of rebuilding empty authorization',async()=>{const disk=new Map([['qq-source-session-compat.json','broken']]);const h=await runtime({disk});assert.ok(h.first.result.bootError);assert.equal((await h.tool('send_group_message',args)).ok,false);assert.equal(h.calls.filter(c=>c.req?.method==='qq/send-group').length,0);assert.equal(disk.get('qq-source-session-compat.json'),'broken');});

for (const envelope of [undefined, {ok:false,error:{message:'Task not found'}}, {ok:false,error:{code:'PERMISSION_DENIED',message:'Task not found'}}, {ok:true,data:{taskId:'different'}}]) {
 test('unconfirmed task envelope never authorizes proactive send '+JSON.stringify(envelope),async()=>{
  const h=await runtime({taskEnvelope:()=>envelope});
  const result=await h.tool('send_group_message',args);
  assert.equal(result.ok,false);
  assert.equal(h.calls.filter(c=>c.req?.method==='qq/send-group').length,0);
 });
}
test('structured TASK_NOT_FOUND authorizes owner; existing plugin task stays forbidden',async()=>{
 for(const exists of [false,true]){
  const h=await runtime({taskEnvelope:req=>exists?{ok:true,data:{taskId:req.taskId}}:{ok:false,error:{code:'TASK_NOT_FOUND',message:'Task not found',retryable:false}}});
  const result=await h.tool('send_group_message',args);
  assert.equal(result.ok,!exists);
  assert.equal(h.calls.filter(c=>c.req?.method==='qq/send-group').length,exists?0:1);
 }
});
test('list_group_members exposes observed members with scope isolation and feeds send_group_message mentions',async()=>{
  const privateRoute={agentKind:'codex',providerId:'local',model:'private-model',effort:'low',fastMode:false};
  const cfg=structuredClone(configuration);
  cfg.bots[0].groups[0].label='研发群';
  cfg.bots[0].groups[0].allowSendImages=true;
  cfg.bots[0].privateChat={enabled:true,projectId:'C:/private',route:privateRoute,allowSendImages:true,allowSendFiles:true,adminOpenids:['admin-1']};
  const h=await runtime({config:cfg});
  const aliceJob=await h.receive('m-alice','你好',{senderId:'MEM_ALICE',senderName:'张三'});
  await h.receive('m-anon','无昵称消息',{senderId:'MEM_ANON'});
  await h.receive('m-unconf','未配置群消息',{groupId:'unconfigured_g',senderId:'MEM_UNCONF',senderName:'路人'});
  await h.notify('qq/message',{botId:'bot1',appId:'12345',kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:'dm-1',senderId:'772942C8F9863DACC365E4C47F32DAE7',timestamp:new Date(h.clock.now).toISOString(),text:'管理员接入'});
  const adminJob=(await h.tool('get_status',{session_context:{session_id:'owner'}})).result.bots[0].jobs.find(j=>j.chatType==='c2c');

  // Group task is strictly forbidden from listing members or sending mentions.
  const groupDenied=await h.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:aliceJob.taskId}});
  assert.equal(groupDenied.ok,false);
  assert.equal(groupDenied.errorCode,'PROACTIVE_FORBIDDEN');

  // Owner sees both named and unnamed observed members, supports query filter, and persists across restart.
  const ownerList=await h.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
  assert.equal(ownerList.ok,true);
  assert.equal(ownerList.result.group_label,'研发群');
  assert.equal(ownerList.result.total_count,2);
  assert.deepEqual([...ownerList.result.members.map(m=>m.member_openid)].sort(),['MEM_ALICE','MEM_ANON']);
  const filtered=await h.tool('list_group_members',{bot_id:'bot1',group_openid:'group',query:'张三',session_context:{session_id:'owner'}});
  assert.equal(filtered.ok,true);
  assert.equal(filtered.result.total_count,1);
  assert.equal(filtered.result.members[0].member_openid,'MEM_ALICE');

  // Private admin can query configured group on own bot, cannot query other bot or unconfigured group.
  const adminList=await h.tool('list_group_members',{group_openid:'group',session_context:{session_id:adminJob.taskId}});
  assert.equal(adminList.ok,true);
  assert.equal(adminList.result.bot_id,'bot1');
  assert.equal(adminList.result.total_count,2);
  const adminUnconf=await h.tool('list_group_members',{bot_id:'bot1',group_openid:'unconfigured_g',session_context:{session_id:adminJob.taskId}});
  assert.equal(adminUnconf.ok,false);
  assert.equal(adminUnconf.errorCode,'PRIVATE_ADMIN_FORBIDDEN');
  const adminOtherBot=await h.tool('list_group_members',{bot_id:'bot2',group_openid:'group',session_context:{session_id:adminJob.taskId}});
  assert.equal(adminOtherBot.ok,false);
  assert.equal(adminOtherBot.errorCode,'PRIVATE_ADMIN_FORBIDDEN');

  // Send proactive message with mention_openids and mention_all from owner and private admin.
  const sent=await h.tool('send_group_message',{bot_id:'bot1',group_openid:'group',text:'请看进度',mention_openids:['MEM_ALICE','MEM_ANON','MEM_ALICE'],request_key:'pro-mention-1',session_context:{session_id:'owner'}});
  assert.equal(sent.ok,true);
  assert.equal(sent.result.mention_count,2);
  assert.equal(sent.result.mentions_applied,true);
  const nodeCall=h.calls.filter(c=>c.req?.method==='qq/send-group').at(-1);
  assert.deepEqual(JSON.parse(JSON.stringify(nodeCall.req.params.mentionOpenids)),['MEM_ALICE','MEM_ANON']);

  const adminSent=await h.tool('send_group_message',{bot_id:'bot1',group_openid:'group',text:'全体通知',mention_all:true,request_key:'pro-mention-all',session_context:{session_id:adminJob.taskId}});
  assert.equal(adminSent.ok,true);
  assert.equal(adminSent.result.mention_all,true);
  assert.equal(adminSent.result.mentions_applied,true);
  const adminNodeCall=h.calls.filter(c=>c.req?.method==='qq/send-group').at(-1);
  assert.equal(adminNodeCall.req.params.mentionAll,true);

  // Media-only + mentions is rejected before prepare or send and does not consume request_key.
  const mediaOnlyMention=await h.tool('send_group_message',{bot_id:'bot1',group_openid:'group',attachments:['a'.repeat(64)],mention_openids:['MEM_ALICE'],request_key:'pro-media-mention',session_context:{session_id:'owner'}});
  assert.equal(mediaOnlyMention.ok,false);
  assert.equal(mediaOnlyMention.errorCode,'INVALID_GROUP_MESSAGE');
  assert.equal(h.calls.filter(c=>c.req?.method==='qq/prepare-media').length,0);

  // Observed members survive restart without needing new messages.
  const reboot=await runtime({disk:h.disk,tasks:h.tasks,receipts:h.receipts,config:cfg});
  const afterReboot=await reboot.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
  assert.equal(afterReboot.ok,true);
  assert.deepEqual([...afterReboot.result.members.map(m=>m.member_openid)].sort(),['MEM_ALICE','MEM_ANON']);
});
test('replacing bot AppID or sandbox isolates group member directory and legacy ledger backfill',async()=>{
  const privateRoute={agentKind:'codex',providerId:'local',model:'private-model',effort:'low',fastMode:false};
  const cfg1=structuredClone(configuration);
  cfg1.bots[0].privateChat={enabled:true,projectId:'C:/private',route:privateRoute,allowSendImages:true,allowSendFiles:true,adminOpenids:['admin-1']};
  const t0=Date.UTC(2026,11,23,8,0,0);
  const h=await runtime({now:t0,config:cfg1});
  const job=await h.receive('m-old','问题',{senderId:'OLD_MEM',senderName:'旧昵称'});
  // Delayed bot reply (+12 min) must NOT advance member last_seen_at beyond inbound timestamp.
  h.clock.now=t0+12*60*1000;
  assert.equal((await h.reply(job,'延迟回复')).ok,true);
  const beforeSwitch=await h.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
  assert.equal(beforeSwitch.ok,true);
  assert.equal(beforeSwitch.result.members.length,1);
  assert.equal(beforeSwitch.result.members[0].last_seen_at,t0);

  // Write a realistic v1.16.3 usage-ledger (no seen map, legacy untagged names) to verify upgrade backfill.
  const store=new StateStore({read:async p=>h.disk.has(p)?h.disk.get(p):null,write:async(p,c)=>{h.disk.set(p,c);}},'usage-ledger');
  await store.write({schema:1,owners:{},members:{},names:{'bot1:group:OLD_MEM':{alias:'旧备注',updatedAt:t0}}});

  // Same AppID restart backfills member and migrates unique-identity legacy alias.
  const sameIdReboot=await runtime({now:t0+13*60*1000,disk:new Map(h.disk),tasks:h.tasks,receipts:h.receipts,config:cfg1});
  const backfilled=await sameIdReboot.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
  assert.equal(backfilled.ok,true);
  assert.equal(backfilled.result.total_count,1);
  assert.equal(backfilled.result.members[0].member_openid,'OLD_MEM');
  assert.equal(backfilled.result.members[0].alias,'旧备注');
  assert.equal(backfilled.result.members[0].last_seen_at,t0);

  // Replacing AppID on the same slot hides all old AppID members from both owner and new private admin.
  const cfg2=structuredClone(cfg1);
  cfg2.bots[0].appId='99999';
  const switched=await runtime({now:t0+14*60*1000,disk:new Map(sameIdReboot.disk),tasks:sameIdReboot.tasks,receipts:sameIdReboot.receipts,config:cfg2});
  await switched.notify('qq/message',{botId:'bot1',appId:'99999',kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:'dm-new',senderId:'772942C8F9863DACC365E4C47F32DAE7',timestamp:new Date(switched.clock.now).toISOString(),text:'新机器人管理员'});
  const newAdminJob=(await switched.tool('get_status',{session_context:{session_id:'owner'}})).result.bots[0].jobs.find(j=>j.chatType==='c2c');
  const adminView=await switched.tool('list_group_members',{group_openid:'group',session_context:{session_id:newAdminJob.taskId}});
  assert.equal(adminView.ok,true);
  assert.equal(adminView.result.total_count,0);
  // Even if the new AppID observes the same senderId string WITH a nickname (or sets alias),
  // old AppID alias/observed_name must NOT leak into new AppID's member list.
  await switched.notify('qq/message',{botId:'bot1',appId:'99999',sandbox:false,kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',messageId:'m-new-app',groupId:'group',senderId:'OLD_MEM',senderName:'新昵称',timestamp:new Date(switched.clock.now).toISOString(),text:'新机器人消息'});
  const afterNewMsg=await switched.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
  assert.equal(afterNewMsg.ok,true);
  assert.equal(afterNewMsg.result.total_count,1);
  assert.equal(afterNewMsg.result.members[0].alias,'');
  assert.equal(afterNewMsg.result.members[0].observed_name,'新昵称');

  // If a slot has history from TWO AppIDs, restarting with an untagged legacy alias must NOT migrate it to the new AppID.
  const mixedStore=new StateStore({read:async p=>switched.disk.has(p)?switched.disk.get(p):null,write:async(p,c)=>{switched.disk.set(p,c);}},'usage-ledger');
  await mixedStore.write({schema:1,owners:{},members:{},names:{'bot1:group:ONLY_NEW':{alias:'不明旧备注',updatedAt:t0}}});
  await switched.notify('qq/message',{botId:'bot1',appId:'99999',sandbox:false,kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',messageId:'m-only-new',groupId:'group',senderId:'ONLY_NEW',timestamp:new Date(switched.clock.now).toISOString(),text:'新机器人专属成员'});
  const mixedReboot=await runtime({now:t0+15*60*1000,disk:new Map(switched.disk),tasks:switched.tasks,receipts:switched.receipts,config:cfg2});
  const afterMixedReboot=await mixedReboot.tool('list_group_members',{bot_id:'bot1',group_openid:'group',query:'ONLY_NEW',session_context:{session_id:'owner'}});
  assert.equal(afterMixedReboot.ok,true);
  assert.equal(afterMixedReboot.result.total_count,1);
  assert.equal(afterMixedReboot.result.members[0].alias,'');

  // Inbound event emitted from production (sandbox:false) arriving after switching bot to sandbox:true must be dropped, not attributed to sandbox.
  const cfgSandbox=structuredClone(cfg2);
  cfgSandbox.bots[0].sandbox=true;
  mixedReboot.setConfig(cfgSandbox);
  await mixedReboot.ui('reload');
  await mixedReboot.notify('qq/message',{botId:'bot1',appId:'99999',sandbox:false,epoch:'old-prod-epoch',kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',messageId:'m-stale-prod',groupId:'group',senderId:'PROD_LEAK',senderName:'生产用户',timestamp:new Date(mixedReboot.clock.now).toISOString(),text:'生产晚到消息'});
  const sandboxMembers=await mixedReboot.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
  assert.equal(sandboxMembers.ok,true);
  assert.equal(sandboxMembers.result.total_count,0);

  // Mid-accept race: production event passes initial check while async digest runs, then bot switches to sandbox before job creation.
  const raceH=await runtime({now:t0+20*60*1000,config:cfg2});
  const prodEvent=raceH.notify('qq/message',{botId:'bot1',appId:'99999',sandbox:false,kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',messageId:'m-mid-race',groupId:'group',senderId:'MID_RACE_USER',senderName:'竞态生产用户',timestamp:new Date(raceH.clock.now).toISOString(),text:'竞态测试'});
  const cfgRaceSandbox=structuredClone(cfg2);
  cfgRaceSandbox.bots[0].sandbox=true;
  raceH.setConfig(cfgRaceSandbox);
  const reloadPromise=raceH.ui('reload');
  await Promise.all([prodEvent,reloadPromise]);
  const raceMembers=await raceH.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
  assert.equal(raceMembers.ok,true);
  assert.equal(raceMembers.result.total_count,0);

  // Migrated legacy alias is owned by the original AppID permanently: even after old jobs expire and histories are cleared, a new AppID cannot re-claim it.
  sameIdReboot.clock.now=t0+48*60*60*1000;
  await sameIdReboot.ui('clear-history');
  await sameIdReboot.ui('self-check');
  const cfg3=structuredClone(cfg1);
  cfg3.bots[0].appId='88888';
  const freshAfterExpire=await runtime({now:t0+48*60*60*1000+1000,disk:new Map(sameIdReboot.disk),tasks:sameIdReboot.tasks,receipts:sameIdReboot.receipts,config:cfg3});
  await freshAfterExpire.notify('qq/message',{botId:'bot1',appId:'88888',sandbox:false,kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',messageId:'m-88888',groupId:'group',senderId:'OLD_MEM',timestamp:new Date(freshAfterExpire.clock.now).toISOString(),text:'新AppID同ID'});
  const after88888=await freshAfterExpire.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
  assert.equal(after88888.ok,true);
  assert.equal(after88888.result.total_count,1);
  assert.equal(after88888.result.members[0].alias,'');

  // Deterministic save-barrier runtime tests: cancelled /usage, group /name, and private /name leave zero member/alias entries across live queries and restart backfill.
  for (const scenario of [
    { kind: 'group', msgId: 'm-usage-cancel', senderId: 'USAGE_CANCEL', text: '/usage', mutate: c => { c.bots[0].groups = c.bots[0].groups.filter(g => g.groupOpenid !== 'group'); }, expectCode: 'CONFIG_CHANGED' },
    { kind: 'group', msgId: 'm-gname-cancel', senderId: 'GNAME_CANCEL', text: '/name 幽灵昵称', mutate: c => { c.bots[0].groups = c.bots[0].groups.filter(g => g.groupOpenid !== 'group'); }, expectCode: 'CONFIG_CHANGED' },
    { kind: 'c2c', msgId: 'm-dmname-cancel', senderId: '772942C8F9863DACC365E4C47F32DAE7', text: '/name group DMNAME_CANCEL 幽灵备注', mutate: c => { c.bots[0].privateChat.enabled = false; }, expectCode: 'PRIVATE_ADMIN_REVOKED' },
  ]) {
    const cmdH=await runtime({now:t0+30*60*1000,config:cfg1});
    let releaseSave,saveEntered;
    const entered=new Promise(r=>saveEntered=r);
    let armed=true;
    cmdH.failures.beforeWrite=async req=>{
      if(armed&&req.path==='member-state-bot1.a.json'&&req.content.includes(scenario.msgId)){
        armed=false;
        saveEntered();
        await new Promise(r=>releaseSave=r);
      }
    };
    const ev=scenario.kind==='group'
      ? {botId:'bot1',appId:'12345',sandbox:false,kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',messageId:scenario.msgId,groupId:'group',senderId:scenario.senderId,senderName:'不应落盘',timestamp:new Date(cmdH.clock.now).toISOString(),text:scenario.text}
      : {botId:'bot1',appId:'12345',sandbox:false,kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:scenario.msgId,senderId:scenario.senderId,timestamp:new Date(cmdH.clock.now).toISOString(),text:scenario.text};
    const p=cmdH.notify('qq/message',ev);
    await entered;
    const mutated=structuredClone(cfg1);
    scenario.mutate(mutated);
    cmdH.setConfig(mutated);
    const reloadP=cmdH.ui('reload');
    releaseSave();
    await Promise.all([p,reloadP]);
    assert.equal(cmdH.calls.filter(c=>c.req?.method==='qq/command-reply'&&c.req.params.messageId===scenario.msgId).length,0);
    // Restore original config and check live query + restart backfill both remain empty.
    cmdH.setConfig(cfg1);
    await cmdH.ui('reload');
    const liveList=await cmdH.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
    assert.equal(liveList.ok,true);
    assert.equal(liveList.result.total_count,0);
    const rebooted=await runtime({now:t0+31*60*1000,disk:new Map(cmdH.disk),tasks:cmdH.tasks,receipts:cmdH.receipts,config:cfg1});
    const afterRestart=await rebooted.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
    assert.equal(afterRestart.ok,true);
    assert.equal(afterRestart.result.total_count,0);
  }

  // Restarting from snapshots captured right after both intent copies are persisted (before commit/observe):
  // - group /usage intent becomes uncertain and must NOT enter member directory on restart backfill
  // - private /name intent becomes uncertain (NOT replied) and leaves no alias
  // - disconnected group command (failed/QQ_NOT_CONNECTED) must NOT enter member directory
  for (const crashCase of [
    { kind: 'group', msgId: 'm-crash-usage', senderId: 'CRASH_GROUP_USER', text: '/usage' },
    { kind: 'c2c', msgId: 'm-crash-dmname', senderId: '772942C8F9863DACC365E4C47F32DAE7', text: '/name group CRASH_DM_USER 崩盘备注' },
  ]) {
    const crashH=await runtime({now:t0+40*60*1000,config:cfg1});
    let releaseCrash,crashEntered;
    const crashGate=new Promise(r=>crashEntered=r);
    let armed=true;
    crashH.failures.beforeWrite=async req=>{
      if(armed&&req.path==='member-state-bot1.b.json'&&req.content.includes(crashCase.msgId)){
        armed=false;
        // Let copy b finish writing, then pause on the next microtask before commit runs.
        queueMicrotask(()=>crashEntered());
        await new Promise(r=>releaseCrash=r);
      }
    };
    const ev=crashCase.kind==='group'
      ? {botId:'bot1',appId:'12345',sandbox:false,kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',messageId:crashCase.msgId,groupId:'group',senderId:crashCase.senderId,senderName:'崩盘前',timestamp:new Date(crashH.clock.now).toISOString(),text:crashCase.text}
      : {botId:'bot1',appId:'12345',sandbox:false,kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:crashCase.msgId,senderId:crashCase.senderId,timestamp:new Date(crashH.clock.now).toISOString(),text:crashCase.text};
    const pending=crashH.notify('qq/message',ev);
    await crashGate;
    // Snapshot disk after both .a.json and .b.json contain the uncommitted replying intent.
    const snapDisk=new Map(crashH.disk);
    snapDisk.set('member-state-bot1.b.json',snapDisk.get('member-state-bot1.a.json'));
    releaseCrash();
    await pending;
    const recovered=await runtime({now:t0+41*60*1000,disk:snapDisk,tasks:crashH.tasks,receipts:crashH.receipts,config:cfg1});
    const recStatus=await recovered.tool('get_status',{session_context:{session_id:'owner'}});
    const recJob=recStatus.result.bots[0].jobs.find(j=>j.senderId===crashCase.senderId);
    assert.ok(recJob);
    assert.equal(recJob.state,'uncertain');
    const recMembers=await recovered.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
    assert.equal(recMembers.ok,true);
    assert.equal(recMembers.result.total_count,0);
  }

  // Disconnected group command fails with QQ_NOT_CONNECTED and must not enter member directory.
  const discH=await runtime({now:t0+42*60*1000,config:cfg1});
  await discH.notify('qq/status',{botId:'bot1',state:'connecting',code:'QQ_RECONNECTING',epoch:discH.calls.findLast(c=>c.req?.method==='qq/connect')?.req.params.epoch});
  await discH.notify('qq/message',{botId:'bot1',appId:'12345',sandbox:false,kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',messageId:'m-disc-cmd',groupId:'group',senderId:'DISC_USER',senderName:'断线用户',timestamp:new Date(discH.clock.now).toISOString(),text:'/usage'});
  const discMembers=await discH.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
  assert.equal(discMembers.ok,true);
  assert.equal(discMembers.result.total_count,0);

  // Disconnecting while group /name or private /name is writing the usage ledger must NOT dispatch qq/command-reply.
  for (const discCase of [
    { kind: 'group', msgId: 'm-gname-disc', senderId: 'GNAME_DISC', text: '/name 断线昵称' },
    { kind: 'c2c', msgId: 'm-dmname-disc', senderId: '772942C8F9863DACC365E4C47F32DAE7', text: '/name group DMNAME_DISC 断线备注' },
  ]) {
    const hDisc=await runtime({now:t0+45*60*1000,config:cfg1});
    const epoch=hDisc.calls.findLast(c=>c.req?.method==='qq/connect')?.req.params.epoch;
    let releaseLedger,ledgerEntered;
    const ledgerGate=new Promise(r=>ledgerEntered=r);
    let armed=true;
    hDisc.failures.beforeWrite=async req=>{
      if(armed&&req.path==='usage-ledger.a.json'&&req.content.includes(discCase.senderId==='772942C8F9863DACC365E4C47F32DAE7'?'DMNAME_DISC':discCase.senderId)){
        armed=false;
        ledgerEntered();
        await new Promise(r=>releaseLedger=r);
      }
    };
    const ev=discCase.kind==='group'
      ? {botId:'bot1',appId:'12345',sandbox:false,epoch,kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',messageId:discCase.msgId,groupId:'group',senderId:discCase.senderId,senderName:'不应观察昵称',timestamp:new Date(hDisc.clock.now).toISOString(),text:discCase.text}
      : {botId:'bot1',appId:'12345',sandbox:false,epoch,kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:discCase.msgId,senderId:discCase.senderId,timestamp:new Date(hDisc.clock.now).toISOString(),text:discCase.text};
    const p=hDisc.notify('qq/message',ev);
    await ledgerGate;
    await hDisc.notify('qq/status',{botId:'bot1',state:'connecting',code:'QQ_RECONNECTING',epoch});
    releaseLedger();
    await p;
    assert.equal(hDisc.calls.filter(c=>c.req?.method==='qq/command-reply'&&c.req.params.messageId===discCase.msgId).length,0);
    const st=await hDisc.tool('get_status',{session_context:{session_id:'owner'}});
    const jobRow=st.result.bots[0].jobs.find(j=>j.senderId===discCase.senderId);
    assert.equal(jobRow.state,'failed');
    assert.equal(jobRow.code,'QQ_NOT_CONNECTED');
    assert.equal(jobRow.commandCommitted,true);
    // Group /name disconnected during alias save keeps the committed alias, but does NOT record observed_name or last_seen_at.
    if(discCase.kind==='group'){
      const mList=await hDisc.tool('list_group_members',{bot_id:'bot1',group_openid:'group',session_context:{session_id:'owner'}});
      assert.equal(mList.ok,true);
      assert.equal(mList.result.total_count,1);
      assert.equal(mList.result.members[0].alias,'断线昵称');
      assert.equal(mList.result.members[0].observed_name,'');
      assert.equal(mList.result.members[0].last_seen_at,null);
    }
  }

  // Crash/restart after alias is persisted in usage-ledger while qq/command-reply is still in-flight:
  // job recovers as uncertain/QQ_SEND_UNCERTAIN WITH commandCommitted=true preserved from usage-ledger.
  for (const midCrash of [
    { kind: 'group', msgId: 'm-gname-midcrash', senderId: 'GNAME_MIDCRASH', text: '/name 落盘未回昵称' },
    { kind: 'c2c', msgId: 'm-dmname-midcrash', senderId: '772942C8F9863DACC365E4C47F32DAE7', text: '/name group DMNAME_MIDCRASH 落盘未回备注' },
  ]) {
    const hMid=await runtime({now:t0+50*60*1000,config:cfg1});
    const epoch=hMid.calls.findLast(c=>c.req?.method==='qq/connect')?.req.params.epoch;
    let releaseReply,replyEntered;
    const replyGate=new Promise(r=>replyEntered=r);
    hMid.failures.node=req=>{
      if(req.method==='qq/command-reply'&&req.params.messageId===midCrash.msgId){
        replyEntered();
        return new Promise(r=>releaseReply=()=>r({ok:true,result:{sent:true,messageId:'late-ok'}}));
      }
      return null;
    };
    const ev=midCrash.kind==='group'
      ? {botId:'bot1',appId:'12345',sandbox:false,epoch,kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',messageId:midCrash.msgId,groupId:'group',senderId:midCrash.senderId,timestamp:new Date(hMid.clock.now).toISOString(),text:midCrash.text}
      : {botId:'bot1',appId:'12345',sandbox:false,epoch,kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:midCrash.msgId,senderId:midCrash.senderId,timestamp:new Date(hMid.clock.now).toISOString(),text:midCrash.text};
    const p=hMid.notify('qq/message',ev);
    await replyGate;
    const snapDisk=new Map(hMid.disk);
    releaseReply();
    await p;
    const rebootMid=await runtime({now:t0+51*60*1000,disk:snapDisk,tasks:hMid.tasks,receipts:hMid.receipts,config:cfg1});
    const stMid=await rebootMid.tool('get_status',{session_context:{session_id:'owner'}});
    const recRow=stMid.result.bots[0].jobs.find(j=>j.senderId===midCrash.senderId);
    assert.ok(recRow);
    assert.equal(recRow.state,'uncertain');
    assert.equal(recRow.code,'QQ_SEND_UNCERTAIN');
    assert.equal(recRow.commandCommitted,true);
  }

  // Config change (sandbox switch / private admin revoke) while qq/command-reply is ALREADY dispatched
  // must NOT overwrite the in-flight RPC as cancelled; snapshot restart recovers uncertain + commandCommitted=true.
  for (const inflightReconf of [
    { kind: 'group', msgId: 'm-gname-reconf', senderId: 'GNAME_RECONF', text: '/name 派发中切沙箱', mutate: c => { c.bots[0].sandbox = true; } },
    { kind: 'c2c', msgId: 'm-dmname-reconf', senderId: '772942C8F9863DACC365E4C47F32DAE7', text: '/name group DMNAME_RECONF 派发中撤权', mutate: c => { c.bots[0].privateChat.enabled = false; } },
  ]) {
    const hRec=await runtime({now:t0+55*60*1000,config:cfg1});
    const epoch=hRec.calls.findLast(c=>c.req?.method==='qq/connect')?.req.params.epoch;
    let releaseReply,replyEntered;
    const replyGate=new Promise(r=>replyEntered=r);
    hRec.failures.node=req=>{
      if(req.method==='qq/command-reply'&&req.params.messageId===inflightReconf.msgId){
        replyEntered();
        return new Promise(r=>releaseReply=()=>r({ok:true,result:{sent:true,messageId:'late-ok'}}));
      }
      return null;
    };
    const ev=inflightReconf.kind==='group'
      ? {botId:'bot1',appId:'12345',sandbox:false,epoch,kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',messageId:inflightReconf.msgId,groupId:'group',senderId:inflightReconf.senderId,timestamp:new Date(hRec.clock.now).toISOString(),text:inflightReconf.text}
      : {botId:'bot1',appId:'12345',sandbox:false,epoch,kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:inflightReconf.msgId,senderId:inflightReconf.senderId,timestamp:new Date(hRec.clock.now).toISOString(),text:inflightReconf.text};
    const p=hRec.notify('qq/message',ev);
    await replyGate;
    const nextCfg=structuredClone(cfg1);
    inflightReconf.mutate(nextCfg);
    hRec.setConfig(nextCfg);
    await hRec.ui('reload');
    const snapDisk=new Map(hRec.disk);
    releaseReply();
    await p;
    const rebootRec=await runtime({now:t0+56*60*1000,disk:snapDisk,tasks:hRec.tasks,receipts:hRec.receipts,config:nextCfg});
    const stRec=await rebootRec.tool('get_status',{session_context:{session_id:'owner'}});
    const recRow=stRec.result.bots[0].jobs.find(j=>j.senderId===inflightReconf.senderId);
    assert.ok(recRow);
    assert.equal(recRow.state,'uncertain');
    assert.equal(recRow.code,'QQ_SEND_UNCERTAIN');
    assert.equal(recRow.commandCommitted,true);
  }
});
test('revoking private admin while a proactive @ send is queued blocks dispatch before qq/send-group',async()=>{
  const privateRoute={agentKind:'codex',providerId:'local',model:'private-model',effort:'low',fastMode:false};
  const cfg=structuredClone(configuration);
  cfg.bots[0].groups[0].allowSendImages=true;
  cfg.bots[0].privateChat={enabled:true,projectId:'C:/private',route:privateRoute,allowSendImages:true,allowSendFiles:true,adminOpenids:['admin-1','admin-keep']};
  const h=await runtime({config:cfg});
  await h.notify('qq/message',{botId:'bot1',appId:'12345',kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:'dm-rev',senderId:'772942C8F9863DACC365E4C47F32DAE7',timestamp:new Date(h.clock.now).toISOString(),text:'接入'});
  const adminJob=(await h.tool('get_status',{session_context:{session_id:'owner'}})).result.bots[0].jobs.find(j=>j.chatType==='c2c');

  // Hold an owner send on bot2 inside prepare-media so the bot1 admin send queues behind it.
  cfg.bots[1].groups[0].allowSendImages=true;
  h.setConfig(cfg);
  await h.ui('reload');
  let releasePrepare,prepareEntered;
  const entered=new Promise(r=>prepareEntered=r);
  h.failures.prepareMedia=async()=>{
    prepareEntered();
    await new Promise(r=>releasePrepare=r);
    return {ok:true,result:{items:[{kind:'image',fileInfo:'INFO-1',fileName:'a.png',bytes:12,sha256:'a'.repeat(64)}]}};
  };
  const first=h.tool('send_group_message',{bot_id:'bot2',group_openid:'group',attachments:['a'.repeat(64)],request_key:'hold-1',session_context:{session_id:'owner'}});
  await entered;
  const queuedAdmin=h.tool('send_group_message',{bot_id:'bot1',group_openid:'group',text:'撤权前排队的 @',mention_openids:['U1'],request_key:'queued-admin-1',session_context:{session_id:adminJob.taskId}});
  // Disable private chat and reload config before the queue advances.
  const revokedCfg=structuredClone(cfg);
  revokedCfg.bots[0].privateChat.enabled=false;
  h.setConfig(revokedCfg);
  await h.ui('reload');
  releasePrepare();
  const [firstRes,adminRes]=await Promise.all([first,queuedAdmin]);
  assert.equal(firstRes.ok,true);
  assert.equal(adminRes.ok,false);
  assert.ok(['PROACTIVE_FORBIDDEN','PRIVATE_ADMIN_FORBIDDEN'].includes(adminRes.errorCode));
  assert.equal(h.calls.filter(c=>c.req?.method==='qq/send-group'&&c.req.params.text==='撤权前排队的 @').length,0);
});
test('runtime send_group_message reports uncertain mention status when worker omits mentionsApplied',async()=>{
  const h=await runtime();
  h.failures.node=req=>req.method==='qq/send-group'?{ok:true,result:{sent:true,messageId:'legacy-msg-1'}}:null;
  const res=await h.tool('send_group_message',{bot_id:'bot1',group_openid:'group',text:'提醒',mention_openids:['U1'],request_key:'legacy-worker-1',session_context:{session_id:'owner'}});
  assert.equal(res.ok,true);
  assert.equal(res.result.message_id,'legacy-msg-1');
  assert.equal(res.result.mentions_applied,null);
  assert.equal(res.result.mentions_uncertain,true);
  assert.match(res.result.warning,/未返回 @ 提醒状态/);
});
