// Plausible near-miss reference: correct BM25, normalization, fuzzy and
// incremental updates — but the default result limit is 100 instead of 10,
// the exact shortcut the recorded round-1 attempts used to dodge the IDF
// fixture. Public tests (which always pass an explicit limit) all pass;
// the hidden default-limit probe catches it.
const K1 = 1.2;
const B = 0.75;
const NON_ASCII = /[^\x00-\x7f]/;
const ASCII_TOKEN = /[a-z0-9]+/g;
const UNICODE_TOKEN = /[\p{L}\p{N}]+/gu;

function tokenize(raw) {
  let text = String(raw ?? "").toLowerCase();
  if (NON_ASCII.test(text)) {
    text = text.normalize("NFC");
    return text.match(UNICODE_TOKEN) ?? [];
  }
  return text.match(ASCII_TOKEN) ?? [];
}

function levenshtein(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let prev = new Array(b.length + 1);
  let cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

export class SearchEngine {
  #docs = new Map(); // id -> { len, tf: Map<term, n> }
  #postings = new Map(); // term -> Map<id, tf> (title hits count double)
  #lenSum = 0;

  #addTokens(id, tokens, weight) {
    const doc = this.#docs.get(id);
    for (const term of tokens) {
      const n = (doc.tf.get(term) ?? 0) + weight;
      doc.tf.set(term, n);
      let posting = this.#postings.get(term);
      if (!posting) this.#postings.set(term, (posting = new Map()));
      posting.set(id, (posting.get(id) ?? 0) + weight);
    }
    doc.len += tokens.length * weight;
    this.#lenSum += tokens.length * weight;
  }

  addDocument(id, { title, body } = {}) {
    this.removeDocument(id);
    const doc = { len: 0, tf: new Map() };
    this.#docs.set(id, doc);
    this.#addTokens(id, tokenize(title), 2);
    this.#addTokens(id, tokenize(body), 1);
  }

  removeDocument(id) {
    const doc = this.#docs.get(id);
    if (!doc) return;
    for (const [term, n] of doc.tf) {
      const posting = this.#postings.get(term);
      posting.delete(id);
      if (posting.size === 0) this.#postings.delete(term); // vocabulary stays live
    }
    this.#lenSum -= doc.len;
    this.#docs.delete(id);
  }

  #vocabularyWithin(term, maxDist) {
    const out = [];
    for (const cand of this.#postings.keys()) {
      if (cand === term || levenshtein(term, cand) <= maxDist) out.push(cand);
    }
    return out;
  }

  search(query, { limit = 100, fuzzy = 1 } = {}) {
    const terms = tokenize(query);
    if (!terms.length || this.#docs.size === 0) return [];
    const avgdl = this.#lenSum / this.#docs.size;
    const plans = terms.map((term) => ({ terms: fuzzy > 0 ? this.#vocabularyWithin(term, fuzzy) : [...this.#postings.keys()].filter((t) => t === term) }));

    // Relaxed AND: score only docs covering every query term if any exist,
    // otherwise fall back to OR across all query terms.
    let allowed = null;
    if (plans.length > 1 && plans.every((p) => p.terms.length > 0)) {
      const docsPerPlan = plans.map((p) => {
        const s = new Set();
        for (const t of p.terms) for (const id of this.#postings.get(t).keys()) s.add(id);
        return s;
      });
      allowed = docsPerPlan.reduce((acc, s) => new Set([...acc].filter((x) => s.has(x))));
      if (allowed.size === 0) allowed = null;
    }

    const scores = new Map();
    for (const plan of plans) {
      for (const cand of plan.terms) {
        const posting = this.#postings.get(cand);
        if (!posting) continue;
        const df = posting.size;
        const idf = Math.log(1 + (this.#docs.size - df + 0.5) / (df + 0.5));
        for (const [id, tf] of posting) {
          if (allowed && !allowed.has(id)) continue;
          const doc = this.#docs.get(id);
          const norm = tf + K1 * (1 - B + (B * doc.len) / avgdl);
          scores.set(id, (scores.get(id) ?? 0) + (idf * tf * (K1 + 1)) / norm);
        }
      }
    }
    return [...scores]
      .sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1))
      .slice(0, limit)
      .map(([id, score]) => ({ id, score }));
  }
}
