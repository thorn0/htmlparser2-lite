const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { inputs } = require("./random.js");
const references = require("./references.js");

const generated = inputs(references);
const samples = Array.from(generated, (parts) => parts.join(""));
const root = path.join(__dirname, "..");
const target = path.join(root, "tmp", "entities.html");
const bundle = (ext) => {
  const file = path.join(root, "dist", "htmlparser2-lite." + ext);
  return "data:text/javascript;base64," + fs.readFileSync(file, "base64");
};

function check(builds, samples) {
  const status = document.getElementById("status");
  const template = document.createElement("template");
  const options = { decodeEntities: true };
  for (const input of samples) {
    const html = `<p title="${input}">${input}</p>`;
    template.innerHTML = html;
    const p = template.content.firstElementChild;
    const expected = [p.title, p.textContent];
    for (const [name, lib] of builds) {
      try {
        const [node] = lib.parse(html, options);
        const actual = [
          node.attribs.title,
          ...node.children.map((child) => child.data),
        ];
        if (
          actual.length !== expected.length ||
          expected.some((s, i) => s !== actual[i])
        ) {
          throw Error(JSON.stringify({ expected, actual }));
        }
      } catch (error) {
        status.textContent = `Failed · ${name} · ${error.message} · ${JSON.stringify(input)}`;
        throw error;
      }
    }
  }
  status.textContent = "Complete";
}

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(
  target,
  `<!doctype html>
<meta charset="utf-8">
<title>HTML character references</title>
<p>Seed ${generated.seed} · ${samples.length} inputs · UMD and ES module</p>
<pre id="status" role="status">Running…</pre>
<script src="${bundle("js")}"></script>
<script type="module">
import * as esm from "${bundle("mjs")}";
(${check})([["UMD", globalThis.htmlparser], ["ESM", esm]], ${JSON.stringify(samples).replaceAll("<", "\\u003c")});
</script>
`,
);
console.log("Open", pathToFileURL(target).href);
