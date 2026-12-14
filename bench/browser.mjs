import { cases } from "cases";
import { buildOrder, measure, report } from "measure";

const { baseline, filter, builds, pages } = JSON.parse(
  document.getElementById("config").textContent,
);
const status = document.getElementById("status");
const output = document.getElementById("results");

// Each document has 1,024 unique references used once in each context.
// Three disjoint documents rotate through more than the 4,096 cache entries.
const documents = Array.from({ length: 3 }, (_, i) => {
  const refs = Array.from(
    { length: 1024 },
    (_, j) => `&#x${(0x4e00 + i * 1024 + j).toString(16)};`,
  ).join("");
  return `<p title="${refs}">${refs}</p>`;
});

function browserCases(lib) {
  const workloads = cases(lib);
  const options = { decodeEntities: true };
  const decode = (html) => {
    const [p] = lib.parse(html, options);
    return p.attribs.title.length + p.children[0].data.length;
  };
  if (decode(documents[0]) !== 2048) throw Error("HTML entity decoding failed");
  let next = 0;
  workloads["browser/entities-cold"] = () =>
    decode(documents[next++ % documents.length]);
  workloads["browser/entities-warm"] = () => decode(documents[0]);
  for (const [i, { html }] of pages.entries()) {
    workloads[`browser/file-${i + 1}`] = () => lib.parse(html).length;
  }
  return workloads;
}

// Unique URLs give each run fresh module state, including the entity cache.
async function load({ file, code }) {
  const url = URL.createObjectURL(
    new Blob([code], { type: "text/javascript" }),
  );
  try {
    if (file.endsWith(".mjs")) return await import(url);
    const script = document.createElement("script");
    script.src = url;
    await new Promise((resolve, reject) => {
      script.onload = resolve;
      script.onerror = () => reject(Error("Unable to load " + file));
      document.head.append(script);
    });
    script.remove();
    return globalThis.htmlparser;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function run() {
  output.textContent = navigator.userAgent + "\n";
  if (baseline) output.textContent += "Baseline " + baseline + "\n";
  for (const [i, { name, html }] of pages.entries()) {
    output.textContent += `browser/file-${i + 1}  ${name} (${html.length} characters)\n`;
  }
  for (const [index, { file }] of builds[0].entries()) {
    const runs = [];
    for (let i = 0; i < 4; i++) {
      const workloads = [];
      for (const j of buildOrder(i, builds.length)) {
        workloads[j] = browserCases(await load(builds[j][index]));
      }
      const samples = {};
      for (const [name, result] of measure(i, workloads, filter)) {
        samples[name] = result;
        status.textContent = `${file} · run ${i + 1}/4 · ${name}`;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (!Object.keys(samples).length) throw Error("No matching benchmarks");
      runs.push(samples);
    }
    output.textContent +=
      "\n" + file + "\n" + report(runs, builds.length === 2) + "\n";
  }
  status.textContent = "Complete";
}

run().catch((error) => {
  status.textContent = "Failed · " + error.message;
  console.error(error);
});
