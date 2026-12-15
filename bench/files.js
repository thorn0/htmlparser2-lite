const fs = require("node:fs");
const path = require("node:path");

const kinds = ["html", "xml", "rss", "svg"];
exports.options = Object.fromEntries(
  kinds.map((kind) => [kind, { type: "string", multiple: true, default: [] }]),
);
exports.usage = kinds.map((kind) => `[--${kind} <file> ...]`).join(" ");

exports.read = (values) =>
  kinds.flatMap((kind) =>
    values[kind].map((file) => ({
      name: path.basename(file),
      kind,
      markup: fs.readFileSync(file, "utf8"),
    })),
  );
