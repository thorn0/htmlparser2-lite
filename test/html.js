const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const htmlparser = require("../dist/htmlparser2-lite");
const { random, randomTokens } = require("../fuzz/random.js");

const { parse, serialize, Parser } = htmlparser;

const roundTrip = (html, options, serializerOptions) =>
  serialize(parse(html, options), serializerOptions);

// Compact representation of the DOM: [type, name or data, children]
const tree = (nodes) =>
  nodes.map((node) =>
    node.children
      ? [node.type, node.name, tree(node.children)]
      : [node.type, node.name ?? node.data],
  );

const CALLBACKS = [
  "onopentag",
  "onclosetag",
  "ontext",
  "oncomment",
  "oncdatastart",
  "oncdataend",
  "onprocessinginstruction",
  "onend",
];

const events = (html, options) => {
  const log = [];
  const handler = {};
  for (const name of CALLBACKS) {
    handler[name] = (...args) =>
      log.push([name.slice(2), ...args.filter((arg) => arg !== undefined)]);
  }
  new Parser(handler, options).end(html);
  return log;
};

// Decodes for HTML mode without a DOM
const decodeAmp = (text) => text.replaceAll("&amp;", "&");

describe("implied end tags", () => {
  for (const [html, expected] of [
    [
      "<head><title>x</title><body>y",
      "<head><title>x</title></head><body>y</body>",
    ],
    ["<p>a<div>b</div>", "<p>a</p><div>b</div>"],
    ["<p>a<p>b", "<p>a</p><p>b</p>"],
    ["<p>a<h2>b</h2>", "<p>a</p><h2>b</h2>"],
    ["<p>a<ul><li>b</ul>", "<p>a</p><ul><li>b</li></ul>"],
    ["<ul><li>a<li>b</ul>", "<ul><li>a</li><li>b</li></ul>"],
    ["<dl><dt>a<dd>b<dt>c</dl>", "<dl><dt>a</dt><dd>b</dd><dt>c</dt></dl>"],
    [
      "<table><tr><td>a<td>b<tr><th>c</table>",
      "<table><tr><td>a</td><td>b</td></tr><tr><th>c</th></tr></table>",
    ],
    [
      "<table><thead><tr><td>a</td></tr><tbody><tr><td>b</table>",
      "<table><thead><tr><td>a</td></tr></thead><tbody><tr><td>b</td></tr></tbody></table>",
    ],
    // Closing the current element can make its parent the current one to
    // close
    [
      "<table><thead><tr><td>a<tbody><tr><td>b</table>",
      "<table><thead><tr><td>a</td></tr></thead><tbody><tr><td>b</td></tr></tbody></table>",
    ],
    // Only the current element can be closed implicitly
    ["<p><b>a<div>b", "<p><b>a<div>b</div></b></p>"],
    ["<p>a<h1>b<h2>c", "<p>a</p><h1>b</h1><h2>c</h2>"],
    ["<td>a<th>b", "<td>a</td><th>b</th>"],
    // A <form> in another one is ignored
    [
      "<form a><div><form b><input></form>c",
      "<form a><div><input></div></form>c",
    ],
    [
      "<select><option>a<option>b<optgroup><option>c</select>",
      "<select><option>a</option><option>b</option><optgroup><option>c</option></optgroup></select>",
    ],
    [
      "<select><output>a<output>b",
      "<select></select><output>a<output>b</output></output>",
    ],
    [
      "<ruby>a<rt>b<rp>c<rt>d</ruby>",
      "<ruby>a<rt>b</rt><rp>c</rp><rt>d</rt></ruby>",
    ],
  ]) {
    test(html, () => assert.equal(roundTrip(html), expected));
  }

  test("not in XML mode", () => {
    assert.equal(
      roundTrip("<p>a<div>b</div></p>", { xmlMode: true }),
      "<p>a<div>b</div></p>",
    );
  });

  test("tag names are case-sensitive when not lowercased", () => {
    assert.equal(
      roundTrip("<P>a<DIV>b", { lowerCaseTags: false }),
      "<P>a<DIV>b</DIV></P>",
    );
  });
});

describe("end tags", () => {
  test("close intermediate elements", () => {
    assert.equal(
      roundTrip("<div><b><i>a</div>b"),
      "<div><b><i>a</i></b></div>b",
    );
  });

  test("an end tag must match the whole name of the current element", () => {
    assert.equal(roundTrip("<ab><a>x</ab>y"), "<ab><a>x</a></ab>y");
    assert.equal(roundTrip("<a>x</ab>y</a>z"), "<a>xy</a>z");
  });

  test("close the nearest matching ancestor across deep nesting", () => {
    const open = "<div>".repeat(80);
    const close = "</div>".repeat(80);
    assert.equal(
      roundTrip(`<section>${open}<section><b></section>x</section>y`),
      `<section>${open}<section><b></b></section>x${close}</section>y`,
    );
  });

  test("only XML skips ASCII whitespace right after </", () => {
    const markup = "<X>t</\t\n\f\r X>u";
    assert.equal(roundTrip(markup, { xmlMode: true }), "<X>t</X>u");
    assert.equal(roundTrip(markup), "<x>t<!--\t\n\f\r X-->u</x>");
  });

  test("unmatched ones are ignored", () => {
    assert.equal(roundTrip("a</b>c"), "ac");
    assert.deepEqual(tree(parse("a</b>c")), [["text", "ac"]]);
  });

  test("</p> and </br> create elements", () => {
    assert.equal(roundTrip("a</p>b</br>"), "a<p></p>b<br>");
    assert.equal(roundTrip("a</p>b</br>", { xmlMode: true }), "ab");
  });

  test("anything after the name is ignored", () => {
    assert.equal(roundTrip("<div>a</div foo='>'>b"), "<div>a</div>'>b");
    assert.equal(roundTrip("<div>a</div/>b"), "<div>a</div>b");
  });

  test("in HTML, a comment if not starting with a letter, except </>", () => {
    assert.deepEqual(tree(parse("<div>a</ div>b</1>c</>d")), [
      [
        "tag",
        "div",
        [
          ["text", "a"],
          ["comment", " div"],
          ["text", "b"],
          ["comment", "1"],
          ["text", "cd"],
        ],
      ],
    ]);
    assert.deepEqual(
      tree(parse("<div>a</ div>b</>c</!x>", { xmlMode: true })),
      [
        ["tag", "div", [["text", "a"]]],
        ["text", "b</>c"],
      ],
    );
  });

  test("names get the case of SVG ones in SVG", () => {
    assert.equal(
      roundTrip("<svg><clippath><lineargradient/></CLIPPATH></svg>"),
      "<svg><clipPath><linearGradient/></clipPath></svg>",
    );
    assert.equal(roundTrip("<clippath></clippath>"), "<clippath></clippath>");
  });

  test("<image> is <img> outside SVG and MathML", () => {
    assert.equal(
      roundTrip("<image><svg><image/></svg>"),
      "<img><svg><image/></svg>",
    );
  });
});

