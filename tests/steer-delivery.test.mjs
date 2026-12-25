import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,configuration,route} from './runtime-fixture.mjs';
import {routeMatchesTask} from '../src/host-task.mjs';
import {sanitizeErrorDetail} from '../src/controller.mjs';
import {StateStore} from '../src/state-store.mjs';

const jobs=async h=>(await h.tool('get_status',{session_context:{session_id:'owner'}})).result.bots[0].jobs;

test('visible group and private followups skip redundant setModel when task route is unchanged, and sync when route drifts',async()=>{
  const config=structuredClone(configuration);
  config.bots[0].privateChat={enabled:true,projectId:'C:/private',route:{...route,model:'private-model'},allowSendImages:true,allowSendFiles:true,adminOpenids:['admin-1']};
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
  // Route unchanged: skips redundant setModel round-trip.
  assert.equal(h.calls.filter(c=>c.kind==='set-model'&&c.req.taskId===first.taskId).length,0);
  assert.equal((await h.reply(second,'追问回答')).ok,true);

  // Simulate manual model switch in Cindy UI: followup must sync route via setModel once.
  h.tasks.get(first.taskId).resolvedConfig={...route,model:'manual-override-model'};
  const third=await h.receive('g-3','漂移后追问');
  assert.equal(third.taskId,first.taskId);
  assert.equal(third.state,'waiting');
  assert.equal(h.calls.filter(c=>c.kind==='set-model'&&c.req.taskId===first.taskId).length,1);
  assert.equal((await h.reply(third,'同步后回答')).ok,true);

  await h.notify('qq/message',{botId:'bot1',appId:'12345',kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:'dm-1',senderId:'772942C8F9863DACC365E4C47F32DAE7',timestamp:new Date(h.clock.now).toISOString(),text:'私聊1'});
  await h.notify('qq/message',{botId:'bot1',appId:'12345',kind:'c2c',rawEventType:'C2C_MESSAGE_CREATE',messageId:'dm-2',senderId:'772942C8F9863DACC365E4C47F32DAE7',timestamp:new Date(h.clock.now).toISOString(),text:'私聊2'});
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
    throw Object.assign(new Error('HTTP 504 Gateway Timeout'),{code:'DELIVERY_UNCERTAIN',beforeSend:true});
  };
  await h.receive('recover-second','后续丢回执');
  const before=(await jobs(h)).find(j=>j.id===key);
  assert.equal(before.state,'uncertain');
  assert.equal(before.errorDetail,'HTTP 504 Gateway Timeout');
  assert.equal(h.results.some(x=>x.type==='notify'&&x.tone==='error'),false);
  h.failures.targetTaskSend=null;
  h.receipts.set(key,{accepted:true,taskId:first.taskId,delivery:'steer',target:{kind:'task',id:first.taskId},status:'accepted'});
  await h.ui('self-check');
  const recovered=(await jobs(h)).find(j=>j.id===key);
  assert.equal(recovered.state,'waiting');
  assert.equal(recovered.code,'HOST_RECEIPT_RECOVERED');
  assert.equal(recovered.errorDetail,undefined);
  assert.equal(recovered.finalEligible,true);
  assert.equal(h.calls.filter(c=>c.kind==='target-task').length,1);
  assert.equal((await h.reply(recovered,'自检恢复回答')).ok,true);
});

test('routeMatchesTask handles resolvedConfig normalization, modelGroup, and remote device differences',()=>{
  const base={agentKind:'cc',providerId:'xai-1',model:'xai/grok-4.7',effort:'xhigh',fastMode:false};
  assert.equal(routeMatchesTask({resolvedConfig:{...base,agentKind:'claude-code'}},base),true);
  assert.equal(routeMatchesTask({resolvedConfig:{...base,agentDeviceId:'local'}},base),true);
  assert.equal(routeMatchesTask({resolvedConfig:{...base,effort:'high'}},base),false);
  assert.equal(routeMatchesTask({resolvedConfig:{...base,fastMode:true}},base),false);
  assert.equal(routeMatchesTask({resolvedConfig:{...base,agentDeviceId:'dev-2'}},base),false);
  assert.equal(routeMatchesTask({resolvedConfig:base},{...base,modelGroup:'smart-group'}),false);
  assert.equal(routeMatchesTask({resolvedConfig:{...base,modelGroup:'smart-group'}},base),false);
  assert.equal(routeMatchesTask({taskId:'t1'},base),false);
  assert.equal(sanitizeErrorDetail('  API error:\n502\tupstream unreachable  '), 'API error: 502 upstream unreachable');
});

