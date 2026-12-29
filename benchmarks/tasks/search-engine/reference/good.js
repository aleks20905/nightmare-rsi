const K1 = 1.2;
const B = 0.75;
const NON_ASCII = /[^\x00-\x7f]/;
const ASCII_TOKEN = /[a-z0-9]+/g;
const UNICODE_TOKEN = /[\p{L}\p{N}]+/gu;
const BLOCK_SHIFT = 14;
const BLOCK_SIZE = 1 << BLOCK_SHIFT;
const BLOCK_MASK = BLOCK_SIZE - 1;

function tokenize(raw) {
  let text = String(raw ?? "").toLowerCase();
  if (NON_ASCII.test(text)) {
    text = text.normalize("NFC");
    return text.match(UNICODE_TOKEN) ?? [];
  }
  return text.match(ASCII_TOKEN) ?? [];
}

function uniqueTrigrams(term) {
  const grams = [];
  for (let i = 0; i <= term.length - 3; i++) {
    const gram = term.slice(i, i + 3);
    if (!grams.includes(gram)) grams.push(gram);
  }
  return grams;
}

function withinOne(a, b) {
  let la = a.length;
  let lb = b.length;
  if (la === lb) {
    let diffs = 0;
    for (let i = 0; i < la; i++) {
      if (a.charCodeAt(i) !== b.charCodeAt(i) && ++diffs > 1) return false;
    }
    return true;
  }
  if (la > lb) {
    const t = a;
    a = b;
    b = t;
    const tl = la;
    la = lb;
    lb = tl;
  }
  if (lb - la !== 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < la && j < lb) {
    if (a.charCodeAt(i) === b.charCodeAt(j)) {
      i++;
      j++;
    } else {
      if (++edits > 1) return false;
      j++;
    }
  }
  return edits + (lb - j) <= 1;
}

function withinDistance(a, b, maxDist) {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return false;
  if (a === b) return true;
  if (maxDist <= 0) return false;
  if (maxDist === 1) return withinOne(a, b);

  let prev = new Int32Array(lb + 1);
  let curr = new Int32Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let rowMin = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      let v = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      if (ins < v) v = ins;
      const sub = prev[j - 1] + cost;
      if (sub < v) v = sub;
      curr[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > maxDist) return false;
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[lb] <= maxDist;
}

function hashString(term) {
  let h = 0;
  for (let i = 0; i < term.length; i++) {
    h = (Math.imul(h, 31) + term.charCodeAt(i)) | 0;
  }
  return Math.imul(h ^ term.length, 0x9e3779b1) | 0;
}

export class SearchEngine {
  constructor() {
    this.idToSlot = new Map();
    this.docIds = []; // slot -> id
    this.docLen = []; // slot -> weighted length
    this.docHead = []; // slot -> head record
    this.freeSlots = [];

    // One record per (doc, term): shared by doc and term linked lists.
    this.recDoc = [];
    this.recTid = [];
    this.recTf = [];
    this.recNextDoc = [];
    this.recNextPost = [];
    this.recCount = 0;
    this.freeRecs = [];

    this.termToId = new Map(); // live term -> tid
    this.terms = []; // tid -> live term string
    this.postHead = []; // tid -> head record
    this.postDf = []; // tid -> document frequency
    this.trigrams = new Map(); // gram -> Set<tid> (live vocabulary only)
    this.byLen = new Map(); // length -> Set<tid> (live vocabulary only)
    this.termMark = []; // tid -> last indexing sequence
    this.termTf = []; // tid -> tf in current doc
    this.candMark = []; // tid -> last fuzzy query sequence
    this.candCount = []; // tid -> shared trigram count
    this.freeTids = [];
    this.touched = [];

    this.tableSize = 1 << 14;
    this.tableLimit = Math.floor(this.tableSize * 0.65);
    this.tableMask = this.tableSize - 1;
    this.table = new Int32Array(this.tableSize); // 0 empty, -1 tombstone, tid+1 live
    this.tableUsed = 0;
    this.liveTerms = 0;
    this.seq = 0;
    this.candSeq = 0;
    this.totalLength = 0;
  }