describe("void and self-closing elements", () => {
  test("void elements have no children", () => {
    assert.deepEqual(tree(parse("<br>a<img src=x>b<input>")), [
      ["tag", "br", []],
      ["text", "a"],
      ["tag", "img", []],
      ["text", "b"],
      ["tag", "input", []],
    ]);
  });

  test("the slash is ignored in HTML", () => {
    assert.equal(roundTrip("<div/>a"), "<div>a</div>");
    assert.equal(roundTrip("<br/>a"), "<br>a");
  });

  test("recognizeSelfClosing", () => {
    assert.equal(
      roundTrip("<div/>a<br/>", { recognizeSelfClosing: true }),
      "<div></div>a<br>",
    );
  });

  test("foreign content", () => {
    assert.equal(
      roundTrip("<svg><path/><g/></svg><div/>a"),
      "<svg><path/><g/></svg><div>a</div>",
    );
    assert.equal(
      roundTrip("<math><mi><b/>x</mi></math>"),
      "<math><mi><b>x</b></mi></math>",
    );
  });

  test("HTML inside <foreignObject>", () => {
    assert.deepEqual(
      tree(parse("<svg><foreignobject><div/>x</foreignObject><g/>y</svg>")),
      [
        [
          "tag",
          "svg",
          [
            ["tag", "foreignObject", [["tag", "div", [["text", "x"]]]]],
            ["tag", "g", []],
            ["text", "y"],
          ],
        ],
      ],
    );
    assert.equal(
      roundTrip('<svg><foreignObject><b c=""></b></foreignObject></svg>'),
      "<svg><foreignObject><b c></b></foreignObject></svg>",
    );
    // Names are case-sensitive when not lowercased, like in htmlparser2
    assert.equal(
      roundTrip("<svg><foreignobject><b/></foreignobject></svg>", {
        lowerCaseTags: false,
      }),
      "<svg><foreignobject><b/></foreignobject></svg>",
    );
    // <foreignObject> is only in SVG
    assert.deepEqual(tree(parse("<math><foreignobject><b/>x</math>")), [
      [
        "tag",
        "math",
        [
          [
            "tag",
            "foreignobject",
            [
              ["tag", "b", []],
              ["text", "x"],
            ],
          ],
        ],
      ],
    ]);
  });

  test("the foreign context of the self-closing element itself counts", () => {
    assert.deepEqual(tree(parse("<svg/><p>x")), [
      ["tag", "svg", []],
      ["tag", "p", [["text", "x"]]],
    ]);
    assert.deepEqual(tree(parse("<svg><title/><b/>x</svg>")), [
      ["tag", "svg", [["tag", "title", [["tag", "b", [["text", "x"]]]]]]],
    ]);
    // And it ends with it
    assert.deepEqual(tree(parse("<svg/><p/>x")), [
      ["tag", "svg", []],
      ["tag", "p", [["text", "x"]]],
    ]);
  });

  test("XML mode", () => {
    assert.equal(
      roundTrip("<a/><br>x</br><b / >", { xmlMode: true }, { xmlMode: true }),
      "<a/><br>x</br><b/>",
    );
  });

  test("an unquoted attribute value takes the slash", () => {
    assert.deepEqual(
      parse("<a href=/x/>b", { recognizeSelfClosing: true })[0].attribs,
      { href: "/x/" },
    );
    assert.equal(
      roundTrip("<a href=/x/>b", { recognizeSelfClosing: true }),
      '<a href="/x/">b</a>',
    );
  });

  test("only a slash after the last attribute closes the tag", () => {
    assert.equal(
      roundTrip(`<x /a="1>2"b / c=3>t</x><y d='4' / \t>u`, {
        recognizeSelfClosing: true,
      }),
      '<x a="1>2" b c="3">t</x><y d="4"></y>u',
    );
  });
});

describe("text-only elements", () => {
  test("script", () => {
    const html = '<script>if (a<b) x = "</div>" + "<!--";</script>c';
    assert.deepEqual(tree(parse(html)), [
      ["script", "script", [["text", 'if (a<b) x = "</div>" + "<!--";']]],
      ["text", "c"],
    ]);
    assert.equal(roundTrip(html), html);
  });

  test("style, case-insensitive end tag", () => {
    assert.deepEqual(tree(parse("<STYLE>a>b{}</sTyLe >c")), [
      ["style", "style", [["text", "a>b{}"]]],
      ["text", "c"],
    ]);
  });

  test("a slash in script text can precede the first closing tag", () => {
    const body = 'if (x < y) open("/a/b")';
    assert.deepEqual(tree(parse(`<script>${body}</ScRiPt >tail`)), [
      ["script", "script", [["text", body]]],
      ["text", "tail"],
    ]);
    assert.deepEqual(tree(parse(`<script>${body}`)), [
      ["script", "script", [["text", body]]],
    ]);
  });

  test("the end tag name ends with whitespace, / or >", () => {
    assert.deepEqual(tree(parse("<script>a</scripts>b</script/><i>")), [
      ["script", "script", [["text", "a</scripts>b"]]],
      ["tag", "i", []],
    ]);
  });

  test("end tag positions for text-only elements, including an incomplete end tag", () => {
    const log = [];
    const parser = new Parser(
      {
        onclosetag(name) {
          log.push([name, parser.startIndex, parser.endIndex]);
        },
      },
      { lowerCaseTags: false },
    );
    parser.end("<SCRIPT>a<b</sCRipt ><style></STYLE/><title>x</TITLE ");
    assert.deepEqual(log, [
      ["SCRIPT", 11, 20],
      ["style", 28, 36],
      ["title", 53, 52], // Implicit close at EOF
    ]);
  });

  test("the others", () => {
    for (const name of "xmp iframe noembed noframes title textarea".split(
      " ",
    )) {
      assert.deepEqual(tree(parse(`<${name}><b>&amp;</${name}>`)), [
        ["tag", name, [["text", "<b>&amp;"]]],
      ]);
    }
    assert.deepEqual(tree(parse("<plaintext>a</plaintext>b")), [
      ["tag", "plaintext", [["text", "a</plaintext>b"]]],
    ]);
  });

  test("the text of <title> and <textarea> is decoded", () => {
    assert.deepEqual(
      tree(
        parse(
          "<title>&amp;</title><textarea>&amp;</textarea><xmp>&amp;</xmp>",
          { decodeEntities: decodeAmp },
        ),
      ),
      [
        ["tag", "title", [["text", "&"]]],
        ["tag", "textarea", [["text", "&"]]],
        ["tag", "xmp", [["text", "&amp;"]]],
      ],
    );
  });

  test("unclosed", () => {
    assert.deepEqual(tree(parse("<script>a<b>c")), [
      ["script", "script", [["text", "a<b>c"]]],
    ]);
  });

  test("not with recognizeSelfClosing if self-closing", () => {
    assert.deepEqual(
      tree(parse("<script/><b>x</b>", { recognizeSelfClosing: true })),
      [
        ["script", "script", []],
        ["tag", "b", [["text", "x"]]],
      ],
    );
  });

  test("not in SVG and MathML", () => {
    assert.deepEqual(tree(parse("<svg><style><b/></style></svg>")), [
      ["tag", "svg", [["style", "style", [["tag", "b", []]]]]],
    ]);
    assert.deepEqual(
      tree(parse("<svg><desc><style><b/></style></desc></svg>")),
      [
        [
          "tag",
          "svg",
          [["tag", "desc", [["style", "style", [["text", "<b/>"]]]]]],
        ],
      ],
    );
  });

  test("the end tag that ends the text closes them whatever the case", () => {
    const options = { lowerCaseTags: false };
    assert.deepEqual(tree(parse("<STYLE>a</style><b>", options)), [
      ["tag", "STYLE", [["text", "a"]]],
      ["tag", "b", []],
    ]);
    // Otherwise, the comment would be inside, where it's text when parsed again
    assert.equal(
      roundTrip("<Script></SCRIPT><!--</Script><img>-->", options),
      "<Script></Script><!--</Script><img>-->",
    );
  });

  test("not in XML mode", () => {
    assert.deepEqual(
      tree(parse("<script><b>x</b></script>", { xmlMode: true })),
      [["tag", "script", [["tag", "b", [["text", "x"]]]]]],
    );
  });
});

