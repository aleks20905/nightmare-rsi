import test from "node:test";
import assert from "node:assert/strict";
import { SearchEngine } from "../src/engine.mjs";

const LETTERS = "abcdefghijklmnopqrstuvwxyz";

// Unique low-risk fillers (never equal common test query terms).
function filler(i) {
  let n = i;
  let s = "z";
  for (let k = 0; k < 3; k++) {
    s += LETTERS[n % 26];
    n = Math.floor(n / 26);
  }
  return s + "q";
}

function fillers(count, offset = 0) {
  return Array.from({ length: count }, (_, i) => filler(offset + i)).join(" ");
}

// Background docs keep N >> df so BM25 IDF is clearly positive and
// unrelated tokens never collide with test query terms under fuzzy=1.
function addBackground(engine, count = 20) {
  for (let i = 0; i < count; i++) {
    const word = LETTERS[i % 26].repeat(8);
    engine.addDocument(`bg-${i}`, {
      title: word,
      body: `${word} ${word} ${word}`,
    });
  }
}

function makeEngine() {
  const engine = new SearchEngine();
  addBackground(engine);
  return engine;
}

function scoresById(results) {
  return new Map(results.map((r) => [r.id, r.score]));
}

function assertSortedDesc(results) {
  for (let i = 1; i < results.length; i++) {
    assert.ok(
      results[i - 1].score >= results[i].score,
      "results must be sorted by score descending",
    );
  }
}

test("BM25 exact ranking: term frequency saturates sublinearly", () => {
  const engine = makeEngine();
  const sharedTitle = "zzzq";
  engine.addDocument("tf-1", {
    title: sharedTitle,
    body: `search ${fillers(20)}`,
  });
  engine.addDocument("tf-5", {
    title: sharedTitle,
    body: `search search search search search ${fillers(16)}`,
  });

  const results = engine.search("search");
  assertSortedDesc(results);
  const scores = scoresById(results);
  assert.ok(scores.has("tf-1"), "single-occurrence doc must match");
  assert.ok(scores.has("tf-5"), "repeated-term doc must match");
  assert.ok(
    scores.get("tf-5") > scores.get("tf-1"),
    "more occurrences must score higher",
  );
  assert.ok(
    scores.get("tf-5") < 5 * scores.get("tf-1"),
    "term frequency must saturate sublinearly",
  );
});

test("BM25 exact ranking: inverse document frequency", () => {
  const engine = new SearchEngine();
  for (let i = 0; i < 20; i++) {
    engine.addDocument(`common-bg-${i}`, {
      title: LETTERS[i].repeat(8),
      body: `common ${LETTERS[i].repeat(8)}`,
    });
  }
  engine.addDocument("rare-doc", {
    title: "zzzq",
    body: `rare ${fillers(4)}`,
  });
  engine.addDocument("common-doc", {
    title: "zzzq",
    body: `common ${fillers(4)}`,
  });

  // All 22 docs match a term; request past the default top 10 so the
  // high-DF common-doc is retained under standard non-negative BM25 IDF.
  const results = engine.search("rare common", { limit: 25 });
  assertSortedDesc(results);
  const scores = scoresById(results);
  assert.ok(scores.has("rare-doc"));
  assert.ok(scores.has("common-doc"));
  assert.ok(
    scores.get("rare-doc") > scores.get("common-doc"),
    "rarer query term must carry higher IDF weight",
  );
});

test("BM25 exact ranking: document length normalization", () => {
  const engine = makeEngine();
  engine.addDocument("short-doc", {
    title: "zzzq",
    body: "search a b c d",
  });
  engine.addDocument("long-doc", {
    title: "zzzq",
    body: `search ${fillers(49)}`,
  });

  const results = engine.search("search");
  assertSortedDesc(results);
  assert.equal(results[0].id, "short-doc");
  assert.ok(scoresById(results).get("short-doc") > scoresById(results).get("long-doc"));
});

test("BM25 exact ranking: title is boosted 2x over body", () => {
  const engine = makeEngine();
  engine.addDocument("title-hit", {
    title: "search",
    body: "alpha beta gamma delta",
  });
  engine.addDocument("body-hit", {
    title: "alpha",
    body: "search beta gamma delta",
  });

  const results = engine.search("search");
  assertSortedDesc(results);
  assert.deepEqual(
    results.map((r) => r.id),
    ["title-hit", "body-hit"],
  );
  assert.ok(
    scoresById(results).get("title-hit") > scoresById(results).get("body-hit"),
    "title match must outrank equivalent body match",
  );
});

test("normalization: case-insensitive, punctuation stripped, Unicode normalized", () => {
  const engine = makeEngine();
  engine.addDocument("punct-doc", {
    title: "Hello, World!",
    body: "Node.js -- full-text? search... (works)",
  });
  engine.addDocument("unicode-doc", {
    title: "Café",
    body: "naïve résumé",
  });

  assert.deepEqual(
    engine.search("HELLO WORLD").map((r) => r.id),
    ["punct-doc"],
  );
  assert.deepEqual(
    engine.search("node full text search").map((r) => r.id),
    ["punct-doc"],
  );

  // Corpus stores NFC; query uses NFD (and uppercase) and must still match.
  const nfdCafe = "CAFE\u0301";
  assert.deepEqual(engine.search(nfdCafe).map((r) => r.id), ["unicode-doc"]);
  assert.deepEqual(engine.search("CAFÉ").map((r) => r.id), ["unicode-doc"]);

  // Reverse direction: store decomposed text, query composed/cased.
  engine.addDocument("nfd-doc", {
    title: "Re\u0301sume\u0301",
    body: "plain text",
  });
  // Both docs contain the normalized term "résumé"; title match ranks above body.
  assert.deepEqual(
    engine.search("RÉSUMÉ").map((r) => r.id),
    ["nfd-doc", "unicode-doc"],
  );
});

