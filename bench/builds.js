const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { sourceFile, bundle } = require("../bundle.js");

const root = path.join(__dirname, "..");
const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" });

module.exports = (baseline) => {
  const builds = [];
  let baselineSource;
  if (baseline) {
    const commit = git(
      "rev-parse",
      "--verify",
      "--end-of-options",
      baseline + "^{commit}",
    ).trim();
    baselineSource = git("show", commit + ":" + sourceFile);
    builds.push(bundle(baselineSource));
    console.log(`Baseline ${baseline} (${commit.slice(0, 10)})`);
  }
  const source = fs.readFileSync(path.join(root, sourceFile), "utf8");
  builds.push(source === baselineSource ? builds[0] : bundle(source));

  return builds;
};