describe("comments, CDATA, directives", () => {
  test("comments", () => {
    assert.deepEqual(tree(parse("<!----><!-- a -- b --><!-- c --!>")), [
      ["comment", ""],
      ["comment", " a -- b "],
      ["comment", " c "],
    ]);
  });

  test("only HTML drops a partial comment end at EOF", () => {
    for (const tail of ["-", "--", "--!"]) {
      const input = `<!--text${tail}`;
      assert.equal(parse(input)[0].data, "text");
      assert.equal(parse(input, { xmlMode: true })[0].data, "text" + tail);
    }
    assert.equal(parse("<!--text-!")[0].data, "text-!");
    assert.equal(parse("<!--text---!")[0].data, "text-");
  });

  test("<!--> and <!---> are empty comments in HTML", () => {
    assert.deepEqual(tree(parse("<!-->a<!--->b-->")), [
      ["comment", ""],
      ["text", "a"],
      ["comment", ""],
      ["text", "b-->"],
    ]);
    assert.deepEqual(tree(parse("<!-->a-->", { xmlMode: true })), [
      ["comment", ">a"],
    ]);
  });

  test("overlapping comment ends followed by CDATA and an instruction", () => {
    const log = [];
    const parser = new Parser(
      Object.fromEntries(
        CALLBACKS.map((name) => [
          name,
          (...args) =>
            log.push([name, parser.startIndex, parser.endIndex, ...args]),
        ]),
      ),
      { xmlMode: true },
    );
    parser.end("<!--a--b---!><![CDATA[x]]><?pi?>");
    assert.deepEqual(log, [
      ["oncomment", 0, 12, "a--b-"],
      ["oncdatastart", 13, 25],
      ["ontext", 22, 22, "x"],
      ["oncdataend", 13, 25],
      ["onprocessinginstruction", 26, 31, "?pi", "?pi?"],
      ["onend", 32, 31],
    ]);
  });

  test("a leading > or -> in an XML declaration is part of its data", () => {
    assert.deepEqual(events("<!->ab><!>cd><?pi >?>", { xmlMode: true }), [
      ["processinginstruction", "!->ab", "!->ab"],
      ["processinginstruction", "!>cd", "!>cd"],
      ["processinginstruction", "?pi", "?pi >?"],
      ["end"],
    ]);
  });

  test("other <! and <? are comments in HTML", () => {
    assert.deepEqual(tree(parse("<!><!-a><!doc><?xml a?>")), [
      ["comment", ""],
      ["comment", "-a"],
      ["comment", "doc"],
      ["comment", "?xml a?"],
    ]);
  });

  test("CDATA is a comment in HTML", () => {
    assert.deepEqual(tree(parse("<![CDATA[a<b]]><![CDATA[]]><![CDATA[x]]")), [
      ["comment", "[CDATA[a<b]]"],
      ["comment", "[CDATA[]]"],
      ["comment", "[CDATA[x]]"],
    ]);
  });

  test("CDATA is text in SVG and MathML", () => {
    assert.deepEqual(tree(parse("<svg>a<![CDATA[<b>]]></svg>")), [
      ["tag", "svg", [["text", "a<b>"]]],
    ]);
  });

  test("CDATA in XML", () => {
    const [cdata] = parse("<![CDATA[a<b]]>", { xmlMode: true });
    assert.deepEqual(tree([cdata]), [["cdata", undefined, [["text", "a<b"]]]]);
    assert.equal(cdata.children[0].parent, cdata);
    assert.equal(serialize(cdata), "<![CDATA[a<b]]>");
    assert.deepEqual(tree(parse("<![CDATA[x]]>", { recognizeCDATA: true })), [
      ["cdata", undefined, [["text", "x"]]],
    ]);
  });

  test("directives", () => {
    const directives = (html, options) =>
      parse(html, options).map(({ name, data }) => [name, data]);
    assert.deepEqual(directives("<!DOCTYPE html><!doctypehtml>"), [
      ["!doctype", "!DOCTYPE html"],
      ["!doctype", "!doctypehtml"],
    ]);
    assert.equal(roundTrip("<!DOCTYPE html>"), "<!DOCTYPE html>");
    assert.deepEqual(
      directives('<!DocType html PUBLIC "example">', { lowerCaseTags: false }),
      [["!DocType", '!DocType html PUBLIC "example"']],
    );
    assert.deepEqual(
      directives("<?pi/path?><!Name\u2003value>", { xmlMode: true }),
      [
        ["?pi", "?pi/path?"],
        ["!Name", "!Name\u2003value"],
      ],
    );
    assert.deepEqual(
      directives('<?xml version="1.0"?><!DOCTYPE x><?a >?>', { xmlMode: true }),
      [
        ["?xml", '?xml version="1.0"?'],
        ["!DOCTYPE", "!DOCTYPE x"],
        ["?a", "?a >?"],
      ],
    );
    const xml = '<?xml version="1.0"?><a/>';
    assert.equal(roundTrip(xml, { xmlMode: true }, { xmlMode: true }), xml);
  });
});

describe("HTML inside SVG and MathML", () => {
  for (const [root, name] of [
    ["svg", "foreignObject"],
    ["svg", "desc"],
    ["svg", "title"],
    ["math", "mi"],
    ["math", "mo"],
    ["math", "mn"],
    ["math", "ms"],
    ["math", "mtext"],
    ["math", "annotation-xml"],
  ]) {
    test(`<${name}>`, () => {
      const html = `<${root}><${name}><style><b/></style><![CDATA[x]]><i/>y<image/><u></u>`;
      assert.deepEqual(tree(parse(html)), [
        [
          "tag",
          root,
          [
            [
              "tag",
              name,
              [
                ["style", "style", [["text", "<b/>"]]],
                ["comment", "[CDATA[x]]"],
                [
                  "tag",
                  "i",
                  [
                    ["text", "y"],
                    ["tag", "img", []],
                    ["tag", "u", []],
                  ],
                ],
              ],
            ],
          ],
        ],
      ]);
      assert.equal(
        roundTrip(html),
        `<${root}><${name}><style><b/></style><!--[CDATA[x]]--><i>y<img><u></u></i></${name}></${root}>`,
      );
    });
  }
});

test("unmatched < characters stay in the text around adjacent tags", () => {
  assert.deepEqual(events("<<<a:b id-1=x></a:b><br><"), [
    ["text", "<<"],
    ["opentag", "a:b", { "id-1": "x" }, false],
    ["closetag", "a:b", false],
    ["opentag", "br", {}, false],
    ["closetag", "br", true],
    ["text", "<"],
    ["end"],
  ]);
});

describe("attributes", () => {
  test("vertical tab and non-breaking space are part of the tag name", () => {
    const [tag] = parse("<a\vb\u00a0c\fd>");
    assert.equal(tag.name, "a\vb\u00a0c");
    assert.deepEqual(tag.attribs, { d: "" });
  });

  test("quoting and spacing", () => {
    assert.deepEqual(parse(`<a b = "1" c='2'd=3 e f=>`)[0].attribs, {
      b: "1",
      c: "2",
      d: "3",
      e: "",
      f: "",
    });
  });

  test("the first one wins", () => {
    assert.deepEqual(parse("<a b=1 B=2 b=3>")[0].attribs, { b: "1" });
    assert.deepEqual(
      parse("<a b=1 B=2 b=3>", { lowerCaseAttributeNames: false })[0].attribs,
      { b: "1", B: "2" },
    );
  });

  test("names of Object.prototype properties", () => {
    assert.deepEqual(
      { ...parse("<a constructor=1 toString=2>")[0].attribs },
      { constructor: "1", tostring: "2" },
    );
  });

  test("only ASCII whitespace separates attributes", () => {
    assert.deepEqual(parse("<a b=c d e=f>")[0].attribs, {
      b: "c d e=f",
    });
  });

  test("names starting with = aren't serialized as values", () => {
    const [a] = parse("<a b/ =c/ =d=1>");
    assert.deepEqual(a.attribs, { b: "", "=c": "", "=d": "1" });
    assert.equal(serialize(a), '<a b /=c /=d="1"></a>');
    assert.deepEqual(parse(serialize(a))[0].attribs, a.attribs);
  });

  test("quotes are escaped when serializing", () => {
    assert.equal(roundTrip(`<a b='"' c>`), '<a b="&quot;" c></a>');
    assert.equal(
      roundTrip(`<a c>`, { xmlMode: true }, { xmlMode: true }),
      '<a c=""/>',
    );
  });
});

