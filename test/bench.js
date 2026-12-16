const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  buildOrder,
  measure,
  report,
  runCount,
} = require("../bench/measure.mjs");
const {
  cases,
  fileCases,
  page,
  repeatedAttrs,
  uniqueAttrs,
} = require("../bench/cases.mjs");
const upstream = require("../bench/upstream.js");
const compile = require("../bench/builds.js");
const profile = require("../bench/allocations.js");

test("published baselines require an exact htmlparser2-lite version", () => {
  for (const value of ["latest", "^2.3.3", "2.3", "other@1.2.3", ""]) {
    assert.throws(() => compile("npm:" + value), /exact version/);
  }
});

function timedBuilds(t) {
  let clock = 0;
  t.mock.method(performance, "now", () => clock);
  return [0, 1].map(() => ({
    example() {
      clock++;
      return 42;
    },
  }));
}

test("controlled timing runs collect extra paired samples", (t) => {
  const builds = timedBuilds(t);
  for (const control of [false, true]) {
    const [[, rows]] = measure(0, builds, "", { control });
    assert.equal(rows.length, control ? 8 : 4);
    for (const row of rows) assert.deepEqual(row, [1000, 1000]);
  }
});

test("one bad allocation reading repeats the whole pair at twice the batch size", (t) => {
  const builds = timedBuilds(t);
  const warnings = t.mock.method(console, "warn", () => {});
  const calls = [];
  const allocations = (fn, n) => {
    const i = builds.findIndex((build) => build.example === fn);
    calls.push([i, n]);
    if (calls.length === 2) return -1;
    return n * (calls.length <= 4 ? 999 : 100 + i);
  };
  const [[, rows]] = measure(0, builds, "", { allocations });
  assert.deepEqual(rows, Array(4).fill([100, 101]));
  assert.equal(calls.length, 20);
  assert.equal(warnings.mock.callCount(), 1);
  const n = calls[0][1];
  assert.deepEqual(
    calls.slice(4, 8),
    [0, 1, 1, 0].map((i) => [i, 2 * n]),
  );
  assert.deepEqual(
    calls.slice(8, 12),
    [1, 0, 0, 1].map((i) => [i, n]),
  );
});

test("persistent allocation failures identify the workload and build", (t) => {
  const builds = timedBuilds(t);
  t.mock.method(console, "warn", () => {});
  let calls = 0;
  const allocations = () => {
    calls++;
    return 0;
  };
  assert.throws(
    () => [...measure(0, builds, "", { allocations })],
    /example.*build 1.*0 bytes.*iterations/,
  );
  assert.equal(calls, 12);
});

test("allocation profiling propagates workload errors and invalid checksums", () => {
  const fail = () => {
    throw Error("workload error");
  };
  assert.throws(() => profile(fail, 1), /workload error/);
  assert.throws(() => profile(() => NaN, 1), /checksum/);
});

test("DOM workloads cover single and multiple roots and indexed nodes", () => {
  const workloads = cases(require("../dist/htmlparser2-lite.js"));
  assert.equal(workloads["parse/single"](), 2);
  assert.equal(workloads["parse/roots"](), 3);
  assert.equal(workloads["parse/indexed"](), page.length - 1);
});

test("whitespace workloads normalize short nodes and long text", () => {
  const workloads = cases(require("../dist/htmlparser2-lite.js"));
  assert.equal(workloads["parse/normalized-lines"](), " ");
  assert.equal(workloads["parse/normalized"](), " a b ");
  assert.equal(workloads["parse/normalized-unicode-short"](), "Τι x y");
  assert.equal(workloads["parse/normalized-unicode"](), "Τι νέο εδώ");
  assert.equal(
    workloads["parse/normalized-text"](),
    "A paragraph without markup. ".repeat(3000),
  );
});

test("the unique edit workload leaves no repeated attribute values", () => {
  require("./fake-dom.cjs");
  const { parse, findAll } = require("../dist/htmlparser2-lite.js");
  const { documentText, editLinks } = require("../bench/memory.js");
  const markup = documentText("edit-unique", 0, 50);
  assert.equal(markup, documentText("edit-varied", 0, 50));
  const dom = parse(markup, { decodeEntities: true });
  const links = findAll("a", dom);
  editLinks(links, "edit-unique");
  const nodes = [...findAll("item", dom), ...links];
  const values = nodes.flatMap((node) => Object.values(node.attribs));
  assert.equal(values.length, 200);
  assert.equal(new Set(values).size, values.length);
});

