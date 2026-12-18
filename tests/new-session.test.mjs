import test from 'node:test';
import assert from 'node:assert/strict';
import { route, runtime } from './runtime-fixture.mjs';

const submissions = h => h.calls.filter(c => c.kind === 'project' || c.kind === 'target-task' || c.kind === 'task');
const question = ({req}) => JSON.parse(req.text).question;

test('a real-looking group mention with /new creates a fresh task and keeps old replies bound', async () => {
  const h = await runtime();
  const old = await h.receive('old', 'old question');
  const other = await h.receive('other', 'other member', {senderId:'other'});
  const otherGroup = await h.receive('other-group', 'other group', {groupId:'group2'});
  const next = await h.receive('new', ' <@!12345>  /new\nnext question ', {hasAttachments:true,imageCount:1});
  assert.notEqual(next.taskId, old.taskId);
  const opening = submissions(h).at(-1);
  assert.equal(opening.kind, 'project');
  assert.deepEqual({...opening.req.target}, {kind:'project',id:'C:/project'});
  assert.deepEqual({...opening.req.route}, route);
  assert.equal(Object.hasOwn(opening.req, 'permissionMode'), false);
  assert.deepEqual(JSON.parse(opening.req.text), {request_id:next.id,question:'next question'});
  assert.equal(opening.req.attachments.length, 1);
  assert.equal((await h.receive('followup')).taskId, next.taskId);
  assert.equal((await h.receive('other-followup', 'q', {senderId:'other'})).taskId, other.taskId);
  assert.equal((await h.receive('group-followup', 'q', {groupId:'group2'})).taskId, otherGroup.taskId);
  assert.equal((await h.reply({...old,taskId:next.taskId})).errorCode, 'QUESTION_FORBIDDEN');
  assert.equal((await h.reply(old)).ok, true);
  assert.equal(h.calls.findLast(c => c.req?.method === 'qq/reply').req.params.messageId, 'old');
  assert.equal((await h.receive('after-old-reply')).taskId, next.taskId);
});

test('standalone /new makes no model or QQ send, persists through restart, and is deduplicated', async () => {
  const h = await runtime();
  const old = await h.receive('old');
  await h.receive('reset', '<@12345> /new ');
  assert.equal(submissions(h).length, 1);
  assert.ok(!h.calls.some(c => ['qq/reply','qq/final-active','qq/send-group'].includes(c.req?.method)));
  assert.equal((await h.tool('get_status', {session_context:{session_id:'owner'}})).result.bots[0].conversationCount, 0);
  const reboot = await runtime({disk:h.disk,tasks:h.tasks,receipts:h.receipts,runs:h.runs,now:h.clock.now+100});
  const next = await reboot.receive('after-reset');
  assert.notEqual(next.taskId, old.taskId);
  await reboot.receive('reset', '/new');
  assert.equal((await reboot.receive('after-duplicate')).taskId, next.taskId);
  assert.equal(submissions(reboot).filter(c => c.kind === 'project').length, 1);
  assert.equal((await reboot.reply(old)).ok, true);
});

test('buffered messages on each side of /new use the right task in input order', async () => {
  const h = await runtime();
  const old = await h.receive('old');
  await h.notify('qq/status', {botId:'bot1',state:'connecting'});
  const buffered = [['before','before'],['new','/new first fresh'],['after','after'],['reset','/new'],['last','after bare reset']];
  for (const [id,text] of buffered) await h.receive(id, text);
  assert.equal(submissions(h).length, 1);
  await h.notify('qq/status', {botId:'bot1',state:'connected'});
  const [,before,opening,after,last] = submissions(h);
  assert.deepEqual(submissions(h).map(c => c.kind), ['project','target-task','project','target-task','project']);
  assert.deepEqual([before,opening,after,last].map(question), ['before','first fresh','after','after bare reset']);
  assert.equal(before.req.target.id, old.taskId);
  assert.equal(after.req.target.id, h.receipts.get(opening.req.requestKey).taskId);
});

test('/new without text can still open a new task with an image', async () => {
  const h = await runtime(), old = await h.receive('old');
  const next = await h.receive('new','/new',{hasAttachments:true,imageCount:1});
  assert.notEqual(next.taskId, old.taskId);
  assert.equal(question(submissions(h).at(-1)), '');
  assert.equal(submissions(h).at(-1).req.attachments.length, 1);
});