test('smart route with modelGroup still calls setModel on followup',async()=>{
  const config=structuredClone(configuration);
  config.bots[0].groups[0].route={...route,modelGroup:'smart-coding'};
  const h=await runtime({config});
  const first=await h.receive('mg-1','首问');
  const second=await h.receive('mg-2','追问');
  assert.equal(second.taskId,first.taskId);
  assert.equal(h.calls.filter(c=>c.kind==='set-model'&&c.req.taskId===first.taskId).length,1);
});

test('before-send setModel failure records real error info, notifies owner, and does not misclassify as DELIVERY_UNCERTAIN',async()=>{
  const config=structuredClone(configuration);
  config.bots[0].groups[0].label='核心测试群';
  const h=await runtime({config});
  const first=await h.receive('err-1','初始问题');
  // Force route drift so setModel executes, then fail setModel without a host error.code.
  h.tasks.get(first.taskId).resolvedConfig={...route,model:'drifted-model'};
  h.failures.setModel=()=>{throw new Error('API error: 502 upstream unreachable: TypeError: fetch failed · model not changed');};
  await h.receive('err-2','SECRET_USER_QUESTION_DO_NOT_LEAK');

  const status=(await h.tool('get_status',{session_context:{session_id:'owner'}})).result;
  const failed=status.bots[0].jobs.find(j=>j.state==='failed');
  assert.ok(failed);
  assert.equal(failed.code,'MODEL_SYNC_FAILED');
  assert.match(failed.errorDetail,/502 upstream unreachable/);
  assert.ok(!failed.errorDetail.includes('SECRET_USER_QUESTION_DO_NOT_LEAK'));

  // Diagnostic event and console error log capture real error info without leaking question text.
  const diagEvent=status.bots[0].gateway.recentEvents.find(ev=>ev.type==='delivery_failed');
  assert.ok(diagEvent);
  assert.equal(diagEvent.code,'MODEL_SYNC_FAILED');
  assert.equal(diagEvent.beforeSend,true);
  assert.match(diagEvent.detail,/502 upstream unreachable/);
  assert.ok(h.consoleErrors.some(args=>JSON.stringify(args).includes('502 upstream unreachable')));
  assert.ok(!JSON.stringify(h.consoleErrors).includes('SECRET_USER_QUESTION_DO_NOT_LEAK'));

  // Owner receives a Cindy notify toast with real error details, never silent.
  const notices=h.results.filter(x=>x.type==='notify');
  assert.equal(notices.length,1);
  assert.equal(notices[0].tone,'error');
  assert.match(notices[0].text,/技术答疑/);
  assert.match(notices[0].text,/核心测试群/);
  assert.match(notices[0].text,/MODEL_SYNC_FAILED/);
  assert.match(notices[0].text,/502 upstream unreachable/);
  assert.ok(notices[0].text.length<=200);
  assert.ok(!notices[0].text.includes('SECRET_USER_QUESTION_DO_NOT_LEAK'));

  // Persisted errorDetail survives restart cleanly and never blocks subsequent questions.
  h.failures.setModel=null;
  const reboot=await runtime({disk:h.disk,tasks:h.tasks,receipts:h.receipts,runs:h.runs,config,now:h.clock.now+100});
  const rebootStatus=(await reboot.tool('get_status',{session_context:{session_id:'owner'}})).result;
  assert.equal(rebootStatus.bootError,null);
  const persistedFailed=rebootStatus.bots[0].jobs.find(j=>j.id===failed.id);
  assert.equal(persistedFailed.code,'MODEL_SYNC_FAILED');
  assert.match(persistedFailed.errorDetail,/502 upstream unreachable/);
  const next=await reboot.receive('err-3','恢复后提问');
  assert.equal(next.state,'waiting');
  assert.equal(next.taskId,first.taskId);
});

test('before-send project resolve failure preserves real error code and notifies owner',async()=>{
  const h=await runtime();
  h.failures.resolve='TARGET_UNAVAILABLE';
  await h.receive('res-fail','项目不可用提问');
  const status=(await h.tool('get_status',{session_context:{session_id:'owner'}})).result;
  const failed=status.bots[0].jobs.find(j=>j.state==='failed');
  assert.ok(failed);
  assert.equal(failed.code,'TARGET_UNAVAILABLE');
  assert.equal(failed.errorDetail,undefined); // Arbitrary host text is not a diagnostic.
  const notices=h.results.filter(x=>x.type==='notify');
  assert.equal(notices.length,1);
  assert.equal(notices[0].tone,'error');
  assert.match(notices[0].text,/TARGET_UNAVAILABLE/);
});

