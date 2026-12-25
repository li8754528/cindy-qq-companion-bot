import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,configuration} from './runtime-fixture.mjs';
import {OWNER_PRIVATE_OPENID} from '../src/config.mjs';

const privateRoute={agentKind:'codex',providerId:'local',model:'private-model',effort:'low',fastMode:false};
const plain=value=>JSON.parse(JSON.stringify(value));
const privateConfig=(patch={})=>{const config=structuredClone(configuration);config.bots[0].privateChat={enabled:true,projectId:'C:/private',route:privateRoute,allowSendImages:true,allowSendFiles:true,adminOpenids:[],...patch};return config;};
const dm=(h,messageId,text='私聊问题',extra={})=>h.notify('qq/message',{botId:'bot1',appId:'12345',kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId,senderId:OWNER_PRIVATE_OPENID,timestamp:new Date(h.clock.now).toISOString(),text,...extra});
const ownerStatus=async h=>(await h.tool('get_status',{session_context:{session_id:'owner'}})).result;
const ownerJobs=async h=>(await ownerStatus(h)).bots[0].jobs;
const privateJob=async h=>(await ownerJobs(h)).find(j=>j.chatType==='c2c');
const groupJob=async h=>(await ownerJobs(h)).find(j=>j.chatType==='group');

test('private chat stays closed by default and never creates a task',async()=>{
  const h=await runtime();
  await dm(h,'dm-closed');
  assert.equal(h.calls.filter(c=>c.kind==='project').length,0);
  const status=await ownerStatus(h);
  assert.equal(status.bots[0].gateway.counts.filteredByReason.private_chat_disabled,1);
});

test('private chat uses its own project, route and prompt, replies to C2C and isolates owner from groups',async()=>{
  const h=await runtime({config:privateConfig()});
  await dm(h,'dm-a','私聊问题');
  const project=h.calls.find(c=>c.kind==='project').req;
  assert.equal(project.target.id,'C:/private');
  assert.deepEqual(plain(project.route),privateRoute);
  const payload=JSON.parse(project.text);
  assert.deepEqual(payload,{request_id:project.requestKey,question:'私聊问题',channel:'c2c',bot_id:'bot1',sender_id:OWNER_PRIVATE_OPENID,admin:true});
  const job=await privateJob(h);
  assert.equal(job.chatType,'c2c');
  assert.equal(job.userId,OWNER_PRIVATE_OPENID);
  const question=await h.tool('get_question',{request_id:job.id,session_context:{session_id:job.taskId}});
  assert.equal(question.result.chat_type,'c2c');
  assert.equal(question.result.user_openid,OWNER_PRIVATE_OPENID);
  assert.equal(question.result.allow_send_images,true);
  const reply=await h.tool('reply_to_qq',{request_id:job.id,text:'私聊答复',session_context:{session_id:job.taskId}});
  assert.equal(reply.ok,true);
  const sent=h.calls.find(c=>c.req?.method==='qq/reply').req.params;
  assert.equal(sent.chatType,'c2c');
  assert.equal(sent.scope,'c2c');
  assert.equal(sent.senderId,OWNER_PRIVATE_OPENID);
  assert.equal(sent.groupId,undefined);
  await dm(h,'dm-b','继续');
  assert.equal((await ownerJobs(h)).find(j=>j.chatType==='c2c'&&j.userId===OWNER_PRIVATE_OPENID&&j.state==='waiting').taskId,job.taskId);
  await dm(h,'dm-c','别人',{senderId:'stranger-2'});
  assert.equal((await ownerJobs(h)).filter(j=>j.chatType==='c2c'&&j.userId==='stranger-2').length,0);
  await h.receive('group-msg','群问题');
  assert.equal(h.calls.findLast(c=>c.kind==='project').req.target.id,'C:/project');
  assert.notEqual((await groupJob(h)).taskId,job.taskId);
});

test('private chat is hardcoded to sole owner only, ignoring non-owner even when listed in adminOpenids and rejecting missing identity',async()=>{
  const h=await runtime({config:privateConfig({adminOpenids:['admin-1','admin-2']})});
  await dm(h,'dm-owner-ok','ok',{senderId:OWNER_PRIVATE_OPENID});
  assert.equal(h.calls.filter(c=>c.kind==='project'&&c.req.target.id==='C:/private').length,1);
  await dm(h,'dm-non-owner-1','no',{senderId:'admin-1'});
  await dm(h,'dm-non-owner-2','no',{senderId:'stranger-1'});
  assert.equal(h.calls.filter(c=>c.kind==='project'&&c.req.target.id==='C:/private').length,1);
  assert.equal(h.calls.filter(c=>c.req?.method==='qq/command-reply'||c.req?.method==='qq/reply').length,0);
  await h.notify('qq/message',{botId:'bot1',appId:'12345',kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:'dm-missing',timestamp:new Date(h.clock.now).toISOString(),text:'missing'});
  assert.equal(h.calls.filter(c=>c.kind==='project'&&c.req.target.id==='C:/private').length,1);
  const status=await ownerStatus(h);
  assert.ok(status.bots[0].gateway.counts.filteredByReason.private_admin_denied>=2);
  assert.ok(status.bots[0].gateway.counts.filteredByReason.invalid_identifiers>=1);
});