describe("the end of the input", () => {
  for (const [html, expected] of [
    ["a<div>b<span", "a<div>b</div>"],
    ['a<div title="b', "a"],
    ["<div>a</div", "<div>a</div>"],
    ["a</br", "a"],
    ["a<!DOCTYPE html", "a"],
    ["a<!DOC", "a<!--DOC-->"],
    ["a<?xml", "a<!--?xml-->"],
    ["a<", "a&lt;"],
    ["a</", "a&lt;/"],
    ["a</ b", "a<!-- b-->"],
    ["a<!--b", "a<!--b-->"],
    // Possibly the start of "--!>"
    ["a<!--b--!", "a<!--b-->"],
    ["a<!--b-", "a<!--b-->"],
    ["a<![CDATA[b", "a<!--[CDATA[b-->"],
  ]) {
    test(JSON.stringify(html), () => assert.equal(roundTrip(html), expected));
  }

  for (const [xml, expected] of [
    ["a<?xml", "a"],
    ["a<?xml?", "a"],
    ["a<!DOCTYPE x", "a"],
    ["a<!->", "a"],
    ["a<!--b--!", "a<!--b--!-->"],
    ["a<![CDATA[b", "a<![CDATA[b]]>"],
  ]) {
    test(`${JSON.stringify(xml)} in XML`, () =>
      assert.equal(roundTrip(xml, { xmlMode: true }), expected));
  }

  test("unterminated start tag emits no events", () => {
    assert.deepEqual(events("<a><b c"), [
      ["opentag", "a", {}, false],
      ["closetag", "a", true],
      ["end"],
    ]);
  });
});

// Unofficially, for code migrating from htmlparser2-20kb: the types allow
// only strings
test("null and undefined markup are parsed as empty", () => {
  for (const markup of [null, undefined]) {
    assert.deepEqual(parse(markup), []);
    assert.deepEqual(events(markup), [["end"]]);
  }
});

test("short plain text stays intact unless options change it", () => {
  const input = "a  &amp; b";
  assert.deepEqual(tree(parse(input)), [["text", input]]);
  const [node] = parse(input, {
    normalizeWhitespace: true,
    decodeEntities: decodeAmp,
    withStartIndices: true,
    withEndIndices: true,
  });
  assert.equal(node.data, "a & b");
  assert.deepEqual([node.startIndex, node.endIndex], [0, input.length - 1]);
});

test("closing a child restores the previous sibling at each level", () => {
  const [p, tail] = parse("<p>a<b>b</b>c</p>d");
  const [a, b, c] = p.children;
  assert.equal(a.next, b);
  assert.equal(b.prev, a);
  assert.equal(b.children[0].parent, b);
  assert.equal(b.children[0].prev, null);
  assert.equal(b.next, c);
  assert.equal(c.prev, b);
  assert.equal(c.parent, p);
  assert.equal(p.next, tail);
  assert.equal(tail.prev, p);
  assert.equal(tail.parent, null);
});

describe("decodeEntities", () => {
  const xml = { xmlMode: true, decodeEntities: true };

  test("XML mode: XML entities and numeric references, only terminated ones", () => {
    const [a] = parse(
      '<a b="&quot;&#x41;&apos;">&lt;&amp;&#65;&#x1F600;&AMP;&amp &#0;&#xD800;&#1114112;</a>',
      xml,
    );
    assert.deepEqual(a.attribs, { b: `"A'` });
    assert.equal(a.children[0].data, "<&A😀&AMP;&amp ���");
    // Surrogates and code points past U+10FFFF aren't characters
    const codePoints = [
      0xd7ff, 0xd800, 0xdbff, 0xdc00, 0xdfff, 0xe000, 0x10ffff, 0x110000,
    ];
    const [text] = parse(
      codePoints.map((n) => `&#x${n.toString(16)};`).join(""),
      xml,
    );
    assert.equal(
      text.data,
      String.fromCodePoint(
        0xd7ff,
        0xfffd,
        0xfffd,
        0xfffd,
        0xfffd,
        0xe000,
        0x10ffff,
        0xfffd,
      ),
    );
    // Malformed, adjacent, overflow, and Object.prototype-like references
    const [edge] = parse(
      "&#;&#x;&#X;&#12a;&#-1;&#+1;&#000065;&#99999999999999999999;&#123&amp;&#x12&gt;&toString;&amp",
      xml,
    );
    assert.equal(
      edge.data,
      "&#;&#x;&#X;&#12a;&#-1;&#+1;A\uFFFD&#123&&#x12>&toString;&amp",
    );
  });

  test("XML leaves partial numeric references at the end of text intact", () => {
    for (const tail of ["&#", "&#65", "&#x", "&#X41"]) {
      const [text] = parse("&#X41;" + tail, xml);
      assert.equal(text.data, "A" + tail);
    }
  });

  test("HTML mode needs a DOM or a function", () => {
    assert.throws(() => parse("a", { decodeEntities: true }), /needs a DOM/);
  });

  test("HTML mode caches decoded references across parses with a size cap", () => {
    const { decodeHTML, decodeHTMLAttribute } = require("entities");
    let calls = 0;
    globalThis.document = {
      implementation: {
        createHTMLDocument: () => ({
          createElement: () => ({
            firstChild: null,
            textContent: "",
            set innerHTML(html) {
              calls++;
              const [, attr] = /^<a title="([^"]*)">$/.exec(html) ?? [];
              if (attr != null) {
                this.firstChild = { title: decodeHTMLAttribute(attr) };
              } else {
                this.textContent = decodeHTML(html);
              }
            },
          }),
        }),
      },
    };
    try {
      const [a] = parse('<a title="&#65;&#x1F600;">&#X41;&#128512;</a>', {
        decodeEntities: true,
      });
      assert.equal(a.attribs.title, "A😀");
      assert.equal(a.children[0].data, "A😀");
      assert.equal(calls, 0);
      const html = '<a href="?a=1&copy=2">&amp;&lt;&copy=2</a>';
      const expected = parse(html, {
        decodeEntities: (text, inAttribute) =>
          inAttribute ? decodeHTMLAttribute(text) : decodeHTML(text),
      });
      assert.deepEqual(parse(html, { decodeEntities: true }), expected);
      const firstCalls = calls;
      assert.ok(firstCalls > 0);
      // Repeated parses reuse the cached entries without touching innerHTML.
      for (let i = 0; i < 10; i++) {
        assert.deepEqual(parse(html, { decodeEntities: true }), expected);
      }
      assert.equal(calls, firstCalls);
      // After exceeding the cache cap, the cache clears and keeps decoding.
      const many = Array.from({ length: 4100 }, (_, i) => `&u${i};`).join("");
      const [text] = parse(many, { decodeEntities: true });
      assert.equal(text.data, many);
      const afterOverflow = calls;
      assert.deepEqual(parse(html, { decodeEntities: true }), expected);
      assert.equal(calls, afterOverflow + firstCalls);
      assert.deepEqual(parse(html, { decodeEntities: true }), expected);
      assert.equal(calls, afterOverflow + firstCalls);
    } finally {
      delete globalThis.document;
    }
    assert.throws(() => parse("a", { decodeEntities: true }), /needs a DOM/);
  });

  test("a function decodes text and attribute values", () => {
    const calls = [];
    const decode = (text, inAttribute) => {
      calls.push([text, inAttribute]);
      return text.toUpperCase();
    };
    const [p] = parse(
      '<p a="&x" b="y">&t<!--&c--><![CDATA[&d]]><script>&s</script><style>&st</style><xmp>&xm</xmp>&u</p>',
      { decodeEntities: decode, recognizeCDATA: true },
    );
    assert.deepEqual(calls, [
      ["&x", true],
      ["&t", false],
      ["&u", false],
    ]);
    assert.deepEqual(p.attribs, { a: "&X", b: "y" });
    assert.deepEqual(tree(p.children), [
      ["text", "&T"],
      ["comment", "&c"],
      ["cdata", undefined, [["text", "&d"]]],
      ["script", "script", [["text", "&s"]]],
      ["style", "style", [["text", "&st"]]],
      ["tag", "xmp", [["text", "&xm"]]],
      ["text", "&U"],
    ]);
  });

  test("later references are decoded after plain text and CDATA", () => {
    const [, , p] = parse(
      'plain<![CDATA[text]]><p a="a&amp;b">c&amp;d</p>',
      xml,
    );
    assert.equal(p.attribs.a, "a&b");
    assert.equal(p.children[0].data, "c&d");
  });

  test("serialize encodes & for decoded DOMs", () => {
    const html = '<a b="&amp;lt;&quot;">&amp;lt; &lt;</a>';
    const dom = parse(html, xml);
    assert.equal(dom[0].children[0].data, "&lt; <");
    assert.equal(serialize(dom, { decodeEntities: true }), html);
  });

  test("raw text isn't decoded or encoded, except in XML", () => {
    const html = { decodeEntities: decodeAmp };
    const serialized = { decodeEntities: true };
    for (const markup of [
      "<xmp>&amp;lt;</xmp>",
      // Also inside foreign content, like when parsing
      "<svg><style>&amp;</style></svg>",
    ]) {
      assert.equal(roundTrip(markup, html, serialized), markup);
    }
    // Element names are case-insensitive
    const markup = "<SCRIPT>&amp;</SCRIPT>";
    assert.equal(
      roundTrip(markup, { ...html, lowerCaseTags: false }, serialized),
      markup,
    );
    // "foreign" output is HTML too, and HTML is back after integration points
    const foreign =
      "<svg><foreignObject><script>&amp;</script></foreignObject></svg>";
    assert.equal(
      roundTrip(
        foreign,
        { ...html, lowerCaseTags: false },
        { ...serialized, xmlMode: "foreign" },
      ),
      foreign,
    );
    assert.equal(
      roundTrip("<script>&amp;lt;</script>", xml, xml),
      "<script>&amp;lt;</script>",
    );
  });

  test("serialize: decoded < in attributes and ]]> in text are encoded", () => {
    assert.equal(
      roundTrip('<a x="&lt;">]]&gt;</a>', xml, xml),
      '<a x="&lt;">]]&gt;</a>',
    );
  });
});