test('rejected setModel IPC marks failure before submission, notifies once and preserves the conversation',async()=>{
  const tasks=new Map();
  let attempts=0;
  const h=await runtime({tasks,taskEnvelope:req=>{
    if(req.kind==='setModel'){
      attempts++;
      throw Object.freeze(new Error('IPC closed'));
    }
    return tasks.has(req.taskId)?{ok:true,data:tasks.get(req.taskId)}:{ok:false,error:{code:'TASK_NOT_FOUND'}};
  }});
  const first=await h.receive('ipc-1');
  const task=tasks.get(first.taskId);
  task.resolvedConfig={...route,model:'other'};
  await h.receive('ipc-2');
  const failed=(await jobs(h)).find(j=>j.id!==first.id);
  assert.equal(attempts,1);
  assert.equal(failed.state,'failed');
  assert.equal(failed.code,'MODEL_SYNC_FAILED');
  assert.equal(h.calls.filter(c=>['target-task','task'].includes(c.kind)).length,0);
  assert.deepEqual(h.results.filter(x=>x.type==='notify').map(x=>x.tone),['error']);
  task.resolvedConfig=route;
  const next=await h.receive('ipc-3');
  assert.equal(next.taskId,first.taskId);
  assert.equal(next.state,'waiting');
});

test('host error echoes never reach storage, status, UI, console or notices',async()=>{
  const h=await runtime();
  const first=await h.receive('echo-1');
  h.tasks.get(first.taskId).resolvedConfig={...route,model:'other'};
  const question='SYNTHETIC_QUESTION';
  h.failures.setModel=()=>{throw Object.assign(new Error(
    'API error: 502 upstream unreachable\nAuthorization: Bearer SYNTHETIC_KEY\n'+question
  ),{code:'UPSTREAM_FAILURE'});};
  await h.receive('echo-2',question);
  const failed=(await jobs(h)).find(j=>j.state==='failed');
  assert.equal(failed.code,'UPSTREAM_FAILURE');
  assert.equal(failed.errorDetail,'API error: 502 upstream unreachable');
  assert.equal(h.results.filter(x=>x.type==='notify').length,1);
  assert.ok(h.consoleErrors.length);
  assert.doesNotMatch(JSON.stringify([[...h.disk.values()],h.results,h.consoleErrors]),/SYNTHETIC_KEY|SYNTHETIC_QUESTION/);
  h.failures.setModel=()=>{throw Object.assign(new Error(question),{code:'bad code: SYNTHETIC_KEY'});};
  await h.receive('echo-3',question);
  assert.ok((await jobs(h)).some(j=>j.state==='failed'&&j.code==='DELIVERY_FAILED'&&!j.errorDetail));
  assert.doesNotMatch(JSON.stringify([[...h.disk.values()],h.results,h.consoleErrors]),/SYNTHETIC_KEY|SYNTHETIC_QUESTION/);
});

test('a restart scrubs previously saved raw diagnostics from both state copies before exposing them',async()=>{
  const disk=new Map();
  const io={read:async p=>disk.get(p)??null,write:async(p,text)=>disk.set(p,text)};
  const store=new StateStore(io,'member-state-bot1');
  const job={id:'request',chatType:'group',appId:'12345',groupId:'group',senderId:'sender',messageId:'message',
    createdAt:Date.now(),state:'failed',finalEligible:false,code:'MODEL_SYNC_FAILED',
    errorDetail:'HTTP 503 Service Unavailable Authorization: Bearer SYNTHETIC_KEY'};
  await store.write({schema:6,jobs:[job],groups:[],histories:[]});
  const h=await runtime({disk});
  assert.equal(h.first.result.bootError,null);
  assert.equal((await jobs(h))[0].errorDetail,'HTTP 503 Service Unavailable');
  assert.doesNotMatch(JSON.stringify([[...disk.values()],h.results]),/SYNTHETIC_KEY/);
});

test('an in-flight notification rejection does not strand the next failure notice',async()=>{
  let rejectFirst;
  const firstNotice=new Promise((_,reject)=>{rejectFirst=reject;});
  let calls=0;
  const h=await runtime({onNotify:()=>++calls===1?firstNotice:{ok:true}});
  h.failures.resolve='TARGET_UNAVAILABLE';
  await h.receive('notice-1');
  h.failures.resolve='PROJECT_NOT_FOUND';
  await h.receive('notice-2');
  assert.equal(calls,1);
  rejectFirst(new Error('IPC closed'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,2);
  assert.match(h.results.filter(x=>x.type==='notify').at(-1).text,/PROJECT_NOT_FOUND/);
});
