import assert from 'node:assert/strict';
import { build } from 'vite';

async function load(entry) {
  const [bundle] = await build({ configFile: false, logLevel: 'silent',
    build: { write: false, lib: { entry, formats: ['es'], fileName: 'test' } } });
  return import('data:text/javascript;base64,' + Buffer.from(bundle.output[0].code).toString('base64'));
}
const { createPanelQueues } = await load('src/app/utils/miroOperationQueue.ts');
const { createMiroHandler } = await load('dev/miro-live-handler.ts');
const { emptyBoard, fitBatch } = await load('src/app/utils/rehearsal.ts');
const queues = createPanelQueues();
const handle = createMiroHandler('mock');
const area = { x: 0, y: 0, width: 3000, height: 1500 };
const items = ['A','B'].map((id,i) => ({ id, type: 'frame',
  geometry: { width: area.width, height: area.height },
  position: { x: i * 4000, y: 0, relativeTo: 'canvas_center' } }));
let release, started;
const blocked = new Promise(resolve => { release = resolve; });
const editing = new Promise(resolve => { started = resolve; });
globalThis.fetch = async (url, {method,body}) => {
  if (method === 'GET' && url.includes('/items?')) return Response.json({data: items});
  const payload = JSON.parse(body);
  if (method === 'POST') {
    const item = { ...payload, type: 'shape', id: String(items.length) };
    item.position.relativeTo = 'parent_top_left';
    items.push(item);
    return Response.json(item);
  }
  assert.equal(method, 'PATCH');
  const item = items.find(i => i.id === url.split('/').at(-1));
  if (item.parent.id === 'A') { started(); await blocked; }
  Object.assign(item,payload);
  item.position.relativeTo = 'parent_top_left';
  return Response.json(item);
};
const request = (frame, update) => handle(new Request('https://mock.test/?boardId=venue123&' +
  (frame ? 'frameId=' + frame : 'mode=panels'), update ? { method:'PUT', body: JSON.stringify({...update, area}) } : {}));
async function send(frame, update) {
  const response = await request(frame,update);
  const data = await response.json();
  assert.equal(response.status, 200, data.error);
  assert.equal(data.frameId, frame);
  return data.board;
}
const add = (board,id) => fitBatch(board,[{id,text:id,type:'fact'}],area,[]);
const a = await send('A',{ baseline: emptyBoard, next: add(emptyBoard,'A1') });
const moved = structuredClone(a);
moved.cards[0].y += 400;
const edit = queues('venue123:A')(() => send('A',{baseline:a,next:moved,organizing:true}),false);
await Promise.race([editing,edit.then(() => assert.fail('missing move'))]);
let sameStarted = false;
const same = queues('venue123:A')(() => { sameStarted = true; return send('A'); });
assert.equal((await request('A')).status,409);
assert.equal((await request()).status,200);
const b = await queues('venue123:B')(() => send('B',{baseline:emptyBoard,next:add(emptyBoard,'B1')}));
assert.equal(sameStarted,false);
assert.deepEqual(b.cards.map(c=>c.text),['B1']);
release();
await edit;
const after = await same;
assert.equal(after.cards[0].y,moved.cards[0].y);
assert.deepEqual(await send('B'),b);
assert.deepEqual(items.slice(2).map(i=>[i.parent.id,i.data.content]),[['A','A1'],['B','B1']]);
const appended = await send('A',{baseline:after,next:add(after,'A2')});
const plan = structuredClone(after);
plan.cards[0].y += 40;
const merged = await send('A',{baseline:after,next:plan,organizing:true});
assert.deepEqual(merged.cards,[plan.cards[0],appended.cards[1]]);
assert.equal((await request('A',{baseline:after,next:plan,organizing:true})).status,409);
assert.deepEqual(await send('B'),b);
console.log('Miro frame isolation and concurrent edits passed');
