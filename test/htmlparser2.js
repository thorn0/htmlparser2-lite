// Compare DOMs, text and tag events with htmlparser2 12, except for the intended
// differences (see fuzz/htmlparser2-comparison.js).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../dist/htmlparser2-lite");
const { random, shrink } = require("../fuzz/random.js");
const { OPTIONS, generate, compare } =
  require("../fuzz/htmlparser2-comparison.js")(lib);

const INPUTS = 2000;

test("HTML and XML decode text and attributes in their own contexts", () => {
  const refs = "&copy=2&notit;&#128;&#x;&amp;";
  const input = `<a href="${refs}">${refs}</a><script>${refs}</script>&copy`;
  for (const xmlMode of [false, true]) {
    const options = { xmlMode, decodeEntities: true };
    assert.equal(compare(input, options).original, undefined);
    const [link, script, tail] = lib.parse(input, options);
    if (xmlMode) {
      assert.equal(link.attribs.href, "&copy=2&notit;\x80&#x;&");
      assert.equal(link.children[0].data, link.attribs.href);
      assert.equal(script.children[0].data, link.attribs.href);
      assert.equal(tail.data, "&copy");
    } else {
      assert.equal(link.attribs.href, "&copy=2&notit;€&#x;&");
      assert.equal(link.children[0].data, "©=2¬it;€&#x;&");
      assert.equal(script.children[0].data, refs);
      assert.equal(tail.data, "©");
    }
  }
});

test("XML normalization cannot create a new malformed end tag", () => {
  const xml = { xmlMode: true };
  const matching = compare("</ </ />", xml);
  assert.equal(matching.original, undefined);
  assert.equal(matching.unexpected, undefined);
  const intended = compare("<//x></ </ />", xml);
  assert.ok(intended.original);
  assert.equal(intended.unexpected, undefined);
});

const optionSets = [
  ...new Set(OPTIONS.map((options) => JSON.stringify(options))),
];
for (const [index, key] of optionSets.entries()) {
  const options = JSON.parse(key);
  test(key, () => {
    const next = random(index + 1);
    for (let i = 0; i < INPUTS; i++) {
      const { tokens, render } = generate(next, options);
      const fails = (parts) => compare(render(parts), options).unexpected;
      if (!fails(tokens)) continue;
      const small = shrink(tokens, fails);
      assert.fail(`${JSON.stringify(render(small))}\n${fails(small).message}`);
    }
  });
}
