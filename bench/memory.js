const { execFileSync } = require("node:child_process");
const { GCProfiler, getHeapStatistics } = require("node:v8");

const rows = 25000;
const modes = {
  raw: {},
  xml: { xmlMode: true, decodeEntities: true },
  html: { decodeEntities: true },
  distinct: { decodeEntities: true },
};

const heap = () => getHeapStatistics().used_heap_size;
function collect() {
  global.gc();
  global.gc();
  return heap();
}

function documentText(mode, pass, count) {
  const items = ["<root>"];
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

function measure(parse, mode, pass) {
  let input = documentText(mode, pass, rows);
  const profiler = new GCProfiler();
  const start = collect();
  profiler.start();
  const dom = parse(input, modes[mode]);
  const end = heap();
  const { statistics } = profiler.stop();
  input = null;
  const live = collect();
  if (dom[0].children.length !== rows) throw Error("Incomplete DOM");
  const peak = Math.max(
    end,
    ...statistics.map(({ beforeGC }) => beforeGC.heapStatistics.usedHeapSize),
  );
  return { peak: peak - start, live };
}

function profile(mode) {
  require("../test/fake-dom.cjs");
  const { parse } = require("../dist/htmlparser2-lite.js");
  for (let i = 0; i < 20; i++) parse(documentText(mode, i, 100), modes[mode]);
  const baseline = collect();
  let peak = 0;
  let live = 0;
  for (let i = 0; i < 10; i++) {
    const sample = measure(parse, mode, i);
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
