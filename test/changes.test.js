import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changesOf } from '../src/core/changes.js';

const m = (id, repeat = 1) => ({ beatmapId: id, repeat, title: `Map ${id}` });
const kinds = (c) => c.map((x) => `${x.kind}:${x.from?.beatmapId ?? '-'}>${x.to?.beatmapId ?? '-'}`);

test('changes: kept, repeats, swap, drop, move and new', () => {
  // your queue 1 2 3 4 5; the suggestion moves 4 to the front, swaps 2 for 7, drops 5, adds 8, repeats 3 more
  const c = changesOf([m(1), m(2), m(3), m(4), m(5)], [m(4), m(1), m(7), m(3, 3), m(8)]);
  assert.deepEqual(kinds(c), ['same:1>1', 'swap:2>7', 'same:3>3', 'moved:4>4', 'swap:5>8']);
  assert.equal(c[2].to.repeat, 3);
  assert.equal(c[3].now, 1);
});

test('changes: drops and new maps left over stand alone', () => {
  assert.deepEqual(kinds(changesOf([m(1), m(2), m(3)], [m(1)])), ['same:1>1', 'dropped:2>-', 'dropped:3>-']);
  assert.deepEqual(kinds(changesOf([m(1)], [m(1), m(5), m(6)])), ['same:1>1', 'new:->5', 'new:->6']);
});

test('changes: the same map twice is matched once each', () => {
  assert.deepEqual(kinds(changesOf([m(1), m(2), m(1)], [m(2), m(1), m(1)])), ['moved:1>1', 'same:2>2', 'same:1>1']);
});
