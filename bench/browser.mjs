import { cases } from "cases";
import { buildOrder, measure, report, runCount } from "measure";

const { baseline, control, filter, builds, pages } = JSON.parse(
  document.getElementById("config").textContent,
);
const status = document.getElementById("status");
const output = document.getElementById("results");

const paragraph = (refs) => `<p title="${refs}">${refs}</p>`;
const numeric = (format) =>
  Array.from({ length: 3 }, (_, i) =>
    paragraph(
      Array.from({ length: 1024 }, (_, j) =>
        format(0x4e00 + i * 1024 + j),
      ).join(""),
    ),
  );
const hex = numeric((n) => `&#x${n.toString(16)};`);
const decimal = numeric((n) => `&#${n};`);
const unknown = Array.from({ length: 4 }, (_, i) =>
  paragraph(Array.from({ length: 1024 }, (_, j) => `&ref${i}z${j};`).join("")),
);
const repeated = paragraph("&unique;&query=3&unknown;".repeat(320));
const named = paragraph("&nbsp;&copy;&euro;&raquo;".repeat(256));
const mixed = paragraph("&amp;&#65;&#x1f600;&copy;".repeat(256));
const spaced = paragraph(
  "Tom &amp; Jerry &#8212; cartoons &#x1f600; &copy; 1940. ".repeat(256),
);
const prose = paragraph(
  "Arts &amp; culture, Smith &amp; Brown. Admission is &euro;10 for adults and &euro;5 for children. Open Tuesday &#8211; Sunday. ".repeat(
    200,
  ),
);

function browserCases(lib) {
  const workloads = cases(lib);
  const options = { decodeEntities: true };
  const decode = (html) => {
    const [p] = lib.parse(html, options);
    return p.attribs.title.length + p.children[0].data.length;
  };
  if (decode(hex[0]) !== 2048) throw Error("HTML entity decoding failed");
  const rotate = (inputs) => {
    let next = 0;
    return () => decode(inputs[next++ % inputs.length]);
  };
  workloads["browser/entities-cold"] = rotate(hex);
  workloads["browser/entities-warm"] = () => decode(hex[0]);
  workloads["browser/decimal-cold"] = rotate(decimal);
  workloads["browser/decimal-warm"] = () => decode(decimal[0]);
  workloads["browser/named"] = () => decode(named);
  workloads["browser/mixed"] = () => decode(mixed);
  workloads["browser/spaced"] = () => decode(spaced);
  workloads["browser/prose"] = () => decode(prose);
  workloads["browser/unknown-new"] = rotate(unknown);
  workloads["browser/unknown-repeat"] = () => decode(repeated);
  for (const [i, { markup, xmlMode }] of pages.entries()) {
    const raw = xmlMode ? { xmlMode } : undefined;
    const decoded = { xmlMode, decodeEntities: true };
    workloads[`browser/file-${i + 1}`] = () => lib.parse(markup, raw).length;
    workloads[`browser/file-${i + 1}-decoded`] = () =>
      lib.parse(markup, decoded).length;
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
  const compare = builds.length === 2;
  if (control) builds.push(builds.at(-1));
  const count = runCount(builds.length);
  output.textContent = navigator.userAgent + "\n";
  if (baseline) output.textContent += "Baseline " + baseline + "\n";
  for (const [i, { name, markup, xmlMode }] of pages.entries()) {
    output.textContent += `browser/file-${i + 1}  ${name} (${xmlMode ? "XML" : "HTML"}, ${markup.length} characters)\n`;
  }
  for (const [index, { file }] of builds[0].entries()) {
    const runs = [];
    for (let i = 0; i < count; i++) {
      const workloads = [];
      for (const j of buildOrder(i, builds.length)) {
        workloads[j] = browserCases(await load(builds[j][index]));
      }
      const samples = {};
      for (const [name, result] of measure(i, workloads, filter, { control })) {
        samples[name] = result;
        status.textContent = `${file} · run ${i + 1}/${count} · ${name}`;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (!Object.keys(samples).length) throw Error("No matching benchmarks");
      runs.push(samples);
    }
    output.textContent +=
      "\n" + file + "\n" + report(runs, compare, false, control) + "\n";
  }
  status.textContent = "Complete";
}

run().catch((error) => {
  status.textContent = "Failed · " + error.message;
  console.error(error);
});
