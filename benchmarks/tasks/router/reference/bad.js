// shortcut: first registered route wins and duplicates compare raw pattern strings,
// so no specificity ranking and no param-name shape normalization; upgrade when route
// precedence or overlapping param routes matter.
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
  return segments;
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

function matchSegments(patternSegs, segs) {
  const params = {};
  let i = 0;
  for (const seg of patternSegs) {
    if (seg.type === 'wildcard') {
      params['*'] = segs.slice(i).join('/');
      i = segs.length;
      break;
    }
    if (i >= segs.length) return null;
    if (seg.type === 'static') {
      if (segs[i] !== seg.value) return null;
    } else {
      params[seg.name] = segs[i];
    }
    i++;
  }
  if (i !== segs.length) return null;
  return params;
}

function createRouter() {
  const routes = [];
  const seen = new Set();
  const router = {
    add(method, pattern, handler) {
      if (typeof method !== 'string' || method.length === 0) {
        throw new TypeError('method must be a non-empty string');
      }
      if (typeof handler !== 'function') throw new TypeError('handler must be a function');
      const m = method.toUpperCase();
      const segments = parsePattern(pattern);
      const key = m + '\u0000' + pattern;
      if (seen.has(key)) throw new Error('duplicate route: ' + m + ' ' + pattern);
      seen.add(key);
      routes.push({ method: m, pattern, handler, segments });
      return router;
    },
    match(method, path) {
      if (typeof method !== 'string' || method.length === 0) {
        throw new TypeError('method must be a non-empty string');
      }
      const m = method.toUpperCase();
      const segs = parsePath(path);
      for (const route of routes) {
        if (route.method !== m) continue;
        const params = matchSegments(route.segments, segs);
        if (params) {
          return { ok: true, handler: route.handler, params, pattern: route.pattern };
        }
      }
      const methods = new Set();
      for (const route of routes) {
        if (matchSegments(route.segments, segs)) methods.add(route.method);
      }
      if (methods.size > 0) return { ok: false, status: 405, allow: [...methods].sort() };
      return { ok: false, status: 404 };
    },
  };
  return router;
}

module.exports = { createRouter };