  rehash(newSize) {
    const table = new Int32Array(newSize);
    const mask = newSize - 1;
    let used = 0;
    for (let tid = 0; tid < this.terms.length; tid++) {
      const term = this.terms[tid];
      if (term === undefined) continue;
      let idx = hashString(term) & mask;
      while (table[idx] !== 0) idx = (idx + 1) & mask;
      table[idx] = tid + 1;
      used++;
    }
    this.table = table;
    this.tableSize = newSize;
    this.tableMask = mask;
    this.tableLimit = Math.floor(newSize * 0.65);
    this.tableUsed = used;
  }

  insertTable(tid, term) {
    const table = this.table;
    const mask = this.tableMask;
    let idx = hashString(term) & mask;
    let tomb = -1;
    for (;;) {
      const slot = table[idx];
      if (slot === 0) {
        table[tomb >= 0 ? tomb : idx] = tid + 1;
        if (tomb < 0) this.tableUsed++;
        return;
      }
      if (slot === -1) {
        if (tomb < 0) tomb = idx;
      }
      idx = (idx + 1) & mask;
    }
  }

  lookupAscii(text, start, len, hash) {
    const table = this.table;
    const mask = this.tableMask;
    let idx = hash & mask;
    for (;;) {
      const slot = table[idx];
      if (slot === 0) return -1;
      if (slot !== -1) {
        const tid = slot - 1;
        const term = this.terms[tid];
        if (term.length === len) {
          let same = true;
          for (let j = 0; j < len; j++) {
            let c = text.charCodeAt(start + j);
            if (c >= 65 && c <= 90) c += 32;
            if (term.charCodeAt(j) !== c) {
              same = false;
              break;
            }
          }
          if (same) return tid;
        }
      }
      idx = (idx + 1) & mask;
    }
  }

  addTerm(term) {
    let tid;
    if (this.freeTids.length > 0) {
      tid = this.freeTids.pop();
      this.terms[tid] = term;
      this.postHead[tid] = -1;
      this.postDf[tid] = 0;
      this.termMark[tid] = 0;
      this.termTf[tid] = 0;
      this.candMark[tid] = 0;
      this.candCount[tid] = 0;
    } else {
      tid = this.terms.length;
      this.terms.push(term);
      this.postHead.push(-1);
      this.postDf.push(0);
      this.termMark.push(0);
      this.termTf.push(0);
      this.candMark.push(0);
      this.candCount.push(0);
    }
    this.termToId.set(term, tid);
    this.liveTerms++;

    let bucket = this.byLen.get(term.length);
    if (bucket === undefined) {
      bucket = new Set();
      this.byLen.set(term.length, bucket);
    }
    bucket.add(tid);

    if (term.length >= 3) {
      for (const gram of uniqueTrigrams(term)) {
        let set = this.trigrams.get(gram);
        if (set === undefined) {
          set = new Set();
          this.trigrams.set(gram, set);
        }
        set.add(tid);
      }
    }

    if (this.tableUsed + 1 > this.tableLimit) {
      const newSize =
        this.liveTerms * 2 < this.tableSize
          ? this.tableSize
          : this.tableSize * 2;
      this.rehash(newSize);
    } else {
      this.insertTable(tid, term);
    }
    return tid;
  }

  removeTerm(tid) {
    const term = this.terms[tid];
    if (term === undefined) return;
    const bucket = this.byLen.get(term.length);
    if (bucket !== undefined) {
      bucket.delete(tid);
      if (bucket.size === 0) this.byLen.delete(term.length);
    }
    if (term.length >= 3) {
      for (const gram of uniqueTrigrams(term)) {
        const set = this.trigrams.get(gram);
        if (set !== undefined) {
          set.delete(tid);
          if (set.size === 0) this.trigrams.delete(gram);
        }
      }
    }
    const table = this.table;
    const mask = this.tableMask;
    let idx = hashString(term) & mask;
    for (;;) {
      const slot = table[idx];
      if (slot === 0) break;
      if (slot === tid + 1) {
        table[idx] = -1;
        break;
      }
      idx = (idx + 1) & mask;
    }
    this.termToId.delete(term);
    this.liveTerms--;
    this.terms[tid] = undefined;
    this.postHead[tid] = -1;
    this.postDf[tid] = 0;
    this.freeTids.push(tid);
  }