test("fuzzy matching: Levenshtein distance <= 1", () => {
  const engine = makeEngine();
  engine.addDocument("hello-doc", {
    title: "greeting",
    body: "hello world",
  });

  // fuzzy=0 is exact only.
  assert.deepEqual(
    engine.search("helo", { fuzzy: 0 }).map((r) => r.id),
    [],
  );

  // deletion (query missing a char), insertion (query has an extra char),
  // substitution.
  for (const query of ["helo", "helllo", "hallo"]) {
    const ids = engine.search(query, { fuzzy: 1 }).map((r) => r.id);
    assert.deepEqual(ids, ["hello-doc"], `expected fuzzy match for ${query}`);
  }

  // clearly beyond distance 1/2 must not match.
  assert.deepEqual(engine.search("haywire", { fuzzy: 1 }), []);
  assert.deepEqual(engine.search("haywire", { fuzzy: 2 }), []);
});

test("fuzzy matching: Levenshtein distance <= 2 including transpositions", () => {
  const engine = makeEngine();
  engine.addDocument("hello-doc", {
    title: "greeting",
    body: "hello world",
  });

  // transposition (Levenshtein distance 2) and two substitutions.
  for (const query of ["hlelo", "hxxlo", "hellloo"]) {
    const ids = engine.search(query, { fuzzy: 2 }).map((r) => r.id);
    assert.deepEqual(ids, ["hello-doc"], `expected fuzzy=2 match for ${query}`);
  }
  assert.deepEqual(
    engine.search("hxxlo", { fuzzy: 1 }).map((r) => r.id),
    [],
    "distance-2 edit must not match when fuzzy=1",
  );
});

test("multi-term query mixing exact and fuzzy terms", () => {
  const engine = makeEngine();
  engine.addDocument("neural-network", {
    title: "notes",
    body: "neural network foundations",
  });
  engine.addDocument("neural-only", {
    title: "notes",
    body: "neural foundations only",
  });

  // "neural" is exact, "netwirk" is a substitution typo for "network".
  const results = engine.search("neural netwirk", { fuzzy: 1 });
  assertSortedDesc(results);
  assert.deepEqual(
    results.map((r) => r.id),
    ["neural-network"],
  );

  // Swapping which term is fuzzy still finds the doc with both terms.
  const results2 = engine.search("neuraI network", { fuzzy: 1 });
  assert.deepEqual(results2.map((r) => r.id), ["neural-network"]);
});

test("removeDocument excludes deleted docs and updates corpus stats", () => {
  const engine = new SearchEngine();
  engine.addDocument("d1", {
    title: "t1",
    body: "shared aaaa bbbb cccc",
  });
  engine.addDocument("d2", {
    title: "t2",
    body: "shared aaaa bbbb cccc",
  });
  engine.addDocument("d3", {
    title: "t3",
    body: "shared aaaa bbbb cccc",
  });

  const before = engine.search("shared");
  assert.equal(before.length, 3);
  const scoreBefore = scoresById(before).get("d2");

  engine.removeDocument("d1");

  const after = engine.search("shared");
  assert.equal(after.length, 2, "deleted doc must not appear");
  assert.ok(!after.some((r) => r.id === "d1"), "no ghost hits for deleted id");
  assert.ok(after.every((r) => r.id === "d2" || r.id === "d3"));

  // df dropped, so IDF (and remaining docs' scores) must increase.
  assert.ok(
    scoresById(after).get("d2") > scoreBefore,
    "corpus stats must be updated after removal",
  );

  engine.removeDocument("d2");
  engine.removeDocument("d3");
  assert.deepEqual(engine.search("shared"), []);
  assert.deepEqual(engine.search("aaa"), []);
});

test("edge case: empty query and empty corpus", () => {
  const empty = new SearchEngine();
  assert.deepEqual(empty.search(""), []);
  assert.deepEqual(empty.search("anything"), []);

  const engine = makeEngine();
  engine.addDocument("doc", { title: "title", body: "some body text" });
  assert.deepEqual(engine.search(""), []);
  assert.deepEqual(engine.search("   "), []);
  assert.deepEqual(engine.search("   "), []);
});

test("edge case: single-character tokens", () => {
  const engine = makeEngine();
  engine.addDocument("single", { title: "x", body: "a i b" });

  assert.deepEqual(
    engine.search("a").map((r) => r.id),
    ["single"],
  );
  assert.deepEqual(
    engine.search("x").map((r) => r.id),
    ["single"],
  );
});

test("edge case: duplicate addDocument(id) overwrites old document", () => {
  const engine = makeEngine();
  engine.addDocument("same-id", {
    title: "old",
    body: "obsolete content",
  });
  assert.deepEqual(
    engine.search("obsolete").map((r) => r.id),
    ["same-id"],
  );

  engine.addDocument("same-id", {
    title: "new",
    body: "replacement content",
  });

  assert.deepEqual(
    engine.search("obsolete").map((r) => r.id),
    [],
    "old document content must no longer match",
  );
  assert.deepEqual(
    engine.search("replacement").map((r) => r.id),
    ["same-id"],
  );
  const results = engine.search("content");
  assert.equal(
    results.filter((r) => r.id === "same-id").length,
    1,
    "overwrite must not leave duplicate entries",
  );
});

test("limit option caps results", () => {
  const engine = new SearchEngine();
  for (let i = 0; i < 5; i++) {
    engine.addDocument(`lim-${i}`, {
      title: "zzzq",
      body: `olive ${fillers(5 + i)}`,
    });
  }
  const results = engine.search("olive", { limit: 3 });
  assert.equal(results.length, 3);
  assertSortedDesc(results);
});
