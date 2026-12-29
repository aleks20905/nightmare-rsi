// Deterministic perf fixture for the search engine. Visible to the agent on
// purpose: branches can measure themselves. Gates: 10k docs indexed <= 600ms,
// query p95 <= 8ms over 100 mixed exact/fuzzy queries, RSS <= 150MB, and all
// 50 planted targets found in top 5. Prints a human BENCH line plus a final
// JSON line (the benchmark runner parses msPerRun from it); exit 1 on any
// gate violation.
import { performance } from "node:perf_hooks";
import { SearchEngine } from "../src/engine.mjs";

const DOC_COUNT = 10_000;
const PLANTED_COUNT = 50;
const QUERY_COUNT = 100;
const INDEX_LIMIT_MS = 600;
const P95_LIMIT_MS = 8;
const RSS_LIMIT_MB = 150;

// Deterministic PRNG (mulberry32).
function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createRng(0xc0ffee);

// Build a realistic-looking vocabulary of distinct pronounceable words.
const ONSETS = [
  "b", "br", "c", "ch", "cl", "cr", "d", "dr", "f", "fl", "g", "gl",
  "gr", "h", "j", "k", "kr", "l", "m", "n", "pl", "pr", "qu", "r",
  "s", "sh", "sl", "sp", "st", "str", "t", "th", "tr", "v", "w", "z",
];
const VOWELS = ["a", "e", "i", "o", "u", "ai", "ea", "ee", "ie", "oa", "oo", "ou"];
const VOCAB_SIZE = 6000;

const vocab = [];
const vocabSet = new Set();
for (let i = 0; vocab.length < VOCAB_SIZE; i++) {
  const k1 = i % ONSETS.length;
  const k2 = Math.floor(i / ONSETS.length) % VOWELS.length;
  const k3 = Math.floor(i / (ONSETS.length * VOWELS.length)) % ONSETS.length;
  const k4 = Math.floor(i / (ONSETS.length * VOWELS.length * ONSETS.length)) % VOWELS.length;
  let word = ONSETS[k1] + VOWELS[k2] + ONSETS[k3] + VOWELS[k4];
  if (!vocabSet.has(word)) {
    vocab.push(word);
    vocabSet.add(word);
  }
}

// Zipfian CDF over ranked vocabulary (exponent ~1.07, realistic skew).
const zipfCdf = new Float64Array(VOCAB_SIZE);
let cdfTotal = 0;
for (let rank = 1; rank <= VOCAB_SIZE; rank++) {
  cdfTotal += 1 / Math.pow(rank, 1.07);
  zipfCdf[rank - 1] = cdfTotal;
}
for (let i = 0; i < VOCAB_SIZE; i++) zipfCdf[i] /= cdfTotal;

function zipfWord() {
  const r = rng();
  let lo = 0;
  let hi = VOCAB_SIZE - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (zipfCdf[mid] < r) lo = mid + 1;
    else hi = mid;
  }
  return vocab[lo];
}

