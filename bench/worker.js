const assert = require("node:assert/strict");
const cases = require("./cases.js");

// Each process loads both versions in the same format. Across four runs
// vary both the order of the workloads and which version goes first.
const [run, pattern, ...files] = process.argv.slice(2);
const order = files.map((_, i) => i);
if (run % 2) order.reverse();
const reverse = order.toReversed();
// Alternate ABBA and BAAB so each build gets both the outer and inner slots.
const cycles = [
  [...order, ...reverse],
  [...reverse, ...order],
];
const builds = [];
for (const i of order) builds[i] = cases(require(files[i]));
const filter = new RegExp(pattern, "i");
const names = Object.keys(builds[0]).filter((name) => filter.test(name));
if (run >= 2) names.reverse();

let checksum = 0;
function time(fn, iterations) {
  let sum = 0;
  const start = performance.now();
  for (let i = 0; i < iterations; i++) sum += fn();
  const elapsed = performance.now() - start;
  checksum += sum;
  return elapsed;
}

const samples = {};
for (const name of names) {
  const fns = builds.map((build) => build[name]);
  // An older release may lack a feature. Never warm up just one side.
  if (fns.some((fn) => !fn)) {
    samples[name] = null;
    continue;
  }
  const values = fns.map((fn) => fn());
  assert.ok(Number.isFinite(values[0]), name);
  assert.equal(values.at(-1), values[0], `${name} returned different results`);

  // Warm both versions equally, then size a batch for about 15 ms.
  let n = 1;
  const start = performance.now();
  do {
    let total = 0;
    for (const i of order) total += time(fns[i], n);
    if (total < 2 * fns.length) n *= 2;
  } while (performance.now() - start < 30 * fns.length);

  const timings = cycles[0].map((i) => time(fns[i], n));
  n = Math.max(1, Math.round((15 * n) / Math.max(...timings)));

  // Report microseconds per call for each pair.
  samples[name] = [];
  for (let block = 0; block < 4; block++) {
    const times = fns.map(() => 0);
    for (const i of cycles[block % 2]) times[i] += time(fns[i], n);
    samples[name].push(times.map((ms) => (1000 * ms) / (2 * n)));
  }
}

assert.ok(Number.isFinite(checksum));
process.stdout.write(JSON.stringify(samples));
