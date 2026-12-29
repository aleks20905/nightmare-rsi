import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { SearchEngine } from "../src/engine.mjs";

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

test("probe: default limit is 10", () => {
  const engine = new SearchEngine();
  for (let i = 0; i < 15; i++) {
    engine.addDocument(`lim-${i}`, { title: "zzzq probe", body: `olive ${LETTERS[i % 26].repeat(7)} ${i}` });
  }
  assert.equal(engine.search("olive").length, 10);
});

test("probe: default fuzzy is 1", () => {
  const engine = new SearchEngine();
  engine.addDocument("hello-doc", { title: "greeting", body: "hello world" });
  assert.deepEqual(engine.search("helo").map((r) => r.id), ["hello-doc"]);
});

test("probe: re-adding a removed id indexes the new content", () => {
  const engine = new SearchEngine();
  engine.addDocument("d", { title: "first", body: "alpha content" });
  engine.removeDocument("d");
  engine.addDocument("d", { title: "second", body: "beta content" });
  assert.deepEqual(engine.search("beta").map((r) => r.id), ["d"]);
  assert.deepEqual(engine.search("alpha"), []);
});

test("probe: removing a nonexistent id is a safe no-op", () => {
  const engine = new SearchEngine();
  engine.addDocument("d", { title: "t", body: "alpha body" });
  engine.removeDocument("ghost");
  assert.deepEqual(engine.search("alpha").map((r) => r.id), ["d"]);
});

test("probe: fuzzy vocabulary stays pruned to live terms", () => {
  const engine = new SearchEngine();
  engine.addDocument("gone", { title: "xylophone unique", body: "zzzq term" });
  engine.removeDocument("gone");
  assert.deepEqual(engine.search("xylophon", { fuzzy: 1 }), []);
  assert.deepEqual(engine.search("xylophone", { fuzzy: 1 }), []);
});

test("probe: overwrite refreshes corpus stats (avgdl moves live docs)", () => {
  const engine = new SearchEngine();
  engine.addDocument("a", { title: "t", body: "shared one" });
  engine.addDocument("b", { title: "t", body: "shared one" });
  const before = engine.search("shared").find((r) => r.id === "b").score;
  engine.addDocument("a", { title: "t", body: "shared " + Array.from({ length: 60 }, (_, i) => `w${i}x`).join(" ") });
  const after = engine.search("shared").find((r) => r.id === "b").score;
  assert.ok(after > before, `avgdl must rise and boost the short doc (${before} -> ${after})`);
});

const ONSETS = ["b", "br", "c", "ch", "cl", "cr", "d", "dr", "f", "fl", "g", "gl", "gr", "h", "j", "k", "kr", "l", "m", "n", "pl", "pr", "qu", "r", "s", "sh", "sl", "sp", "st", "str", "t", "th", "tr", "v", "w", "z"];
const VOWELS = ["a", "e", "i", "o", "u", "ai", "ea", "ee", "ie", "oa", "oo", "ou"];

function patternWord(i) {
  return ONSETS[i % ONSETS.length] + VOWELS[Math.floor(i / ONSETS.length) % VOWELS.length] + ONSETS[Math.floor(i / (ONSETS.length * VOWELS.length)) % ONSETS.length] + VOWELS[Math.floor(i / (ONSETS.length * VOWELS.length * ONSETS.length)) % VOWELS.length];
}

function seededToken(seed, length = 16) {
  let a = seed >>> 0;
  let s = "";
  for (let i = 0; i < length; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    s += LETTERS[(t ^ (t >>> 14)) % 26];
  }
  return s;
}

test("probe: heavy delete churn keeps removal latency bounded", () => {
  const engine = new SearchEngine();
  const N = 3000, REM = 1000, SHARED = "churnshared";
  for (let i = 0; i < N; i++) {
    engine.addDocument(`d-${i}`, { title: `title ${i}`, body: `${SHARED} ${SHARED} pad${i % 97} word${i % 211}` });
  }
  const t0 = performance.now();
  for (let i = 0; i < REM; i++) engine.removeDocument(`d-${i}`);
  for (let i = REM; i < REM + 500; i++) engine.addDocument(`d-${i}`, { title: `title ${i}`, body: `fresh${i % 89} ${SHARED} pad${i % 97}` });
  const churnMs = performance.now() - t0;
  // O(df) posting unlink is fine; a per-delete corpus rescan or rebuild is not.
  assert.ok(churnMs < 1000, `1000 removes + 500 overwrites took ${churnMs.toFixed(1)}ms (per-delete rescan?)`);
  const hits = engine.search(SHARED, { limit: N, fuzzy: 0 });
  assert.equal(hits.length, N - REM, `churn must leave exactly the live docs (${hits.length})`);
  assert.ok(!hits.some((r) => { const n = Number(r.id.slice(2)); return r.id.startsWith("d-") && n < REM; }), "ghost hits after churn");
});

test("probe: fuzzy=2 over a large vocabulary stays query-fast and still finds targets", () => {
  const engine = new SearchEngine();
  const VOCAB = [];
  const seen = new Set();
  for (let i = 0; VOCAB.length < 6000; i++) {
    const w = patternWord(i);
    if (!seen.has(w)) { seen.add(w); VOCAB.push(w); }
  }
  // 600 background docs x 10 distinct pattern terms = the whole vocab live
  for (let i = 0; i < 600; i++) {
    engine.addDocument(`v-${i}`, {
      title: `doc ${i}`,
      body: Array.from({ length: 10 }, (_, k) => VOCAB[i * 10 + k]).join(" "),
    });
  }
  // 60 planted docs, each with one isolated 16-char token (far from every
  // other term in edit space, like the perf fixture's targets)
  const planted = [];
  for (let q = 0; q < 60; q++) {
    const tok = seededToken(1000 + q);
    planted.push({ token: tok, id: `p-${q}` });
    engine.addDocument(`p-${q}`, { title: `planted ${q}`, body: `${tok} ${VOCAB[(q * 99) % 6000]}` });
  }
  const times = [];
  let found = 0;
  for (const p of planted) {
    const mid = Math.floor(p.token.length / 2);
    const c1 = p.token[mid - 1] === "q" ? "a" : "q";
    const c2 = p.token[mid] === "q" ? "a" : "q";
    const twoSub = p.token.slice(0, mid - 1) + c1 + c2 + p.token.slice(mid + 1);
    const t = performance.now();
    const res = engine.search(twoSub, { limit: 10, fuzzy: 2 });
    times.push(performance.now() - t);
    if (res.some((r) => r.id === p.id)) found++;
  }
  times.sort((a, b) => a - b);
  const p95 = times[Math.ceil(0.95 * times.length) - 1];
  // a branch that "speeds up" by silently dropping fuzzy expansion at scale finds nothing
  assert.equal(found, 60, `fuzzy=2 must still find targets at scale (found ${found}/60)`);
  assert.ok(p95 < 50, `fuzzy=2 p95 over 6k vocab was ${p95.toFixed(2)}ms`);
});
