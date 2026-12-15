const { test } = require("node:test");
const assert = require("node:assert/strict");
const { measure, report } = require("../bench/measure.mjs");
const { cases } = require("../bench/cases.mjs");
const upstream = require("../bench/upstream.js");

test("RSS and SVG workloads consume raw and decoded titles", () => {
  const workloads = cases(require("../dist/htmlparser2-lite.js"));
  assert.equal(workloads["parse/rss"](), "News &amp; updates".length);
  assert.equal(workloads["parse/rss-decoded"](), "News & updates".length);
  assert.equal(workloads["parse/svg"](), "Day 0 &#8212; A &amp; B".length);
  assert.equal(workloads["parse/svg-decoded"](), "Day 0 — A & B".length);
});

test("removal benchmarks restore the list between iterations", () => {
  const workloads = cases(require("../dist/htmlparser2-lite.js"));
  for (let i = 0; i < 2; i++) {
    assert.equal(workloads["edit/append-remove"](), 1000);
    assert.equal(workloads["edit/prepend-remove"](), 1000);
    assert.equal(workloads["edit/remove-batch"](), 10000);
  }
});

test("the htmlparser2 workloads produce matching checksums", () => {
  const baseline = upstream(require("htmlparser2"), true);
  const current = upstream(require("../dist/htmlparser2-lite.js"), false);
  for (const name of Object.keys(baseline)) {
    const expected = baseline[name]();
    assert.ok(Number.isFinite(expected), name);
    assert.equal(current[name](), expected, name);
  }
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
