// Use the same load and warmup order for each process or browser run.
export function buildOrder(run, count) {
  const order = Array.from({ length: count }, (_, i) => i);
  if (run % 2) order.reverse();
  return order;
}

// Yield between workloads so the browser can display progress outside the timer.
export function* measure(run, builds, pattern, allocations) {
  const order = buildOrder(run, builds.length);
  const reverse = order.toReversed();
  // Alternate ABBA and BAAB so each build gets both the outer and inner slots.
  const cycles = [
    [...order, ...reverse],
    [...reverse, ...order],
  ];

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

  for (const name of names) {
    const fns = builds.map((build) => build[name]);
    // An older release may lack a feature. Never warm up just one side.
    if (fns.some((fn) => !fn)) {
      yield [name, null];
      continue;
    }
    const values = fns.map((fn) => fn());
    if (!Number.isFinite(values[0])) throw Error(name);
    if (values.at(-1) !== values[0])
      throw Error(`${name} returned different results`);

    let n = 1;
    const start = performance.now();
    do {
      let total = 0;
      for (const i of order) total += time(fns[i], n);
      if (total < 2 * fns.length) n *= 2;
    } while (performance.now() - start < 30 * fns.length);

    const timings = cycles[0].map((i) => time(fns[i], n));
    const slowest = Math.max(...timings);
    if (!slowest) throw Error("Insufficient timer resolution for " + name);
    // Target ≥1 ms on the faster side and 15–100 ms on the slower side.
    const fastest = Math.min(...timings);
    const target = Math.min(100, Math.max(15, slowest / fastest));
    n = Math.max(1, Math.round((target * n) / slowest));

    // The warmup and calibration always use elapsed time. Keep profiling
    // completely outside timed runs.
    const samples = [];
    for (let block = 0; block < 4; block++) {
      const totals = fns.map(() => 0);
      for (const i of cycles[block % 2]) {
        totals[i] += allocations
          ? allocations(fns[i], n)
          : time(fns[i], n) * 1000;
      }
      samples.push(totals.map((value) => value / (2 * n)));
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

export function report(runs, compare, allocations = false) {
  const lines = [];
  const names = Object.keys(runs[0]);
  const unit = allocations ? "B/op" : "µs/op";
  const comparison = allocations
    ? "   bytes Δ      less"
    : "    time Δ    faster";
  lines.push(
    unit.padEnd(25) +
      (compare ? "  baseline   current" + comparison : "   current"),
  );
  for (const name of names) {
    if (runs[0][name] === null) {
      lines.push(name.padEnd(25) + "   skipped (requires isImplied)");
      continue;
    }
    const samples = runs.map((run) => run[name]);
    const rows = samples.flat();
    const columns = rows[0].map((_, i) =>
      median(rows.map((row) => row[i]))
        .toFixed(allocations ? 0 : 3)
        .padStart(10),
    );
    let summary = name.padEnd(25) + columns.join("");
    if (compare) {
      // Pair measurements within a process before taking the median.
      const changes = samples.map((pairs) =>
        median(pairs.map(([a, b]) => 100 * (b / a - 1))),
      );
      const delta = Number(median(changes).toFixed(1));
      summary += ((delta > 0 ? "+" : "") + delta.toFixed(1) + "%").padStart(10);
      summary += `     ${changes.filter((x) => x < 0).length}/${runs.length}`;
    }
    lines.push(summary);
  }
  return lines.join("\n");
}