  addRecord(docSlot, tid, tf) {
    let rec;
    if (this.freeRecs.length > 0) {
      rec = this.freeRecs.pop();
    } else {
      rec = this.recCount++;
      const b = rec >>> BLOCK_SHIFT;
      if (b >= this.recDoc.length) {
        this.recDoc.push(new Uint32Array(BLOCK_SIZE));
        this.recTid.push(new Uint32Array(BLOCK_SIZE));
        this.recTf.push(new Uint32Array(BLOCK_SIZE));
        this.recNextDoc.push(new Int32Array(BLOCK_SIZE));
        this.recNextPost.push(new Int32Array(BLOCK_SIZE));
      }
    }
    const b = rec >>> BLOCK_SHIFT;
    const off = rec & BLOCK_MASK;
    this.recDoc[b][off] = docSlot;
    this.recTid[b][off] = tid;
    this.recTf[b][off] = tf;
    this.recNextDoc[b][off] = this.docHead[docSlot];
    this.docHead[docSlot] = rec;
    this.recNextPost[b][off] = this.postHead[tid];
    this.postHead[tid] = rec;
    this.postDf[tid]++;
  }

  touchTid(tid, weight, seq, touched) {
    if (this.termMark[tid] !== seq) {
      this.termMark[tid] = seq;
      this.termTf[tid] = weight;
      touched.push(tid);
    } else {
      this.termTf[tid] += weight;
    }
  }

  indexAsciiToken(text, start, len, hash, weight, seq, touched) {
    const tid = this.lookupAscii(text, start, len, hash);
    const resolved =
      tid >= 0 ? tid : this.addTerm(text.slice(start, start + len).toLowerCase());
    this.touchTid(resolved, weight, seq, touched);
  }