test('only a leading standalone token on an otherwise eligible @ is a command', async () => {
  const h = await runtime(), old = await h.receive('old');
  await h.receive('no-at', '/new', {rawEventType:'GROUP_MESSAGE_CREATE'});
  await h.receive('wrong-group', '/new', {groupId:'unconfigured'});
  await h.receive('bad-image', '/new', {hasAttachments:true,attachmentCode:'IMAGE_FORMAT_UNSUPPORTED'});
  assert.equal(submissions(h).length, 1);
  for (const [i,text] of ['说明 /new','/newer','/new?','<@!99999> /new','<@!12345> 说明 /new'].entries()) {
    assert.equal((await h.receive(`literal-${i}`, text)).taskId, old.taskId);
    assert.equal(question(submissions(h).at(-1)), text);
  }
});

test('clearing history does not revive a queued message with a new task', async () => {
  const h = await runtime(), old = await h.receive('old');
  await h.notify('qq/status', {botId:'bot1',state:'connecting'});
  await h.receive('queued-after-old');
  await h.ui('clear-history');
  await h.notify('qq/status', {botId:'bot1',state:'connected'});
  const jobs = (await h.tool('get_status', {session_context:{session_id:'owner'}})).result.bots[0].jobs;
  assert.ok(jobs.some(j => j.code === 'SESSION_UNAVAILABLE'));
  assert.equal(submissions(h).length, 1);
  const next = await h.receive('new-after-clear');
  assert.notEqual(next.taskId, old.taskId);
  assert.deepEqual(submissions(h).map(c => c.kind), ['project', 'project']);
});

for (const [code,options,extra] of [
  ['PROJECT_NOT_FOUND', {}, {}],
  ['IMAGE_HOST_UNSUPPORTED', {capabilities:{messageAttachments:{kinds:[]}}}, {hasAttachments:true,imageCount:1}],
]) test(`/new does not resume the old task after ${code}, even across restart`, async () => {
  const h = await runtime(options), old = await h.receive('old');
  if (code === 'PROJECT_NOT_FOUND') h.failures.resolve = code;
  await h.receive('new', '/new preflight failure', extra);
  const jobs = (await h.tool('get_status', {session_context:{session_id:'owner'}})).result.bots[0].jobs;
  assert.ok(jobs.some(j => j.id !== old.id && j.state === 'failed' && j.code === code));
  assert.equal(submissions(h).length, 1);
  const reboot = await runtime({disk:h.disk,tasks:h.tasks,receipts:h.receipts,runs:h.runs,now:h.clock.now+100});
  const next = await reboot.receive('after-failure', 'after-failure');
  assert.notEqual(next.taskId, old.taskId);
  assert.deepEqual(submissions(reboot).map(c => c.kind), ['project']);
  assert.equal(question(submissions(reboot)[0]), 'after-failure');
  assert.equal((await reboot.reply(old)).ok, true);
});

test('an uncertain /new is not replayed, and neither the old nor uncertain task gets the followup', async () => {
  const h = await runtime(), old = await h.receive('old');
  h.failures.afterProject = () => {throw Object.assign(new Error('lost'), {code:'DELIVERY_UNCERTAIN'});};
  const unclear = await h.receive('new','/new q');
  assert.equal(unclear.state, 'uncertain');
  h.failures.afterProject = null;
  const next = await h.receive('followup');
  await h.ui('self-check');
  const firstFresh = h.receipts.get(unclear.id).taskId;
  assert.notEqual(next.taskId, old.taskId);
  assert.notEqual(next.taskId, firstFresh);
  assert.equal((await h.receive('after-self-check')).taskId, next.taskId);
  assert.equal(submissions(h).filter(c => c.req.requestKey === unclear.id).length, 1);
  assert.equal((await h.reply({...unclear,taskId:firstFresh})).ok, true);
});

test('/new can replace the active route when all member routing slots are occupied', async () => {
  const h = await runtime();
  for (let i=0;i<80;i++) await h.receive(`old-${i}`, 'q', {senderId:`member-${i}`});
  const old = submissions(h).at(-1);
  const next = await h.receive('replacement', '/new q', {senderId:'member-79'});
  assert.notEqual(next.taskId, h.receipts.get(old.req.requestKey).taskId);
  assert.equal((await h.tool('get_status', {session_context:{session_id:'owner'}})).result.bots[0].conversationCount, 80);
  assert.equal((await h.receive('followup','q',{senderId:'member-79'})).taskId, next.taskId);
});
