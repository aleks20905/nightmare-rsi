// Deterministic perf fixture + timing for createQueue. Visible to the agent on
// purpose: branches can measure themselves. Prints {"msPerRun": n}.
const { createQueue } = require('../queue.js');

function fixtureRun(count) {
  const q = createQueue({ leaseMs: 10000, backoffMs: 500 });
  let seed = 42;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let i = 0; i < count; i++) {
    const r = rand();
    q.enqueue({ i, tag: `job-${i % 25}` }, {
      runAt: r < 0.2 ? 1000 : 0,
      priority: Math.floor(r * 5),
      maxAttempts: 3,
    });
  }
  let now = 4000;
  for (let step = 0; step < count * 4; step++) {
    const job = q.reserve(now);
    if (!job) { now += 1000; continue; }
    if (job.attempt === 1 && step % 3 === 0) q.fail(job.id, now);
    else q.ack(job.id, now);
  }
  const s = q.stats();
  return { total: s.pending + s.leased + s.done + s.dead, done: s.done };
}

const count = 1000;
const warm = [];
for (let i = 0; i < 5; i++) warm.push(fixtureRun(count));
if (warm[0].total !== count || warm[0].done !== count) {
  console.error('sanity: jobs were not settled');
  process.exit(1);
}
const times = [];
for (let i = 0; i < 15; i++) {
  const t0 = process.hrtime.bigint();
  const r = fixtureRun(count);
  if (r.total !== count || r.done !== count) {
    console.error('sanity: jobs were not settled');
    process.exit(1);
  }
  times.push(Number(process.hrtime.bigint() - t0) / 1e6);
}
times.sort((a, b) => a - b);
console.log(JSON.stringify({ msPerRun: times[Math.floor(times.length / 2)], jobs: count }));
