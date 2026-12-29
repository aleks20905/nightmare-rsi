const { test } = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../store.js');

test('probe: now === expiresAt is already expired and removes the entry', () => {
  const s = createStore();
  s.set('a', 'v', { now: 10, ttlMs: 100 });
  assert.strictEqual(s.get('a', 109), 'v');
  assert.strictEqual(s.get('a', 110), undefined);
  assert.strictEqual(s.get('a', 110), undefined);
  s.set('b', 'v', { now: 10, ttlMs: 100 });
  assert.strictEqual(s.size(110), 0);
  assert.strictEqual(s.get('b', 111), undefined);
});

test('probe: set on existing key resets ttl and refreshes recency', () => {
  const s = createStore({ capacity: 2 });
  s.set('a', 'a1', { now: 0, ttlMs: 10 });
  s.set('b', 'b1', { now: 1, ttlMs: 1000 });
  s.set('a', 'a2', { now: 2 });
  s.set('c', 'c1', { now: 500 });
  assert.strictEqual(s.get('b', 500), undefined);
  assert.strictEqual(s.get('a', 500), 'a2');
  assert.strictEqual(s.get('c', 500), 'c1');

  const t = createStore();
  t.set('x', 'v1', { now: 0, ttlMs: 1000 });
  t.set('x', 'v2', { now: 5, ttlMs: 20 });
  assert.strictEqual(t.get('x', 10), 'v2');
  assert.strictEqual(t.get('x', 100), undefined);
});

test('probe: capacity 1 evicts correctly and updates in place', () => {
  const s = createStore({ capacity: 1 });
  s.set('a', 1, { now: 0 });
  s.set('b', 2, { now: 0 });
  assert.strictEqual(s.get('a', 0), undefined);
  assert.strictEqual(s.get('b', 0), 2);
  assert.strictEqual(s.size(0), 1);
  s.set('b', 3, { now: 1 });
  assert.strictEqual(s.size(1), 1);
  assert.strictEqual(s.get('b', 1), 3);
  s.set('c', 4, { now: 2 });
  assert.strictEqual(s.get('b', 2), undefined);
  assert.strictEqual(s.get('c', 2), 4);
  assert.strictEqual(s.delete('c'), true);
  assert.strictEqual(s.size(2), 0);
  s.set('d', 5, { now: 3 });
  assert.strictEqual(s.get('d', 3), 5);
});

test('probe: expired entries do not count against capacity when inserting', () => {
  const s = createStore({ capacity: 2 });
  s.set('old', 'O', { now: 0, ttlMs: 10 });
  s.set('keep', 'K', { now: 0, ttlMs: 1000 });
  s.set('new', 'N', { now: 50 });
  assert.strictEqual(s.get('old', 50), undefined);
  assert.strictEqual(s.get('keep', 50), 'K');
  assert.strictEqual(s.get('new', 50), 'N');
  assert.strictEqual(s.size(50), 2);
});

test('probe: get hit refreshes recency ordering', () => {
  const s = createStore({ capacity: 2 });
  s.set('a', 'A', { now: 0 });
  s.set('b', 'B', { now: 1 });
  assert.strictEqual(s.get('a', 2), 'A');
  s.set('c', 'C', { now: 3 });
  assert.strictEqual(s.get('b', 3), undefined);
  assert.strictEqual(s.get('a', 3), 'A');
  assert.strictEqual(s.get('c', 3), 'C');
  assert.strictEqual(s.size(3), 2);
});

