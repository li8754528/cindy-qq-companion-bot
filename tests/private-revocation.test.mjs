import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,configuration} from './runtime-fixture.mjs';
import {StateStore} from '../src/state-store.mjs';
import {OWNER_PRIVATE_OPENID} from '../src/config.mjs';

const privateRoute={agentKind:'codex',providerId:'local',model:'private-model',effort:'low',fastMode:false};
const privateConfig=(patch={})=>{const config=structuredClone(configuration);config.bots[0].privateChat={enabled:true,projectId:'C:/private',route:privateRoute,allowSendImages:true,allowSendFiles:true,adminOpenids:[],...patch};return config;};
const dm=(h,messageId,text,senderId=OWNER_PRIVATE_OPENID)=>h.notify('qq/message',{botId:'bot1',appId:'12345',kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId,senderId,timestamp:new Date(h.clock.now).toISOString(),text});
const ownerStatus=async h=>(await h.tool('get_status',{session_context:{session_id:'owner'}})).result;
const jobFor=async(h,userId,state)=>(await ownerStatus(h)).bots[0].jobs.find(j=>j.chatType==='c2c'&&j.userId===userId&&(!state||j.state===state));
const disablePrivate=async h=>{h.setConfig(privateConfig({enabled:false}));await h.ui('reload',{botId:null});};
const waitFor=async predicate=>{for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,1));}throw new Error('condition timeout');};

test('queued private job is cancelled when private chat is disabled while non-owner is never accepted',async()=>{
  const h=await runtime({config:privateConfig()});
  await h.notify('qq/status',{botId:'bot1',state:'error',code:'NODE_STOPPED'});
  await dm(h,'q-a','owner queued',OWNER_PRIVATE_OPENID);
  await dm(h,'q-stranger','stranger queued','stranger-2');
  assert.equal(h.calls.filter(c=>c.kind==='project').length,0);
  await disablePrivate(h);
  await h.notify('qq/status',{botId:'bot1',state:'connected'});
  await new Promise(r=>setTimeout(r,5));
  assert.equal(h.calls.filter(c=>c.kind==='project').length,0);
  const a=await jobFor(h,OWNER_PRIVATE_OPENID);
  assert.ok(a);
  assert.equal(a.state,'cancelled');
  assert.equal(a.code,'PRIVATE_ADMIN_REVOKED');
  assert.equal(await jobFor(h,'stranger-2'),undefined);
});

test('continued private reply is rejected after private chat is disabled without dispatch',async()=>{
  const h=await runtime({config:privateConfig()});
  await dm(h,'c-a','owner continue',OWNER_PRIVATE_OPENID);
  const a=await jobFor(h,OWNER_PRIVATE_OPENID,'waiting');
  assert.equal((await h.tool('reply_to_qq',{request_id:a.id,text:'first',session_context:{session_id:a.taskId}})).ok,true);
  const before=h.calls.filter(c=>c.req?.method==='qq/reply').length;
  await disablePrivate(h);
  const cont=await h.tool('reply_to_qq',{request_id:a.id,text:'second',session_context:{session_id:a.taskId}});
  assert.equal(cont.ok,false);
  assert.equal(cont.errorCode,'PRIVATE_ADMIN_REVOKED');
  assert.equal(h.calls.filter(c=>c.req?.method==='qq/reply').length,before);
});

test('disabling private chat blocks waiting query, reply and media dispatch',async()=>{
  const h=await runtime({config:privateConfig()});
  await dm(h,'d-a','owner waiting',OWNER_PRIVATE_OPENID);
  const a=await jobFor(h,OWNER_PRIVATE_OPENID,'waiting');
  await disablePrivate(h);
  const aq=await h.tool('get_question',{request_id:a.id,session_context:{session_id:a.taskId}});
  assert.equal(aq.ok,false);
  assert.equal(aq.errorCode,'PRIVATE_ADMIN_REVOKED');
  const ar=await h.tool('reply_to_qq',{request_id:a.id,text:'blocked',session_context:{session_id:a.taskId}});
  assert.equal(ar.ok,false);
  assert.equal(ar.errorCode,'PRIVATE_ADMIN_REVOKED');
  assert.equal(h.calls.filter(c=>c.req?.method==='qq/reply').length,0);
  const media=await h.tool('reply_to_qq',{request_id:a.id,attachments:['a'.repeat(64)],session_context:{session_id:a.taskId}});
  assert.equal(media.ok,false);
  assert.equal(media.errorCode,'PRIVATE_ADMIN_REVOKED');
  assert.equal(h.calls.filter(c=>c.req?.method==='qq/prepare-media').length,0);
});

