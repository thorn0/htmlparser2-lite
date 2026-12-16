// Deterministic inputs shared by both builds. Only the returned functions
// are timed. Each returns a number or a string.
const rows = Array.from(
  { length: 1000 },
  (_, i) =>
    `<li class="item" data-index="${i}"><a href="/${i}">Product ${i}</a> <b>$${i + 1}</b></li>`,
).join("");
const page = `<!doctype html><html><head><title>Store</title></head><body><ul>${rows}</ul></body></html>`;
const inputs = (unique) =>
  Array.from({ length: 1000 }, (_, i) => {
    const id = String(i).padStart(3, "0");
    return `<input data-${unique ? id : "000"}="${id}">`;
  }).join("");
const repeatedAttrs = inputs(false);
const uniqueAttrs = inputs(true);
const text = "A paragraph without markup. ".repeat(3000);
const lineBreaks = "<br>\n<br>\r\n".repeat(500);
const shortWhitespace = "<p> a  b\n</p>".repeat(1000);
const shortUnicodeWhitespace = "<p>Τι  x\u3000 y</p>".repeat(1000);
const unicodeWhitespace = "<p>Τι  νέο\u3000  εδώ</p>".repeat(1000);
const longWhitespace = "A paragraph\twithout markup. \n".repeat(3000);
const normalize = { normalizeWhitespace: true };
const mixed =
  "<section><p>One<div>Two<br><img src=x></div><ul><li>one<li>two</ul></p></br><svg><path/></svg></section>".repeat(
    500,
  );
const deep = "<div>".repeat(4000);
const blocks = "<script>ready()</script><style>body{color:red}</style>".repeat(
  500,
);
const style =
  "<style>" +
  ".header{display:flex;margin:auto;padding:1em}\n".repeat(1500) +
  "</style>";
const script =
  "<script>" +
  "for(let i=0;i<items.length;i++) if(i<5 && items[i].active) show(i);\n".repeat(
    1500,
  ) +
  "</script>";
const feed =
  "<feed>" +
  '<item id="12"><name>Tom &amp; Jerry</name><link/><description>text</description></item>'.repeat(
    1000,
  ) +
  "</feed>";
const rss =
  '<rss version="2.0"><channel><title>News &amp; updates</title>' +
  Array.from(
    { length: 250 },
    (_, i) =>
      `<item><title>News &amp; notes #${i}</title><link>https://example.org/?id=${i}&amp;ref=rss</link><description><![CDATA[<p>Read the <a href="/${i}">article</a>.</p>]]></description></item>`,
  ).join("") +
  "</channel></rss>";
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 100">' +
  Array.from(
    { length: 500 },
    (_, x) =>
      `<g transform="translate(${x} 0)"><title>Day ${x} &#8212; A &amp; B</title><path fill="none" stroke="#036" d="M0 100V${x % 100}"/></g>`,
  ).join("") +
  "</svg>";
const entities =
  "<x>" + "&amp;&#65;&lt;&#x1f600;&quot;&apos;&gt;".repeat(2000) + "</x>";
const xml = { xmlMode: true, decodeEntities: true };
const html = { decodeEntities: false };
const rawXml = { xmlMode: true, decodeEntities: false };
const indexed = { withStartIndices: true, withEndIndices: true };
const comment = `<!--${rows}-->`;
const comments = "<!--node--><!---><!--a--!><?test><!data>".repeat(1000);
const cdata = `<![CDATA[${rows}]]>`;

export const snippet = '<p>Hello <a href="/x">world</a>';
export { page, mixed, feed, repeatedAttrs, uniqueAttrs };

function edits({ findAll, remove }) {
  return {
    html(dom) {
      for (const link of findAll("a", dom)) {
        if (link.attribs.href) link.attribs.rel = "noreferrer";
      }
    },
    rss(dom) {
      remove(findAll("item", dom).slice(20));
    },
    svg(dom) {
      for (const path of findAll("path", dom)) {
        path.attribs.stroke = "currentColor";
      }
    },
  };
}

function transform({ parse, serialize }, markup, options, edit) {
  return () => {
    const dom = parse(markup, options);
    edit(dom);
    return serialize(dom, options);
  };
}

export function fileCases(lib, pages, browser = false) {
  const workloads = {};
  const operations = edits(lib);
  for (const [i, { markup, kind }] of pages.entries()) {
    const name = `file-${i + 1}`;
    const options = kind === "html" ? html : rawXml;
    const edit = operations[kind];
    const parse = () => lib.parse(markup, options);
    workloads[`${browser ? "browser" : "parse"}/${name}`] = () =>
      parse().length;
    if (browser) {
      const decoded = { ...options, decodeEntities: true };
      workloads[`browser/${name}-decoded`] = () =>
        lib.parse(markup, decoded).length;
      if (edit)
        workloads[`transform/${name}-decoded`] = transform(
          lib,
          markup,
          decoded,
          edit,
        );
    }
    let original;
    workloads[`serialize/${name}`] = () =>
      lib.serialize((original ??= parse()), options);
    if (edit)
      workloads[`transform/${name}`] = transform(lib, markup, options, edit);
  }
  return workloads;
}

export function transforms(lib) {
  const edit = edits(lib);
  const { parse, findAll, serialize } = lib;
  return {
    "transform/html": () => {
      const dom = parse(page, html);
      for (const link of findAll("a", dom)) {
        link.attribs.href = "https://example.org" + link.attribs.href;
      }
      return serialize(dom, html);
    },
    "transform/rss": transform(lib, rss, rawXml, edit.rss),
    "transform/svg": transform(lib, svg, rawXml, edit.svg),
  };
}

