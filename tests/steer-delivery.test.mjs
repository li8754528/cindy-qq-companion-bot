import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,configuration,route} from './runtime-fixture.mjs';

const jobs=async h=>(await h.tool('get_status',{session_context:{session_id:'owner'}})).result.bots[0].jobs;

test('visible group and private followups steer the existing task after syncing model without passing route',async()=>{
  const config=structuredClone(configuration);
  config.bots[0].privateChat={enabled:true,projectId:'C:/private',route:{...route,model:'private-model'},allowSendImages:true,allowSendFiles:true,adminOpenids:[]};
  const h=await runtime({config});
  const first=await h.receive('g-1','第一问');
  const second=await h.receive('g-2','追问',{hasAttachments:true,imageCount:1});
  assert.equal(second.taskId,first.taskId);
  assert.equal(second.state,'waiting');
  assert.equal(h.calls.filter(c=>c.kind==='task').length,0);
  const steerCall=h.calls.find(c=>c.kind==='target-task');
  assert.ok(steerCall);
  assert.deepEqual({...steerCall.req.target},{kind:'task',id:first.taskId});
  assert.equal(steerCall.req.delivery,'steer');
  assert.equal(steerCall.req.route,undefined);
  assert.equal(steerCall.req.attachments.length,1);
  assert.equal(h.calls.filter(c=>c.kind==='set-model'&&c.req.taskId===first.taskId).length,1);
  assert.equal((await h.reply(second,'追问回答')).ok,true);

  await h.notify('qq/message',{botId:'bot1',appId:'12345',kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:'dm-1',senderId:'admin-1',timestamp:new Date(h.clock.now).toISOString(),text:'私聊1'});
  await h.notify('qq/message',{botId:'bot1',appId:'12345',kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:'dm-2',senderId:'admin-1',timestamp:new Date(h.clock.now).toISOString(),text:'私聊2'});
  const dmSteer=h.calls.findLast(c=>c.kind==='target-task');
  assert.equal(dmSteer.req.delivery,'steer');
  assert.equal(dmSteer.req.route,undefined);
  assert.equal(JSON.parse(dmSteer.req.text).question,'私聊2');
});

test('hidden task protection switches followups directly to queued tasks.send before touching targets.send',async()=>{
  const h=await runtime();
  const first=await h.receive('visible-first','初始问题');
  // Simulate the owner or host hiding an existing visible task.
  h.tasks.get(first.taskId).hidden=true;
  const second=await h.receive('after-hidden','隐藏后追问');
  assert.equal(second.taskId,first.taskId);
  assert.equal(second.state,'waiting');
  assert.equal(h.runs.get(second.runId).status,'queued');
  assert.equal(h.calls.filter(c=>c.kind==='target-task').length,0);
  const queued=h.calls.find(c=>c.kind==='task');
  assert.ok(queued);
  assert.equal(queued.req.taskId,first.taskId);
  assert.equal((await h.reply(second,'隐藏后回答')).ok,true);
});

test('race where task becomes hidden right before targets.send falls back safely to queued tasks.send',async()=>{
  const h=await runtime();
  const first=await h.receive('race-first','初始问题');
  h.failures.targetTaskSend=req=>{
    // Simulate task turning hidden concurrently and contextBridge stripping error.code.
    const task=h.tasks.get(req.target.id);
    task.hidden=true;
    task.revision+=1;
    throw new Error('TARGET_UNAVAILABLE');
  };
  const second=await h.receive('race-second','竞态隐藏追问');
  assert.equal(second.taskId,first.taskId);
  assert.equal(second.state,'waiting');
  assert.equal(h.runs.get(second.runId).status,'queued');
  assert.equal(h.calls.filter(c=>c.kind==='target-task').length,1);
  assert.equal(h.calls.filter(c=>c.kind==='target-get').length,1);
  const queued=h.calls.find(c=>c.kind==='task');
  assert.ok(queued);
  assert.equal(queued.req.expectedRevision,2);
  assert.equal((await h.reply(second,'竞态回退回答')).ok,true);
});

test('accepted target receipt after lost ACK resolves without double-sending via tasks.send',async()=>{
  const h=await runtime();
  const first=await h.receive('ack-first','初始问题');
  h.failures.afterTargetTask=()=>{throw Object.assign(new Error('IPC lost'),{code:'DELIVERY_UNCERTAIN'});};
  const second=await h.receive('ack-second','丢回执追问');
  assert.equal(second.taskId,first.taskId);
  assert.equal(second.state,'waiting');
  assert.equal(h.calls.filter(c=>c.kind==='target-task').length,1);
  assert.equal(h.calls.filter(c=>c.kind==='task').length,0);
  assert.equal((await h.reply(second,'不重发回答')).ok,true);
});

test('pending target receipt never falls back to tasks.send even if task becomes hidden',async()=>{
  const h=await runtime();
  const first=await h.receive('pending-first','初始问题');
  h.failures.targetTaskSend=req=>{
    h.receipts.set(req.requestKey,{accepted:false,taskId:req.target.id,target:req.target,status:'pending'});
    h.tasks.get(req.target.id).hidden=true;
    throw Object.assign(new Error('DELIVERY_UNCERTAIN'),{code:'DELIVERY_UNCERTAIN'});
  };
  await h.receive('pending-second','可能已入队');
  const uncertain=(await jobs(h)).find(j=>j.state==='uncertain');
  assert.ok(uncertain);
  assert.equal(h.calls.filter(c=>c.kind==='target-task').length,1);
  assert.equal(h.calls.filter(c=>c.kind==='task').length,0);
});

test('non-hidden TARGET_UNAVAILABLE does not blindly fall back to tasks.send',async()=>{
  const h=await runtime();
  const first=await h.receive('non-hidden-first','初始问题');
  h.failures.targetTaskSend='TARGET_UNAVAILABLE';
  await h.receive('non-hidden-second','可见任务错误');
  assert.equal(h.calls.filter(c=>c.kind==='target-task').length,1);
  assert.equal(h.calls.filter(c=>c.kind==='task').length,0);
  const current=(await jobs(h)).find(j=>j.id!==first.id);
  assert.equal(current.state,'uncertain');
  assert.equal(current.code,'TARGET_UNAVAILABLE');
});

test('self-check recovers an uncertain task-target followup from exact accepted receipt without replaying',async()=>{
  const h=await runtime();
  const first=await h.receive('recover-first','初始问题');
  let key;
  h.failures.targetTaskSend=req=>{
    key=req.requestKey;
    // Receipt is not yet visible during the inline check, then appears as accepted before self-check.
    throw Object.assign(new Error('lost'),{code:'DELIVERY_UNCERTAIN'});
  };
  await h.receive('recover-second','后续丢回执');
  const before=(await jobs(h)).find(j=>j.id===key);
  assert.equal(before.state,'uncertain');
  h.failures.targetTaskSend=null;
  h.receipts.set(key,{accepted:true,taskId:first.taskId,delivery:'steer',target:{kind:'task',id:first.taskId},status:'accepted'});
  await h.ui('self-check');
  const recovered=(await jobs(h)).find(j=>j.id===key);
  assert.equal(recovered.state,'waiting');
  assert.equal(recovered.code,'HOST_RECEIPT_RECOVERED');
  assert.equal(recovered.finalEligible,true);
  assert.equal(h.calls.filter(c=>c.kind==='target-task').length,1);
  assert.equal((await h.reply(recovered,'自检恢复回答')).ok,true);
});
