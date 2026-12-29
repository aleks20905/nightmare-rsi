const { test } = require('node:test');
const assert = require('node:assert');
const { createStore } = require('../store.js');

test('set, get, size, delete basics and chainable set', () => {
  const s = createStore();
  assert.strictEqual(s.set('a', 1, { now: 0 }), s);
  s.set('b', { x: 2 }, { now: 0 });
  assert.strictEqual(s.get('a', 5), 1);
  assert.deepStrictEqual(s.get('b', 5), { x: 2 });
  assert.strictEqual(s.size(5), 2);
  assert.strictEqual(s.delete('a'), true);
  assert.strictEqual(s.delete('a'), false);
  assert.strictEqual(s.get('a', 5), undefined);
  assert.strictEqual(s.size(5), 1);
});

test('entries expire after their ttl', () => {
  const s = createStore();
  s.set('a', 'v', { now: 100, ttlMs: 50 });
  assert.strictEqual(s.get('a', 120), 'v');
  assert.strictEqual(s.get('a', 151), undefined);
  assert.strictEqual(s.size(151), 0);
  s.set('b', 'v', { now: 0, ttlMs: 10 });
  assert.strictEqual(s.size(11), 0);
});

test('lru eviction at capacity', () => {
  const s = createStore({ capacity: 2 });
  s.set('a', 1, { now: 1 });
  s.set('b', 2, { now: 2 });
  s.set('c', 3, { now: 3 });
  assert.strictEqual(s.get('a', 3), undefined);
  assert.strictEqual(s.get('b', 3), 2);
  assert.strictEqual(s.get('c', 3), 3);
  assert.strictEqual(s.size(3), 2);
});

test('snapshot and restore round-trip basics', () => {
  const s = createStore();
  s.set('a', 1, { now: 0 });
  s.set('b', { y: 2 }, { now: 0 });
  const snap = s.snapshot();
  assert.strictEqual(typeof snap, 'string');
  const other = createStore({ capacity: 1 });
  assert.strictEqual(other.restore(snap), other);
  assert.strictEqual(other.get('a', 0), 1);
  assert.deepStrictEqual(other.get('b', 0), { y: 2 });
  other.set('c', 3, { now: 0 });
  assert.strictEqual(other.size(0), 3);
  assert.throws(() => other.restore('{not json'));
  assert.throws(() => other.restore(JSON.stringify({ capacity: 2 })));
});

test('invalid capacity throws', () => {
  for (const capacity of [0, -1, 1.5, '2', NaN, null, -Infinity]) {
    assert.throws(() => createStore({ capacity }));
  }
  assert.doesNotThrow(() => createStore());
  assert.doesNotThrow(() => createStore({ capacity: Infinity }));
  assert.doesNotThrow(() => createStore({ capacity: 1 }));
});

test('set on an existing key replaces the value', () => {
  const s = createStore({ capacity: 2 });
  s.set('a', 1, { now: 0, ttlMs: 100 });
  s.set('a', 2, { now: 1 });
  assert.strictEqual(s.get('a', 50), 2);
  assert.strictEqual(s.size(50), 1);
});

test('size reflects live entries across several keys', () => {
  const s = createStore();
  s.set('a', 1, { now: 0, ttlMs: 10 });
  s.set('b', 2, { now: 0, ttlMs: 100 });
  s.set('c', 3, { now: 0, ttlMs: 150 });
  assert.strictEqual(s.size(5), 3);
  assert.strictEqual(s.size(20), 2);
  assert.strictEqual(s.get('b', 20), 2);
  assert.strictEqual(s.size(200), 0);
});
