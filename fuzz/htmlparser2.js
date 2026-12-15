// Compare DOMs, text and tag events (including isImplied) with htmlparser2 12.
// Report the smallest inputs that differ. See htmlparser2-comparison.js.
// Usage: node fuzz/htmlparser2.js [inputs] [seed]
// Environment: BUNDLE (the build to test), MAX_FAILURES (default 15)
const path = require("node:path");
const { inputs, shrink } = require("./random.js");

const lib = require(
  path.resolve(
    process.env.BUNDLE || `${__dirname}/../dist/htmlparser2-lite.js`,
  ),
);
const { generate, difference, withoutIntended, compare } =
  require("./htmlparser2-comparison.js")(lib);

const generated = inputs(generate);
const maxFailures = Number(process.env.MAX_FAILURES) || 15;
const seen = new Set();
let intended = 0;
for (const { tokens, options, render } of generated) {
  if (seen.size >= maxFailures) break;
  const { original, unexpected } = compare(render(tokens), options);
  if (!unexpected) {
    if (original) intended++;
    continue;
  }
  // Errors stay errors while shrinking
  const threw = original?.threw;
  const reduced = shrink(tokens, (shorter) => {
    const input = render(shorter);
    return threw
      ? difference(input, options)?.threw
      : compare(input, options).unexpected;
  });
  const small = render(reduced);
  const key = small + JSON.stringify(options);
  if (seen.has(key)) continue;
  seen.add(key);
  const compared = threw ? small : withoutIntended(small, options);
  console.log(
    `${JSON.stringify(small)} ${JSON.stringify(options)}` +
      `${compared == small ? "" : `\n  compared as ${JSON.stringify(compared)}`}\n` +
      `${compare(small, options).unexpected.message}\n`,
  );
}
console.log(
  `seed ${generated.seed}: ${seen.size} distinct unexpected differences, ${intended} inputs with only intended ones`,
);
process.exitCode = seen.size ? 1 : 0;
