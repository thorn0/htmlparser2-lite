const assert = require("node:assert/strict");
const { test } = require("node:test");
const vm = require("node:vm");
const { gzipSync } = require("node:zlib");
const optimizeNames = require("../optimize-names.js");

const size = (code) => gzipSync(code, { level: 9 }).length;

test("compresses repeated expressions without changing captured variables", () => {
  const names = "abcdefghijklmnopqrstuvwxyz";
  const expressions = Array.from(names, (name, i) => {
    const other = names[(i + 1) % names.length];
    return `(${name}=>${other}=>${name}-${other})(${i})(1)`;
  });
  const input = `"🌱"+[${expressions}].join(",")`;
  const { code, gzipSize } = optimizeNames(input, false);
  assert.equal(gzipSize, size(code));
  assert.ok(gzipSize < size(input));
  assert.equal(code.length, input.length);
  assert.equal(optimizeNames(input, false).code, code);
  assert.equal(vm.runInNewContext(code), vm.runInNewContext(input));
});

test("preserves exports, shorthand keys and shadowing", async () => {
  const input = `
    const a="café",b=7;
    export {a,b as offset};
    export function read(c,{x=2}={}) {
      const f=b=>c+b;
      {let c=x;c=f(c);if(c!==5)throw Error()}
      return {a,b,result:f(b)}
    }`;
  const { code } = optimizeNames(input, true);
  const load = (text) =>
    import("data:text/javascript," + encodeURIComponent(text));
  const before = await load(input);
  const after = await load(code);
  assert.deepEqual(Object.keys(after), Object.keys(before));
  assert.equal(after.a, before.a);
  assert.equal(after.offset, before.offset);
  assert.deepEqual(after.read(3), before.read(3));
  assert.ok(size(code) <= size(input));
});