describe("options", () => {
  const indices = (nodes) =>
    nodes.map((node) => [
      node.name ?? node.data,
      node.startIndex,
      node.endIndex,
      ...(node.children ? [indices(node.children)] : []),
    ]);

  test("lowerCaseTags", () => {
    assert.deepEqual(tree(parse("<DIV><Br></DIV>")), [
      ["tag", "div", [["tag", "br", []]]],
    ]);
    assert.deepEqual(tree(parse("<DIV></DIV>", { xmlMode: true })), [
      ["tag", "DIV", []],
    ]);
    assert.deepEqual(
      tree(parse("<DIV></DIV>", { xmlMode: true, lowerCaseTags: true })),
      [["tag", "div", []]],
    );
  });

  test("normalizeWhitespace", () => {
    assert.deepEqual(
      tree(parse("<p> a \n\t b </p>  \n", { normalizeWhitespace: true })),
      [
        ["tag", "p", [["text", " a b "]]],
        ["text", " "],
      ],
    );
  });

  test("normalizeWhitespace handles single characters, pairs and longer text", () => {
    const spaces =
      " \t\n\v\f\r\u00a0\u1680\u2007\u2028\u2029\u202f\u205f\u3000\ufeff";
    for (const char of spaces + "\u0085\u200b\u0000α😀") {
      for (const input of [char, "\r" + char, char + "x", "a " + char + " b"]) {
        const [node] = parse(input, { normalizeWhitespace: true });
        assert.equal(node.data, input.replace(/\s+/g, " "));
      }
    }
  });

  test("normalizeWhitespace preserves empty text from a custom decoder", () => {
    const [node] = parse("&empty;", {
      normalizeWhitespace: true,
      decodeEntities: () => "",
    });
    assert.equal(node.data, "");
  });

  test("removeComments", () => {
    const options = { removeComments: true };
    // Also the markup parsed as comments in HTML
    assert.deepEqual(
      tree(
        parse("<p>a<!--x-->b<?y?>c</ z><!w>d<![CDATA[v]]>e<!---->", options),
      ),
      [["tag", "p", [["text", "abcde"]]]],
    );
    // Directives and CDATA stay
    assert.deepEqual(
      tree(parse("<!DOCTYPE html><!--x-->a<svg>b<!--y--><![CDATA[c]]>", options)),
      [
        ["directive", "!doctype"],
        ["text", "a"],
        ["tag", "svg", [["text", "bc"]]],
      ],
    );
    assert.deepEqual(
      tree(
        parse("<?x?><!--y-->b<!--z--><![CDATA[c]]>d", {
          ...options,
          xmlMode: true,
        }),
      ),
      [
        ["directive", "?x"],
        ["text", "b"],
        ["cdata", undefined, [["text", "c"]]],
        ["text", "d"],
      ],
    );
    assert.deepEqual(
      tree(parse("a <!--x--> \n b", { ...options, normalizeWhitespace: true })),
      [["text", "a b"]],
    );
    // Each part of the text is decoded on its own
    assert.deepEqual(
      tree(
        parse("&amp;am<!--x-->p;", { ...options, decodeEntities: decodeAmp }),
      ),
      [["text", "&amp;"]],
    );
    // The option is for parse, Parser still calls oncomment
    assert.deepEqual(events("a<!--x-->b", options), [
      ["text", "a"],
      ["comment", "x"],
      ["text", "b"],
      ["end"],
    ]);
  });

  test("removeComments: the text node spans the comments inside it", () => {
    const options = {
      removeComments: true,
      withStartIndices: true,
      withEndIndices: true,
    };
    assert.deepEqual(indices(parse("<p>a<!--x-->b<!--y--></p>", options)), [
      ["p", 0, 24, [["ab", 3, 12]]],
    ]);
  });

  test("removeDirectives", () => {
    const options = { removeDirectives: true };
    const xml = { ...options, xmlMode: true };
    assert.deepEqual(
      tree(
        parse(
          '<?xml version="1.0"?><!DOCTYPE r><r>a<?pi x?>b<!decl>c<!--d--><![CDATA[e]]></r>',
          xml,
        ),
      ),
      [
        [
          "tag",
          "r",
          [
            ["text", "abc"],
            ["comment", "d"],
            ["cdata", undefined, [["text", "e"]]],
          ],
        ],
      ],
    );
    assert.deepEqual(
      tree(parse("a<!DOCTYPE html>b<?pi?><!decl><!--c-->", options)),
      [
        ["text", "ab"],
        ["comment", "?pi?"],
        ["comment", "decl"],
        ["comment", "c"],
      ],
    );
    assert.deepEqual(
      tree(parse("a <?pi?> \n b", { ...xml, normalizeWhitespace: true })),
      [["text", "a b"]],
    );
    // Both complete references decode. The one split by the directive stays.
    assert.deepEqual(
      tree(parse("&lt;&am<?pi?>p;&gt;", { ...xml, decodeEntities: true })),
      [["text", "<&amp;>"]],
    );
    assert.deepEqual(events("a<?pi x?><!decl>b", xml), [
      ["text", "a"],
      ["processinginstruction", "?pi", "?pi x?"],
      ["processinginstruction", "!decl", "!decl"],
      ["text", "b"],
      ["end"],
    ]);
    assert.deepEqual(events("<!DOCTYPE html><?pi?>", options), [
      ["processinginstruction", "!doctype", "!DOCTYPE html"],
      ["comment", "?pi?"],
      ["end"],
    ]);
  });

  test("removeDirectives: the text node spans the directives inside it", () => {
    const options = {
      xmlMode: true,
      removeDirectives: true,
      withStartIndices: true,
      withEndIndices: true,
    };
    assert.deepEqual(indices(parse("<p><?x?>a<!x>b<?y?></p>", options)), [
      ["p", 0, 22, [["ab", 8, 13]]],
    ]);
  });

  test("removeComments and removeDirectives together", () => {
    const options = { removeComments: true, removeDirectives: true };
    for (const xmlMode of [false, true]) {
      assert.deepEqual(
        tree(
          parse("a<!DOCTYPE r>b<!--c--><?pi?>d<!decl>e", {
            ...options,
            xmlMode,
          }),
        ),
        [["text", "abde"]],
      );
    }
  });

  test("removeComments and removeDirectives: the DOM with those nodes removed, text joined", () => {
    const TOKENS = [
      "a",
      " ",
      "\n",
      "&amp;",
      "&am",
      "p;",
      "<!--x-->",
      "<!---->",
      "<!-->",
      "<?y>",
      "<?pi x?>",
      "</ z>",
      "<!w>",
      "<![CDATA[c]]>",
      "<!DOCTYPE html>",
      "</x>",
      "<p>",
      "</p>",
      "<b>",
      "</b>",
      "<br>",
      "<svg>",
      "</svg>",
      "<script>",
      "</script>",
    ];
    const optionSets = [
      {},
      { xmlMode: true },
      { recognizeCDATA: true },
      { normalizeWhitespace: true },
      { withStartIndices: true, withEndIndices: true },
      { decodeEntities: decodeAmp },
      {
        xmlMode: true,
        decodeEntities: true,
        normalizeWhitespace: true,
        withStartIndices: true,
        withEndIndices: true,
      },
    ];
    const removals = [
      { removeComments: true },
      { removeDirectives: true },
      { removeComments: true, removeDirectives: true },
    ];
    const plain = (nodes) =>
      nodes.map(({ parent, prev, next, children, ...node }) => ({
        ...node,
        ...(children && { children: plain(children) }),
      }));
    // Remove nodes from the unfiltered DOM and join adjacent text, including
    // runs of normalized whitespace at the join.
    const withoutRemoved = (nodes, options) => {
      const result = [];
      for (const node of nodes) {
        if (node.type == "comment" && options.removeComments) continue;
        if (node.type == "directive" && options.removeDirectives) continue;
        const prev = result.at(-1);
        if (node.type == "text" && prev?.type == "text") {
          prev.data +=
            options.normalizeWhitespace && prev.data.endsWith(" ")
              ? node.data.replace(/^ /, "")
              : node.data;
          if ("endIndex" in node) prev.endIndex = node.endIndex;
        } else {
          if (node.children) {
            node.children = withoutRemoved(node.children, options);
          }
          result.push(node);
        }
      }
      return result;
    };
    const next = random(1);
    for (const options of optionSets) {
      for (let i = 0; i < 500; i++) {
        const input = randomTokens(next, TOKENS, 12).join("");
        const dom = parse(input, options);
        for (const removal of removals) {
          const filtered = { ...options, ...removal };
          assert.deepEqual(
            plain(parse(input, filtered)),
            withoutRemoved(plain(dom), filtered),
            `${JSON.stringify(input)} ${JSON.stringify(filtered)}`,
          );
        }
      }
    }
  });

  test("indices: elements open at the end of the input end there", () => {
    const options = {
      xmlMode: true,
      withStartIndices: true,
      withEndIndices: true,
    };
    const [a] = parse('<a><b x="unterminated', options);
    assert.equal(a.endIndex, 20);
    assert.equal(parse("<a>text", options)[0].endIndex, 6);
  });

  test("indices: the text of CDATA", () => {
    const options = {
      xmlMode: true,
      withStartIndices: true,
      withEndIndices: true,
    };
    const [cdata] = parse("<![CDATA[xy]]>", options);
    assert.deepEqual([cdata.startIndex, cdata.endIndex], [0, 13]);
    assert.deepEqual(
      [cdata.children[0].startIndex, cdata.children[0].endIndex],
      [9, 10],
    );
  });

  test("withStartIndices and withEndIndices", () => {
    const html = "<!doctype html>a<p>b<!--c--><div>d</div>";
    assert.deepEqual(
      indices(parse(html, { withStartIndices: true, withEndIndices: true })),
      [
        ["!doctype", 0, 14],
        ["a", 15, 15],
        // Implicitly closed by <div>, so it ends right before it
        [
          "p",
          16,
          27,
          [
            ["b", 19, 19],
            ["c", 20, 27],
          ],
        ],
        ["div", 28, 39, [["d", 33, 33]]],
      ],
    );
  });
});

