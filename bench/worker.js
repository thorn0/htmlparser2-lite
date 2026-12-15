const { cases } = require("./cases.mjs");
const { buildOrder, measure } = require("./measure.mjs");

const [run, metric, pattern, ...files] = process.argv.slice(2);
const builds = [];
const upstream = files[0] === "htmlparser2";
for (const i of buildOrder(run, files.length)) {
  const lib = require(files[i]);
  builds[i] = upstream ? require("./upstream.js")(lib, i === 0) : cases(lib);
}
const allocations =
  metric === "bytes" ? require("./allocations.js") : undefined;
const samples = Object.fromEntries(
  measure(run, builds, pattern, { allocations, control: metric === "control" }),
);
process.stdout.write(JSON.stringify(samples));
