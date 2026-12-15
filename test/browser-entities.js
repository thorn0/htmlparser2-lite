const { test } = require("node:test");
const assert = require("node:assert/strict");
const { decodeHTML, decodeHTMLAttribute } = require("entities");
const { parse } = require("../dist/htmlparser2-lite");
require("./fake-dom.cjs");

function check(input) {
  const [a] = parse(`<a title="${input}">${input}</a>`, {
    decodeEntities: true,
  });
  assert.equal(a.attribs.title, decodeHTMLAttribute(input));
  assert.equal(a.children[0].data, decodeHTML(input));
}

test("numeric references without digits stay literal before the next reference", () => {
  check("&#x;&#X;&#;&#x&copy;&#&amp;&#Xg;&#x");
});

test("a partial end tag in title or textarea still allows references", () => {
  for (const tag of ["title", "textarea"]) {
    const [node] = parse(`<${tag}><&amp; </&copy; </t&#65;</${tag}>`, {
      decodeEntities: true,
    });
    assert.equal(node.children[0].data, "<& </© </tA");
  }
});

test("HTML numeric references and character remapping in both contexts", () => {
  const points = [
    ...Array.from({ length: 161 }, (_, i) => i),
    0xd7ff,
    0xd800,
    0xdfff,
    0xe000,
    0xffff,
    0x10080,
    0x1d800,
    0x1f600,
    0x10ffff,
    0x110000,
  ];
  check(
    points
      .map((n) => `&#${n};&#x${n.toString(16)};&#X0${n.toString(16)};`)
      .join(""),
  );
  const [text] = parse("&#128;&#x9f;", { xmlMode: true, decodeEntities: true });
  assert.equal(text.data, "\u0080\u009f");
});

test("numeric and named references share a single decoding pass", () => {
  check("&copy;=&copy=&copy;==&nbsp;=&#128;=&#x9f;=&#128=&#x9f=");
  check("&#65abc=&#x41z;=&#x;=&unknown;=&&copy;=x");
  check("a&#38;amp;&amp;#65;&#x26;#x41;&#x22;=&#60;tag&#62;&copy=2&copy;");
  check("&#65x&#65=&#x41u&#x41=&#65&amp;&#65;&#x1f600;&copyA&copy=1");
  check("&unknown;&#;&#x;&#Xg;&#x+1;&#-1;&#0x41;&#1e2;&&#x41; & &#");
  check("&#" + "9".repeat(10000) + ";&#x" + "0".repeat(10000) + "41;");
});

test("cached references match the entire spelling and decoding context", () => {
  const refs =
    "&copy;&cent;&copy=&copy;&copycat;&copy &copycat &cent;&copy;" +
    "&cent;&conint;&cent;&CounterClockwiseContourIntegral;&#128;&#159;";
  check(refs.repeat(4));
  check(Array.from({ length: 4100 }, (_, i) => `&unknown${i};`).join(""));
  check(refs);
});

test("colliding short references keep their values across cache resets", () => {
  const refs = "&cent;&conint;&conint;&cent=2&cent=2&cent;&conint;";
  check(refs);
  const distinct = Array.from({ length: 4100 }, (_, i) => `&c${i}t;`);
  check(distinct.join("") + refs);
  check(refs + distinct.slice(-10).join(""));
});
