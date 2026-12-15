const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { parseArgs } = require("node:util");
const compile = require("./builds.js");

const { values } = parseArgs({
  options: {
    baseline: { type: "string" },
    control: { type: "boolean" },
    filter: { type: "string", default: "" },
    html: { type: "string", multiple: true, default: [] },
    xml: { type: "string", multiple: true, default: [] },
    help: { type: "boolean" },
  },
});
if (values.help) {
  console.log(
    "yarn bench:browser [--baseline <git revision|npm:version>] [--control] [--filter <regexp>] [--html <file> ...] [--xml <file> ...]",
  );
  process.exit(0);
}

// Produce an offline page so any browser can run the production bundles.
// Treat HTML fixtures strictly as strings, even when they contain script tags.
const config = {
  baseline: values.baseline,
  control: values.control,
  filter: values.filter,
  builds: compile(values.baseline),
  pages: ["html", "xml"].flatMap((mode) =>
    values[mode].map((file) => ({
      name: path.basename(file),
      xmlMode: mode === "xml",
      markup: fs.readFileSync(file, "utf8"),
    })),
  ),
};
const imports = {};
for (const name of ["cases", "measure"]) {
  const source = fs.readFileSync(path.join(__dirname, name + ".mjs"));
  imports[name] = "data:text/javascript;base64," + source.toString("base64");
}
const script = fs.readFileSync(path.join(__dirname, "browser.mjs"), "utf8");
const target = path.join(__dirname, "..", "tmp", "bench.html");
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(
  target,
  `<!doctype html>
<meta charset="utf-8">
<title>htmlparser2-lite benchmarks</title>
<style>
  body { font: 16px system-ui; margin: 2rem; color-scheme: light dark; }
  pre { font-size: 14px; line-height: 1.5; }
</style>
<h1>htmlparser2-lite benchmarks</h1>
<p id="status" role="status">Loading…</p>
<pre id="results"></pre>
<script type="importmap">${JSON.stringify({ imports })}</script>
<script type="application/json" id="config">${JSON.stringify(config).replaceAll("<", "\\u003c")}</script>
<script type="module">${script}</script>
`,
);
console.log("Open", pathToFileURL(target).href);
