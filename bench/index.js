const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { parseArgs } = require("node:util");
const { sourceFile, bundle } = require("../bundle.js");

const { values } = parseArgs({
  options: {
    baseline: { type: "string" },
    filter: { type: "string" },
    "size-only": { type: "boolean" },
    help: { type: "boolean" },
  },
});
const { baseline, filter = "", "size-only": sizeOnly, help } = values;
if (help) {
  console.log(
    "yarn bench [--baseline <git revision>] [--filter <regexp>] [--size-only]",
  );
  process.exit(0);
}

const root = path.join(__dirname, "..");
const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" });
const builds = [];
let baselineSource;
if (baseline) {
  const commit = git(
    "rev-parse",
    "--verify",
    "--end-of-options",
    baseline + "^{commit}",
  ).trim();
  baselineSource = git("show", commit + ":" + sourceFile);
  builds.push(bundle(baselineSource));
  console.log(`Baseline ${baseline} (${commit.slice(0, 10)})`);
}
const source = fs.readFileSync(path.join(root, sourceFile), "utf8");
builds.push(source === baselineSource ? builds[0] : bundle(source));

const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

function report(runs, compare) {
  const names = Object.keys(runs[0]);
  console.log(
    "µs/op".padEnd(25) +
      (compare ? "  baseline   current    time Δ    faster" : "   current"),
  );
  for (const name of names) {
    if (runs[0][name] === null) {
      console.log(name.padEnd(25) + "   skipped (requires isImplied)");
      continue;
    }
    const samples = runs.map((run) => run[name]);
    const rows = samples.flat();
    const times = rows[0].map((_, i) =>
      median(rows.map((row) => row[i]))
        .toFixed(3)
        .padStart(10),
    );
    let summary = name.padEnd(25) + times.join("");
    if (compare) {
      // Pair measurements within a process before taking the median.
      const changes = samples.map((pairs) =>
        median(pairs.map(([a, b]) => 100 * (b / a - 1))),
      );
      const delta = Number(median(changes).toFixed(1));
      summary += ((delta > 0 ? "+" : "") + delta.toFixed(1) + "%").padStart(10);
      summary += `     ${changes.filter((x) => x < 0).length}/${runs.length}`;
    }
    console.log(summary);
  }
}

function benchmark(bundles) {
  const tmp = path.join(root, "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const dir = fs.mkdtempSync(path.join(tmp, "bench-"));
  try {
    const files = bundles.map(({ file, code }, i) => {
      const target = path.join(dir, i + "-" + file);
      fs.writeFileSync(target, code);
      return target;
    });
    const runs = [];
    for (let i = 0; i < 4; i++) {
      const result = execFileSync(
        process.execPath,
        [path.join(__dirname, "worker.js"), String(i), filter, ...files],
        { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
      );
      runs.push(JSON.parse(result));
      if (!Object.keys(runs[0]).length) throw Error("No matching benchmarks");
    }
    report(runs, bundles.length === 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (!sizeOnly) {
  console.log(
    `Node ${process.version} · ${process.platform} ${process.arch} · four processes per format`,
  );
}
for (const [index, { file }] of builds[0].entries()) {
  const bundles = builds.map((build) => build[index]);
  const sizes = bundles.map(
    ({ size, gzipSize }) => `${size} bytes (${gzipSize} gzipped)`,
  );
  console.log(`\n${file}  ${sizes.join(" → ")}`);
  if (!sizeOnly) benchmark(bundles);
}
