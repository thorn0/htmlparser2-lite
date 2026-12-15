// Helpers of the fuzzers

// Mulberry32, a seeded random number generator (the low bits of a simple
// linear congruential generator repeat with short periods, so choices made
// with them correlate)
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const pick = (next, list) => list[Math.floor(next() * list.length)];

const randomTokens = (next, tokens, maxLength) => {
  const length = 1 + Math.floor(next() * maxLength);
  return Array.from({ length }, () => pick(next, tokens));
};

// Random inputs from the command line: [inputs] [seed]
const inputs = (generate) => {
  const count = Number(process.argv[2] || 20000);
  const seed = Number(process.argv[3] || Date.now() % 1e9);
  const next = random(seed);
  return {
    seed,
    count,
    *[Symbol.iterator]() {
      for (let i = 0; i < count; i++) yield generate(next);
    },
  };
};

// Removes tokens one at a time while the input still fails
const shrink = (tokens, fails) => {
  for (let i = 0; i < tokens.length;) {
    const shorter = tokens.toSpliced(i, 1);
    if (fails(shorter)) {
      tokens = shorter;
      i = 0;
    } else {
      i++;
    }
  }
  return tokens;
};

module.exports = { random, pick, randomTokens, inputs, shrink };
