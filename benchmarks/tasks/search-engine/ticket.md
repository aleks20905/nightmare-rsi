In `src/engine.mjs` there is a stub for a `SearchEngine` class: the indexing core
of a local note-taking and docs tool. It indexes Markdown documents and answers
typo-tolerant full-text queries fast enough for interactive use, on Node, with
zero dependencies.

## Public API

- `addDocument(id, { title, body })` — index a document; adding an existing `id`
  overwrites it (the old content must stop matching, no duplicate entries).
- `removeDocument(id)` — delete a document; unknown ids are a safe no-op;
  a removed id can be re-added later.
- `search(query, { limit = 10, fuzzy = 1 })` — return `[{ id, score }]` sorted by
  descending score. Defaults matter: `limit` defaults to 10, `fuzzy` to 1.

## Ranking: BM25 with title boost

Case-insensitive; punctuation stripped; Unicode normalized so NFC and NFD forms
of the same text match in both directions (query composed matches corpus
decomposed and vice versa). Standard non-negative BM25 IDF
`ln(1 + (N - df + 0.5) / (df + 0.5))`, sublinear TF saturation
(k1 = 1.2), document-length normalization (b = 0.75), and a title occurrence
weighted 2x over a body occurrence. Multi-term queries sum per-term
contributions with relaxed-AND semantics: score only documents covering every
query term when any exist, otherwise fall back to OR across all terms.

## Fuzzy matching

`fuzzy` bounds the Levenshtein distance between a query term and an indexed
term: `fuzzy: 0` is exact only; `fuzzy: 1` matches one deletion, insertion or
substitution; `fuzzy: 2` also matches transpositions and two edits. An edit
beyond the bound must not match. Fuzzy candidate lookup must be bounded — never
scan full postings per query.

## Incremental updates

`removeDocument` and duplicate-id overwrite must keep the index honest: no
ghost hits for deleted content, corpus stats (N, average document length, df)
update so remaining documents' scores move as they should, and the fuzzy
vocabulary stays pruned to live terms. Empty query or corpus returns `[]`;
single-character tokens are legal terms.

## Performance budgets (hard, measured by perf/run.js)

The fixture generates 10,000 Markdown docs (~120 words each, Zipfian
vocabulary, 50 planted targets) and runs 100 mixed exact/fuzzy queries:

- indexing the corpus: **<= 600ms** (target: well under 300ms)
- query p95: **<= 8ms** (target: ~1ms)
- RSS at bench end: **<= 150MB**
- all 50 planted targets must appear in the top 5 of their query

The fixture is visible on purpose: measure yourself against it. The public
tests in `tests/search.test.mjs` define the behavioral contract; do not modify
them or the fixture.