describe("Parser", () => {
  test("events", () => {
    assert.deepEqual(events("<a href=x>b</a><br><!--c-->"), [
      ["opentag", "a", { href: "x" }, false],
      ["text", "b"],
      ["closetag", "a", false],
      ["opentag", "br", {}, false],
      ["closetag", "br", true],
      ["comment", "c"],
      ["end"],
    ]);
  });

  test("stray </p> and </br> imply only the open tag in HTML", () => {
    const input = "</p></br></other>";
    assert.deepEqual(events(input), [
      ["opentag", "p", {}, true],
      ["closetag", "p", false],
      ["opentag", "br", {}, true],
      ["closetag", "br", false],
      ["end"],
    ]);
    assert.deepEqual(events(input, { xmlMode: true }), [["end"]]);
  });

  test("closes implied by start tags, ancestor end tags and EOF", () => {
    assert.deepEqual(events("<p><div><b><i></DIV><ul><li>"), [
      ["opentag", "p", {}, false],
      ["closetag", "p", true],
      ["opentag", "div", {}, false],
      ["opentag", "b", {}, false],
      ["opentag", "i", {}, false],
      ["closetag", "i", true],
      ["closetag", "b", true],
      ["closetag", "div", false],
      ["opentag", "ul", {}, false],
      ["opentag", "li", {}, false],
      ["closetag", "li", true],
      ["closetag", "ul", true],
      ["end"],
    ]);
  });

  test("only recognized self-closing tags imply an immediate close", () => {
    const input = "<x/><b></b></x>";
    assert.deepEqual(events(input), [
      ["opentag", "x", {}, false],
      ["opentag", "b", {}, false],
      ["closetag", "b", false],
      ["closetag", "x", false],
      ["end"],
    ]);
    for (const options of [{ recognizeSelfClosing: true }, { xmlMode: true }]) {
      assert.deepEqual(events(input, options), [
        ["opentag", "x", {}, false],
        ["closetag", "x", true],
        ["opentag", "b", {}, false],
        ["closetag", "b", false],
        ["end"],
      ]);
    }
    assert.deepEqual(events("<svg><path/></svg><math/>"), [
      ["opentag", "svg", {}, false],
      ["opentag", "path", {}, false],
      ["closetag", "path", true],
      ["closetag", "svg", false],
      ["opentag", "math", {}, false],
      ["closetag", "math", true],
      ["end"],
    ]);
  });

  test("explicit and implied closes of text-only elements", () => {
    assert.deepEqual(events("<script>x</SCRIPT ><style>y"), [
      ["opentag", "script", {}, false],
      ["text", "x"],
      ["closetag", "script", false],
      ["opentag", "style", {}, false],
      ["text", "y"],
      ["closetag", "style", true],
      ["end"],
    ]);
  });

  test("callbacks get exactly the arguments of the event", () => {
    const calls = [];
    const handler = {};
    for (const name of CALLBACKS) {
      handler[name] = (...args) => calls.push([name, args.length]);
    }
    new Parser(handler, { xmlMode: true }).end(
      "<a>t</a><!--c--><![CDATA[d]]><?pi?>",
    );
    assert.deepEqual(calls, [
      ["onopentag", 3],
      ["ontext", 1],
      ["onclosetag", 2],
      ["oncomment", 1],
      ["oncdatastart", 0],
      ["ontext", 1],
      ["oncdataend", 0],
      ["onprocessinginstruction", 2],
      ["onend", 0],
    ]);
  });

  test("callbacks are called on the handler", () => {
    const handler = {
      texts: [],
      ontext(text) {
        this.texts.push(text);
      },
    };
    new Parser(handler).end("a<b>c");
    assert.deepEqual(handler.texts, ["a", "c"]);
  });

  test("reentrancy", () => {
    const texts = [];
    new Parser({
      ontext(text) {
        texts.push(text, serialize(parse(`<i>${text}</i>`)));
      },
    }).end("a<b>c</b>d");
    assert.deepEqual(texts, [
      "a",
      "<i>a</i>",
      "c",
      "<i>c</i>",
      "d",
      "<i>d</i>",
    ]);
  });

  test("reentrancy in the middle of a tag and of raw text", () => {
    // Parses markup like the one being parsed, in the middle of it
    const parseMore = (text) => {
      parse(`<x a=1 b='2'><script>nested</SCRIPT ></x>`);
      parse(`<x a="1" c>`, { xmlMode: true });
      return text;
    };
    const html =
      '<a x="&1" y="&2" z=3><script>a</b></script><b c="&3">d</b></a>';
    const dom = parse(html, { decodeEntities: parseMore });
    assert.deepEqual(dom[0].attribs, { x: "&1", y: "&2", z: "3" });
    assert.equal(serialize(dom), roundTrip(html));
    const texts = [];
    const input = "a<b c=1>b<script>c</d></script>e</b>";
    let scriptEnd;
    const parser = new Parser({
      ontext(text) {
        texts.push(parseMore(text));
        // Also with the same parser
        if (text == "b") parser.end("<i>x</i>");
      },
      onclosetag(name) {
        if (name == "script")
          scriptEnd = input.slice(parser.startIndex, parser.endIndex + 1);
      },
    });
    parser.end(input);
    assert.deepEqual(texts, ["a", "b", "x", "c</d>", "e"]);
    assert.equal(scriptEnd, "</script>");
  });

  test("each end call parses its input separately", () => {
    const log = [];
    const parser = new Parser({
      onopentag: (name) => log.push(name),
      onclosetag: (name) => log.push(`/${name}`),
      onend: () => log.push("end"),
    });
    parser.end("<a>");
    parser.end("<b>");
    assert.deepEqual(log, ["a", "/a", "end", "b", "/b", "end"]);
  });

  test("indices of implicit closes and of the end of the input", () => {
    const log = [];
    const parser = new Parser({
      onclosetag: (name) =>
        log.push([name, parser.startIndex, parser.endIndex]),
      onend: () => log.push(["end", parser.startIndex, parser.endIndex]),
    });
    parser.end("<p>a<div>b");
    parser.end("");
    assert.deepEqual(log, [
      // The empty range right before the tag that closes it
      ["p", 4, 3],
      // The end of the input: its length, and one less
      ["div", 10, 9],
      ["end", 10, 9],
      ["end", 0, -1],
    ]);
  });

  test("text comes in one event up to the next markup", () => {
    assert.deepEqual(events("a < b <1 c</ d>e<svg>f<![CDATA[g]]>h"), [
      ["text", "a < b <1 c"],
      ["comment", " d"],
      ["text", "e"],
      ["opentag", "svg", {}, false],
      ["text", "f"],
      ["text", "g"],
      ["text", "h"],
      ["closetag", "svg", true],
      ["end"],
    ]);
  });
});

