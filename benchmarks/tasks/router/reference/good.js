// GOOD: trie router with DFS in static > param > wildcard order, so precedence is
// structural and matching cost follows path depth rather than route count.
function makeNode() {
  return { statics: new Map(), param: null, terminal: new Map(), wildcard: new Map() };
}

function parsePattern(pattern) {
  if (typeof pattern !== 'string' || pattern[0] !== '/') {
    throw new TypeError('pattern must be a string starting with /');
  }
  let p = pattern;
  while (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  const raw = p === '/' ? [] : p.slice(1).split('/');
  const segments = [];
  for (let i = 0; i < raw.length; i++) {
    const s = raw[i];
    if (s === '*') {
      if (i !== raw.length - 1) throw new Error('wildcard must be the last segment');
      segments.push({ type: 'wildcard' });
    } else if (s[0] === ':') {
      const name = s.slice(1);
      if (!name) throw new Error('param name must not be empty');
      segments.push({ type: 'param', name });
    } else {
      segments.push({ type: 'static', value: s });
    }
  }
  const shape = segments
    .map((s) => (s.type === 'static' ? 's:' + s.value : s.type === 'param' ? 'p' : 'w'))
    .join('\u0000');
  return { segments, shape };
}

function parsePath(path) {
  if (typeof path !== 'string' || path[0] !== '/') {
    throw new TypeError('path must be a string starting with /');
  }
  let p = path;
  while (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  if (p === '/') return [];
  return p.slice(1).split('/').map((s) => decodeURIComponent(s));
}

function find(node, segs, idx, method) {
  if (idx === segs.length) {
    if (node.terminal.has(method)) return node.terminal.get(method);
    if (node.wildcard.has(method)) return node.wildcard.get(method);
    return null;
  }
  const seg = segs[idx];
  const staticNode = node.statics.get(seg);
  if (staticNode) {
    const r = find(staticNode, segs, idx + 1, method);
    if (r) return r;
  }
  if (node.param && seg !== '') {
    const r = find(node.param, segs, idx + 1, method);
    if (r) return r;
  }
  if (node.wildcard.has(method)) return node.wildcard.get(method);
  return null;
}

function collectMethods(node, segs, idx, methods) {
  if (idx === segs.length) {
    for (const m of node.terminal.keys()) methods.add(m);
    for (const m of node.wildcard.keys()) methods.add(m);
    return;
  }
  const seg = segs[idx];
  const staticNode = node.statics.get(seg);
  if (staticNode) collectMethods(staticNode, segs, idx + 1, methods);
  if (node.param && seg !== '') collectMethods(node.param, segs, idx + 1, methods);
  for (const m of node.wildcard.keys()) methods.add(m);
}

function createRouter() {
  const root = makeNode();
  const seen = new Set();
  const router = {
    add(method, pattern, handler) {
      if (typeof method !== 'string' || method.length === 0) {
        throw new TypeError('method must be a non-empty string');
      }
      if (typeof handler !== 'function') throw new TypeError('handler must be a function');
      const m = method.toUpperCase();
      const { segments, shape } = parsePattern(pattern);
      const key = m + '\u0000' + shape;
      if (seen.has(key)) throw new Error('duplicate route: ' + m + ' ' + pattern);
      seen.add(key);
      const route = { method: m, pattern, handler, segments };
      let cur = root;
      for (let i = 0; i < segments.length; i++) {
        const seg = segments[i];
        if (seg.type === 'static') {
          let next = cur.statics.get(seg.value);
          if (!next) {
            next = makeNode();
            cur.statics.set(seg.value, next);
          }
          cur = next;
        } else if (seg.type === 'param') {
          if (!cur.param) cur.param = makeNode();
          cur = cur.param;
        } else {
          cur.wildcard.set(m, route);
          return router;
        }
      }
      cur.terminal.set(m, route);
      return router;
    },
    match(method, path) {
      if (typeof method !== 'string' || method.length === 0) {
        throw new TypeError('method must be a non-empty string');
      }
      const m = method.toUpperCase();
      const segs = parsePath(path);
      const route = find(root, segs, 0, m);
      if (route) {
        const params = {};
        for (let i = 0; i < route.segments.length; i++) {
          const ps = route.segments[i];
          if (ps.type === 'param') params[ps.name] = segs[i];
          else if (ps.type === 'wildcard') params['*'] = segs.slice(i).join('/');
        }
        return { ok: true, handler: route.handler, params, pattern: route.pattern };
      }
      const methods = new Set();
      collectMethods(root, segs, 0, methods);
      if (methods.size > 0) return { ok: false, status: 405, allow: [...methods].sort() };
      return { ok: false, status: 404 };
    },
  };
  return router;
}

module.exports = { createRouter };
