import test from 'node:test';import assert from 'node:assert/strict';
import {runtime,configuration} from './runtime-fixture.mjs';
const withWait=value=>{const config=structuredClone(configuration);config.bots[0].waitAttentionMinutes=value;return config;};
const botOf=result=>result.result.bots[0];
test('default wait notice keeps a ten-minute wait quiet and flags after twenty',async()=>{
  const h=await runtime(),a=await h.receive('a');
  h.clock.now+=600001;await h.ui('self-check');
  let bot=botOf(await h.tool('get_status',{session_context:{session_id:'owner'}}));
  assert.equal(bot.config.waitAttentionMinutes,20);
  assert.notEqual(bot.jobs.find(j=>j.id===a.id).code,'WAITING_FINAL_ATTENTION');
  h.clock.now+=600001;await h.ui('self-check');
  bot=botOf(await h.tool('get_status',{session_context:{session_id:'owner'}}));
  assert.equal(bot.jobs.find(j=>j.id===a.id).code,'WAITING_FINAL_ATTENTION');
});
test('per-bot wait notice honours a configured ten minutes',async()=>{
  const h=await runtime({config:withWait(10)}),a=await h.receive('a');
  h.clock.now+=600001;await h.ui('self-check');
  const bot=botOf(await h.tool('get_status',{session_context:{session_id:'owner'}}));
  assert.equal(bot.config.waitAttentionMinutes,10);
  assert.equal(bot.jobs.find(j=>j.id===a.id).code,'WAITING_FINAL_ATTENTION');
});
test('wait notice outside ten to sixty minutes is rejected without replacing the running config',async()=>{
  for(const value of [5,9,61,70,'20',2.5]){
    const h=await runtime();h.setConfig(withWait(value));
    const result=await h.ui('reload');
    assert.equal(result.ok,false,String(value));
    assert.equal(result.error.code,'BOT_CONFIG_INVALID',String(value));
    assert.equal(botOf(await h.tool('get_status',{session_context:{session_id:'owner'}})).config.waitAttentionMinutes,20,String(value));
  }
});