describe("linear time", () => {
  // Quadratic implementations take many seconds for these
  const fast = (name, f) =>
    test(name, () => {
      const start = performance.now();
      f(100000);
      assert.ok(performance.now() - start < 1000);
    });

  // Deeply nested elements (<div>, unlike e.g. <a> or <p>, isn't closed by
  // the same start tag)
  const nested = (n) => "<div>".repeat(n);

  test("the nested elements are nested", () => {
    assert.equal(roundTrip(nested(10)), nested(10) + "</div>".repeat(10));
  });

  for (const chunk of [
    "<!",
    "<?",
    "</a",
    "<a b",
    "<!--",
    "</ ",
    "<a b='",
    "< ",
  ]) {
    fast(`parse(${JSON.stringify(chunk)} * n)`, (n) => parse(chunk.repeat(n)));
  }
  fast("unmatched end tags in deeply nested elements", (n) =>
    parse(nested(n) + "</x>".repeat(n)),
  );
  fast("deeply nested elements with SVG names outside SVG", (n) =>
    parse("<clippath>".repeat(n) + "</clippath>".repeat(n)),
  );
  fast("normalizeWhitespace, text split by ignored end tags", (n) =>
    parse("a </x>".repeat(n), { normalizeWhitespace: true }),
  );
  fast("decodeXML, many ampersands before a semicolon", (n) =>
    parse("&".repeat(n) + ";", { xmlMode: true, decodeEntities: true }),
  );
  fast("remove(many nodes, dom)", (n) => {
    const dom = parse("<a></a><b></b>".repeat(n / 2));
    htmlparser.remove(htmlparser.findAll("a", dom), dom);
  });
  fast("remove(every other child)", (n) => {
    const dom = parse("<p>" + "<a></a><b></b>".repeat(n / 2));
    htmlparser.remove(htmlparser.findAll("a", dom));
  });
  fast("create(name, all children of an element)", (n) => {
    const [p] = parse("<p>" + "<a></a>".repeat(n));
    htmlparser.create("div", p.children);
  });
  fast("create(name, nested arrays)", (n) =>
    htmlparser.create(
      "div",
      Array.from({ length: n }, () => ["x"]),
    ),
  );
  fast("create(name, huge array)", (n) =>
    htmlparser.create(
      "div",
      Array.from({ length: n * 4 }, () => "x"),
    ),
  );
  fast("serialize(deeply nested elements)", (n) => serialize(parse(nested(n))));
  fast("serialize(a long name, many text children to escape)", (n) =>
    serialize(parse(`<${"x".repeat(n)}>` + "<1<!---->".repeat(n))),
  );
  fast("serialize(many nodes deep in the DOM with different parents)", (n) => {
    const dom = parse(nested(n / 2) + "<b><i></i></b>".repeat(n / 2));
    serialize(htmlparser.findAll("i", dom));
  });
});

test("normalizeWhitespace across text split by ignored end tags", () => {
  assert.deepEqual(
    tree(parse("a </x> b</x>  \n</x>c </x>", { normalizeWhitespace: true })),
    [["text", "a b c "]],
  );
});

