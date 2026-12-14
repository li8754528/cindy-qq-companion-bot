import test from 'node:test';
import assert from 'node:assert/strict';
import {runtime} from './runtime-fixture.mjs';

const requests=(h,method)=>h.calls.filter(c=>c.req?.method===method).map(c=>c.req.params);

test('accepted question gets one immediate passive receipt, keeping original reference and answer chain',async()=>{
  const h=await runtime();
  const job=await h.receive('a','question',{msgIdx:'ref',botId:'bot2'});
  await h.receive('a','question',{msgIdx:'ref',botId:'bot2'});
  const receipts=requests(h,'qq/ack');
  assert.equal(receipts.length,1);
  assert.equal(receipts[0].botId,'bot2');
  assert.equal(receipts[0].messageId,'a');
  assert.equal(receipts[0].msgIdx,'ref');
  h.failures.node=()=>({ok:true,result:{sent:true,messageId:'first',refIdx:'answer-ref'}});
  assert.ok((await h.reply(job)).ok);
  assert.ok((await h.reply(job,'more')).ok);
  assert.deepEqual(requests(h,'qq/reply').map(p=>[p.replySeq,p.msgIdx]),[[2,'ref'],[3,'answer-ref']]);
});

test('typed @, reset-only, unconfigured group and failed submission stay silent',async()=>{
  const h=await runtime();
  await h.receive('fake','@bot hello',{rawEventType:'GROUP_MESSAGE_CREATE'});
  await h.receive('reset','/new');
  await h.receive('unconfigured','hello',{groupId:'other'});
  h.failures.targetSend='UNAVAILABLE';
  await h.receive('failed','hello',{senderId:'other'});

  assert.equal(requests(h,'qq/ack').length,0);
});

test('lost receipt never falls back or replays, including after restart',async()=>{
  const h=await runtime();
  h.failures.node=()=>({ok:false,errorCode:'TIMEOUT'});
  const job=await h.receive('a','question',{msgIdx:'original'});
  assert.equal(requests(h,'qq/ack').length,1);
  assert.equal(requests(h,'qq/final-active').length,0);
  const restored=await runtime({disk:h.disk,tasks:h.tasks,receipts:h.receipts});

  assert.equal(requests(restored,'qq/ack').length,0);
  assert.ok((await restored.reply(job)).ok);
  assert.equal(requests(restored,'qq/reply')[0].replySeq,2);
  assert.equal(requests(restored,'qq/reply')[0].msgIdx,'original');
});

test('pending receipt does not block the answer or the next question',{timeout:2000},async()=>{
  const h=await runtime();
  let finish;
  const pending=new Promise(resolve=>{finish=resolve;});
  h.failures.node=req=>req.method==='qq/ack'?pending:{ok:true,result:{sent:true,messageId:'answer'}};
  try{
    const job=await h.receive('first');
    assert.equal(requests(h,'qq/ack').length,1);
    assert.ok((await h.reply(job)).ok);
    await h.receive('second');
    assert.deepEqual(requests(h,'qq/ack').map(p=>p.messageId),['first','second']);
  }finally{finish({ok:true,result:{sent:true}});}
});
