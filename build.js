const fs = require("fs");
const { sourceFile, bundle } = require("./bundle.js");

const MAX_GZIP_SIZE = 6000;
const builds = bundle(fs.readFileSync(sourceFile, "utf8"));

for (const { file, gzipSize } of builds) {
  if (gzipSize >= MAX_GZIP_SIZE) {
    console.error(
      `${file} is ${gzipSize} bytes gzipped and must be smaller than ${MAX_GZIP_SIZE} bytes`,
    );
    process.exit(1);
  }
}

fs.rmSync("dist", { recursive: true, force: true });
fs.mkdirSync("dist");

for (const { file, code, size, gzipSize } of builds) {
  fs.writeFileSync("dist/" + file, code);
  console.log(`dist/${file}: ${size} bytes (${gzipSize} bytes gzipped)`);
}

// Package metadata and types (the ES module build doesn't create a global)
fs.copyFileSync("src/package.json", "dist/package.json");
const types = fs.readFileSync("src/htmlparser2-lite.d.ts", "utf8");
fs.writeFileSync("dist/htmlparser2-lite.d.ts", types);
fs.writeFileSync(
  "dist/htmlparser2-lite.d.mts",
  types.replace(/^export as namespace .*\n/m, ""),
);

fs.copyFileSync("README.md", "dist/README.md");
fs.copyFileSync("LICENSE", "dist/LICENSE");
