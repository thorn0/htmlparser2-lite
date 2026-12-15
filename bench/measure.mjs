export const runCount = (count) => (count === 3 ? 6 : 4);

// Include the cost of flattening concatenated strings in timed runs.
const consume = (text) => text.length + (text.charCodeAt(text.length - 1) || 0);

// Use the same load and warmup order for each process or browser run.
export function buildOrder(run, count) {
  const offset = count === 3 ? run % 3 : 0;
  const order = Array.from({ length: count }, (_, i) => (i + offset) % count);
  if (count === 3 ? run >= 3 : run % 2) order.reverse();
  return order;
}

// Yield between workloads so the browser can display progress outside the timer.
export function* measure(run, builds, pattern, { allocations, control } = {}) {
  const order = buildOrder(run, builds.length);
  const reverse = order.toReversed();
  const cycles = [
    [...order, ...reverse],
    [...reverse, ...order],
  ];

  const filter = new RegExp(pattern, "i");
  const names = Object.keys(builds[0]).filter((name) => filter.test(name));
  if (run >= runCount(builds.length) / 2) names.reverse();

  let checksum = 0;
  function time(fn, iterations) {
    let sum = 0;
    const start = performance.now();
    for (let i = 0; i < iterations; i++) sum += fn();
    const elapsed = performance.now() - start;
    checksum += sum;
    return elapsed;
  }

  for (const name of names) {
    const workloads = builds.map((build) => build[name]);
    // An older release may lack a feature. Never warm up just one side.
    if (workloads.some((fn) => !fn)) {
      yield [name, null];
      continue;
    }
    const values = workloads.map((fn) => fn());
    const strings = typeof values[0] === "string";
    if (!strings && !Number.isFinite(values[0])) throw Error(name);
    if (values.some((value) => value !== values[0]))
      throw Error(`${name} returned different results`);
    const fns = strings
      ? workloads.map((fn) => () => consume(fn()))
      : workloads;

    let n = 1;
    const start = performance.now();
    do {
      let total = 0;
      for (const i of order) total += time(fns[i], n);
      if (total < 2 * fns.length) n *= 2;
    } while (performance.now() - start < 30 * fns.length);

    const calibration = cycles[0].map((i) => time(fns[i], n));
    const timings = order.map((_, i) =>
      Math.min(calibration[i], calibration.at(-1 - i)),
    );
    const slowest = Math.max(...timings);
    if (!slowest) throw Error("Insufficient timer resolution for " + name);
    // Target ≥1 ms on the faster side and 15–100 ms on the slower side.
    const fastest = Math.min(...timings);
    const target = Math.min(100, Math.max(15, slowest / fastest));
    n = Math.max(1, Math.round((target * n) / slowest));

    // The warmup and calibration always use elapsed time. Keep profiling
    // completely outside timed runs.
    const samples = [];
    const blocks = control && !allocations ? 8 : 4;
    let iterations = n;
    while (samples.length < blocks) {
      const totals = fns.map(() => 0);
      let error;
      for (const i of cycles[samples.length % 2]) {
        const value = allocations
          ? allocations(fns[i], iterations)
          : time(fns[i], iterations) * 1000;
        if (allocations && (!Number.isFinite(value) || value <= 0)) {
          error ??= `${name}, build ${i + 1}: ${value} bytes in ${iterations} iterations`;
        }
        totals[i] += value;
      }
      if (error) {
        if (iterations >= 4 * n) throw Error(error);
        console.warn(error + ", retrying allocation sample");
        iterations *= 2;
        continue;
      }
      samples.push(totals.map((value) => value / (2 * iterations)));
      iterations = n;
    }
    yield [name, samples];
  }
  if (!Number.isFinite(checksum)) throw Error("Invalid benchmark checksum");
}

const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export function report(runs, compare, allocations = false, control = false) {
  const lines = [];
  const names = Object.keys(runs[0]);
  const unit = allocations ? "B/op" : "µs/op";
  const comparison = allocations
    ? "   bytes Δ      less"
    : "    time Δ    faster";
  lines.push(
    unit.padEnd(25) +
      (compare ? "  baseline   current" + comparison : "   current") +
      (control ? "   A/A |Δ|" : "") +
      (control && compare ? "   run MAD" : ""),
  );
  for (const name of names) {
    if (runs[0][name] === null) {
      lines.push(name.padEnd(25) + "   skipped (requires isImplied)");
      continue;
    }
    const samples = runs.map((run) => run[name]);
    const rows = samples.flat();
    const columns = rows[0].slice(0, compare ? 2 : 1).map((_, i) =>
      median(rows.map((row) => row[i]))
        .toFixed(allocations ? 0 : 3)
        .padStart(10),
    );
    const changes = (i) =>
      samples.map((pairs) =>
        median(pairs.map((row) => 100 * (row[i + 1] / row[i] - 1))),
      );
    let summary = name.padEnd(25) + columns.join("");
    let spread;
    if (compare) {
      const deltas = changes(0);
      const center = median(deltas);
      const delta = Number(center.toFixed(1));
      summary += ((delta > 0 ? "+" : "") + delta.toFixed(1) + "%").padStart(10);
      summary += `     ${deltas.filter((x) => x < 0).length}/${runs.length}`;
      if (control) spread = median(deltas.map((x) => Math.abs(x - center)));
    }
    if (control) {
      const noise = median(changes(compare ? 1 : 0).map(Math.abs));
      summary += (noise.toFixed(1) + "%").padStart(10);
      if (compare) summary += (spread.toFixed(1) + "pp").padStart(10);
    }
    lines.push(summary);
  }
  return lines.join("\n");
}
