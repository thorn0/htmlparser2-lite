// Compare DOMs and tag events with htmlparser2 12, except for the intended
// differences (see fuzz/htmlparser2-comparison.js).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const lib = require("../dist/htmlparser2-lite");
const { random, randomTokens, shrink } = require("../fuzz/random.js");
const { TOKENS, OPTIONS, SUFFIX, compare } =
  require("../fuzz/htmlparser2-comparison.js")(lib);

const INPUTS = 2000;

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
    const fails = (tokens) => compare(tokens.join(""), options).unexpected;
    for (let i = 0; i < INPUTS; i++) {
      const tokens = randomTokens(next, TOKENS, 14);
      tokens.push(SUFFIX);
      if (!fails(tokens)) continue;
      const small = shrink(tokens, fails, 1);
      assert.fail(`${JSON.stringify(small.join(""))}\n${fails(small).message}`);
    }
  });
}
