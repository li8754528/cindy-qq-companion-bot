import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime,configuration} from './runtime-fixture.mjs';

function quietConfig(permission='follow', grant) {
  const config=structuredClone(configuration);
  Object.assign(config.bots[0].groups[0], {quiet:true,quietPermission:permission}, grant?{quietGrant:grant}:{});
  return config;
}

test('quiet group creates a hidden IM task, keeps the selected route and reuses it for later messages',async()=>{
  const h=await runtime({config:quietConfig()});
  const first=await h.receive('first','问题',{hasAttachments:true,imageCount:1});
  assert.equal(first.state,'waiting');
  const created=h.calls.find(c=>c.kind==='create').req;
  assert.equal(created.hidden,true);assert.equal(created.imProject,'im-project');
  assert.equal(created.imOverride.route.model,'model-one');assert.equal(Object.hasOwn(created.imOverride,'permissionMode'),false);
  assert.equal(h.calls.filter(c=>c.kind==='project').length,0);
  assert.equal(h.calls.find(c=>c.kind==='task').req.attachments.length,1);
  assert.equal((await h.reply(first)).ok,true);
  const second=await h.receive('second');
  assert.equal(second.taskId,first.taskId);
  assert.equal(h.calls.filter(c=>c.kind==='create').length,1);
  assert.equal(h.calls.filter(c=>c.kind==='task').length,2);
  assert.equal((await h.tool('send_group_message',{bot_id:'bot1',group_openid:'other',text:'bad',request_key:'bad',session_context:{session_id:first.taskId}})).errorCode,'PROACTIVE_FORBIDDEN');
});

test('turning quiet on preserves old reply eligibility and moves new messages to a hidden task',async()=>{
  const h=await runtime(),old=await h.receive('old');
  h.setConfig(quietConfig());await h.ui('reload');
  const next=await h.receive('new');assert.notEqual(next.taskId,old.taskId);
  assert.equal((await h.reply(old)).ok,true);assert.equal((await h.reply(next)).ok,true);
  assert.equal(h.tasks.get(next.taskId).hidden,true);
});

test('a task the owner has shown in the task list is not silently hidden or reused',async()=>{
  const h=await runtime({config:quietConfig()}),first=await h.receive('first');
  h.tasks.get(first.taskId).hidden=false;
  const next=await h.receive('next');
  assert.notEqual(next.taskId,first.taskId);
  assert.equal(h.tasks.get(first.taskId).hidden,false);
  assert.equal(h.tasks.get(next.taskId).hidden,true);
});

test('quiet task read failure after creation is still before sending the question',async()=>{
  const h=await runtime({config:quietConfig(),taskEnvelope:req=>({
    ok:false,error:{code:req.taskId==='owner'?'TASK_NOT_FOUND':'TASK_READ_FAILURE',message:'untrusted details'}
  })});
  await h.receive('read-failed');
  const {result}=await h.tool('get_status',{session_context:{session_id:'owner'}});
  const job=result.bots[0].jobs[0];
  assert.equal(job.state,'failed');
  assert.equal(job.code,'TASK_READ_FAILURE');
  assert.equal(job.errorDetail,undefined);
  assert.equal(h.calls.filter(c=>c.kind==='create').length,1);
  assert.equal(h.calls.filter(c=>['task','project','target-task'].includes(c.kind)).length,0);
  assert.deepEqual(h.results.filter(x=>x.type==='notify').map(x=>x.tone),['error']);
});

test('unsupported host does not fall back to a visible task',async()=>{
  const h=await runtime({config:quietConfig(),capabilities:{hiddenTasks:false}});
  await h.receive('unsupported');
  const status=await h.tool('get_status',{session_context:{session_id:'owner'}});
  assert.equal(status.result.bots[0].jobs[0].code,'QUIET_UNAVAILABLE');
  assert.equal(status.result.bots[0].jobs[0].state,'failed');
  assert.equal(h.calls.filter(c=>c.kind==='project'||c.kind==='task'||c.kind==='create').length,0);
});

test('quiet permission selection uses host confirmation and forwards only the issued grant',async()=>{
  const h=await runtime();
  const prepared=await h.ui('quiet-prepare',{groupId:'group',permission:'bypassPermissions'});
  assert.equal(prepared.ok,true);assert.equal(prepared.data.grant,'test-grant');
  assert.equal(h.calls.find(c=>c.kind==='confirm-im').req.conversation.kind,'group');
  h.setConfig(quietConfig('bypassPermissions',prepared.data.grant));await h.ui('reload');
  await h.receive('permission');
  const override=h.calls.find(c=>c.kind==='create').req.imOverride;
  assert.equal(override.permissionMode,'bypassPermissions');assert.equal(override.permissionGrant,'test-grant');
  h.failures.confirm=true;
  const refused=await h.ui('quiet-prepare',{groupId:'group',permission:'auto'});
  assert.equal(refused.ok,false);assert.equal(refused.error.code,'CONFIRMATION_REQUIRED');
});

test('an uncertain quiet send is not retried or recovered through a project receipt',async()=>{
  const h=await runtime({config:quietConfig()});h.failures.taskSend='DELIVERY_UNCERTAIN';
  await h.receive('unknown');
  await h.ui('self-check');
  const status=await h.tool('get_status',{session_context:{session_id:'owner'}});
  assert.equal(status.result.bots[0].jobs[0].state,'uncertain');
  assert.equal(h.calls.filter(c=>c.kind==='task').length,1);
  assert.equal(h.calls.filter(c=>c.kind==='target-get').length,0);
});

test('only a quiet task waiting for owner input triggers a warning',async()=>{
  const h=await runtime({config:quietConfig()}),first=await h.receive('wait');
  await h.event('did-approval-start',{sessionId:'unrelated',requestId:'a'});
  assert.equal(h.results.filter(x=>x.type==='notify').length,0);
  await h.event('did-user-input-start',{sessionId:first.taskId,requestId:'b'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.results.filter(x=>x.type==='notify').length,1);
});