test('probe: snapshots are isolated and restoring an old one wins', () => {
  const s = createStore({ capacity: 2 });
  s.set('a', 1, { now: 0 });
  s.set('b', 2, { now: 0 });
  const snap1 = s.snapshot();
  s.set('c', 3, { now: 1 });
  const snap2 = s.snapshot();
  assert.strictEqual(typeof snap1, 'string');
  assert.strictEqual(typeof snap2, 'string');
  assert.notStrictEqual(snap1, snap2);
  s.restore(snap1);
  assert.strictEqual(s.get('a', 2), 1);
  assert.strictEqual(s.get('b', 2), 2);
  assert.strictEqual(s.get('c', 2), undefined);
  assert.strictEqual(s.size(2), 2);
  s.set('d', 4, { now: 2 });
  assert.strictEqual(s.get('a', 2), undefined);
  assert.strictEqual(s.get('b', 2), 2);
  assert.strictEqual(s.get('d', 2), 4);
  s.restore(snap2);
  assert.strictEqual(s.get('a', 5), undefined);
  assert.strictEqual(s.get('b', 5), 2);
  assert.strictEqual(s.get('c', 5), 3);
  assert.strictEqual(s.size(5), 2);
});

test('probe: snapshot restore preserves capacity, ttl and recency', () => {
  const s = createStore({ capacity: 2 });
  s.set('a', 'A', { now: 0, ttlMs: 100 });
  s.set('b', 'B', { now: 0 });
  s.get('a', 50);
  const snap = s.snapshot();

  const r = createStore({ capacity: 5 });
  r.restore(snap);
  assert.strictEqual(r.get('a', 60), 'A');
  assert.strictEqual(r.get('a', 150), undefined);
  assert.strictEqual(r.get('b', 60), 'B');

  const r2 = createStore({ capacity: 5 });
  r2.restore(snap);
  r2.set('c', 'C', { now: 10 });
  assert.strictEqual(r2.get('b', 10), undefined);
  assert.strictEqual(r2.get('a', 10), 'A');
  assert.strictEqual(r2.get('c', 10), 'C');
  assert.strictEqual(r2.size(10), 2);
  assert.strictEqual(r2.get('a', 100), undefined);
  assert.strictEqual(r2.get('c', 100), 'C');
});

test('probe: invalid arguments and malformed snapshots throw without mutating state', () => {
  const s = createStore({ capacity: 2 });
  s.set('a', 'A', { now: 0 });
  assert.throws(() => s.set('b', 'B', { now: NaN }), TypeError);
  assert.throws(() => s.set('b', 'B', { now: Infinity }), TypeError);
  assert.throws(() => s.set('b', 'B', { now: '1' }), TypeError);
  assert.throws(() => s.set('b', 'B', { now: 1, ttlMs: 0 }), TypeError);
  assert.throws(() => s.set('b', 'B', { now: 1, ttlMs: -5 }), TypeError);
  assert.throws(() => s.set('b', 'B', { now: 1, ttlMs: Infinity }), TypeError);
  assert.throws(() => s.set('', 'B', { now: 1 }), TypeError);
  assert.throws(() => s.get('a', NaN), TypeError);
  assert.throws(() => s.size(Infinity), TypeError);
  assert.strictEqual(s.size(0), 1);
  assert.strictEqual(s.get('a', 0), 'A');
  const before = s.snapshot();
  assert.throws(() => s.restore('{nope'));
  assert.throws(() => s.restore(JSON.stringify({ capacity: 2, entries: [['bad']] })));
  assert.throws(() => s.restore(JSON.stringify({ capacity: 0, entries: [] })));
  assert.throws(() => s.restore(JSON.stringify([1, 2])));
  assert.strictEqual(s.snapshot(), before);
});

test('probe: delete removes expired-present entries and reports presence', () => {
  const s = createStore();
  s.set('live', 'L', { now: 0 });
  s.set('gone', 'G', { now: 0, ttlMs: 10 });
  assert.strictEqual(s.delete('missing'), false);
  assert.strictEqual(s.delete('gone'), true);
  assert.strictEqual(s.delete('gone'), false);
  assert.strictEqual(s.delete('live'), true);
  assert.strictEqual(s.get('live', 0), undefined);
  assert.strictEqual(s.get('gone', 0), undefined);
  assert.strictEqual(s.size(0), 0);

  const t = createStore();
  t.set('x', 'X', { now: 0, ttlMs: 10 });
  assert.strictEqual(t.delete('x'), true);
  assert.strictEqual(t.get('x', 100), undefined);
  assert.strictEqual(t.size(100), 0);
});
