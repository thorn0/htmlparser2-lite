const { execFileSync } = require("node:child_process");
const { GCProfiler, getHeapStatistics } = require("node:v8");

const rows = 25000;
const html = { decodeEntities: true };
const xml = { xmlMode: true, decodeEntities: true };
const modes = {
  raw: {},
  xml,
  html,
  distinct: html,
  "edit-html": html,
  "edit-xml": xml,
  "edit-script": html,
  "edit-comment": html,
  "edit-escape": html,
  "edit-space": { normalizeWhitespace: true },
};

const heap = () => getHeapStatistics().used_heap_size;
function collect() {
  global.gc();
  global.gc();
  return heap();
}

function documentText(mode, pass, count) {
  const items = [];
  if (mode === "edit-html") items.push("<!doctype html><title>News</title>");
  if (mode === "edit-xml") items.push('<?xml version="1.0"?>');
  if (mode === "edit-script") items.push("<script>if (a<b) f()</SCRIPT >");
  if (mode === "edit-comment") items.push("<!-- one -- two -->");
  if (mode === "edit-escape") items.push("<![CDATA[one --!> two]]>");
  items.push("<root>");
  for (let i = 0; i < count; i++) {
    const refs =
      mode === "distinct" ? `&ref${pass}z${i};` : "&amp; &#8212; &copy;";
    items.push(
      `<item id="${i}" title="title ${refs}"><a href="/x">Text ${refs} here.</a></item>`,
    );
  }
  items.push("</root>");
  return items.join("");
}

function measure(run, mode, pass) {
  let input = documentText(mode, pass, rows);
  const profiler = new GCProfiler();
  const start = collect();
  profiler.start();
  const dom = run(input);
  const end = heap();
  const { statistics } = profiler.stop();
  input = null;
  const live = collect();
  if (dom.at(-1).children.length !== rows) throw Error("Incomplete DOM");
  const peak = Math.max(
    end,
    ...statistics.map(({ beforeGC }) => beforeGC.heapStatistics.usedHeapSize),
  );
  return { peak: peak - start, live };
}

function profile(mode) {
  require("../test/fake-dom.cjs");
  const { parse, findAll, serialize } = require("../dist/htmlparser2-lite.js");
  const options = modes[mode];
  const edit = mode.startsWith("edit-");
  const run = (input) => {
    const dom = parse(input, options);
    if (edit) {
      for (const link of findAll("a", dom)) link.attribs.rel = "noreferrer";
      const output = serialize(dom, options);
      if (!output.includes('rel="noreferrer"')) throw Error("Missing edit");
      if (
        mode === "edit-escape" &&
        !output.startsWith("<!--[CDATA[one --!&gt; two]]-->")
      )
        throw Error("Missing comment escape");
    }
    return dom;
  };
  for (let i = 0; i < 20; i++) run(documentText(mode, i, 100));
  const baseline = collect();
  let peak = 0;
  let live = 0;
  for (let i = 0; i < 10; i++) {
    const sample = measure(run, mode, i);
    peak = Math.max(peak, sample.peak);
    live = Math.max(live, sample.live - baseline);
  }
  const values = [peak, live, collect() - baseline];
  console.log(
    mode.padEnd(12) +
      values.map((n) => (n / 1024 ** 2).toFixed(2).padStart(12)).join(""),
  );
}

if (process.argv[2]) {
  profile(process.argv[2]);
} else {
  console.log("MiB                 peak        live    retained");
  for (const mode of Object.keys(modes)) {
    execFileSync(process.execPath, ["--expose-gc", __filename, mode], {
      stdio: "inherit",
    });
  }
}
