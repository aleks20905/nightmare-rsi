const { test } = require('node:test');
const assert = require('node:assert');
const { createRouter } = require('../router.js');

test('probe: static beats param beats wildcard regardless of registration order', () => {
  const router = createRouter();
  const wh = () => 'wild', ph = () => 'param', sh = () => 'static';
  router.add('GET', '/users/*', wh);
  router.add('GET', '/users/:id', ph);
  router.add('GET', '/users/me', sh);
  assert.strictEqual(router.match('GET', '/users/me').handler, sh);
  const r2 = router.match('GET', '/users/42');
  assert.strictEqual(r2.handler, ph);
  assert.deepStrictEqual(r2.params, { id: '42' });
  const r3 = router.match('GET', '/users/42/extra');
  assert.strictEqual(r3.handler, wh);
  assert.deepStrictEqual(r3.params, { '*': '42/extra' });

  const nested = createRouter();
  const ph2 = () => 2, sh2 = () => 3;
  nested.add('GET', '/a/:x/c', ph2);
  nested.add('GET', '/a/b/c', sh2);
  assert.strictEqual(nested.match('GET', '/a/b/c').handler, sh2);
  assert.strictEqual(nested.match('GET', '/a/z/c').handler, ph2);
});

test('probe: percent-decoding happens per segment after splitting', () => {
  const router = createRouter();
  router.add('GET', '/files/:name', () => {});
  const r = router.match('GET', '/files/dir%2Freport.pdf');
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.params, { name: 'dir/report.pdf' });
  const r2 = router.match('GET', '/files/hello%20world');
  assert.strictEqual(r2.ok, true);
  assert.deepStrictEqual(r2.params, { name: 'hello world' });

  const rw = createRouter();
  rw.add('GET', '/raw/*', () => {});
  const w = rw.match('GET', '/raw/a%2Fb/c%20d/e');
  assert.strictEqual(w.ok, true);
  assert.deepStrictEqual(w.params, { '*': 'a/b/c d/e' });
});

test('probe: trailing slash is ignored and root stays root', () => {
  const router = createRouter();
  const rootH = () => {}, userH = () => {}, rootH2 = () => {};
  router.add('GET', '/', rootH);
  router.add('GET', '/users', userH);
  router.add('GET', '/root/', rootH2);
  const root = router.match('GET', '/');
  assert.strictEqual(root.ok, true);
  assert.strictEqual(root.handler, rootH);
  assert.deepStrictEqual(root.params, {});
  const user = router.match('GET', '/users/');
  assert.strictEqual(user.ok, true);
  assert.strictEqual(user.handler, userH);
  assert.strictEqual(user.pattern, '/users');
  const r2 = router.match('GET', '/root');
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.handler, rootH2);
  assert.strictEqual(r2.pattern, '/root/');
});

test('probe: wildcard matches zero segments and terminal beats zero-length wildcard', () => {
  const router = createRouter();
  const h = () => {};
  router.add('GET', '/files/*', h);
  const r = router.match('GET', '/files');
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.params, { '*': '' });
  assert.strictEqual(r.handler, h);
  const r2 = router.match('GET', '/files/');
  assert.strictEqual(r2.ok, true);
  assert.deepStrictEqual(r2.params, { '*': '' });

  const t = createRouter();
  const th = () => 'terminal', wh = () => 'wild';
  t.add('GET', '/a/*', wh);
  t.add('GET', '/a', th);
  assert.strictEqual(t.match('GET', '/a').handler, th);
});

test('probe: methods are case-insensitive on add, match and allow list', () => {
  const router = createRouter();
  const gh = () => {}, ph = () => {};
  router.add('get', '/m', gh);
  router.add('DeLeTe', '/m', ph);
  assert.strictEqual(router.match('GET', '/m').handler, gh);
  assert.strictEqual(router.match('get', '/m').handler, gh);
  assert.strictEqual(router.match('DELETE', '/m').handler, ph);
  const res = router.match('post', '/m');
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.status, 405);
  assert.deepStrictEqual(res.allow, ['DELETE', 'GET']);
});

test('probe: 405 allow list is sorted, unique, and includes param and wildcard matches', () => {
  const router = createRouter();
  router.add('POST', '/api/*', () => {});
  router.add('PUT', '/api/:id', () => {});
  router.add('GET', '/api/:id', () => {});
  router.add('get', '/api/*', () => {});
  router.add('DELETE', '/api/:id', () => {});
  const res = router.match('PATCH', '/api/5');
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.status, 405);
  assert.deepStrictEqual(res.allow, ['DELETE', 'GET', 'POST', 'PUT']);
  assert.deepStrictEqual(router.match('PATCH', '/other'), { ok: false, status: 404 });
});

test('probe: duplicate shape conflicts ignore param names and trailing slash', () => {
  const router = createRouter();
  router.add('GET', '/users/:a/x', () => {});
  assert.throws(() => router.add('GET', '/users/:b/x', () => {}));
  assert.doesNotThrow(() => router.add('POST', '/users/:b/x', () => {}));
  router.add('GET', '/items', () => {});
  assert.throws(() => router.add('GET', '/items/', () => {}));
  router.add('GET', '/root', () => {});
  assert.throws(() => router.add('GET', '/root/', () => {}));
  router.add('GET', '/', () => {});
  assert.throws(() => router.add('GET', '/', () => {}));
});

test('probe: invalid pattern segments and invalid paths throw', () => {
  const router = createRouter();
  assert.throws(() => router.add('GET', '/a/*/b', () => {}));
  assert.throws(() => router.add('GET', '/*/*', () => {}));
  assert.throws(() => router.add('GET', '/a/:', () => {}));
  assert.throws(() => router.match('GET', ''));
  assert.throws(() => router.match('GET', 'users'));
  assert.throws(() => router.match('GET', null));
});

test('probe: a param requires a non-empty segment', () => {
  const router = createRouter();
  router.add('GET', '/orgs/:id/members', () => {});
  assert.strictEqual(router.match('GET', '/orgs/acme/members').ok, true);
  const res = router.match('GET', '/orgs//members');
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.status, 404);
});