  indexField(raw, weight, seq, touched) {
    const text = String(raw ?? "");
    if (NON_ASCII.test(text)) {
      const tokens = tokenize(text);
      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        let tid = this.termToId.get(token);
        if (tid === undefined) tid = this.addTerm(token);
        this.touchTid(tid, weight, seq, touched);
      }
      return;
    }
    let start = -1;
    let len = 0;
    let h = 0;
    for (let i = 0; i < text.length; i++) {
      let c = text.charCodeAt(i);
      if (c >= 65 && c <= 90) c += 32;
      if ((c >= 97 && c <= 122) || (c >= 48 && c <= 57)) {
        if (start < 0) start = i;
        len++;
        h = (Math.imul(h, 31) + c) | 0;
      } else if (start >= 0) {
        const hash = Math.imul(h ^ len, 0x9e3779b1) | 0;
        this.indexAsciiToken(text, start, len, hash, weight, seq, touched);
        start = -1;
        len = 0;
        h = 0;
      }
    }
    if (start >= 0) {
      const hash = Math.imul(h ^ len, 0x9e3779b1) | 0;
      this.indexAsciiToken(text, start, len, hash, weight, seq, touched);
    }
  }

  addDocument(id, { title = "", body = "" } = {}) {
    if (this.idToSlot.has(id)) this.removeDocument(id);

    const seq = ++this.seq;
    const touched = this.touched;
    touched.length = 0;
    this.indexField(title ?? "", 2, seq, touched);
    this.indexField(body ?? "", 1, seq, touched);

    let length = 0;
    for (let i = 0; i < touched.length; i++) length += this.termTf[touched[i]];

    let slot;
    if (this.freeSlots.length > 0) slot = this.freeSlots.pop();
    else slot = this.docIds.length;
    this.docIds[slot] = id;
    this.docLen[slot] = length;
    this.docHead[slot] = -1;
    this.idToSlot.set(id, slot);
    this.totalLength += length;

    for (let i = 0; i < touched.length; i++) {
      const tid = touched[i];
      this.addRecord(slot, tid, this.termTf[tid]);
    }
  }

  removeDocument(id) {
    const slot = this.idToSlot.get(id);
    if (slot === undefined) return;
    this.idToSlot.delete(id);
    this.totalLength -= this.docLen[slot];

    let rec = this.docHead[slot];
    while (rec !== -1) {
      const b = rec >>> BLOCK_SHIFT;
      const off = rec & BLOCK_MASK;
      const nextDoc = this.recNextDoc[b][off];
      const tid = this.recTid[b][off];
      const nextPost = this.recNextPost[b][off];
      const head = this.postHead[tid];
      if (head === rec) {
        this.postHead[tid] = nextPost;
      } else {
        let prev = head;
        for (;;) {
          const pb = prev >>> BLOCK_SHIFT;
          const po = prev & BLOCK_MASK;
          const nxt = this.recNextPost[pb][po];
          if (nxt === rec) {
            this.recNextPost[pb][po] = nextPost;
            break;
          }
          prev = nxt;
        }
      }
      if (--this.postDf[tid] === 0) this.removeTerm(tid);
      this.freeRecs.push(rec);
      rec = nextDoc;
    }

    this.docIds[slot] = undefined;
    this.docLen[slot] = 0;
    this.docHead[slot] = -1;
    this.freeSlots.push(slot);
  }

  fuzzyCandidates(token, maxDist) {
    const m = token.length;
    const minLen = Math.max(1, m - maxDist);
    const maxLen = m + maxDist;
    // q-gram lemma: each edit destroys at most 3 query trigrams.
    const minShared = m - 2 - 3 * maxDist;
    const matches = [];

    if (m >= 3 && minShared > 0) {
      const seq = ++this.candSeq;
      const list = [];
      for (let i = 0; i <= m - 3; i++) {
        const set = this.trigrams.get(token.slice(i, i + 3));
        if (set === undefined) continue;
        for (const tid of set) {
          const len = this.terms[tid].length;
          if (len < minLen || len > maxLen) continue;
          if (this.candMark[tid] !== seq) {
            this.candMark[tid] = seq;
            this.candCount[tid] = 1;
            list.push(tid);
          } else {
            this.candCount[tid]++;
          }
        }
      }
      for (let i = 0; i < list.length; i++) {
        const tid = list[i];
        if (
          this.candCount[tid] >= minShared &&
          withinDistance(token, this.terms[tid], maxDist)
        ) {
          matches.push(tid);
        }
      }
    } else {
      for (let len = minLen; len <= maxLen; len++) {
        const bucket = this.byLen.get(len);
        if (bucket === undefined) continue;
        for (const tid of bucket) {
          if (withinDistance(token, this.terms[tid], maxDist)) matches.push(tid);
        }
      }
    }
    return matches;
  }

  docMatchesPlan(slot, plan) {
    const set = plan.termSet;
    let rec = this.docHead[slot];
    while (rec !== -1) {
      const b = rec >>> BLOCK_SHIFT;
      const off = rec & BLOCK_MASK;
      if (set.has(this.recTid[b][off])) return true;
      rec = this.recNextDoc[b][off];
    }
    return false;
  }

  search(query, { limit = 10, fuzzy = 1 } = {}) {
    const tokens = tokenize(query);
    const n = this.idToSlot.size;
    if (tokens.length === 0 || n === 0 || limit <= 0) return [];

    const avgdl = this.totalLength / n;
    const scores = new Map();
    const plans = [];

    for (let t = 0; t < tokens.length; t++) {
      const token = tokens[t];
      const exactTid = this.termToId.get(token);
      const terms = [];
      if (exactTid !== undefined) terms.push(exactTid);
      if (fuzzy > 0) {
        const cands = this.fuzzyCandidates(token, fuzzy);
        for (let i = 0; i < cands.length; i++) {
          if (cands[i] !== exactTid) terms.push(cands[i]);
        }
      }
      let estimate = 0;
      for (let i = 0; i < terms.length; i++) estimate += this.postDf[terms[i]];
      plans.push({ terms, termSet: new Set(terms), estimate });
    }

    const addPlanScores = (plan) => {
      for (let i = 0; i < plan.terms.length; i++) {
        const tid = plan.terms[i];
        const df = this.postDf[tid];
        const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
        const weight = idf * (K1 + 1);
        let rec = this.postHead[tid];
        while (rec !== -1) {
          const b = rec >>> BLOCK_SHIFT;
          const off = rec & BLOCK_MASK;
          const slot = this.recDoc[b][off];
          const id = this.docIds[slot];
          const norm = K1 * (1 - B + (B * this.docLen[slot]) / avgdl);
          const tf = this.recTf[b][off];
          scores.set(id, (scores.get(id) ?? 0) + (weight * tf) / (tf + norm));
          rec = this.recNextPost[b][off];
        }
      }
    };

    if (plans.length === 1) {
      addPlanScores(plans[0]);
    } else {
      // Relaxed AND: score only docs covering every query term if any exist,
      // otherwise fall back to OR across all query terms.
      let rareIndex = -1;
      let rareEstimate = Infinity;
      let possible = true;
      for (let i = 0; i < plans.length; i++) {
        const plan = plans[i];
        if (plan.terms.length === 0) {
          possible = false;
          break;
        }
        if (plan.estimate < rareEstimate) {
          rareEstimate = plan.estimate;
          rareIndex = i;
        }
      }

      let fullDocs = null;
      if (possible) {
        fullDocs = new Set();
        const rare = plans[rareIndex];
        for (let i = 0; i < rare.terms.length; i++) {
          let rec = this.postHead[rare.terms[i]];
          while (rec !== -1) {
            const b = rec >>> BLOCK_SHIFT;
            const off = rec & BLOCK_MASK;
            fullDocs.add(this.recDoc[b][off]);
            rec = this.recNextPost[b][off];
          }
        }
        for (let i = 0; i < plans.length && fullDocs.size > 0; i++) {
          if (i === rareIndex) continue;
          const plan = plans[i];
          for (const slot of fullDocs) {
            if (!this.docMatchesPlan(slot, plan)) fullDocs.delete(slot);
          }
        }
      }

      if (fullDocs !== null && fullDocs.size > 0) {
        const idfCache = new Map();
        for (const slot of fullDocs) {
          const norm = K1 * (1 - B + (B * this.docLen[slot]) / avgdl);
          let score = 0;
          for (let p = 0; p < plans.length; p++) {
            const set = plans[p].termSet;
            let rec = this.docHead[slot];
            while (rec !== -1) {
              const b = rec >>> BLOCK_SHIFT;
              const off = rec & BLOCK_MASK;
              const tid = this.recTid[b][off];
              if (set.has(tid)) {
                let idf = idfCache.get(tid);
                if (idf === undefined) {
                  const df = this.postDf[tid];
                  idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
                  idfCache.set(tid, idf);
                }
                const tf = this.recTf[b][off];
                score += (idf * tf * (K1 + 1)) / (tf + norm);
              }
              rec = this.recNextDoc[b][off];
            }
          }
          scores.set(this.docIds[slot], score);
        }
      } else {
        for (let i = 0; i < plans.length; i++) addPlanScores(plans[i]);
      }
    }

    if (scores.size === 0) return [];
    const results = [];
    for (const [id, score] of scores) results.push({ id, score });
    results.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const ia = String(a.id);
      const ib = String(b.id);
      return ia < ib ? -1 : ia > ib ? 1 : 0;
    });
    return results.slice(0, limit);
  }
}