describe("serialize", () => {
  test("foreign elements", () => {
    assert.equal(
      roundTrip("<svg><path></path><desc><div></div></desc></svg>"),
      "<svg><path/><desc><div></div></desc></svg>",
    );
    assert.equal(
      roundTrip("<svg><foreignObject><div></div></foreignObject></svg>", {
        lowerCaseTags: false,
      }),
      "<svg><foreignObject><div></div></foreignObject></svg>",
    );
  });

  test("elements with HTML content aren't self-closing", () => {
    assert.equal(
      roundTrip(
        "<svg><desc></desc><foreignObject></foreignObject><g></g></svg><math><mi></mi></math>",
      ),
      "<svg><desc></desc><foreignObject></foreignObject><g/></svg><math><mi></mi></math>",
    );
    // Otherwise, the elements after them would be in them when parsed again
    const html =
      "<svg><title></title><style><!--</style><img>--></style></svg>";
    assert.equal(roundTrip(html), html);
    // In XML, they are
    assert.equal(
      roundTrip("<svg><desc></desc></svg>", {}, { xmlMode: true }),
      "<svg><desc/></svg>",
    );
  });

  test("comments that would end early", () => {
    // In HTML, CDATA is a comment till "]]>", so it can contain "-->"
    assert.equal(
      roundTrip("<![CDATA[--><img src=x onerror=alert(1)>]]>"),
      "<!--[CDATA[--&gt;<img src=x onerror=alert(1)>]]-->",
    );
    const serialized = serialize(
      [">", "->", "a--!>b-->"].map((data) => ({ type: "comment", data })),
    );
    assert.equal(serialized, "<!--&gt;--><!---&gt;--><!--a--!&gt;b--&gt;-->");
    assert.deepEqual(tree(parse(serialized)), [
      ["comment", "&gt;"],
      ["comment", "-&gt;"],
      ["comment", "a--!&gt;b--&gt;"],
    ]);
    // In XML, "<!-->" doesn't end a comment
    const xml = { xmlMode: true };
    assert.equal(roundTrip("<!-->--><!--->-->", xml, xml), "<!-->--><!--->-->");
  });

  test("text in raw text elements isn't escaped", () => {
    const { create } = htmlparser;
    assert.equal(
      serialize([create("xmp", "a<b"), create("div", "a<b")]),
      "<xmp>a<b</xmp><div>a&lt;b</div>",
    );
    assert.equal(roundTrip("<style>a<b</style>"), "<style>a<b</style>");
  });

  test("raw text and attributes of the same script escape differently", () => {
    const [script] = parse('<SCRIPT title="a&b">a < b && b > c</SCRIPT>', {
      lowerCaseTags: false,
    });
    assert.equal(
      serialize(script, { decodeEntities: true }),
      '<SCRIPT title="a&amp;b">a < b && b > c</SCRIPT>',
    );
    assert.equal(
      serialize(script.children, { xmlMode: true, decodeEntities: true }),
      "a &lt; b &amp;&amp; b &gt; c",
    );
  });

  test("undecoded raw text isn't escaped in XML output either", () => {
    // Like with htmlparser2-20kb, e.g. for HTML with self-closing tags
    const markup =
      '<div><script>if (a<b) f("</p>")</script><x a="1"/>1 &lt; 2</div>';
    assert.equal(
      roundTrip(markup, { recognizeSelfClosing: true }, { xmlMode: true }),
      markup,
    );
  });

  test("text is escaped in SVG and MathML, where it isn't raw", () => {
    // CDATA is text there
    const html =
      "<svg><style><![CDATA[</style><script>alert(1)</script>]]></style></svg>";
    const options = { recognizeSelfClosing: true };
    const escaped =
      "<svg><style>&lt;/style>&lt;script>alert(1)&lt;/script></style></svg>";
    for (const xmlMode of [false, true]) {
      assert.equal(roundTrip(html, options, { xmlMode }), escaped);
    }
    assert.equal(htmlparser.findOne("script", parse(escaped, options)), null);
    // HTML inside elements like <foreignObject>
    const foreign = "<svg><desc><script>a<b</script></desc></svg>";
    assert.equal(roundTrip(foreign, options, { xmlMode: true }), foreign);
  });

  test("parts of a DOM are written like in the whole DOM", () => {
    const dom = parse(
      "<svg><g><style><![CDATA[a<b]]></style><circle r=1></circle></g>" +
        "<desc><script>a<b</script><br></desc></svg>",
    );
    const { findOne } = htmlparser;
    const [svg] = dom;
    for (const xmlMode of [false, true]) {
      assert.equal(
        serialize(svg.children[0].children, { xmlMode }),
        '<style>a&lt;b</style><circle r="1"/>',
      );
      assert.equal(
        serialize(findOne("script", dom), { xmlMode }),
        "<script>a<b</script>",
      );
    }
    assert.equal(serialize(findOne("br", dom)), "<br>");
    assert.equal(serialize(findOne("br", dom), { xmlMode: "foreign" }), "<br>");
  });

  test("single node", () => {
    const [div] = parse("<div>a</div>");
    assert.equal(serialize(div), "<div>a</div>");
  });

  test("<noscript> text is escaped, <SCRIPT> text isn't, root nodes are ignored", () => {
    const { create } = htmlparser;
    assert.equal(
      serialize([create("noscript", "a<b"), create("SCRIPT", "a<b")]),
      "<noscript>a&lt;b</noscript><SCRIPT>a<b</SCRIPT>",
    );
    assert.equal(serialize({ type: "root", children: parse("<a>") }), "");
  });
});

describe("DOM utilities", () => {
  test("filterNodes", () => {
    const dom = parse("<a>1<b>2</b></a><c>3</c>");
    const isText = (node) => node.type === "text";
    assert.deepEqual(
      htmlparser.filterNodes(isText, dom).map((node) => node.data),
      ["1", "2", "3"],
    );
    assert.deepEqual(
      htmlparser.filterNodes(isText, dom, 2).map((node) => node.data),
      ["1", "2"],
    );
    assert.deepEqual(
      htmlparser.filterNodes(isText, dom[0]).map((node) => node.data),
      ["1", "2"],
    );
  });

  test("findOne and findAll skip non-tags", () => {
    const dom = parse("<a><!--b--><b>x</b></a><b></b>", { xmlMode: true });
    assert.equal(htmlparser.findOne("c", dom), null);
    assert.equal(htmlparser.findAll("b", dom).length, 2);
    assert.equal(
      htmlparser.findOne((el) => el.name === "b", dom),
      dom[0].children[1],
    );
  });

  test("append and prepend", () => {
    const dom = parse("<p><a></a><c></c></p>");
    const [a, c] = dom[0].children;
    htmlparser.append(a, htmlparser.create("b"));
    htmlparser.prepend(a, htmlparser.create("x"));
    htmlparser.append(c, htmlparser.create("d"));
    assert.equal(serialize(dom), "<p><x></x><a></a><b></b><c></c><d></d></p>");
    const children = dom[0].children;
    children.forEach((child, i) => {
      assert.equal(child.parent, dom[0]);
      assert.equal(child.prev, children[i - 1] || null);
      assert.equal(child.next ?? null, children[i + 1] || null);
    });
  });

  test("remove many nodes from different lists", () => {
    const dom = parse("<a></a><p><b></b><c></c><d></d><e></e></p><f></f>");
    const [a, p] = dom;
    const [b, c, d, e] = p.children;
    htmlparser.remove([[c, a], d, e], dom);
    assert.equal(serialize(dom), "<p><b></b></p><f></f>");
    assert.deepEqual(p.children, [b]);
    assert.equal(b.next, null);
    assert.equal(p.prev, null);
  });

  test("create moves nodes, keeping the donors consistent", () => {
    const [p, q] = parse("<p><a></a><b></b><c></c><d></d></p><q><e></e></q>");
    const [a, b, c, d] = p.children;
    const div = htmlparser.create("div", [d, [b, q.children]]);
    assert.equal(serialize(div), "<div><d></d><b></b><e></e></div>");
    assert.deepEqual(p.children, [a, c]);
    assert.equal(a.next, c);
    assert.equal(c.prev, a);
    assert.equal(c.next, null);
    assert.deepEqual(q.children, []);
    div.children.forEach((child, i) => {
      assert.equal(child.parent, div);
      assert.equal(child.prev, div.children[i - 1] || null);
      assert.equal(child.next, div.children[i + 1] || null);
    });
  });

  test("removing a node twice doesn't break its former siblings", () => {
    const dom = parse("<p><a></a><b></b><c></c></p>");
    const [, b] = dom[0].children;
    htmlparser.remove(b);
    htmlparser.remove(b);
    assert.equal(serialize(dom), "<p><a></a><c></c></p>");
  });

  test("the array of top-level nodes changes only where it's passed", () => {
    const html = "<a></a><b></b>";
    // create and append don't get it: remove the nodes from it first
    let dom = parse(html);
    htmlparser.create("div", dom[1]);
    assert.equal(dom.length, 2);
    dom = parse(html);
    const [a, b] = dom;
    htmlparser.remove(b, dom);
    const div = htmlparser.create("div", b);
    assert.deepEqual(dom, [a]);
    assert.equal(b.parent, div);
    htmlparser.append(a, div);
    assert.deepEqual(dom, [a]);
    assert.equal(a.next, div);
    // appendChild and prependChild move a child from where it is only with it
    dom = parse(html);
    htmlparser.appendChild(dom[0], dom[1]);
    assert.equal(serialize(dom), "<a><b></b></a><b></b>");
    dom = parse(html);
    htmlparser.prependChild(dom[0], dom[1], dom);
    assert.equal(serialize(dom), "<a><b></b></a>");
  });
});
