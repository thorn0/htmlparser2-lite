const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { parseArgs } = require("node:util");
const compile = require("./builds.js");
const local = require("./files.js");
const { report, runCount } = require("./measure.mjs");

const { values } = parseArgs({
  options: {
    ...local.options,
    allocations: { type: "boolean" },
    control: { type: "boolean" },
    htmlparser2: { type: "boolean" },
    baseline: { type: "string" },
    filter: { type: "string" },
    "size-only": { type: "boolean" },
    help: { type: "boolean" },
  },
});
const {
  allocations,
  control,
  htmlparser2,
  baseline,
  filter = "",
  "size-only": sizeOnly,
  help,
} = values;
if (help) {
  console.log(
    `yarn bench [--baseline <git revision|npm:version> | --htmlparser2] [--filter <regexp>] [--size-only | --allocations] [--control] ${local.usage}`,
  );
  process.exit(0);
}

const root = path.join(__dirname, "..");
if (sizeOnly && (allocations || htmlparser2 || control)) {
  throw Error(
    "--size-only cannot be combined with --allocations, --htmlparser2 or --control",
  );
}
if (htmlparser2 && baseline) {
  throw Error("--htmlparser2 supplies its own baseline");
}
const builds = compile(baseline);
const pages = sizeOnly ? [] : local.read(values);
const input = JSON.stringify(pages);
const compare = !!htmlparser2 || builds.length === 2;
const count = runCount(compare && control ? 3 : 2);
if (htmlparser2)
  console.log(
    "Baseline htmlparser2 12 with decodeEntities disabled on both sides",
  );

function benchmark(bundles) {
  const tmp = path.join(root, "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const dir = fs.mkdtempSync(path.join(tmp, "bench-"));
  try {
    if (control) bundles.push(bundles.at(-1));
    const files = bundles.map(({ file, code }, i) => {
      const target = path.join(dir, i + "-" + file);
      fs.writeFileSync(target, code);
      return target;
    });
    if (htmlparser2) files.unshift("htmlparser2");
    const runs = [];
    for (let i = 0; i < count; i++) {
      const result = execFileSync(
        process.execPath,
        [
          path.join(__dirname, "worker.js"),
          String(i),
          allocations ? "bytes" : control ? "control" : "time",
          filter,
          ...files,
        ],
        { encoding: "utf8", input, stdio: ["pipe", "pipe", "inherit"] },
      );
      runs.push(JSON.parse(result));
      if (i === 0 && !Object.keys(runs[0]).length)
        throw Error("No matching benchmarks");
    }
    console.log(report(runs, compare, allocations, control));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

if (!sizeOnly) {
  console.log(
    `Node ${process.version} · ${process.platform} ${process.arch} · ${count} processes per format`,
  );
  for (const [i, { name, kind, markup }] of pages.entries()) {
    console.log(
      `file-${i + 1}  ${name} (${kind.toUpperCase()}, ${markup.length} characters)`,
    );
  }
}
for (const [index, { file }] of builds[0].entries()) {
  const bundles = builds.map((build) => build[index]);
  const sizes = bundles.map(
    ({ size, gzipSize }) => `${size} bytes (${gzipSize} gzipped)`,
  );
  console.log(`\n${file}  ${sizes.join(" → ")}`);
  if (!sizeOnly) benchmark(bundles);
}
