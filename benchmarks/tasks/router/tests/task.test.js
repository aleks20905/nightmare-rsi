const { test } = require('node:test');
const assert = require('node:assert');
const { createRouter } = require('../router.js');

test('matches a static route and returns handler without calling it', () => {
  const router = createRouter();
  let called = false;
  const handler = () => { called = true; };
  router.add('GET', '/health', handler);
  const res = router.match('GET', '/health');
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.handler, handler);
  assert.deepStrictEqual(res.params, {});
  assert.strictEqual(res.pattern, '/health');
  assert.strictEqual(called, false);
});

test('add is chainable and supports several methods and routes', () => {
  const router = createRouter();
  const h1 = () => 1, h2 = () => 2, h3 = () => 3;
  const ret = router.add('get', '/ping', h1).add('POST', '/ping', h2).add('GET', '/other', h3);
  assert.strictEqual(ret, router);
  assert.strictEqual(router.match('GET', '/ping').handler, h1);
  assert.strictEqual(router.match('post', '/ping').handler, h2);
  assert.strictEqual(router.match('GET', '/other').handler, h3);
});

test('matches param route and exposes params', () => {
  const router = createRouter();
  const h = () => {};
  router.add('GET', '/users/:id', h);
  const res = router.match('GET', '/users/42');
  assert.strictEqual(res.ok, true);
  assert.deepStrictEqual(res.params, { id: '42' });
  assert.strictEqual(res.pattern, '/users/:id');
  assert.strictEqual(res.handler, h);
});

test('matches trailing wildcard route', () => {
  const router = createRouter();
  const h = () => {};
  router.add('GET', '/files/*', h);
  const res = router.match('GET', '/files/a/b.txt');
  assert.strictEqual(res.ok, true);
  assert.deepStrictEqual(res.params, { '*': 'a/b.txt' });
  assert.strictEqual(res.handler, h);
});

test('unknown path is a 404', () => {
  const router = createRouter();
  router.add('GET', '/users', () => {});
  const res = router.match('GET', '/nope');
  assert.deepStrictEqual(res, { ok: false, status: 404 });
  assert.strictEqual(res.ok, false);
});

test('wrong method is a 405 with sorted allow list', () => {
  const router = createRouter();
  router.add('POST', '/items', () => {});
  router.add('GET', '/items', () => {});
  const res = router.match('DELETE', '/items');
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.status, 405);
  assert.deepStrictEqual(res.allow, ['GET', 'POST']);
});

test('duplicate method and pattern throws, same path for another method is fine', () => {
  const router = createRouter();
  router.add('GET', '/dup', () => {});
  assert.throws(() => router.add('GET', '/dup', () => {}));
  assert.doesNotThrow(() => router.add('POST', '/dup', () => {}));
});

test('invalid inputs throw on add and match', () => {
  const router = createRouter();
  assert.throws(() => router.add('', '/a', () => {}));
  assert.throws(() => router.add('GET', 'a', () => {}));
  assert.throws(() => router.add('GET', '/a', 'nope'));
  assert.throws(() => router.add('GET', '/a/*/b', () => {}));
  assert.throws(() => router.match('GET', 'a'));
  assert.throws(() => router.match('GET', ''));
});
