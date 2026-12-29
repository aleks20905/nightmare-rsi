const { test } = require('node:test');
const assert = require('node:assert');
const { createQueue } = require('../queue.js');

test('enqueue, reserve, ack happy path', () => {
  const q = createQueue();
  const id = q.enqueue({ task: 'email' });
  assert.strictEqual(typeof id, 'string');
  assert.ok(id.length > 0);
  assert.deepStrictEqual(q.stats(), { pending: 1, leased: 0, done: 0, dead: 0 });
  const job = q.reserve(0);
  assert.deepStrictEqual(job, { id, payload: { task: 'email' }, attempt: 1 });
  assert.strictEqual(q.stats().leased, 1);
  assert.strictEqual(q.ack(id, 0), true);
  assert.strictEqual(q.inspect(id).state, 'done');
  assert.strictEqual(q.inspect(id).leaseUntil, null);
  assert.deepStrictEqual(q.stats(), { pending: 0, leased: 0, done: 1, dead: 0 });
});

test('auto ids are unique and explicit ids are kept', () => {
  const q = createQueue();
  const a = q.enqueue('a');
  const b = q.enqueue('b');
  assert.notStrictEqual(a, b);
  const c = q.enqueue('c', { id: 'custom' });
  assert.strictEqual(c, 'custom');
  const ids = [q.reserve(0).id, q.reserve(0).id, q.reserve(0).id];
  assert.deepStrictEqual(ids, [a, b, 'custom']);
});

test('duplicate explicit id throws', () => {
  const q = createQueue();
  q.enqueue('one', { id: 'dup' });
  assert.throws(() => q.enqueue('two', { id: 'dup' }));
  q.reserve(0);
  q.ack('dup', 0);
  assert.throws(() => q.enqueue('three', { id: 'dup' }));
});

test('reserve hands out jobs by highest priority first', () => {
  const q = createQueue();
  q.enqueue('low', { id: 'low', priority: 1 });
  q.enqueue('high', { id: 'high', priority: 10 });
  q.enqueue('mid', { id: 'mid', priority: 5 });
  assert.strictEqual(q.reserve(0).id, 'high');
  assert.strictEqual(q.reserve(0).id, 'mid');
  assert.strictEqual(q.reserve(0).id, 'low');
  assert.strictEqual(q.reserve(0), null);
});

test('delayed job is not reserved before runAt', () => {
  const q = createQueue();
  q.enqueue('later', { id: 'later', runAt: 1000 });
  assert.strictEqual(q.reserve(500), null);
  assert.strictEqual(q.reserve(1500).id, 'later');
});

test('failed job retries after backoff then dead-letters at maxAttempts', () => {
  const q = createQueue({ leaseMs: 5000, backoffMs: 1000 });
  q.enqueue('p', { id: 'j', maxAttempts: 2 });
  assert.strictEqual(q.reserve(0).attempt, 1);
  assert.strictEqual(q.fail('j', 0), true);
  let snap = q.inspect('j');
  assert.strictEqual(snap.state, 'pending');
  assert.strictEqual(snap.failures, 1);
  assert.strictEqual(snap.runAt, 1000);
  assert.strictEqual(snap.leaseUntil, null);
  assert.strictEqual(q.reserve(1000).attempt, 2);
  assert.strictEqual(q.fail('j', 1000), true);
  snap = q.inspect('j');
  assert.strictEqual(snap.state, 'dead');
  assert.strictEqual(snap.leaseUntil, null);
  assert.strictEqual(snap.failures, 2);
  assert.strictEqual(q.reserve(100000), null);
});

test('ack after lease expiry is rejected', () => {
  const q = createQueue({ leaseMs: 100 });
  q.enqueue('p', { id: 'j' });
  assert.strictEqual(q.reserve(0).attempt, 1);
  assert.strictEqual(q.ack('j', 100), false);
  assert.strictEqual(q.inspect('j').state, 'leased');
});

test('inspect returns null for unknown and snapshots are copies', () => {
  const q = createQueue();
  assert.strictEqual(q.inspect('nope'), null);
  q.enqueue('p', { id: 'j', priority: 2 });
  const snap = q.inspect('j');
  assert.deepStrictEqual(snap, { state: 'pending', attempts: 0, failures: 0, runAt: 0, priority: 2, leaseUntil: null });
  snap.priority = 999;
  assert.strictEqual(q.inspect('j').priority, 2);
});