function zipfWords(count) {
  const out = new Array(count);
  for (let i = 0; i < count; i++) out[i] = zipfWord();
  return out;
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

function randomToken(length, used) {
  for (;;) {
    let s = "";
    for (let i = 0; i < length; i++) {
      s += LETTERS[Math.floor(rng() * 26)];
    }
    if (!used.has(s) && !vocabSet.has(s)) {
      used.add(s);
      return s;
    }
  }
}

function renderMarkdown(titleWords, bodyWords) {
  const title = titleWords
    .map((w, i) => (i === 0 ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
  const paragraphs = [];
  for (let i = 0; i < bodyWords.length; i += 30) {
    const chunk = bodyWords.slice(i, i + 30);
    if (paragraphs.length % 3 === 2) {
      paragraphs.push(chunk.map((w) => `- ${w}`).join("\n"));
    } else {
      const sentences = [];
      for (let j = 0; j < chunk.length; j += 10) {
        const s = chunk.slice(j, j + 10).join(" ");
        sentences.push(s[0].toUpperCase() + s.slice(1) + ".");
      }
      paragraphs.push(sentences.join(" "));
    }
  }
  return `# ${title}\n\n${paragraphs.join("\n\n")}\n`;
}

// Planted targets: 50 docs scattered through the corpus, each owning two
// long unique tokens (one queried exactly, one queried with a distance-1 typo).
const usedTokens = new Set();
const planted = [];
for (let p = 0; p < PLANTED_COUNT; p++) {
  planted.push({
    index: p * (DOC_COUNT / PLANTED_COUNT),
    id: `planted-${p}`,
    exactToken: randomToken(16, usedTokens),
    fuzzyToken: randomToken(16, usedTokens),
    topicWord: zipfWord(),
  });
}
const plantedByIndex = new Map(planted.map((p) => [p.index, p]));

const docs = [];
for (let i = 0; i < DOC_COUNT; i++) {
  const plant = plantedByIndex.get(i);
  if (plant) {
    const bodyWords = zipfWords(115);
    bodyWords[7] = plant.exactToken;
    bodyWords[61] = plant.fuzzyToken;
    docs.push({
      id: plant.id,
      title: `${plant.topicWord} reference`,
      body: renderMarkdown([plant.topicWord, "reference"], bodyWords),
    });
  } else {
    const wordCount = 100 + Math.floor(rng() * 41); // 100..140, avg 120
    const titleWords = zipfWords(3 + Math.floor(rng() * 3));
    docs.push({
      id: `doc-${i}`,
      title: titleWords.join(" "),
      body: renderMarkdown(titleWords, zipfWords(wordCount)),
    });
  }
}

// Queries: 50 exact-spelling, 50 fuzzy=1 (distance-1 substitution), each
// paired with its planted target doc.
function withTypo(token) {
  const mid = Math.floor(token.length / 2);
  const replacement = token[mid] === "z" ? "a" : String.fromCharCode(token.charCodeAt(mid) + 1);
  return token.slice(0, mid) + replacement + token.slice(mid + 1);
}

const queries = [];
for (let q = 0; q < QUERY_COUNT; q++) {
  const plant = planted[Math.floor(q / 2)];
  const exactSpelling = q % 2 === 0;
  const text = exactSpelling
    ? plant.exactToken
    : `${plant.topicWord} ${withTypo(plant.fuzzyToken)}`;
  queries.push({ text, targetId: plant.id, kind: exactSpelling ? "exact" : "fuzzy" });
}

const engine = new SearchEngine();
const indexStart = performance.now();
for (const doc of docs) engine.addDocument(doc.id, doc);
const indexMs = performance.now() - indexStart;

const latencies = [];
const misses = [];
for (const q of queries) {
  const start = performance.now();
  const results = engine.search(q.text, { limit: 10, fuzzy: 1 });
  latencies.push(performance.now() - start);
  const top5 = results.slice(0, 5).map((r) => r.id);
  if (!top5.includes(q.targetId)) {
    misses.push({ query: q.text, kind: q.kind, targetId: q.targetId, top5 });
  }
}

latencies.sort((a, b) => a - b);
const p95Index = Math.ceil(0.95 * latencies.length) - 1;
const p95Ms = latencies[p95Index];
const rssMb = process.memoryUsage().rss / (1024 * 1024);

const failures = [];
if (indexMs > INDEX_LIMIT_MS) {
  failures.push(`indexing ${indexMs.toFixed(1)}ms exceeds ${INDEX_LIMIT_MS}ms`);
}
if (p95Ms > P95_LIMIT_MS) {
  failures.push(`query p95 ${p95Ms.toFixed(1)}ms exceeds ${P95_LIMIT_MS}ms`);
}
if (rssMb > RSS_LIMIT_MB) {
  failures.push(`rss ${rssMb.toFixed(1)}MB exceeds ${RSS_LIMIT_MB}MB`);
}
if (misses.length > 0) {
  failures.push(`${misses.length}/${QUERY_COUNT} planted targets missing from top 5`);
}

if (failures.length > 0) {
  for (const line of failures) console.error(`BENCH FAIL: ${line}`);
  for (const miss of misses.slice(0, 5)) {
    console.error(
      `  miss (${miss.kind}) query="${miss.query}" target=${miss.targetId} top5=[${miss.top5.join(", ")}]`,
    );
  }
  process.exit(1);
}

console.log(
  `BENCH index_ms=${indexMs.toFixed(1)} query_p95_ms=${p95Ms.toFixed(1)} rss_mb=${rssMb.toFixed(1)}`,
);
console.log(
  JSON.stringify({
    msPerRun: Number(indexMs.toFixed(1)),
    index_ms: Number(indexMs.toFixed(1)),
    query_p95_ms: Number(p95Ms.toFixed(1)),
    rss_mb: Number(rssMb.toFixed(1)),
    planted_top5: `${QUERY_COUNT - misses.length}/${QUERY_COUNT}`,
  }),
);