test('private admin status and management tools are scoped to this bot and its known groups',async()=>{
  const h=await runtime({config:privateConfig()});
  await dm(h,'dm-tools');
  const job=await privateJob(h);
  const status=(await h.tool('get_status',{session_context:{session_id:job.taskId}})).result;
  assert.equal(status.caller_scope.kind,'private-admin');
  assert.equal(status.bots.length,1);
  assert.equal(status.bots[0].id,'bot1');
  assert.deepEqual(plain(status.bots[0].groups.map(g=>g.group_openid).sort()),['group','group2']);
  assert.equal(status.bots[0].config.privateChat.enabled,true);
  const sent=await h.tool('send_group_message',{bot_id:'bot1',group_openid:'group',text:'公告',request_key:'admin-send-1',session_context:{session_id:job.taskId}});
  assert.equal(sent.ok,true);
  assert.equal(h.calls.filter(c=>c.req?.method==='qq/send-group').length,1);
  const otherBot=await h.tool('send_group_message',{bot_id:'bot2',group_openid:'group',text:'bad',request_key:'admin-send-2',session_context:{session_id:job.taskId}});
  assert.equal(otherBot.ok,false);
  assert.equal(otherBot.errorCode,'PRIVATE_ADMIN_FORBIDDEN');
  const unknown=await h.tool('send_group_message',{bot_id:'bot1',group_openid:'unknown',text:'bad',request_key:'admin-send-3',session_context:{session_id:job.taskId}});
  assert.equal(unknown.ok,false);
  assert.equal(unknown.errorCode,'PRIVATE_ADMIN_FORBIDDEN');
  const updated=await h.tool('update_group_settings',{bot_id:'bot1',group_openid:'group',label:'技术群',allow_send_images:true,session_context:{session_id:job.taskId}});
  assert.equal(updated.ok,true);
  const saved=h.config().bots.find(b=>b.id==='bot1').groups.find(g=>g.groupOpenid==='group');
  assert.equal(saved.label,'技术群');
  assert.equal(saved.allowSendImages,true);
  const otherUpdate=await h.tool('update_group_settings',{bot_id:'bot2',group_openid:'group',label:'bad',session_context:{session_id:job.taskId}});
  assert.equal(otherUpdate.ok,false);
  assert.equal(otherUpdate.errorCode,'PRIVATE_ADMIN_FORBIDDEN');
  await h.receive('group-a','群问题');
  await h.receive('group-b','另一群',{groupId:'group2'});
  const run=await h.tool('end_group_session',{bot_id:'bot1',group_openid:'group',session_context:{session_id:job.taskId}});
  assert.equal(run.ok,true);
  assert.equal(run.result.ended,1);
  const after=(await h.tool('get_status',{session_context:{session_id:job.taskId}})).result;
  assert.equal(after.bots[0].conversation_count,2);
  const groupTask=await groupJob(h);
  const forbidden=await h.tool('update_group_settings',{bot_id:'bot1',group_openid:'group',label:'x',session_context:{session_id:groupTask.taskId}});
  assert.equal(forbidden.ok,false);
  assert.equal(forbidden.errorCode,'PROACTIVE_FORBIDDEN');
});

test('private media policy is open by default but closed switches block before upload',async()=>{
  const h=await runtime({config:privateConfig({allowSendImages:false,allowSendFiles:false})});
  await dm(h,'dm-media','发图');
  const job=await privateJob(h);
  const question=await h.tool('get_question',{request_id:job.id,session_context:{session_id:job.taskId}});
  assert.equal(question.result.allow_send_images,false);
  assert.equal(question.result.allow_send_files,false);
  const reply=await h.tool('reply_to_qq',{request_id:job.id,attachments:['a'.repeat(64)],session_context:{session_id:job.taskId}});
  assert.equal(reply.ok,false);
  assert.equal(reply.errorCode,'C2C_IMAGE_SEND_DISABLED');
  assert.equal(h.calls.filter(c=>c.req?.method==='qq/prepare-media').length,0);
});