test("attribute workloads vary only the names", () => {
  const workloads = cases(require("../dist/htmlparser2-lite.js"));
  assert.equal(workloads["parse/repeated-attrs"](), 1000);
  assert.equal(workloads["parse/unique-attrs"](), 1000);
  assert.equal(uniqueAttrs.replace(/data-\d{3}/g, "data-000"), repeatedAttrs);
  assert.equal(new Set(uniqueAttrs.match(/data-\d{3}/g)).size, 1000);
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

test("local documents support separate parsing, serialization and complete edits", () => {
  const lib = require("../dist/htmlparser2-lite.js");
  const html = '<p><a href="/a">a</a><a>b</a></p>';
  const rss = "<rss>" + "<item/>".repeat(21) + "</rss>";
  const svg = '<svg viewBox="0 0 2 2"><path stroke="red"/></svg>';
  const pages = [
    { kind: "html", markup: html },
    { kind: "rss", markup: rss },
    { kind: "svg", markup: svg },
    { kind: "xml", markup: "<Example/>" },
  ];
  const work = fileCases(lib, pages);
  assert.equal(work["parse/file-1"](), 1);
  assert.equal(
    work["transform/file-1"](),
    html.replace('">', '" rel="noreferrer">'),
  );
  assert.equal(work["transform/file-2"](), rss.replace("<item/>", ""));
  assert.equal(work["transform/file-3"](), svg.replace("red", "currentColor"));
  assert.equal(work["serialize/file-1"](), html);
  assert.equal(work["serialize/file-2"](), rss);
  assert.equal(work["serialize/file-3"](), svg);
  assert.equal(work["serialize/file-4"](), "<Example/>");
  assert.equal(work["transform/file-4"], undefined);
  const browser = fileCases(lib, pages, true);
  assert.equal(browser["browser/file-1"](), 1);
  assert.equal(browser["browser/file-2-decoded"](), 1);
  assert.equal(browser["transform/file-3"](), work["transform/file-3"]());
});

test("decoded browser edits re-escape text and attributes", () => {
  require("./fake-dom.cjs");
  const lib = require("../dist/htmlparser2-lite.js");
  const pages = [
    { kind: "html", markup: '<a href="?a&#38;b">&copy; &#62;</a>' },
    { kind: "rss", markup: `<rss>&#65;&#38;${"<item/>".repeat(21)}</rss>` },
    { kind: "svg", markup: '<svg><path id="&#65;&#34;"/></svg>' },
    { kind: "xml", markup: "<Example/>" },
  ];
  const browser = fileCases(lib, pages, true);
  assert.equal(
    browser["transform/file-1-decoded"](),
    '<a href="?a&amp;b" rel="noreferrer">© &gt;</a>',
  );
  assert.equal(
    browser["transform/file-2-decoded"](),
    `<rss>A&amp;${"<item/>".repeat(20)}</rss>`,
  );
  assert.equal(
    browser["transform/file-3-decoded"](),
    '<svg><path id="A&quot;" stroke="currentColor"/></svg>',
  );
  assert.equal(browser["transform/file-4-decoded"], undefined);
  assert.equal(fileCases(lib, pages)["transform/file-1-decoded"], undefined);
});

test("serialization includes a single element and distinct tag names", () => {
  const workloads = cases(require("../dist/htmlparser2-lite.js"));
  assert.equal(workloads["serialize/single"](), '<a href="/">Hello</a>');
  const output = workloads["serialize/unique-tags"]();
  assert.equal(new Set(output.match(/<t\d+>/g)).size, 1000);
  assert.ok(output.endsWith("<t999>text</t999>"));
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

test("controlled comparisons show the median absolute deviation across runs", () => {
  const runs = [80, 88, 90, 100, 200].map((n) => ({ example: [[100, n, n]] }));
  const result = report(runs, true, false, true);
  assert.match(result, /run MAD/);
  assert.match(result, /-10\.0%\s+3\/5\s+0\.0%\s+10\.0pp/);
  assert.doesNotMatch(report(runs, true), /run MAD/);
  assert.doesNotMatch(report(runs, false, false, true), /run MAD/);
});
