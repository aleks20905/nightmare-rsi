const { test } = require('node:test');
const assert = require('node:assert');
const { createLedger } = require('../ledger.js');

test('open account, deposit, balance and available', () => {
  const l = createLedger();
  l.openAccount('a');
  assert.strictEqual(l.balance('a'), 0);
  assert.strictEqual(l.available('a', 0), 0);
  const e = l.deposit('a', 500);
  assert.strictEqual(typeof e, 'string');
  assert.strictEqual(l.balance('a'), 500);
  assert.strictEqual(l.available('a', 100), 500);
});

test('transfer moves money between accounts', () => {
  const l = createLedger();
  l.openAccount('a');
  l.openAccount('b');
  l.deposit('a', 500);
  const e = l.transfer('a', 'b', 200);
  assert.strictEqual(typeof e, 'string');
  assert.strictEqual(l.balance('a'), 300);
  assert.strictEqual(l.balance('b'), 200);
});

test('overdraft rejected unless account allows it', () => {
  const l = createLedger();
  l.openAccount('a');
  l.openAccount('b');
  l.deposit('a', 100);
  assert.throws(() => l.transfer('a', 'b', 101));
  assert.strictEqual(l.balance('a'), 100);
  assert.strictEqual(l.balance('b'), 0);
  l.openAccount('od', { allowOverdraft: true });
  l.transfer('od', 'b', 50);
  assert.strictEqual(l.balance('od'), -50);
  assert.strictEqual(l.balance('b'), 50);
});

test('hold reduces available, release restores it, capture debits balance', () => {
  const l = createLedger();
  l.openAccount('a');
  l.deposit('a', 1000);
  const h1 = l.hold('a', 300, { now: 0, expiresAt: 1000 });
  assert.strictEqual(l.balance('a'), 1000);
  assert.strictEqual(l.available('a', 0), 700);
  assert.strictEqual(l.releaseHold(h1, 10), true);
  assert.strictEqual(l.available('a', 10), 1000);
  const h2 = l.hold('a', 200, { now: 20, expiresAt: 1000 });
  const e = l.captureHold(h2, 30);
  assert.strictEqual(typeof e, 'string');
  assert.strictEqual(l.balance('a'), 800);
  assert.strictEqual(l.available('a', 30), 800);
});

test('idempotent replay returns the same result and applies once', () => {
  const l = createLedger();
  l.openAccount('a');
  l.openAccount('b');
  l.deposit('a', 200);
  const d1 = l.deposit('a', 100, { idempotencyKey: 'd1' });
  const d2 = l.deposit('a', 100, { idempotencyKey: 'd1' });
  assert.strictEqual(d2, d1);
  assert.strictEqual(l.balance('a'), 300);
  const t1 = l.transfer('a', 'b', 40, { idempotencyKey: 't1' });
  const t2 = l.transfer('a', 'b', 40, { idempotencyKey: 't1' });
  assert.strictEqual(t2, t1);
  assert.strictEqual(l.balance('a'), 260);
  assert.strictEqual(l.balance('b'), 40);
  const h1 = l.hold('a', 20, { now: 0, expiresAt: 1000, idempotencyKey: 'h1' });
  const h2 = l.hold('a', 20, { now: 0, expiresAt: 1000, idempotencyKey: 'h1' });
  assert.strictEqual(h2, h1);
  assert.strictEqual(l.available('a', 0), 240);
  const r1 = l.reverse(d1, { idempotencyKey: 'r1' });
  const r2 = l.reverse(d1, { idempotencyKey: 'r1' });
  assert.strictEqual(r2, r1);
  assert.strictEqual(l.balance('a'), 160);
  assert.strictEqual(l.available('a', 0), 140);
});

test('reverse of deposit and transfer restores balances', () => {
  const l = createLedger();
  l.openAccount('a');
  l.openAccount('b');
  const d = l.deposit('a', 100);
  const rd = l.reverse(d);
  assert.strictEqual(typeof rd, 'string');
  assert.strictEqual(l.balance('a'), 0);
  l.deposit('a', 100);
  const t = l.transfer('a', 'b', 60);
  const rt = l.reverse(t);
  assert.strictEqual(typeof rt, 'string');
  assert.strictEqual(l.balance('a'), 100);
  assert.strictEqual(l.balance('b'), 0);
});

test('unknown and duplicate accounts throw', () => {
  const l = createLedger();
  l.openAccount('a');
  assert.throws(() => l.openAccount('a'));
  assert.throws(() => l.openAccount(''));
  assert.throws(() => l.balance('missing'));
  assert.throws(() => l.available('missing', 0));
  assert.throws(() => l.deposit('missing', 10));
});

test('amounts must be positive safe integer cents', () => {
  const l = createLedger();
  l.openAccount('a');
  l.openAccount('b');
  for (const bad of [0, -5, 1.5, NaN, Infinity, '10']) {
    assert.throws(() => l.deposit('a', bad));
    assert.throws(() => l.transfer('a', 'b', bad));
    assert.throws(() => l.hold('a', bad, { now: 0, expiresAt: 1000 }));
  }
  assert.strictEqual(l.balance('a'), 0);
  assert.strictEqual(l.balance('b'), 0);
  assert.strictEqual(l.available('a', 0), 0);
});
