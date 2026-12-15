const { gzipSync } = require("node:zlib");
const acorn = require("acorn");
const UglifyJS = require("uglify-js");

const sourceFile = "src/htmlparser2-lite.js";

// The latest ES version fully supported by the browsers from the "browserslist"
// query in package.json ("baseline widely available with downstream"). Only
// syntax is checked, not built-ins.
const ECMA_VERSION = 2022;

const measureBundle = (file, code) => ({
  file,
  code,
  size: Buffer.byteLength(code),
  gzipSize: gzipSync(code, { level: 9 }).length,
});

// Compile both entry points in memory so benchmarks can compare revisions
// with the same minifier and settings without changing dist/.
const bundle = (source) => {
  acorn.parse(source, { ecmaVersion: ECMA_VERSION, sourceType: "module" });

  // The source is an ES module with a single export statement at the end. For
  // the UMD build (CommonJS, AMD, global), its body is wrapped in a factory that
  // returns the exports.
  const exportStatement = /^export \{([^}]*)\};\s*$/m;
  const [exportCode, exportNames] = source.match(exportStatement) ?? [];
  if (
    !exportCode ||
    /^(import|export)\b/m.test(source.replace(exportCode, ""))
  ) {
    throw Error("The source must have one export statement and no imports");
  }
  const umd = `(function (factory) {
  if (typeof exports == "object" && typeof module != "undefined") {
    module.exports = factory();
  } else if (typeof define == "function" && define.amd) {
    define(factory);
  } else {
    globalThis.htmlparser = factory();
  }
})(function () {
  "use strict";
  ${source.replace(exportCode, `return {${exportNames}};`)}
});
`;

  const builds = [
    ["htmlparser2-lite.js", umd, "script"],
    ["htmlparser2-lite.mjs", source, "module"],
  ];
  return builds.map(([file, input, sourceType]) => {
    const result = UglifyJS.minify(input, {
      // For the UMD build, `module` stays unspecified: then it assumes strict
      // mode (fine for this code, and needed to turn `const` into `var`) without
      // enabling `toplevel`
      ...(sourceType == "module" && { module: true }),
      compress: { passes: 5, loops: false, reduce_funcs: false },
      // Also shortens the internal property names, which start with "_" (not
      // "__", like __proto__)
      mangle: { properties: { regex: /^_[a-zA-Z]/ } },
    });
    if (result.error) throw result.error;
    acorn.parse(result.code, { ecmaVersion: ECMA_VERSION, sourceType });
    return measureBundle(file, result.code);
  });
};

module.exports = { sourceFile, bundle, measureBundle };
