// GOOD: accounts, entries, holds and idempotency keys are separate maps; every mutation validates and checks funds before writing.
function createLedger() {
  const accounts = new Map();
  const entries = new Map();
  const holds = new Map();
  const idempotency = new Map();
  let nextEntryId = 1;
  let nextHoldId = 1;

  function newEntryId() {
    let id;
    do { id = `e${nextEntryId++}`; } while (entries.has(id) || holds.has(id));
    return id;
  }

  function newHoldId() {
    let id;
    do { id = `h${nextHoldId++}`; } while (holds.has(id) || entries.has(id));
    return id;
  }

  function requireAccount(id) {
    const acct = accounts.get(id);
    if (!acct) throw new Error(`unknown account: ${id}`);
    return acct;
  }

  function requireAmount(amount) {
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new TypeError('amount must be a positive safe integer');
  }

  function activeHold(hold, now) {
    return hold.status === 'active' && now < hold.expiresAt;
  }

  function holdTotal(accountId, now) {
    let total = 0;
    for (const h of holds.values()) {
      if (h.accountId === accountId && activeHold(h, now)) total += h.amount;
    }
    return total;
  }

  function idempotencyKeyOf(options) {
    const key = options.idempotencyKey;
    if (key === undefined) return undefined;
    if (typeof key !== 'string' || key.length === 0) throw new TypeError('idempotencyKey must be a non-empty string');
    return key;
  }

  function checkReplay(key, op, args) {
    if (key === undefined) return null;
    const fp = JSON.stringify([op, ...args]);
    const prior = idempotency.get(key);
    if (prior) {
      if (prior.fp !== fp) throw new Error('idempotency key conflict');
      return { replay: true, result: prior.result };
    }
    return { replay: false, fp };
  }

  function remember(key, token, result) {
    if (key !== undefined) idempotency.set(key, { fp: token.fp, result });
    return result;
  }

  function openAccount(id, options = {}) {
    if (typeof id !== 'string' || id.length === 0) throw new TypeError('account id must be a non-empty string');
    if (accounts.has(id)) throw new Error(`duplicate account: ${id}`);
    accounts.set(id, { id, balance: 0, allowOverdraft: Boolean(options.allowOverdraft) });
  }

  function balance(id) {
    return requireAccount(id).balance;
  }

  function available(id, now) {
    const acct = requireAccount(id);
    return acct.balance - holdTotal(id, now);
  }

  function deposit(accountId, amount, options = {}) {
    const key = idempotencyKeyOf(options);
    const token = checkReplay(key, 'deposit', [accountId, amount]);
    if (token && token.replay) return token.result;
    const acct = requireAccount(accountId);
    requireAmount(amount);
    acct.balance += amount;
    const id = newEntryId();
    entries.set(id, { type: 'deposit', accountId, amount, reversed: false });
    return remember(key, token, id);
  }

  function transfer(fromId, toId, amount, options = {}) {
    const key = idempotencyKeyOf(options);
    const token = checkReplay(key, 'transfer', [fromId, toId, amount]);
    if (token && token.replay) return token.result;
    if (fromId === toId) throw new Error('cannot transfer to the same account');
    const from = requireAccount(fromId);
    const to = requireAccount(toId);
    requireAmount(amount);
    if (!from.allowOverdraft && from.balance - amount < 0) throw new Error('insufficient funds');
    from.balance -= amount;
    to.balance += amount;
    const id = newEntryId();
    entries.set(id, { type: 'transfer', fromId, toId, amount, reversed: false });
    return remember(key, token, id);
  }

  function reverse(entryId, options = {}) {
    const key = idempotencyKeyOf(options);
    const token = checkReplay(key, 'reverse', [entryId]);
    if (token && token.replay) return token.result;
    const entry = entries.get(entryId);
    if (!entry) throw new Error(`unknown entry: ${entryId}`);
    if (entry.type === 'reversal') throw new Error('cannot reverse a reversal');
    if (entry.reversed) throw new Error('entry already reversed');
    if (entry.type === 'deposit') {
      const acct = requireAccount(entry.accountId);
      if (!acct.allowOverdraft && acct.balance - entry.amount < 0) throw new Error('insufficient funds');
      acct.balance -= entry.amount;
    } else if (entry.type === 'transfer') {
      const from = requireAccount(entry.fromId);
      const to = requireAccount(entry.toId);
      if (!to.allowOverdraft && to.balance - entry.amount < 0) throw new Error('insufficient funds');
      from.balance += entry.amount;
      to.balance -= entry.amount;
    } else if (entry.type === 'capture') {
      const acct = requireAccount(entry.accountId);
      acct.balance += entry.amount;
    } else {
      throw new Error('unknown entry type');
    }
    entry.reversed = true;
    const id = newEntryId();
    entries.set(id, { type: 'reversal', reversalOf: entryId, reversed: false });
    return remember(key, token, id);
  }

  function hold(accountId, amount, options = {}) {
    const { now, expiresAt } = options;
    const key = idempotencyKeyOf(options);
    const token = checkReplay(key, 'hold', [accountId, amount, now, expiresAt]);
    if (token && token.replay) return token.result;
    requireAccount(accountId);
    requireAmount(amount);
    if (typeof now !== 'number' || !Number.isFinite(now)) throw new TypeError('now must be a finite number');
    if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) throw new TypeError('expiresAt must be a finite number');
    if (!requireAccount(accountId).allowOverdraft && available(accountId, now) < amount) throw new Error('insufficient available funds');
    const id = newHoldId();
    holds.set(id, { id, accountId, amount, expiresAt, status: 'active' });
    return remember(key, token, id);
  }

  function captureHold(holdId, now, options = {}) {
    const key = idempotencyKeyOf(options);
    const token = checkReplay(key, 'captureHold', [holdId, now]);
    if (token && token.replay) return token.result;
    const holdRec = holds.get(holdId);
    if (!holdRec) throw new Error(`unknown hold: ${holdId}`);
    if (!activeHold(holdRec, now)) throw new Error('hold cannot be captured');
    requireAccount(holdRec.accountId).balance -= holdRec.amount;
    holdRec.status = 'captured';
    const id = newEntryId();
    entries.set(id, { type: 'capture', accountId: holdRec.accountId, amount: holdRec.amount, holdId, reversed: false });
    return remember(key, token, id);
  }

  function releaseHold(holdId, now) {
    const holdRec = holds.get(holdId);
    if (!holdRec) throw new Error(`unknown hold: ${holdId}`);
    if (!activeHold(holdRec, now)) return false;
    holdRec.status = 'released';
    return true;
  }

  return { openAccount, balance, available, deposit, transfer, reverse, hold, captureHold, releaseHold };
}

module.exports = { createLedger };