test('disabling private chat revokes management tools for existing private session',async()=>{
  const h=await runtime({config:privateConfig()});
  await dm(h,'dm-revoke');
  const job=await privateJob(h);
  assert.equal((await h.tool('get_status',{session_context:{session_id:job.taskId}})).result.caller_scope.kind,'private-admin');
  h.setConfig(privateConfig({enabled:false}));
  await h.ui('reload');
  const status=(await h.tool('get_status',{session_context:{session_id:job.taskId}})).result;
  assert.equal(status.caller_scope.kind,'qq-request');
  const update=await h.tool('update_group_settings',{bot_id:'bot1',group_openid:'group',label:'x',session_context:{session_id:job.taskId}});
  assert.equal(update.ok,false);
  assert.equal(update.errorCode,'PROACTIVE_FORBIDDEN');
});

test('private admin cannot manage an observed but unconfigured group',async()=>{
  const h=await runtime({config:privateConfig()});
  await dm(h,'dm-observe');
  const job=await privateJob(h);
  await h.receive('observed-only','问题',{groupId:'ordinary'});
  const status=(await h.tool('get_status',{session_context:{session_id:job.taskId}})).result;
  assert.ok(status.bots[0].groups.some(g=>g.group_openid==='ordinary'&&g.configured===false));
  for(const [tool,args] of [
    ['send_group_message',{bot_id:'bot1',group_openid:'ordinary',text:'bad',request_key:'ordinary-send'}],
    ['update_group_settings',{bot_id:'bot1',group_openid:'ordinary',label:'bad'}],
    ['end_group_session',{bot_id:'bot1',group_openid:'ordinary'}]
  ]){
    const result=await h.tool(tool,{...args,session_context:{session_id:job.taskId}});
    assert.equal(result.ok,false);
    assert.equal(result.errorCode,'PRIVATE_ADMIN_FORBIDDEN');
  }
  assert.equal(h.calls.filter(c=>c.req?.method==='qq/send-group').length,0);
});

test('private chat image inputs use the C2C image scope and native bytes',async()=>{
  const h=await runtime({config:privateConfig()});
  await dm(h,'dm-image','看图',{hasAttachments:true,imageCount:1});
  const project=h.calls.find(c=>c.kind==='project').req;
  assert.equal(project.attachments.length,1);
  const imageCall=h.calls.find(c=>c.kind==='node'&&c.req.method==='qq/images');
  assert.equal(imageCall.req.params.chatType,'c2c');
  assert.equal(imageCall.req.params.senderId,OWNER_PRIVATE_OPENID);
  assert.equal(imageCall.req.params.groupId,undefined);
});

test('private chat accepts real QQ messageId format while still rejecting invalid identifiers',async()=>{
  const realMessageId='ROBOT1.0_ijlBeGOEV6cS6ihPI1hpz8yVLDzlqxnaqyRc.y1sr3WVbz27Wl5YfkIzxNtpDAuVSxY0b4ts5JTAIR5F-bG00Q!!';
  const h=await runtime({config:privateConfig()});
  await dm(h,realMessageId,'hi',{senderId:OWNER_PRIVATE_OPENID});
  const project=h.calls.find(c=>c.kind==='project').req;
  assert.equal(project.target.id,'C:/private');
  const job=await privateJob(h);
  assert.ok(job);
  assert.equal(job.userId,OWNER_PRIVATE_OPENID);
  const question=await h.tool('get_question',{request_id:job.id,session_context:{session_id:job.taskId}});
  assert.equal(question.ok,true);
  assert.equal(question.result.user_openid,OWNER_PRIVATE_OPENID);
  const reply=await h.tool('reply_to_qq',{request_id:job.id,text:'hello',session_context:{session_id:job.taskId}});
  assert.equal(reply.ok,true);
  const sent=h.calls.find(c=>c.req?.method==='qq/reply').req.params;
  assert.equal(sent.messageId,realMessageId);
  assert.equal(sent.senderId,OWNER_PRIVATE_OPENID);

  const countBefore=(await ownerStatus(h)).bots[0].gateway.counts.filteredByReason.invalid_identifiers||0;
  await dm(h,'   ','blank-id',{senderId:OWNER_PRIVATE_OPENID});
  await dm(h,'x'.repeat(513),'overlong-id',{senderId:OWNER_PRIVATE_OPENID});
  await dm(h,'valid-msg-id','bad-sender',{senderId:'../bad.id'});
  const countAfter=(await ownerStatus(h)).bots[0].gateway.counts.filteredByReason.invalid_identifiers||0;
  assert.equal(countAfter-countBefore,3);
  assert.equal(h.calls.filter(c=>c.kind==='project').length,1);

  const longC2cId='ROBOT1.0_'+'a'.repeat(152);
  assert.equal(longC2cId.length,161);
  await dm(h,longC2cId,'long-id-followup',{senderId:OWNER_PRIVATE_OPENID});
  assert.equal(h.calls.filter(c=>c.kind==='target-task').length,1);
});
