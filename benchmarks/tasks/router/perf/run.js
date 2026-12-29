// Deterministic perf fixture + timing for the router. Visible to the agent on
// purpose: branches can measure themselves. Prints {"msPerRun": n}.
const { createRouter } = require('../router.js');

const router = createRouter();
const noop = () => {};
for (let i = 0; i < 80; i++) {
  router.add('GET', `/svc${i}/items`, noop);
  router.add('POST', `/svc${i}/items`, noop);
  router.add('GET', `/svc${i}/items/:id`, noop);
  router.add('GET', `/svc${i}/files/*`, noop);
}

let seed = 42;
const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const requests = [];
for (let k = 0; k < 4000; k++) {
  const i = Math.floor(rand() * 80);
  const n = k % 97;
  switch (k % 5) {
    case 0: requests.push(['GET', `/svc${i}/items`]); break;
    case 1: requests.push(['get', `/svc${i}/items/${n}`]); break;
    case 2: requests.push(['POST', `/svc${i}/items`]); break;
    case 3: requests.push(['GET', `/svc${i}/files/dir${n}/file.txt`]); break;
    default: requests.push(['DELETE', `/svc${i}/items/${n}`]); break;
  }
}

function run() {
  let acc = 0;
  for (let k = 0; k < requests.length; k++) {
    const res = router.match(requests[k][0], requests[k][1]);
    acc += res.ok ? 1 : res.status;
  }
  return acc;
}

const warm = [];
for (let i = 0; i < 5; i++) warm.push(run());
if (!Number.isFinite(warm[0]) || warm[0] <= 0) {
  console.error('sanity: non-finite or empty match summary');
  process.exit(1);
}
const times = [];
for (let i = 0; i < 15; i++) {
  const t0 = process.hrtime.bigint();
  run();
  times.push(Number(process.hrtime.bigint() - t0) / 1e6);
}
times.sort((a, b) => a - b);
console.log(JSON.stringify({
  msPerRun: times[Math.floor(times.length / 2)],
  routes: 320,
  requests: requests.length,
}));