test('old private task/history loses admin scope on appId, sandbox or bot enabled change and never becomes owner',async()=>{
  for(const patch of [{appId:'99999'},{sandbox:true},{enabled:false}]){
    const h=await runtime({config:privateConfig()});
    await dm(h,'id-a','identity',OWNER_PRIVATE_OPENID);
    const a=await jobFor(h,OWNER_PRIVATE_OPENID,'waiting');
    const config=privateConfig();
    if(patch.appId!==undefined)config.bots[0].appId=patch.appId;
    if(patch.sandbox!==undefined)config.bots[0].sandbox=patch.sandbox;
    if(patch.enabled!==undefined)config.bots[0].enabled=patch.enabled;
    h.setConfig(config);
    await h.ui('reload');
    const status=await h.tool('get_status',{session_context:{session_id:a.taskId}});
    assert.equal(status.result.caller_scope.kind,'qq-request');
    assert.notEqual(status.result.caller_scope.kind,'owner');
    const send=await h.tool('send_group_message',{bot_id:'bot1',group_openid:'group',text:'blocked',request_key:'identity-'+patch.appId+'-'+patch.sandbox+'-'+patch.enabled,session_context:{session_id:a.taskId}});
    assert.equal(send.ok,false);
    assert.equal(send.errorCode,'PROACTIVE_FORBIDDEN');
    assert.equal(h.calls.filter(c=>c.req?.method==='qq/send-group').length,0);
  }
});

test('update_group_settings rechecks the caller after the serialized config lock',async()=>{
  const h=await runtime({config:privateConfig()});
  await dm(h,'lock-a','owner waiting',OWNER_PRIVATE_OPENID);
  const a=await jobFor(h,OWNER_PRIVATE_OPENID,'waiting');
  let release; const gate=new Promise(r=>release=r); let entered=false;
  h.failures.beforeKvRead=()=>{entered=true;return gate;};
  const first=h.tool('update_group_settings',{bot_id:'bot1',group_openid:'group',label:'owner-update',session_context:{session_id:'owner'}});
  await waitFor(()=>entered);
  h.setConfig(privateConfig({enabled:false}));
  const second=h.tool('update_group_settings',{bot_id:'bot1',group_openid:'group2',label:'A-update',session_context:{session_id:a.taskId}});
  await new Promise(r=>setTimeout(r,5));
  h.failures.beforeKvRead=null;
  release();
  const firstResult=await first,secondResult=await second;
  assert.equal(firstResult.ok,true);
  assert.equal(secondResult.ok,false);
  assert.equal(secondResult.errorCode,'PRIVATE_ADMIN_FORBIDDEN');
  const group2=h.config().bots.find(b=>b.id==='bot1').groups.find(g=>g.groupOpenid==='group2');
  assert.notEqual(group2?.label,'A-update');
});

test('history-only private task also loses admin scope after appId change',async()=>{
  const now=Date.now();
  const state={schema:6,jobs:[],groups:[],histories:[{id:'history-only',key:JSON.stringify(['bot1','12345',false,'c2c',OWNER_PRIVATE_OPENID,'cfg']),chatType:'c2c',appId:'12345',sandbox:false,senderId:OWNER_PRIVATE_OPENID,taskId:'history-task',updatedAt:now,accepted:true}]};
  const disk=new Map(),io={read:async p=>disk.get(p)??null,write:async(p,text)=>disk.set(p,text)};
  await new StateStore(io,'member-state-bot1').write(state);
  const h=await runtime({config:privateConfig(),disk});
  const before=await h.tool('get_status',{session_context:{session_id:'history-task'}});
  assert.equal(before.result.caller_scope.kind,'private-admin');
  const config=privateConfig();config.bots[0].appId='99999';h.setConfig(config);
  await h.ui('reload');
  const after=await h.tool('get_status',{session_context:{session_id:'history-task'}});
  assert.equal(after.result.caller_scope.kind,'qq-request');
  assert.notEqual(after.result.caller_scope.kind,'owner');
});
