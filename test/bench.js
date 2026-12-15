const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  buildOrder,
  measure,
  report,
  runCount,
} = require("../bench/measure.mjs");
const { cases, page } = require("../bench/cases.mjs");
const upstream = require("../bench/upstream.js");
const compile = require("../bench/builds.js");

test("published baselines require an exact htmlparser2-lite version", () => {
  for (const value of ["latest", "^2.3.3", "2.3", "other@1.2.3", ""]) {
    assert.throws(() => compile("npm:" + value), /exact version/);
  }
});

test("controlled timing runs collect extra paired samples", (t) => {
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  const example = () => {
    clock++;
    return 42;
  };
  const builds = [{ example }, { example }];
  for (const control of [false, true]) {
    const [[, rows]] = measure(0, builds, "", { control });
    assert.equal(rows.length, control ? 8 : 4);
    for (const row of rows) assert.deepEqual(row, [1000, 1000]);
  }
});

test("DOM workloads cover single and multiple roots and indexed nodes", () => {
  const workloads = cases(require("../dist/htmlparser2-lite.js"));
  assert.equal(workloads["parse/single"](), 2);
  assert.equal(workloads["parse/roots"](), 3);
  assert.equal(workloads["parse/indexed"](), page.length - 1);
});

test("RSS and SVG workloads consume raw and decoded titles", () => {
  const workloads = cases(require("../dist/htmlparser2-lite.js"));
  assert.equal(workloads["parse/rss"](), "News &amp; updates".length);
  assert.equal(workloads["parse/rss-decoded"](), "News & updates".length);
  assert.equal(workloads["parse/svg"](), "Day 0 &#8212; A &amp; B".length);
  assert.equal(workloads["parse/svg-decoded"](), "Day 0 — A & B".length);
});

test("transformations parse a fresh document and serialize the edits", () => {
  const workloads = cases(require("../dist/htmlparser2-lite.js"));
  const html = workloads["transform/html"]();
  assert.equal(html, page.replaceAll('href="/', 'href="https://example.org/'));
  const rss = workloads["transform/rss"]();
  assert.equal(rss.match(/<item>/g).length, 20);
  assert.match(rss, /News &amp; notes #19<\/title>/);
  assert.doesNotMatch(rss, /News &amp; notes #20<\/title>/);
  const svg = workloads["transform/svg"]();
  assert.match(svg, /viewBox="0 0 500 100"/);
  assert.equal(svg.match(/stroke="currentColor"/g).length, 500);
  assert.equal(workloads["transform/html"](), html);
  assert.equal(workloads["transform/rss"](), rss);
  assert.equal(workloads["transform/svg"](), svg);
});

test("query benchmarks visit wide, deep and mixed trees", () => {
  const workloads = cases(require("../dist/htmlparser2-lite.js"));
  assert.equal(workloads["findOne/last"](), 999);
  assert.equal(workloads["findAll/deep"](), 4000);
  assert.equal(workloads["findAll/wide"](), 1000);
  assert.equal(workloads["findAll/predicate"](), workloads["findAll/links"]());
  assert.equal(workloads["filterNodes/limited"](), "Product 2".length);
});

test("removal benchmarks restore the list between iterations", () => {
  const workloads = cases(require("../dist/htmlparser2-lite.js"));
  for (let i = 0; i < 2; i++) {
    assert.equal(workloads["edit/append-remove"](), 1000);
    assert.equal(workloads["edit/prepend-remove"](), 1000);
    assert.equal(workloads["edit/remove-batch"](), 10000);
  }
});

test("the htmlparser2 workloads produce matching results", () => {
  const baseline = upstream(require("htmlparser2"), true);
  const current = upstream(require("../dist/htmlparser2-lite.js"), false);
  for (const name of Object.keys(baseline)) {
    const expected = baseline[name]();
    assert.ok(Number.isFinite(expected) || typeof expected == "string", name);
    assert.equal(current[name](), expected, name);
  }
});

test("same-length changes to serialized output fail before warmup", () => {
  const builds = ["<a/>", "<b/>"].map((text) => ({ example: () => text }));
  assert.throws(() => [...measure(0, builds, "")], /different results/);
});

test("a missing workload skips both builds before warmup", () => {
  const old = { "events/flags": null };
  const current = { "events/flags": () => assert.fail("unexpected warmup") };
  const rows = Object.fromEntries(measure(1, [old, current], "FLAGS"));
  assert.deepEqual(rows, { "events/flags": null });
});

test("reports pair samples before comparing runs", () => {
  // The pooled medians are equal, but two of the three runs halved the cost.
  const runs = [
    { example: [[10, 5]] },
    { example: [[20, 10]] },
    { example: [[1, 20]] },
  ];
  assert.match(report(runs, true), /10\.000\s+10\.000\s+-50\.0%\s+2\/3/);
  assert.match(report(runs, true, true), /10\s+10\s+-50\.0%\s+2\/3/);
});

test("a baseline and control use all six load orders", () => {
  assert.equal(runCount(1), 4);
  assert.equal(runCount(2), 4);
  const orders = Array.from({ length: runCount(3) }, (_, i) =>
    buildOrder(i, 3).join(""),
  );
  assert.deepEqual(orders.sort(), ["012", "021", "102", "120", "201", "210"]);
});

test("the checksum includes the build between baseline and control", () => {
  const variants = [1, 2, 1].map((n) => ({ example: () => n }));
  assert.throws(() => [...measure(0, variants, "")], /different results/);
});

test("control reports the median absolute change between current copies", () => {
  const runs = [90, 105, 180].map((n) => ({ example: [[200, 100, n]] }));
  const result = report(runs, true, false, true);
  assert.match(result, /A\/A/);
  assert.match(result, /200\.000\s+100\.000\s+-50\.0%\s+3\/3\s+10\.0%/);
  const copies = [{ example: [[40, 44], [20, 22]] }];
  assert.match(report(copies, false, true, true), /example\s+30\s+10\.0%/);
});
