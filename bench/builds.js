const fs = require("node:fs");
const path = require("node:path");
const { execFileSync, execSync } = require("node:child_process");
const { gzipSync } = require("node:zlib");
const { sourceFile, bundle } = require("../bundle.js");

const root = path.join(__dirname, "..");
const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8" });

function published(version) {
  if (!/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/.test(version))
    throw Error("Use an exact version, e.g. npm:2.3.3");
  const tmp = path.join(root, "tmp");
  fs.mkdirSync(tmp, { recursive: true });
  const dir = fs.mkdtempSync(path.join(tmp, "published-"));
  try {
    const name = "htmlparser2-lite";
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ private: true, dependencies: { [name]: version } }),
    );
    execSync(
      "npm install --prefix . --ignore-scripts --no-package-lock --no-audit --no-fund --loglevel=error",
      { cwd: dir, stdio: ["ignore", "ignore", "inherit"] },
    );
    const read = (file) =>
      fs.readFileSync(path.join(dir, "node_modules", name, file), "utf8");
    const pkg = JSON.parse(read("package.json"));
    if (pkg.name !== name || pkg.version !== version)
      throw Error(`Expected ${name}@${version}`);
    return ["htmlparser2-lite.js", "htmlparser2-lite.mjs"].map((file) => {
      const code = read(file);
      const gzipSize = gzipSync(code, { level: 9 }).length;
      return { file, code, size: Buffer.byteLength(code), gzipSize };
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = (baseline) => {
  const builds = [];
  let baselineSource;
  if (baseline?.startsWith("npm:")) {
    builds.push(published(baseline.slice(4)));
    console.log("Baseline " + baseline);
  } else if (baseline) {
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
