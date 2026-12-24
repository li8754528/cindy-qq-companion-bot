import test from 'node:test';import assert from 'node:assert/strict';import {EventEmitter} from 'node:events';
import {QQClientBridge} from '../src/qq-client.mjs';import {rejectedMessage} from '../src/delivery-policy.mjs';
const path='/v2/groups/group/messages',rejection=()=>Object.assign(new Error('private upstream detail'),{name:'ApiError',httpStatus:400,path,bizCode:40034005});
async function fixture(send=async()=>({id:'confirmed'})){const bot=new EventEmitter(),calls=[],events=[];bot.start=async()=>bot.emit('ready');bot.stop=()=>{};bot.send=async value=>{calls.push(value);return send(value);};const bridge=new QQClientBridge(()=>bot,(method,params)=>events.push({method,params}));bridge.connect({appId:'12345',sandbox:false,epoch:'epoch'},'fake-secret');await Promise.resolve();return {bridge,bot,calls,events,params:{appId:'12345',sandbox:false,epoch:'epoch',groupId:'group',messageId:'ROBOT-inbound',requestId:'request',msgIdx:'REFIDX_original',text:'same final'}};}
test('msg_id and message_reference use distinct original identities; active omits msg_id',async()=>{let count=0;const h=await fixture(async()=>{if(++count===1)throw rejection();return {id:'active'};});assert.equal((await h.bridge.reply(h.params)).outcome,'rejected');assert.equal((await h.bridge.finalActive(h.params)).sent,true);assert.equal(h.calls[0].target.msgId,'ROBOT-inbound');assert.equal(h.calls[1].target.msgId,undefined);assert.deepEqual(h.calls[0].messageReference,{message_id:'REFIDX_original'});assert.deepEqual(h.calls[1].messageReference,h.calls[0].messageReference);assert.ok(h.calls.every(c=>c.content==='same final'&&c.target.targetId==='group'&&c.extra.msg_seq===1));await h.bridge.finalActive(h.params);assert.equal(h.calls.length,2);});
test('missing reference is omitted rather than invented from inbound messageId',async()=>{const h=await fixture();delete h.params.msgIdx;await h.bridge.reply(h.params);assert.equal(h.calls[0].messageReference,undefined);});
for(const error of [{name:'ApiError',httpStatus:400,path},{name:'ApiError',httpStatus:503,path,bizCode:40034005},{name:'ApiError',httpStatus:400,path,bizCode:99999},{name:'ApiError',httpStatus:400,path:'/app/getAppAccessToken',bizCode:40034005},{name:'Error',httpStatus:400,path,bizCode:40034005}])test('unproven error '+JSON.stringify(error)+' is uncertain and cannot enable active retry',async()=>{const h=await fixture(async()=>{throw error;});assert.equal((await h.bridge.reply(h.params)).outcome,'uncertain');await assert.rejects(h.bridge.finalActive(h.params),e=>e.code==='FINAL_STATE_REQUIRED');assert.equal(h.calls.length,1);assert.deepEqual(rejectedMessage(error,path),{sent:false,outcome:'uncertain',code:'QQ_SEND_UNCERTAIN'});});
test('duplicate stage and concurrent in-flight final do not dispatch twice',async()=>{let release;const gate=new Promise(r=>release=r);const h=await fixture(async()=>{await gate;return {id:'sent'};});const first=h.bridge.reply(h.params);assert.equal((await h.bridge.reply(h.params)).outcome,'uncertain');assert.equal(h.calls.length,1);release();await first;assert.equal((await h.bridge.reply(h.params)).messageId,'sent');assert.equal(h.calls.length,1);});
test('unbound active, changed destination/text/environment and connection epoch fail before network',async()=>{const h=await fixture();await assert.rejects(h.bridge.finalActive(h.params));await h.bridge.reply(h.params);await assert.rejects(h.bridge.reply({...h.params,text:'different'}),e=>e.code==='FINAL_CONFLICT');await assert.rejects(h.bridge.reply({...h.params,groupId:'different'}));await assert.rejects(h.bridge.reply({...h.params,sandbox:true}));await assert.rejects(h.bridge.reply({...h.params,epoch:'different'}));assert.equal(h.calls.length,1);});
test('confirmed HTTP response without message id and generation changes remain uncertain',async()=>{const h=await fixture(async()=>({}));assert.equal((await h.bridge.reply(h.params)).outcome,'uncertain');const changed=await fixture(async()=>{changed.bridge.disconnect();return {id:'maybe'};});assert.equal((await changed.bridge.reply(changed.params)).outcome,'uncertain');});
test('incoming reference index is safely projected without raw ext/auth_token',async()=>{const h=await fixture();h.bot.emit('message',{}, {kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',groupOpenid:'group',senderId:'sender',messageId:'m',content:'question',timestamp:'2026-11-07T00:00:00Z',msgIdx:'REFIDX_m',messageScene:{ext:['msg_idx=REFIDX_m','auth_token=DO_NOT_LEAK']},raw:{private:'DO_NOT_LEAK'}});const event=h.events.find(e=>e.method==='qq/message');assert.equal(event.params.msgIdx,'REFIDX_m');assert.equal(event.params.sandbox,false);assert.equal(event.params.epoch,'epoch');assert.equal(event.params.timestamp,'2026-11-07T00:00:00Z');assert.ok(!JSON.stringify(h.events).includes('DO_NOT_LEAK'));});
test('bounded worker cache releases only known terminal rows and never evicts uncertain sends',async()=>{for(const sent of [true,false]){const h=await fixture();h.bridge.finalRecords=new Map(Array.from({length:200},(_,i)=>['old-'+i,{signature:'old',reply:sent?{sent:true,messageId:'old'}:{sent:false,outcome:'uncertain'}}]));if(sent){assert.equal((await h.bridge.reply(h.params)).sent,true);assert.equal(h.calls.length,1);}else{await assert.rejects(h.bridge.reply(h.params),e=>e.code==='FINAL_INBOX_FULL');assert.equal(h.calls.length,0);}assert.equal(h.bridge.finalRecords.size,200);}});
test('blank SDK reference projection is treated as no index, without forwarding raw ext',async()=>{const h=await fixture();h.bot.emit('message',{}, {kind:'group',rawEventType:'GROUP_AT_MESSAGE_CREATE',groupOpenid:'group',senderId:'sender',messageId:'m',content:'q',msgIdx:'',raw:{auth_token:'PRIVATE'}});const message=h.events.find(e=>e.method==='qq/message');assert.equal(message.params.msgIdx,undefined);assert.ok(!JSON.stringify(h.events).includes('PRIVATE'));});

test('each reply mentions the initiator and exposes only the returned quote index', async () => {
  const h = await fixture(async () => ({id:'outbound',ext_info:{ref_idx:'outbound-index'}}));
  const first = {...h.params,senderId:'original-member',replySeq:1};
  const receipt = await h.bridge.reply(first);
  assert.equal(receipt.refIdx,'outbound-index');
  await h.bridge.reply({...first,replySeq:2,msgIdx:receipt.refIdx,text:'second'});
  await h.bridge.reply({...first,replySeq:3,msgIdx:undefined,text:'third'});
  assert.deepEqual(h.calls.map(call=>call.messageReference?.message_id),['REFIDX_original','outbound-index',undefined]);
  assert.deepEqual(h.calls.map(call=>call.extra.msg_seq),[1,2,3]);
  assert.ok(h.calls.every(call=>call.msgType===2 && call.content===undefined && call.markdown.content.startsWith('<qqbot-at-user id="original-member" /> ')));
});

test('receipt only quotes the original or mentions the author and rejects stale connections',async()=>{
  const h=await fixture();
  const params={...h.params,senderId:'member'};delete params.text;
  await h.bridge.acknowledge(params);
  await h.bridge.acknowledge({...params,messageId:'other',msgIdx:undefined});
  assert.deepEqual(h.calls[0],{target:{scope:'group',targetId:'group',msgId:'ROBOT-inbound'},msgType:0,content:'收到啦，正在处理 👀',messageReference:{message_id:'REFIDX_original'},extra:{msg_seq:1}});
  assert.equal(h.calls[1].markdown.content,'<qqbot-at-user id="member" /> 收到啦，正在处理 👀');
  assert.equal(h.calls[1].messageReference,undefined);
  await assert.rejects(h.bridge.acknowledge({...params,epoch:'stale'}),{code:'QQ_NOT_CONNECTED'});
  assert.equal(h.calls.length,2);
});

test('C2C events forward the trusted user identity and never invent a group id', async () => {
  const h = await fixture();
  h.bot.emit('message', {}, { kind: 'c2c', rawEventType: 'C2C_MESSAGE_CREATE', senderId: 'user-1', messageId: 'dm-1', content: '你好', timestamp: '2026-11-07T00:00:00Z', msgIdx: 'REFIDX_dm', raw: { private: 'DO_NOT_LEAK' } });
  const event = h.events.find(e => e.method === 'qq/message');
  assert.equal(event.params.kind, 'c2c');
  assert.equal(event.params.chatType, 'c2c');
  assert.equal(event.params.senderId, 'user-1');
  assert.equal(event.params.groupId, undefined);
  assert.equal(event.params.msgIdx, 'REFIDX_dm');
  assert.ok(!JSON.stringify(h.events).includes('DO_NOT_LEAK'));
});

test('acknowledge, commandReply, reply and inbound image caching accept messageIds up to 512 chars and reject >512', async () => {
  const real161 = 'ROBOT1.0_wZGT997C.GISyyMb7u6-9EISd0opAVTn5NwchNUsnxhFefSBLRJ1DA4ebGOlEHNsmMpVvvj82mEfJxpV6qPE95soIUXkUbWCNewxTQJ4fKjYn4ZfYOotQb7acA1.HfaCz5TXArtDezeUpqDsxmCaZw!!';
  const max512 = 'ROBOT1.0_' + 'b'.repeat(503);
  const over513 = 'ROBOT1.0_' + 'c'.repeat(504);
  assert.equal(real161.length, 161);
  assert.equal(max512.length, 512);
  assert.equal(over513.length, 513);

  const h = await fixture(async () => ({ id: 'sent-long', ext_info: { ref_idx: 'ref-1' } }));
  assert.equal((await h.bridge.acknowledge({ appId: '12345', sandbox: false, epoch: 'epoch', groupId: 'group', messageId: real161, msgIdx: 'REF', senderId: 'member' })).sent, true);
  assert.equal((await h.bridge.commandReply({ appId: '12345', sandbox: false, epoch: 'epoch', chatType: 'group', groupId: 'group', messageId: max512, msgIdx: 'REF', senderId: 'member', text: 'cmd' })).sent, true);
  assert.equal((await h.bridge.reply({ ...h.params, messageId: max512, requestId: 'req-long', senderId: 'member' })).sent, true);

  await assert.rejects(h.bridge.acknowledge({ appId: '12345', sandbox: false, epoch: 'epoch', groupId: 'group', messageId: over513, msgIdx: 'REF', senderId: 'member' }), { code: 'INVALID_REPLY' });
  await assert.rejects(h.bridge.commandReply({ appId: '12345', sandbox: false, epoch: 'epoch', chatType: 'group', groupId: 'group', messageId: over513, msgIdx: 'REF', senderId: 'member', text: 'cmd' }), { code: 'INVALID_REPLY' });
  await assert.rejects(h.bridge.reply({ ...h.params, messageId: over513, requestId: 'req-over', senderId: 'member' }), { code: 'INVALID_REPLY' });

  h.bot.emit('message', {}, { kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE', groupOpenid: 'group', senderId: 'member', messageId: real161, content: 'img', timestamp: '2026-12-24T09:29:07Z', attachments: [{ content_type: 'image/png', url: 'https://multimedia.nt.qq.com.cn/download?a=1', filename: 'a.png', size: 10 }] });
  assert.equal(h.bridge.inboundImages.size, 1);
  h.bot.emit('message', {}, { kind: 'group', rawEventType: 'GROUP_AT_MESSAGE_CREATE', groupOpenid: 'group', senderId: 'member', messageId: over513, content: 'img', timestamp: '2026-12-24T09:29:08Z', attachments: [{ content_type: 'image/png', url: 'https://multimedia.nt.qq.com.cn/download?a=2', filename: 'b.png', size: 10 }] });
  assert.equal(h.bridge.inboundImages.size, 1);
});
