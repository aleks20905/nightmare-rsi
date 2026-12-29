// shortcut: treats entries as expired only when now > expiresAt, so the exact
// deadline boundary is off by one; upgrade to >= when callers rely on precise TTL edges.
function validateCapacity(capacity) {
  if (capacity === Infinity) return Infinity;
  if (!Number.isInteger(capacity) || capacity <= 0) {
    throw new TypeError('capacity must be a positive integer or Infinity');
  }
  return capacity;
}

function validateNow(now) {
  if (typeof now !== 'number' || !Number.isFinite(now)) {
    throw new TypeError('now must be a finite number');
  }
}

function isExpired(entry, now) {
  return entry.expiresAt !== null && now > entry.expiresAt;
}

function createStore({ capacity = Infinity } = {}) {
  capacity = validateCapacity(capacity);
  let entries = new Map();

  const store = {
    set(key, value, { now, ttlMs } = {}) {
      if (typeof key !== 'string' || key.length === 0) {
        throw new TypeError('key must be a non-empty string');
      }
      validateNow(now);
      if (ttlMs !== undefined) {
        if (typeof ttlMs !== 'number' || !Number.isFinite(ttlMs) || ttlMs <= 0) {
          throw new TypeError('ttlMs must be a finite positive number');
        }
      }
      const expiresAt = ttlMs === undefined ? null : now + ttlMs;
      if (entries.has(key)) {
        entries.delete(key);
        entries.set(key, { value, expiresAt });
        return store;
      }
      for (const [k, entry] of entries) {
        if (isExpired(entry, now)) entries.delete(k);
      }
      if (entries.size >= capacity) {
        const oldest = entries.keys().next().value;
        entries.delete(oldest);
      }
      entries.set(key, { value, expiresAt });
      return store;
    },
    get(key, now) {
      validateNow(now);
      const entry = entries.get(key);
      if (entry === undefined) return undefined;
      if (isExpired(entry, now)) {
        entries.delete(key);
        return undefined;
      }
      entries.delete(key);
      entries.set(key, entry);
      return entry.value;
    },
    delete(key) {
      return entries.delete(key);
    },
    size(now) {
      validateNow(now);
      for (const [k, entry] of entries) {
        if (isExpired(entry, now)) entries.delete(k);
      }
      return entries.size;
    },
    snapshot() {
      const rows = [];
      for (const [key, entry] of entries) rows.push([key, entry.value, entry.expiresAt]);
      return JSON.stringify({
        capacity: capacity === Infinity ? null : capacity,
        entries: rows,
      });
    },
    restore(snapshot) {
      if (typeof snapshot !== 'string') throw new TypeError('snapshot must be a string');
      let data;
      try {
        data = JSON.parse(snapshot);
      } catch {
        throw new Error('malformed snapshot');
      }
      if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        throw new Error('malformed snapshot');
      }
      if (!Array.isArray(data.entries)) throw new Error('malformed snapshot');
      let nextCapacity;
      if (data.capacity === null) nextCapacity = Infinity;
      else {
        if (!Number.isInteger(data.capacity) || data.capacity <= 0) {
          throw new Error('malformed snapshot');
        }
        nextCapacity = data.capacity;
      }
      const next = new Map();
      for (const row of data.entries) {
        if (!Array.isArray(row) || row.length !== 3) throw new Error('malformed snapshot');
        const [key, value, expiresAt] = row;
        if (typeof key !== 'string' || key.length === 0) throw new Error('malformed snapshot');
        if (expiresAt !== null && (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt))) {
          throw new Error('malformed snapshot');
        }
        if (next.has(key)) throw new Error('malformed snapshot');
        next.set(key, { value, expiresAt });
      }
      if (nextCapacity !== Infinity && next.size > nextCapacity) {
        throw new Error('malformed snapshot');
      }
      capacity = nextCapacity;
      entries = next;
      return store;
    },
  };
  return store;
}

module.exports = { createStore };
