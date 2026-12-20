import assert from 'node:assert/strict';
import { build } from 'vite';

const [bundle] = await build({
  configFile: false, logLevel: 'silent',
  build: { write: false, lib: { entry: 'src/app/utils/rehearsal.ts', formats: ['es'], fileName: 'test' } },
});
const { appendNodes, fitBatch, emptyBoard, NoRoom, validateBoard } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.output[0].code).toString('base64'));
const area = { x: 0, y: 0, width: 2180, height: 640 };
const node = id => ({ id: String(id), text: 'test', type: 'fact' });
let board = emptyBoard;
for (let i = 1; i <= 6; i++) board = fitBatch(board, [node(i)], area, []);
assert.deepEqual(board.cards.map(c => [c.x, c.y]),
  [[80,80], [780,80], [1480,80], [80,360], [780,360], [1480,360]]);
assert.throws(() => fitBatch(board, [node(7)], area, []), NoRoom);
assert.equal(board.cards.length, 6);
assert.equal(fitBatch(board, [node(6)], area, []).cards.length, 6);
const gap = { ...board, cards: board.cards.filter(c => c.id !== '2') };
assert.equal(fitBatch(gap, [node(7)], area, []).cards.at(-1).x, 780);
const blocked = appendNodes(emptyBoard, [node(1)], area, [board.cards[0]]);
assert.equal(blocked.cards[0].x, 780);
const narrow = { ...area, width: 1380, height: 300 };
const packed = fitBatch(emptyBoard, [node(1), node(2)], narrow, []);
validateBoard(packed, narrow.width, narrow.height);
assert.equal(packed.cards.length, 2);
const merged = fitBatch(gap, [node(7)], area, [], board);
assert.equal(merged.cards.at(-1).id, '7');
assert.throws(() => fitBatch(emptyBoard, [node(7)], area, [], board), NoRoom);
const group = [node(1), node(2)].map(n => ({ ...n, topicId: 'topic' }));
assert.throws(() => fitBatch(emptyBoard, group, narrow, []), NoRoom);
console.log('Miro placement tests passed');