export const cases = ({
  parse,
  Parser,
  serialize,
  findOne,
  findAll,
  filterNodes,
  isTag,
  create,
  remove,
  appendChild,
  prependChild,
}) => {
  const dom = parse(page);
  const single = parse('<a href="/">Hello</a>');
  const uniqueTags = parse(
    Array.from({ length: 1000 }, (_, i) => `<t${i}>text</t${i}>`).join(""),
  );
  const raw = parse(script);
  const nested = parse(deep);
  const feedDom = parse(feed, xml);
  const escaped = parse(
    '<a title="&quot;A&amp;B&quot; &lt; C">A &amp; B &lt; C &gt; D</a>'.repeat(
      1000,
    ),
    xml,
  );
  const [list] = parse(`<ul>${rows}</ul>`);
  const isLast = (node) => node.attribs["data-index"] === "999";
  const isLink = (node) => node.name === "a";
  const isLinkText = (node) => node.type === "text" && isLink(node.parent);
  const item = create("li", "new");
  const batch = Array.from({ length: 4 }, () => create("li"));
  let batchList;
  const titleLength = (markup, options) =>
    parse(markup, options)[0].children[0].children[0].children[0].data.length;

  const events = (input, options, countFlags = false) => {
    let count;
    const add = (value) => {
      count += value.length;
    };
    const parser = new Parser(
      countFlags
        ? {
            onopentag(name, attribs, isImplied) {
              if (isImplied) count++;
            },
            onclosetag(name, isImplied) {
              if (isImplied) count++;
            },
          }
        : { onopentag: add, onclosetag: add, ontext: add },
      options,
    );
    return () => {
      count = 0;
      parser.end(input);
      return count;
    };
  };

  let hasFlags;
  new Parser({
    onclosetag(name, isImplied) {
      hasFlags = isImplied;
    },
  }).end("<br>");

  return {
    "parse/single": () => parse("<br>")[0].name.length,
    "parse/roots": () => parse("<br><p>x</p>tail").length,
    "parse/snippet": () => parse(snippet).length,
    "parse/text": () => parse(text)[0].data.length,
    "parse/normalized-lines": () => parse(lineBreaks, normalize).at(-1).data,
    "parse/normalized": () =>
      parse(shortWhitespace, normalize).at(-1).children[0].data,
    "parse/normalized-unicode-short": () =>
      parse(shortUnicodeWhitespace, normalize).at(-1).children[0].data,
    "parse/normalized-unicode": () =>
      parse(unicodeWhitespace, normalize).at(-1).children[0].data,
    "parse/normalized-text": () => parse(longWhitespace, normalize)[0].data,
    "parse/page": () => parse(page).length,
    "parse/repeated-attrs": () => parse(repeatedAttrs).length,
    "parse/unique-attrs": () => parse(uniqueAttrs).length,
    "parse/indexed": () => parse(page, indexed)[1].endIndex,
    "parse/mixed": () => parse(mixed).length,
    "parse/short-blocks": () => parse(blocks).length,
    "parse/script": () => parse(script)[0].children[0].data.length,
    "parse/style": () => parse(style)[0].children[0].data.length,
    "parse/comment": () => parse(comment)[0].data.length,
    "parse/short-comments": () => parse(comments).length,
    "parse/cdata": () => parse(cdata, xml)[0].children[0].data.length,
    "parse/feed": () => parse(feed, xml)[0].children.length,
    "parse/rss": () => titleLength(rss, rawXml),
    "parse/rss-decoded": () => titleLength(rss, xml),
    "parse/svg": () => titleLength(svg, rawXml),
    "parse/svg-decoded": () => titleLength(svg, xml),
    "parse/entities": () => parse(entities, xml)[0].children[0].data,
    "events/page": events(page),
    "events/feed": events(feed, xml),
    "events/mixed": events(mixed),
    "events/ancestor": events(`<root>${deep}</root>`),
    "events/eof": events(deep),
    "events/flags": hasFlags && events(mixed, {}, true),
    "serialize/page": () => serialize(dom),
    "serialize/single": () => serialize(single),
    "serialize/unique-tags": () => serialize(uniqueTags),
    "serialize/feed": () => serialize(feedDom, xml),
    "serialize/escaped": () => serialize(escaped, xml),
    "serialize/script": () => serialize(raw),
    "serialize/deep": () => serialize(nested),
    ...transforms({ parse, findAll, remove, serialize }),
    "findOne/first": () => findOne("a", dom).attribs.href.length,
    "findOne/last": () => Number(findOne(isLast, dom).attribs["data-index"]),
    "findOne/missing": () => Number(findOne("aside", dom) === null),
    "findAll/links": () => findAll("a", dom).length,
    "findAll/predicate": () => findAll(isLink, dom).length,
    "findAll/deep": () => findAll("div", nested).length,
    "findAll/wide": () => findAll("li", list.children).length,
    "filterNodes/tags": () => filterNodes(isTag, dom).length,
    "filterNodes/limited": () => filterNodes(isLinkText, dom, 3)[2].data.length,
    "create/plain": () => create("p", "text").children.length,
    "create/link": () =>
      create("a.item", { href: "/x" }, "link").children.length,
    "edit/append-remove": () => {
      appendChild(list, item);
      remove(item);
      return list.children.length;
    },
    "edit/prepend-remove": () => {
      prependChild(list, item);
      remove(item);
      return list.children.length;
    },
    "edit/remove-batch": () => {
      batchList ??= parse(`<ul>${"<li></li>".repeat(10000)}</ul>`)[0];
      for (const node of batch) appendChild(batchList, node);
      remove(batch);
      return batchList.children.length;
    },
  };
};
