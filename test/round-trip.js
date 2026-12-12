// Random markup parsed, serialized and parsed again gives the same DOM
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { parse, serialize } = require("../dist/htmlparser2-lite");
const { random, randomTokens } = require("../fuzz/random.js");

const TOKENS = [
  "<", ">", "/", "</", "/>", "<!--", "-->", "--!>", "!", "?", "=", '"', "'", " ", "a", "1", "&",
  "&amp;", "&lt;", "&gt;", "&quot;", "&#60;", "]]>", "<![CDATA[", "<![CDATA[<b>]]>", "<!", "<!->",
  "<!-->", "<!--->",
  "<?x>", "<!DOCTYPE html>", "</ ", "</>", "<x>", "<X>", "<x/>", "<a>", "</a>", "<p>", "<div>",
  "</div>", "<br>", "<image/>", "<u></u>", "<script>", "</script>", "<SCRIPT>", "<style>",
  "</style>", "<STYLE>", "<title>", "</title>", "<textarea>", "<xmp>", "<noscript>", "<svg>",
  "</svg>", "<math>", "<foreignObject>", "</foreignObject>", "<desc>", "</desc>", "<mi>", "</mi>",
  "<g/>", "<a b='", '<a b="', "<a b=", "<a b", " c=d", " c='<'", ' c="&quot;"', " =z", " x:y=1",
];

// Decodes what the serializer escapes, and numeric references
const decode = (text) =>
  text.replace(/&(amp|lt|gt|quot|#\d+);/g, (reference, name) =>
    name[0] == "#"
      ? String.fromCodePoint(name.slice(1))
      : { amp: "&", lt: "<", gt: ">", quot: '"' }[name],
  );

// The serializer escapes ">" in comments where it would end them early
const escapeComment = (xmlMode) => (data) =>
  data.replace(xmlMode ? /(--!?)>/g : /(^-?|--!?)>/g, "$1&gt;");

// `comment` gives the data of a comment as it's parsed again
const simplify = (nodes, undecoded, comment = (data) => data) =>
  nodes
    // Empty text (like from <svg><![CDATA[]]>) isn't serialized
    .filter(({ type, data }) => type != "text" || data)
    .map(({ type, name, data, attribs, children }) => ({
      // XML gives <script> and <style> the type "tag"
      type: type == "script" || type == "style" ? "tag" : type,
      // The name of a directive depends on the mode
      name: type == "directive" ? undefined : name,
      // Undecoded text keeps what's escaped
      data:
        type == "comment"
          ? comment(data)
          : (undecoded && data?.replaceAll("&lt;", "<")) || data,
      attribs:
        attribs &&
        Object.fromEntries(
          Object.entries(attribs).map(([key, value]) => [
            key,
            undecoded ? value.replaceAll("&quot;", '"') : value,
          ]),
        ),
      children: children && simplify(children, undecoded, comment),
    }));

// The third entry overrides the parse options when reading the output.
const decoded = { decodeEntities: decode };
const xml = { xmlMode: true };
const decodedXML = { ...xml, decodeEntities: true };
const PROPERTIES = {
  html: [{}, {}],
  "html, decoded": [decoded, { decodeEntities: true }],
  "html, recognizeSelfClosing": [{ recognizeSelfClosing: true }, {}],
  "html, lowerCaseTags: false": [{ lowerCaseTags: false }, {}],
  "html, recognizeCDATA": [{ recognizeCDATA: true }, {}],
  // HTML written with XML syntax and read back as HTML
  "html as xml": [{}, xml, { recognizeSelfClosing: true }],
  // A decoded HTML DOM written for an XML reader
  "html to xml": [decoded, decodedXML, decodedXML],
  xml: [xml, xml],
  "xml, decoded": [decodedXML, decodedXML],
};

for (const [property, options] of Object.entries(PROPERTIES)) {
  const [parseOptions, serializeOptions, again = parseOptions] = options;
  test(property, () => {
    const next = random(1);
    const undecoded = !parseOptions.decodeEntities;
    for (let i = 0; i < 300; i++) {
      const input = randomTokens(next, TOKENS, 20).join("");
      // In XML, "<" or "</" at the end of the input is text, which is
      // written raw before the end tag of <script> etc.
      if (parseOptions.xmlMode && /<\/?\s*$/.test(input)) continue;
      const dom = parse(input, parseOptions);
      const output = serialize(dom, serializeOptions);
      assert.deepEqual(
        simplify(parse(output, again), undecoded),
        simplify(dom, undecoded, escapeComment(serializeOptions.xmlMode)),
        `${JSON.stringify(input)} → ${JSON.stringify(output)}`,
      );
    }
  });
}
