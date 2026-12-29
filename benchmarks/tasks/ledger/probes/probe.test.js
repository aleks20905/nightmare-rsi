const { test } = require('node:test');
const assert = require('node:assert');
const { createLedger } = require('../ledger.js');

test('probe: idempotency key conflict with different args or operation throws and changes nothing', () => {
  const l = createLedger();
  l.openAccount('a');
  l.openAccount('b');
  const d = l.deposit('a', 100, { idempotencyKey: 'k' });
  assert.strictEqual(l.balance('a'), 100);
  assert.throws(() => l.deposit('a', 200, { idempotencyKey: 'k' }));
  assert.throws(() => l.deposit('b', 100, { idempotencyKey: 'k' }));
  assert.throws(() => l.transfer('a', 'b', 100, { idempotencyKey: 'k' }));
  assert.throws(() => l.hold('a', 100, { now: 0, expiresAt: 1000, idempotencyKey: 'k' }));
  assert.strictEqual(l.balance('a'), 100);
  assert.strictEqual(l.balance('b'), 0);
  assert.strictEqual(l.available('a', 0), 100);
  const h = l.hold('a', 50, { now: 0, expiresAt: 1000, idempotencyKey: 'h' });
  const c = l.captureHold(h, 10, { idempotencyKey: 'c' });
  assert.throws(() => l.captureHold(h, 11, { idempotencyKey: 'c' }));
  assert.strictEqual(l.balance('a'), 50);
  assert.strictEqual(l.available('a', 10), 50);
  assert.throws(() => l.deposit('a', 1, { idempotencyKey: '' }));
  assert.throws(() => l.deposit('a', 1, { idempotencyKey: 5 }));
  assert.strictEqual(l.balance('a'), 50);
  assert.strictEqual(typeof d, 'string');
  assert.strictEqual(typeof c, 'string');
});

test('probe: replaying the same idempotency key three times applies once', () => {
  const l = createLedger();
  l.openAccount('a');
  l.openAccount('b');
  l.deposit('a', 200);
  const d1 = l.deposit('a', 100, { idempotencyKey: 'd' });
  assert.strictEqual(l.deposit('a', 100, { idempotencyKey: 'd' }), d1);
  assert.strictEqual(l.deposit('a', 100, { idempotencyKey: 'd' }), d1);
  assert.strictEqual(l.balance('a'), 300);
  const t1 = l.transfer('a', 'b', 50, { idempotencyKey: 't' });
  assert.strictEqual(l.transfer('a', 'b', 50, { idempotencyKey: 't' }), t1);
  assert.strictEqual(l.transfer('a', 'b', 50, { idempotencyKey: 't' }), t1);
  assert.strictEqual(l.balance('a'), 250);
  assert.strictEqual(l.balance('b'), 50);
  const h1 = l.hold('a', 50, { now: 0, expiresAt: 1000, idempotencyKey: 'h' });
  assert.strictEqual(l.hold('a', 50, { now: 0, expiresAt: 1000, idempotencyKey: 'h' }), h1);
  assert.strictEqual(l.hold('a', 50, { now: 0, expiresAt: 1000, idempotencyKey: 'h' }), h1);
  assert.strictEqual(l.available('a', 0), 200);
  const c1 = l.captureHold(h1, 10, { idempotencyKey: 'c' });
  assert.strictEqual(l.captureHold(h1, 10, { idempotencyKey: 'c' }), c1);
  assert.strictEqual(l.captureHold(h1, 10, { idempotencyKey: 'c' }), c1);
  assert.strictEqual(l.balance('a'), 200);
  assert.strictEqual(l.available('a', 10), 200);
  const r1 = l.reverse(d1, { idempotencyKey: 'r' });
  assert.strictEqual(l.reverse(d1, { idempotencyKey: 'r' }), r1);
  assert.strictEqual(l.reverse(d1, { idempotencyKey: 'r' }), r1);
  assert.strictEqual(l.balance('a'), 100);
});

test('probe: self-transfer and transfers to or from unknown accounts throw atomically', () => {
  const l = createLedger();
  l.openAccount('a');
  l.deposit('a', 100);
  assert.throws(() => l.transfer('a', 'a', 10));
  assert.strictEqual(l.balance('a'), 100);
  assert.throws(() => l.transfer('a', 'nope', 10));
  assert.throws(() => l.transfer('nope', 'a', 10));
  assert.strictEqual(l.balance('a'), 100);
  l.openAccount('od', { allowOverdraft: true });
  assert.throws(() => l.transfer('od', 'od', 1));
  assert.strictEqual(l.balance('od'), 0);
});

test('probe: overdrawn transfer leaves both balances unchanged', () => {
  const l = createLedger();
  l.openAccount('a');
  l.openAccount('b');
  l.deposit('a', 50);
  l.deposit('b', 25);
  assert.throws(() => l.transfer('a', 'b', 51));
  assert.strictEqual(l.balance('a'), 50);
  assert.strictEqual(l.balance('b'), 25);
  const e = l.transfer('a', 'b', 50);
  assert.strictEqual(typeof e, 'string');
  assert.strictEqual(l.balance('a'), 0);
  assert.strictEqual(l.balance('b'), 75);
});

