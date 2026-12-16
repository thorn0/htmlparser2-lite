const { test } = require("node:test");
const assert = require("node:assert/strict");
const htmlparser = require("../dist/htmlparser2-lite");

const { parse, serialize } = htmlparser;

const roundTrip = (s, parserOptions) => serialize(parse(s, parserOptions));

test("basic use case", () => {
  assert.equal(roundTrip("<div>z</div>"), "<div>z</div>");
});

test("closing nested elements preserves the mode of pending siblings", () => {
  const nested = "<div>".repeat(4000);
  const svg = "<svg><g><path/></g><circle/></svg>";
  const dom = parse(`<main>${nested}</main>${svg}<br>`);
  assert.equal(
    serialize(dom),
    `<main>${nested}${"</div>".repeat(4000)}</main>${svg}<br>`,
  );
});

test("repeated names follow the current HTML or SVG context", () => {
  const markup =
    '<div><path id="a"></path><br><svg><path id="b"/><br/>' +
    "<foreignObject><path></path><br></foreignObject></svg><br></div>";
  assert.equal(roundTrip(markup), markup);
});

test("serialization preserves repeated and distinct XML names in one tree", () => {
  const xml = { xmlMode: true };
  const names = Array.from({ length: 100 }, (_, i) => `<t${i}/>`).join("");
  const items = "<item><constructor/><__proto__/></item>".repeat(3);
  for (const body of [items + names, names + items]) {
    const markup = `<root>${body}<t99>last</t99></root>`;
    assert.equal(serialize(parse(markup, xml), xml), markup);
  }
});

test("XML escaping survives transitions into and out of foreign content", () => {
  const dom = parse(
    "<svg><foreignObject><script>a<b</script><br></foreignObject><path/></svg>",
  );
  const options = { xmlMode: true, decodeEntities: true };
  assert.equal(
    serialize(dom, options),
    "<svg><foreignObject><script>a&lt;b</script><br/></foreignObject><path/></svg>",
  );
  assert.equal(
    serialize(dom[0].children[0].children, options),
    "<script>a&lt;b</script><br/>",
  );
});

test("decoded attributes can repeat, change and switch between HTML and SVG", () => {
  const item = '<i title="a&amp;b&quot;" hidden></i>';
  const markup =
    "<main>" +
    item.repeat(3) +
    '<i title="different" hidden></i><svg><i title="a&amp;b&quot;" hidden=""/></svg>' +
    item +
    "</main>";
  const dom = parse(markup, { xmlMode: true, decodeEntities: true });
  assert.equal(serialize(dom, { decodeEntities: true }), markup);
});

test("quotes in attributes", () => {
  assert.equal(roundTrip("<div a='\"'>z</div>"), '<div a="&quot;">z</div>');
});

test("unescaped less-than", () => {
  assert.equal(roundTrip("a < b"), "a &lt; b");
});

test("repeated escapes in text and attributes", () => {
  const node = htmlparser.create("p", { title: '&&<<"">' }, '&&<<>>"');
  assert.equal(
    serialize(node, { decodeEntities: true }),
    '<p title="&amp;&amp;&lt;&lt;&quot;&quot;>">&amp;&amp;&lt;&lt;&gt;&gt;"</p>',
  );
  assert.equal(
    serialize(node),
    '<p title="&&<<&quot;&quot;>">&&&lt;&lt;>>"</p>',
  );
});

test("decoded text and attributes escape different trailing characters", () => {
  for (const length of [0, 11, 12, 64]) {
    const prefix = "x".repeat(length);
    const node = htmlparser.create("p", { title: prefix + '"' }, prefix + ">");
    assert.equal(
      serialize(node, { decodeEntities: true }),
      `<p title="${prefix}&quot;">${prefix}&gt;</p>`,
    );
  }
});

test("recognizeSelfClosing", () => {
  assert.equal(
    roundTrip("<x1/><x2/>", { recognizeSelfClosing: true }),
    "<x1></x1><x2></x2>",
  );
});

test("misc HTML", () => {
  assert.equal(
    roundTrip(
      "<div></div   ><p>&lt;</p><!--<x>--><input    type=checkbox checked/>",
    ),
    '<div></div><p>&lt;</p><!--<x>--><input type="checkbox" checked>',
  );
});

test("spaceInSelfClosing", () => {
  assert.equal(
    serialize(parse("<x1 /><x2 />", { recognizeSelfClosing: true }), {
      xmlMode: true,
      spaceInSelfClosing: true,
    }),
    "<x1 /><x2 />",
  );
});
