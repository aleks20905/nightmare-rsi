const { test } = require('node:test');
const assert = require('node:assert');
const { createQueue } = require('../queue.js');

test('probe: runAt === now boundary makes a job runnable exactly at runAt', () => {
  const q = createQueue();
  q.enqueue('later', { id: 'a', runAt: 500 });
  assert.strictEqual(q.reserve(499), null);
  const r = q.reserve(500);
  assert.strictEqual(r.id, 'a');
  assert.strictEqual(r.attempt, 1);
});

test('probe: lease expires exactly at now === leaseUntil and is redelivered as a new attempt', () => {
  const q = createQueue({ leaseMs: 100 });
  q.enqueue('p', { id: 'j' });
  const r1 = q.reserve(0);
  assert.strictEqual(r1.attempt, 1);
  assert.strictEqual(q.inspect('j').leaseUntil, 100);
  assert.strictEqual(q.reserve(99), null);
  const r2 = q.reserve(100);
  assert.strictEqual(r2.id, 'j');
  assert.strictEqual(r2.attempt, 2);
  assert.strictEqual(q.inspect('j').leaseUntil, 200);
  assert.strictEqual(q.inspect('j').attempts, 2);
});

test('probe: stale ack and fail from an expired lease are rejected', () => {
  const q = createQueue({ leaseMs: 50 });
  q.enqueue('p', { id: 'j' });
  q.reserve(0);
  assert.strictEqual(q.ack('j', 50), false);
  assert.strictEqual(q.fail('j', 50), false);
  const snap = q.inspect('j');
  assert.deepStrictEqual(snap, { state: 'leased', attempts: 1, failures: 0, runAt: 0, priority: 0, leaseUntil: 50 });
  assert.strictEqual(q.reserve(50).attempt, 2);
  assert.strictEqual(q.ack('j', 99), true);
  assert.strictEqual(q.inspect('j').state, 'done');
});

test('probe: retry backoff is exact for failures 1 and 2', () => {
  const q = createQueue({ leaseMs: 10000, backoffMs: 1000 });
  q.enqueue('p', { id: 'j', maxAttempts: 5 });
  q.reserve(0);
  assert.strictEqual(q.fail('j', 100), true);
  assert.strictEqual(q.inspect('j').runAt, 1100);
  assert.strictEqual(q.reserve(1099), null);
  assert.strictEqual(q.reserve(1100).attempt, 2);
  assert.strictEqual(q.fail('j', 2000), true);
  assert.strictEqual(q.inspect('j').runAt, 4000);
  assert.strictEqual(q.reserve(3999), null);
  assert.strictEqual(q.reserve(4000).attempt, 3);
});

test('probe: reaching maxAttempts dead-letters the job and it is never reserved again', () => {
  const q = createQueue({ leaseMs: 1000, backoffMs: 10 });
  q.enqueue('p', { id: 'j', maxAttempts: 2 });
  q.reserve(0);
  assert.strictEqual(q.fail('j', 0), true);
  assert.strictEqual(q.inspect('j').state, 'pending');
  assert.strictEqual(q.reserve(10).attempt, 2);
  assert.strictEqual(q.fail('j', 10), true);
  const snap = q.inspect('j');
  assert.strictEqual(snap.state, 'dead');
  assert.strictEqual(snap.failures, 2);
  assert.strictEqual(snap.leaseUntil, null);
  assert.strictEqual(q.reserve(1e9), null);
  assert.strictEqual(q.stats().dead, 1);
});

test('probe: ack twice returns false and settle on non-leased jobs is rejected', () => {
  const q = createQueue();
  q.enqueue('p', { id: 'pending', runAt: 500 });
  q.enqueue('q', { id: 'done', runAt: 0 });
  assert.strictEqual(q.ack('pending', 0), false);
  assert.strictEqual(q.fail('pending', 0), false);
  q.reserve(0);
  assert.strictEqual(q.ack('done', 0), true);
  assert.strictEqual(q.ack('done', 0), false);
  assert.strictEqual(q.fail('done', 0), false);
  assert.strictEqual(q.reserve(500).id, 'pending');
  assert.strictEqual(q.ack('pending', 500), true);
  assert.strictEqual(q.ack('pending', 500), false);
});

test('probe: priority ties pick lowest runAt, then original enqueue order across retries', () => {
  const q = createQueue({ leaseMs: 1000, backoffMs: 100 });
  q.enqueue('late', { id: 'late', runAt: 100 });
  q.enqueue('early', { id: 'early', runAt: 50 });
  assert.strictEqual(q.reserve(100).id, 'early');

  const q2 = createQueue({ leaseMs: 1000, backoffMs: 100 });
  q2.enqueue('A', { id: 'A', runAt: 0, maxAttempts: 5 });
  q2.enqueue('B', { id: 'B', runAt: 100, maxAttempts: 5 });
  assert.strictEqual(q2.reserve(0).id, 'A');
  assert.strictEqual(q2.fail('A', 0), true);
  assert.strictEqual(q2.reserve(100).id, 'A');
});

test('probe: stats counts jobs across all states', () => {
  const q = createQueue({ leaseMs: 1000 });
  assert.deepStrictEqual(q.stats(), { pending: 0, leased: 0, done: 0, dead: 0 });
  q.enqueue('pending-1', { id: 'p1', runAt: 5000 });
  q.enqueue('leased', { id: 'l', runAt: 0 });
  q.enqueue('done', { id: 'd', runAt: 0 });
  q.enqueue('dead', { id: 'x', runAt: 0, maxAttempts: 1 });
  assert.strictEqual(q.reserve(0).id, 'l');
  assert.strictEqual(q.reserve(0).id, 'd');
  assert.strictEqual(q.ack('d', 0), true);
  assert.strictEqual(q.reserve(0).id, 'x');
  assert.strictEqual(q.fail('x', 0), true);
  assert.deepStrictEqual(q.stats(), { pending: 1, leased: 1, done: 1, dead: 1 });
});

test('probe: unknown ids throw and invalid enqueue options are rejected', () => {
  const q = createQueue();
  assert.throws(() => q.ack('missing', 0));
  assert.throws(() => q.fail('missing', 0));
  assert.strictEqual(q.inspect('missing'), null);
  q.enqueue('p', { id: 'j' });
  assert.throws(() => q.enqueue('dup', { id: 'j' }));
  assert.throws(() => q.enqueue('x', { id: '' }));
  assert.throws(() => q.enqueue('x', { id: 5 }));
  assert.throws(() => q.enqueue('x', { maxAttempts: 0 }));
  assert.throws(() => q.enqueue('x', { maxAttempts: 1.5 }));
  assert.throws(() => q.enqueue('x', { runAt: Infinity }));
  assert.throws(() => q.enqueue('x', { priority: NaN }));
});