test('probe: hold expiry is exclusive at now === expiresAt', () => {
  const l = createLedger();
  l.openAccount('a');
  l.deposit('a', 100);
  const h = l.hold('a', 40, { now: 1000, expiresAt: 2000 });
  assert.strictEqual(l.available('a', 1999), 60);
  assert.strictEqual(l.available('a', 2000), 100);
  assert.strictEqual(l.available('a', 5000), 100);
  assert.throws(() => l.captureHold(h, 2000));
  assert.strictEqual(l.balance('a'), 100);
  assert.strictEqual(l.available('a', 2000), 100);
  assert.strictEqual(l.releaseHold(h, 2000), false);
  const h2 = l.hold('a', 30, { now: 0, expiresAt: 2000 });
  const e = l.captureHold(h2, 1999);
  assert.strictEqual(typeof e, 'string');
  assert.strictEqual(l.balance('a'), 70);
  assert.strictEqual(l.available('a', 1999), 30);
  assert.strictEqual(l.available('a', 2000), 70);
});

test('probe: hold lifecycle guards for expired, released, and captured holds', () => {
  const l = createLedger();
  l.openAccount('a');
  l.deposit('a', 100);
  const expired = l.hold('a', 20, { now: 0, expiresAt: 50 });
  assert.throws(() => l.captureHold(expired, 50));
  assert.throws(() => l.reverse(expired));
  assert.strictEqual(l.releaseHold(expired, 50), false);
  assert.strictEqual(l.balance('a'), 100);
  const h = l.hold('a', 10, { now: 0, expiresAt: 1000 });
  assert.strictEqual(l.releaseHold(h, 1), true);
  assert.strictEqual(l.releaseHold(h, 2), false);
  assert.throws(() => l.captureHold(h, 3));
  const h2 = l.hold('a', 10, { now: 0, expiresAt: 1000 });
  const e = l.captureHold(h2, 5);
  assert.throws(() => l.captureHold(h2, 6));
  assert.throws(() => l.reverse(h2));
  assert.strictEqual(l.balance('a'), 90);
  assert.strictEqual(typeof e, 'string');
});

test('probe: an entry reverses once, reversals cannot be reversed, idempotent replay returns same reversal', () => {
  const l = createLedger();
  l.openAccount('a');
  l.openAccount('b');
  const d = l.deposit('a', 100);
  const r1 = l.reverse(d);
  assert.throws(() => l.reverse(d));
  assert.throws(() => l.reverse(r1));
  assert.strictEqual(l.balance('a'), 0);
  const d2 = l.deposit('a', 100, { idempotencyKey: 'dep2' });
  const rr1 = l.reverse(d2, { idempotencyKey: 'rev2' });
  const rr2 = l.reverse(d2, { idempotencyKey: 'rev2' });
  assert.strictEqual(rr2, rr1);
  assert.strictEqual(l.balance('a'), 0);
  l.deposit('a', 100);
  const t = l.transfer('a', 'b', 40);
  l.reverse(t);
  assert.throws(() => l.reverse(t));
  assert.strictEqual(l.balance('a'), 100);
  assert.strictEqual(l.balance('b'), 0);
});

test('probe: reversing a transfer fails atomically when the recipient spent funds; capture reversal credits back', () => {
  const l = createLedger();
  l.openAccount('a');
  l.openAccount('b');
  l.openAccount('c');
  l.deposit('a', 100);
  const t = l.transfer('a', 'b', 100);
  l.transfer('b', 'c', 60);
  assert.throws(() => l.reverse(t));
  assert.strictEqual(l.balance('a'), 0);
  assert.strictEqual(l.balance('b'), 40);
  assert.strictEqual(l.balance('c'), 60);
  l.deposit('a', 50);
  const h = l.hold('a', 20, { now: 0, expiresAt: 1000 });
  const e = l.captureHold(h, 10);
  assert.strictEqual(l.balance('a'), 30);
  const rev = l.reverse(e);
  assert.strictEqual(typeof rev, 'string');
  assert.strictEqual(l.balance('a'), 50);
  assert.strictEqual(l.balance('b'), 40);
  assert.strictEqual(l.balance('c'), 60);
  assert.strictEqual(l.available('a', 10), 50);
});

test('probe: non-integer, non-positive, and non-finite amounts are rejected without changing state', () => {
  const l = createLedger();
  l.openAccount('a');
  l.openAccount('b');
  l.deposit('a', 100);
  for (const bad of [1.5, NaN, Infinity, -Infinity, -5, 0]) {
    assert.throws(() => l.deposit('a', bad));
    assert.throws(() => l.transfer('a', 'b', bad));
    assert.throws(() => l.hold('a', bad, { now: 0, expiresAt: 1000 }));
  }
  assert.strictEqual(l.balance('a'), 100);
  assert.strictEqual(l.balance('b'), 0);
  assert.strictEqual(l.available('a', 0), 100);
});
