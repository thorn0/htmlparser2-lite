// Compares DOMs, text and tag events with htmlparser2 12 (with the
// implied-close fixes made after 12.0.0), except for the intended differences
// listed in README.md. Used by fuzz/htmlparser2.js and test/htmlparser2.js.
const { registerHooks } = require("node:module");
const { pick, randomTokens } = require("./random.js");
const references = require("./references.js");
require("../test/fake-dom.cjs");

// The implied-close tables of htmlparser2's development version, which this
// library follows (unreleased as of 12.0.0)
const TABLE_FIXES = [
  [
    'new Set(["thead", "tbody"])',
    'new Set(["thead", "tbody", "tfoot", "tr", "td", "th"])',
  ],
  ['["th", new Set(["th"])]', '["th", new Set(["th", "td"])]'],
  [
    '["tbody", tableSectionTags]',
    '["thead", tableSectionTags],\n    ["tbody", tableSectionTags]',
  ],
];
registerHooks({
  load(url, context, nextLoad) {
    const result = nextLoad(url, context);
    if (/\/htmlparser2\/dist\/Parser\.js$/.test(url)) {
      let source = String(result.source);
      for (const [from, to] of TABLE_FIXES) {
        if (!source.includes(from))
          throw new Error(`htmlparser2 changed: no ${from}`);
        source = source.replace(from, to);
      }
      result.source = source;
    }
    return result;
  },
});
const htmlparser2 = require("htmlparser2");
module.exports = (lib) => {
  const TOKENS = [
    "<",
    ">",
    "/",
    "</",
    "/>",
    "<!--",
    "-->",
    "--",
    "-",
    "--!>",
    "!",
    "?",
    "=",
    '"',
    "'",
    " ",
    "\n",
    "\t",
    "a",
    "b",
    "p",
    "P",
    "x",
    "1",
    "é",
    "div",
    "br",
    "script",
    "style",
    "title",
    "svg",
    "math",
    "id",
    "<![CDATA[",
    "]]>",
    "<![CDATA[x]]>",
    "<!",
    "<!>",
    "<!-->",
    "<!--->",
    "<!-x>",
    "<?",
    "<?x>",
    "?>",
    "<!DOCTYPE html>",
    "<!doctypehtml>",
    "<!doc>",
    "</ ",
    "</1",
    "<1",
    "<&",
    "</>",
    "</x>",
    "<x>",
    "<a",
    "<a>",
    "</a>",
    "<p>",
    "</p>",
    "<b>",
    "</b>",
    "<br>",
    "</br>",
    "</br/>",
    "<div>",
    "</div>",
    "</div/>",
    "<li>",
    "<h1>",
    "<h2>",
    "</h1>",
    "<form>",
    "</form>",
    "<input ",
    "<img/>",
    "<image>",
    "<script>",
    "</script>",
    "</script/>",
    "<script/>",
    "<SCRIPT>",
    "<style>",
    "</style>",
    "<style/>",
    "<title>",
    "</title>",
    "<textarea>",
    "</textarea>",
    "<xmp>",
    "</xmp>",
    "<iframe>",
    "</iframe>",
    "<noembed>",
    "<noframes>",
    "<plaintext>",
    "<svg>",
    "</svg>",
    "<svg/>",
    "<clippath>",
    "</clippath>",
    "<foreignobject>",
    "</foreignobject>",
    "<foreignObject>",
    "<math>",
    "</math>",
    "<mi>",
    "</mi>",
    "<desc>",
    "<g/>",
    "<path/>",
    "<x/>",
    "<table>",
    "<thead>",
    "<tbody>",
    "<tfoot>",
    "<tr>",
    "<td>",
    "<th>",
    "</table>",
    "&amp;",
    "a=b",
    "c=d ",
    "<a b='",
    '<a b="',
  ];

  const OPTIONS = [
    {},
    {},
    { xmlMode: true },
    { recognizeSelfClosing: true },
    { lowerCaseTags: false },
    { lowerCaseAttributeNames: false },
    { recognizeCDATA: true },
    { decodeEntities: true },
    { decodeEntities: true, xmlMode: true },
  ];

  const CONTEXTS = [
    (s) => `<a href="?a=1${s}">${s}</a>`,
    (s) => `<p title='${s}'>${s}`,
    (s) => `<p data-x=${s}>${s}</p>`,
    (s) => `<title>${s}</title><script>${s}</script>`,
    (s) => `<textarea>${s}</textarea><![CDATA[${s}]]>`,
  ];

  // Terminates comments, CDATA, processing instructions, attribute values and
  // tags, so that the input doesn't end in the middle of one (where this
  // library drops what htmlparser2 partly turns into text)
  const SUFFIX = "-->]]>?>'\">";

  function generate(next, options = pick(next, OPTIONS)) {
    if (options.decodeEntities) {
      const wrap = pick(next, CONTEXTS);
      return {
        options,
        tokens: references(next),
        render: (parts) => wrap(parts.join("")),
      };
    }
    return {
      options,
      tokens: randomTokens(next, TOKENS, 14),
      render: (parts) => parts.join("") + SUFFIX,
    };
  }

  // `lite`: unlike htmlparser2, this library keeps the final "?" in the data
  // of an XML processing instruction
  const simplify = (nodes, lite) =>
    nodes.map(({ type, name, data, attribs, children }) => ({
      type,
      name,
      data:
        lite && type == "directive" && name[0] == "?"
          ? data.slice(0, -1)
          : data,
      attribs: attribs && { ...attribs },
      children: children && simplify(children, lite),
    }));

  const parserEvents = (Parser, input, options) => {
    const events = [];
    new Parser(
      {
        onopentag(name, attribs, isImplied) {
          events.push(["open", name, attribs, isImplied]);
        },
        onclosetag(name, isImplied) {
          events.push(["close", name, isImplied]);
        },
        ontext(data) {
          const last = events.at(-1);
          if (last?.[0] === "text") last[1] += data;
          else events.push(["text", data]);
        },
      },
      options,
    ).end(input);
    return JSON.stringify(events);
  };

  // A description of the first difference, or of the error thrown, if any
  const difference = (input, options) => {
    let expected;
    let actual;
    try {
      const upstreamOptions = { decodeEntities: false, ...options };
      expected = JSON.stringify(
        simplify(htmlparser2.parseDocument(input, upstreamOptions).children),
      );
      actual = JSON.stringify(simplify(lib.parse(input, options), true));
      if (expected == actual) {
        expected = parserEvents(htmlparser2.Parser, input, upstreamOptions);
        actual = parserEvents(lib.Parser, input, options);
      }
    } catch (error) {
      return { threw: true, message: `  threw ${error.stack}` };
    }
    if (expected != actual) {
      return {
        threw: false,
        message: `  htmlparser2 ${expected}\n  lite        ${actual}`,
      };
    }
  };

  // Removes the markup of the intended differences (see "Differences from
  // htmlparser2 12" in README.md) from the input, which both parsers then get,
  // so that any difference left is unexpected
  const RAW_TEXT =
    /^(script|style|title|textarea|xmp|iframe|noembed|noframes)$/i;
  const withoutIntended = (input, options) => {
    // In XML, "</" followed by "/" is text
    if (options.xmlMode) return input.replace(/<(?=\/[ \t\n\f\r]*\/)/g, "&lt;");
    if (options.lowerCaseTags !== false) return input;
    // The end tag that ends the text of <style> etc. closes it whatever the
    // case of the names: give such an end tag the case of the element's name,
    // where this library closes the element, and only it, with the end tag
    const closed = new Map();
    const parser = new lib.Parser(
      {
        onclosetag(name) {
          const start = parser.startIndex;
          // null if this token closed more than one element
          closed.set(start, closed.has(start) ? null : name);
        },
      },
      options,
    );
    parser.end(input);
    let output = input;
    for (const [start, name] of [...closed].reverse()) {
      if (name == null) continue;
      if (!RAW_TEXT.test(name) || !input.startsWith("</", start)) continue;
      const index = start + 2;
      const endName = input.slice(index, index + name.length);
      if (endName != name && endName.toLowerCase() == name.toLowerCase()) {
        output =
          output.slice(0, index) + name + output.slice(index + name.length);
      }
    }
    return output;
  };

  // An exception on the original input must survive normalization.
  const compare = (input, options) => {
    const original = difference(input, options);
    const compared = original?.threw ? input : withoutIntended(input, options);
    const unexpected =
      compared == input ? original : difference(compared, options);
    return { original, unexpected };
  };

  return { OPTIONS, generate, difference, withoutIntended, compare };
};
