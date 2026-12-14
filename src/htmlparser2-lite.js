const words = (names) => names.split(" ");
const VOID_ELEMENTS = new Set(
  words(
    "area base basefont br col command embed frame hr img input isindex keygen link meta param source track wbr",
  ),
);
// "svg" and "math" for the elements whose content is SVG and MathML, false
// for the elements in those whose content is HTML
const FOREIGN_CONTEXTS = new Map(
  words("svg math mi mo mn ms mtext annotation-xml foreignObject desc title").map(
    (name, i) => [name, i < 2 && name],
  ),
);

// The case of SVG tag names, which are lowercased with the other ones
const SVG_TAG_NAMES = new Map(
  words(
    "altGlyph altGlyphDef altGlyphItem animateColor animateMotion animateTransform clipPath foreignObject glyphRef linearGradient radialGradient textPath" +
      " Blend ColorMatrix ComponentTransfer Composite ConvolveMatrix DiffuseLighting DisplacementMap DistantLight DropShadow Flood FuncA FuncB FuncG FuncR GaussianBlur Image Merge MergeNode Morphology Offset PointLight SpecularLighting SpotLight Tile Turbulence".replaceAll(
        " ",
        " fe",
      ),
  ).map((name) => [name.toLowerCase(), name]),
);

// These elements contain only text in HTML, outside SVG and MathML.
// The first two allow character references. The rest have raw text, which
// isn't decoded when parsing or escaped when serializing. The last one,
// plaintext, consumes the rest of the input.
const TEXT_ONLY = new Map(
  words("title textarea script style xmp iframe noembed noframes plaintext").map(
    (name, i) => [
      name,
      { _raw: i >= 2, _end: i < 8 && RegExp(`</${name}[\t\n\f\r />]`, "gi") },
    ],
  ),
);

// Opening an element implicitly closes the current element if it's one of
// the elements mapped to it. A rule is "both/closed/opened": opening an
// element in `both` or `opened` closes one in `both` or `closed`, e.g. "th/td"
// for <th> closing <th> or <td> (shorter than listing the names twice)
const IMPLIED_CLOSE = new Map(
  [
    "tr/th td",
    "th/td",
    "td/thead th",
    "/head link script/body",
    "a",
    "li",
    "p//address article aside blockquote details div dl fieldset figcaption figure footer form header hr main nav ol pre section table ul",
    "h1 h2 h3 h4 h5 h6/p",
    "select input button datalist textarea/option optgroup/output",
    "option",
    "optgroup/option",
    "dd dt",
    "rt rp",
    "thead tbody tfoot/tr td th",
  ].flatMap((rule) => {
    const [both, closed, opened] = rule.split("/");
    const names = (only = "") => words(`${both} ${only}`.trim());
    const closedSet = new Set(names(closed));
    return names(opened).map((name) => [name, closedSet]);
  }),
);

// In tags and attributes, whitespace is space or tab through carriage
// return except vertical tab. A tag name ends there, at "/" or ">",
// or at the end of the input (charCodeAt returns NaN).
const SLASH = 47;
const GT = 62;
const EQ = 61;
const isSpace = (c) => c == 32 || (c >= 9 && c <= 13 && c != 11);
const isNameChar = (c) => c >= 0 && c != SLASH && c != GT && !isSpace(c);
// Setting bit 5 maps ASCII uppercase letters to lowercase.
const isLetter = (c) => (c | 32) >= 97 && (c | 32) <= 122;

// Parses share the regular expressions. Set lastIndex immediately before
// use and read it before any callback, which can start another parse.
const COMMENT_END = /--!?>/g;

const tagType = (name) =>
  name == "script" || name == "style" ? name : "tag";

const isTag = ({ type }) => type == "tag" || type == "script" || type == "style";
const isString = (value) => typeof value == "string";
const { isArray } = Array;

const lowerCase = (str, enabled) => (enabled ? str.toLowerCase() : str);

// In XML the directive name ends at whitespace or a slash
const xmlDirectiveName = (value) => value.match(/^[^\s/]*/)[0];

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

// Checking first is much faster: most strings have nothing to replace, and
// replaceAll is slow even when it finds nothing
const escape = (str, chars, parent) => {
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i];
    if (str.includes(char)) {
      // Check for raw text only when there's something to escape, before
      // building a potentially large replacement. Raw names are shorter
      // than 10 characters, so only that many need to be lowercased.
      if (
        parent &&
        TEXT_ONLY.get(parent.name?.slice(0, 10).toLowerCase())?._raw
      ) {
        return str;
      }
      str = str.replaceAll(char, ESCAPES[char]);
    }
  }
  return str;
};

// Only references terminated with ";" are decoded in XML. Scans directly to
// avoid per-match regex callback overhead while staying linear in input length.
const decodeXML = (text) => {
  let out = "";
  let last = 0;
  let pos = 0;
  let amp;
  while ((amp = text.indexOf("&", pos)) >= 0) {
    pos = amp + 1;
    let decoded;
    const c1 = text.charCodeAt(pos);
    if (c1 == 35) {
      let i = pos + 1;
      const c2 = text.charCodeAt(i);
      const hex = c2 == 120 || c2 == 88;
      if (hex) i++;
      const start = i;
      let codePoint = 0;
      let c;
      while (i < text.length) {
        c = text.charCodeAt(i);
        let digit;
        if (c >= 48 && c <= 57) digit = c - 48;
        else if (hex && (c | 32) >= 97 && (c | 32) <= 102)
          digit = (c | 32) - 87;
        else break;
        if (codePoint <= 0x10ffff)
          codePoint = codePoint * (hex ? 16 : 10) + digit;
        i++;
      }
      pos = i;
      if (c == 59 && i > start) {
        pos++;
        // `>> 11 == 27`: surrogates (0xd800 to 0xdfff)
        decoded =
          !codePoint || codePoint > 0x10ffff || codePoint >> 11 == 27
            ? "\uFFFD"
            : String.fromCodePoint(codePoint);
      }
    } else if (c1 == 97) {
      if (text.startsWith("mp;", pos + 1)) {
        decoded = "&";
        pos += 4;
      } else if (text.startsWith("pos;", pos + 1)) {
        decoded = "'";
        pos += 5;
      }
    } else if ((c1 == 108 || c1 == 103) && text.startsWith("t;", pos + 1)) {
      decoded = c1 == 108 ? "<" : ">";
      pos += 3;
    } else if (c1 == 113 && text.startsWith("uot;", pos + 1)) {
      decoded = '"';
      pos += 5;
    }
    if (decoded) {
      out += text.slice(last, amp) + decoded;
      last = pos;
    }
  }
  return last ? out + text.slice(last) : text;
};

// An element in an inert document (nothing is loaded or run in it) and a
// bounded cache shared across parses. Keys start with "true" or "false", so a
// plain object is safe. It's used only synchronously, so it can be shared.
let element;
let browserCache;
let browserCacheSize = 4096;

// Decodes HTML character references with the browser's own parser, so that
// its table of named references doesn't need to be bundled. Each reference is
// decoded separately, in text or in an attribute (where they're decoded
// differently depending on the next character, hence the optional "="). The
// references contain only [&#\w;=] characters, so no markup can get in.
const decodeBrowser = (text, inAttribute) =>
  text.replace(/&[#\w]+;?=?/g, (reference) => {
    if (browserCacheSize >= 4096) {
      browserCache = {};
      browserCacheSize = 0;
    }
    return (browserCache[inAttribute + reference] ??=
      (browserCacheSize++,
      (element.innerHTML = inAttribute
        ? `<a title="${reference}">`
        : reference),
      inAttribute ? element.firstChild.title : element.textContent));
  });

const createBrowserDecoder = () => {
  if (!globalThis.document) {
    throw Error("decodeEntities: true needs a DOM, pass a function");
  }
  element ??= document.implementation.createHTMLDocument().createElement("div");
  return decodeBrowser;
};

// For the first few levels, a bounded search costs less than maintaining
// counts for every tag. Count deeper elements so that even repeated
// unmatched end tags take linear time in total.
const UNCOUNTED_DEPTH = 32;

// Keep the state local to each call, so callbacks can start other parses,
// including with the same Parser.
const run = (parser, handler, options, input) => {
  handler ??= {};
  input ??= "";
  const { xmlMode, decodeEntities, recognizeSelfClosing, recognizeCDATA } =
    options;
  const lowerCaseTags = options.lowerCaseTags ?? !xmlMode;
  const decode =
    typeof decodeEntities == "function"
      ? decodeEntities
      : decodeEntities && (xmlMode ? decodeXML : createBrowserDecoder());
  const lowerCaseAttributeNames = options.lowerCaseAttributeNames ?? !xmlMode;

  const stack = [];
  // Most inputs never reach UNCOUNTED_DEPTH.
  let openCounts;
  // "svg" or "math" for foreign content, false for HTML inside those,
  // undefined outside. Only save contexts starting with the first change.
  // Even false needs a matching pop to get back to the parent context.
  let foreignContext;
  let foreignContexts;

  const decoded = (text, inAttribute) =>
    decode && text.includes("&") ? decode(text, inAttribute) : text;

  const setPosition = (start, end) => {
    parser.startIndex = start;
    parser.endIndex = end;
  };

  const isOpen = (name) =>
    openCounts?.[name] || stack.lastIndexOf(name, UNCOUNTED_DEPTH - 1) >= 0;

  const pop = (isImplied) => {
    const name = stack.pop();
    if (stack.length >= UNCOUNTED_DEPTH) openCounts[name]--;
    if (foreignContext != null) foreignContext = foreignContexts.pop();
    handler.onclosetag?.(name, isImplied);
  };

  // Lowercases the name (if enabled) and, in HTML, restores the case of SVG
  // names (in SVG, or when closing an open element, which can only be in
  // <svg>) and renames <image> to <img> (outside SVG and MathML)
  const tagName = (name) => {
    name = lowerCase(name, lowerCaseTags);
    if (xmlMode || !lowerCaseTags) return name;
    if (foreignContext != null) {
      const svgName = SVG_TAG_NAMES.get(name);
      if (foreignContext == "svg" || (svgName && isOpen(svgName))) {
        return svgName ?? name;
      }
    }
    return !foreignContext && name == "image" ? "img" : name;
  };

  const closeTag = (name) => {
    if (isOpen(name)) {
      // Only the matching element has an explicit end tag.
      while (stack.at(-1) !== name) pop(true);
      pop(false);
    } else if (!xmlMode && (name == "p" || name == "br")) {
      handler.onopentag?.(name, {}, true);
      handler.onclosetag?.(name, false);
    }
  };

  const emitComment = (data) => {
    handler.oncomment?.(data);
  };

  // The text of the input from `start` to `end`, `raw` if it isn't decoded
  const text = (start, end, raw) => {
    if (end > start) {
      setPosition(start, end - 1);
      const data = input.slice(start, end);
      handler.ontext?.(raw ? data : decoded(data, false));
    }
  };

  // The start of the text not emitted yet
  let index = 0;

  scan: while (index < input.length) {
    // Scan tag names directly to avoid allocating a match array per tag.
    // A "<" that starts no token stays in the pending text.
    let start = index;
    let other;
    let closing;
    let tag;
    let end;
    while ((start = input.indexOf("<", start)) >= 0) {
      let from = start + 1;
      closing = input.charCodeAt(from) == SLASH;
      if (closing) {
        from++;
        // An exact </name> for the current element needs no name
        // scan, slice, case conversion or search. Leave tag unset.
        const top = stack.at(-1);
        if (
          top &&
          input.charCodeAt(from + top.length) == GT &&
          input.startsWith(top, from)
        ) {
          end = from + top.length;
          break;
        }
        if (xmlMode) {
          while (isSpace(input.charCodeAt(from))) from++;
        }
      }
      // HTML requires an ASCII letter. XML also allows "!" and "?" in
      // end tags, but after "<" they start other markup.
      const first = input.charCodeAt(from);
      if (
        xmlMode
          ? isNameChar(first) && (closing || (first != 33 && first != 63))
          : isLetter(first)
      ) {
        end = from + 1;
        while (isNameChar(input.charCodeAt(end))) end++;
        tag = input.slice(from, end);
        break;
      }
      // "<!", "<?" or, in HTML, a bogus end tag. A trailing "</" is text.
      if (
        closing ? !xmlMode && from < input.length : first == 33 || first == 63
      ) {
        other = input[start + 1];
        end = start + 2;
        break;
      }
      start++;
    }
    if (start < 0) {
      text(index, input.length);
      break;
    }
    text(index, start);
    index = end;

    if (other) {
      if (other == "!" && input.startsWith("--", index)) {
        const from = index + 2;
        // In HTML, <!--> and <!---> are empty comments.
        if (!xmlMode && (input[from] == ">" || input.startsWith("->", from))) {
          index = from + (input[from] == ">" ? 1 : 2);
          setPosition(start, index - 1);
          emitComment("");
          continue;
        }
        // Usually the first "--" ends the comment. Otherwise look for
        // both "-->" and "--!>", including overlapping runs of dashes.
        let close = input.indexOf("--", from);
        if (close >= 0 && input[close + 2] != ">") {
          COMMENT_END.lastIndex = close;
          close = COMMENT_END.exec(input)?.index ?? -1;
        }
        const data = input.slice(from, close < 0 ? input.length : close);
        index =
          close < 0 ? input.length : close + (input[close + 2] == ">" ? 3 : 4);
        setPosition(start, index - 1);
        // Drop a partial "--!>" at the end of the input in HTML.
        emitComment(
          close >= 0 || xmlMode ? data : data.replace(/-(-!?)?$/, ""),
        );
      } else if (other == "!" && input.startsWith("[CDATA[", index)) {
        const from = index + 7;
        const close = input.indexOf("]]>", from);
        const closed = close >= 0;
        const cdata = input.slice(from, closed ? close : input.length);
        index = closed ? close + 3 : input.length;
        setPosition(start, index - 1);
        if (xmlMode || (closed && recognizeCDATA)) {
          if (closed || cdata) {
            handler.oncdatastart?.();
            setPosition(from, from + cdata.length - 1);
            handler.ontext?.(cdata);
            setPosition(start, index - 1);
            handler.oncdataend?.();
          }
        } else if (closed && foreignContext) {
          handler.ontext?.(cdata);
        } else {
          emitComment(`[CDATA[${cdata}${closed ? "]]" : ""}`);
        }
      } else {
        let search = index;
        // In XML the ">" in "<!>" or "<!->" is part of the declaration.
        if (xmlMode && other == "!") {
          if (input[search] == "-") search++;
          if (input[search] == ">") search++;
        }
        const delimiter = xmlMode && other == "?" ? "?>" : ">";
        const close = input.indexOf(delimiter, search);
        const data = input.slice(index, close < 0 ? input.length : close);
        index = close < 0 ? input.length : close + delimiter.length;
        setPosition(start, index - 1);
        if (closing) {
          // "</>" is ignored
          if (data) emitComment(data);
        } else if (!xmlMode && (other == "?" || !/^doctype/i.test(data))) {
          emitComment(other == "?" ? "?" + data : data);
        } else if (close >= 0) {
          // Keep the final "?" of XML processing instructions for serialization.
          handler.onprocessinginstruction?.(
            other +
              lowerCase(
                xmlMode ? xmlDirectiveName(data) : data.slice(0, 7),
                lowerCaseTags,
              ),
            input.slice(start + 1, index - 1),
          );
        }
      }
      continue;
    }

    if (closing) {
      const close = tag ? input.indexOf(">", index) : index;
      if (close < 0) break;
      index = close + 1;
      setPosition(start, close);
      if (!tag) pop(false);
      else closeTag(tagName(tag));
      continue;
    }

    setPosition(start, index - 1);
    const name = tagName(tag);
    const attribs = {};
    let slash = false;
    let firstAttribute = true;
    // Scan attributes without allocating a regexp match for each one.
    // Drop the whole tag if it ends before ">" or a closing quote.
    let c;
    while ((c = input.charCodeAt(index)) != GT) {
      if (index >= input.length) break scan;
      if (c == SLASH || isSpace(c)) {
        if (c == SLASH) slash = true;
        index++;
        continue;
      }
      // Only a slash after the last attribute can close the element.
      // The first character of a name may itself be "=".
      slash = false;
      let from = index++;
      while (isNameChar((c = input.charCodeAt(index))) && c != EQ) index++;
      const key = lowerCase(input.slice(from, index), lowerCaseAttributeNames);
      while (isSpace(c)) c = input.charCodeAt(++index);
      let value = "";
      if (c == EQ) {
        do {
          c = input.charCodeAt(++index);
        } while (isSpace(c));
        if (c == 34 || c == 39) {
          // Double or single quotes
          const quote = input[index];
          from = ++index;
          index = input.indexOf(quote, from);
          if (index < 0) break scan;
          value = input.slice(from, index++);
        } else {
          // An unquoted value includes slashes, even before ">".
          from = index;
          while (index < input.length && c != GT && !isSpace(c)) {
            c = input.charCodeAt(++index);
          }
          value = input.slice(from, index);
        }
      }
      // The first occurrence wins. A new tag has no keys to check yet.
      if (firstAttribute || !Object.hasOwn(attribs, key)) {
        attribs[key] = decoded(value, true);
      }
      firstAttribute = false;
    }
    index++;

    if (!xmlMode && stack.length) {
      // A <form> in another one is ignored
      if (name == "form" && isOpen(name)) continue;
      // Elements closed implicitly by this tag end right before it
      setPosition(start, start - 1);
      const closes = IMPLIED_CLOSE.get(name);
      while (closes?.has(stack.at(-1))) pop(true);
    }
    setPosition(start, index - 1);

    // The element's own context determines whether the slash closes it
    // (e.g. <svg/>). Elements closed immediately never need a stack entry.
    const isVoid = !xmlMode && VOID_ELEMENTS.has(name);
    const context =
      xmlMode || isVoid
        ? undefined
        : (FOREIGN_CONTEXTS.get(name) ?? foreignContext);
    handler.onopentag?.(name, attribs, false);
    if (isVoid || (slash && (xmlMode || recognizeSelfClosing || context))) {
      handler.onclosetag?.(name, true);
      continue;
    }

    // The parent's context determines how to parse the text (e.g. <title>
    // inside <svg> contains markup even though it switches back to HTML).
    const textOnly =
      !xmlMode &&
      !foreignContext &&
      TEXT_ONLY.get(lowerCase(name, !lowerCaseTags));
    if (stack.push(name) > UNCOUNTED_DEPTH) {
      openCounts ??= { __proto__: null };
      openCounts[name] = (openCounts[name] | 0) + 1;
    }
    if (context != null) {
      (foreignContexts ??= []).push(foreignContext);
      foreignContext = context;
    }

    if (textOnly) {
      let textEnd = input.length;
      let close = -1;
      const endTagRegExp = textOnly._end;
      if (endTagRegExp) {
        // Skip text before the first possible end tag, e.g. inline CSS.
        const lt = input.indexOf("<", index);
        if (lt >= 0) {
          endTagRegExp.lastIndex = lt;
          if (endTagRegExp.test(input)) {
            // The match is "</", the name and one delimiter (space, / or >).
            // Save both positions before ontext can start another parse.
            const delimiter = endTagRegExp.lastIndex - 1;
            textEnd = delimiter - name.length - 2;
            close = input.indexOf(">", delimiter);
          }
        }
      }
      text(index, textEnd, textOnly._raw);
      if (close < 0) break;
      // The match closes this element regardless of case. No need to
      // scan the same end tag again in the main loop.
      setPosition(textEnd, close);
      index = close + 1;
      pop(false);
    }
  }

  // Elements still open end at the end of the input
  setPosition(input.length, input.length - 1);
  // No more tokens can observe open counts or foreign contexts.
  for (let i = stack.length; i--;) handler.onclosetag?.(stack[i], true);
  handler.onend?.();
};

function Parser(handler, options = {}) {
  this.startIndex = this.endIndex = 0;
  // null too, which htmlparser2-20kb accepted (unofficially: not in the types)
  this.end = (input) => run(this, handler, options, input);
}

// Create common nodes with all their properties so that they share shapes
// (except for the indices added with withStartIndices and withEndIndices)
const elementNode = (type, name, attribs, children) => ({
  type,
  name,
  attribs,
  children,
  parent: null,
  prev: null,
  next: null,
});

const dataNode = (type, data) => ({
  type,
  data,
  parent: null,
  prev: null,
  next: null,
});

// The DOM builder shares its callbacks across parses. Underscored
// properties are internal, the build shortens their names.
const addNode = (builder, node) => {
  const parent = builder._current;
  const prev = builder._prev;
  link(node, parent, prev, null);
  if (builder._withStartIndices) node.startIndex = builder.startIndex;
  if (builder._withEndIndices) node.endIndex = builder.endIndex;
  // Many elements have just one child. Start with a one-element array
  // to avoid the extra capacity reserved by the first push.
  if (parent && !prev) parent.children = [node];
  else (parent?.children ?? builder._dom).push(node);
  if (node.children) {
    // An element or CDATA section is open now
    builder._current = node;
    builder._prev = null;
  } else {
    builder._prev = node;
  }
};

function onopentag(name, attribs) {
  addNode(
    this,
    elementNode(this._xmlMode ? "tag" : tagType(name), name, attribs, []),
  );
}

function onclosetag() {
  const element = this._current;
  if (this._withEndIndices) element.endIndex = this.endIndex;
  this._current = element.parent;
  this._prev = element;
}

function oncdatastart() {
  addNode(this, { type: "cdata", children: [] });
}

function ontext(data) {
  const builder = this;
  const prev = builder._prev;
  const append = prev?.type == "text";
  // Only the new text is normalized, and the existing text isn't even
  // read, so that appending many pieces takes linear time. Whether the
  // last text node ends with a space is remembered.
  if (builder._normalizeWhitespace) {
    data = data.replace(/\s+/g, " ");
    if (append && builder._endsWithSpace && data[0] == " ")
      data = data.slice(1);
    if (data || !append) builder._endsWithSpace = data.at(-1) == " ";
  }
  if (append) {
    prev.data += data;
    if (builder._withEndIndices) prev.endIndex = builder.endIndex;
  } else {
    addNode(builder, dataNode("text", data));
  }
}

function oncomment(data) {
  addNode(this, dataNode("comment", data));
}

function onprocessinginstruction(name, data) {
  addNode(this, { type: "directive", name, data });
}

const DEFAULT_OPTIONS = {};
const parse = (markup, options = DEFAULT_OPTIONS) => {
  // Plain text with default options needs no parser state. Check the first
  // character before searching, as most markup starts with a tag.
  if (
    options === DEFAULT_OPTIONS &&
    markup?.[0] != "<" &&
    !markup?.includes("<")
  ) {
    return markup ? [dataNode("text", markup)] : [];
  }
  const builder = {
    startIndex: 0,
    endIndex: 0,
    _dom: [],
    // The current parent and its last child, both null initially.
    _current: null,
    _prev: null,
    _xmlMode: options.xmlMode,
    _normalizeWhitespace: options.normalizeWhitespace,
    _withStartIndices: options.withStartIndices,
    _withEndIndices: options.withEndIndices,
    onopentag,
    onclosetag,
    oncdatastart,
    oncdataend: onclosetag,
    ontext,
    // Skipping these callbacks lets ontext join the surrounding text.
    oncomment: options.removeComments ? null : oncomment,
    onprocessinginstruction: options.removeDirectives
      ? null
      : onprocessinginstruction,
  };
  run(builder, builder, options, markup);
  return builder._dom;
};

// The characters to escape in text and in attribute values, and the mode bits
// (see serialize) where the text of <script> etc. is escaped too. Decoded
// text needs "&" escaped too, for XML also ">" in text ("]]>"), "<" in
// attribute values, and all raw text.
const ESCAPING = ["<", '"', 1];
const DECODED_ESCAPING = ["&<>", '&<"', 3];

// A foreign context (see FOREIGN_CONTEXTS) sets or clears bit 0 of a mode
const inContext = (mode, context) =>
  context == null ? mode : context ? mode | 1 : mode & 2;

// Uses a stack instead of recursion to support any nesting depth
const serialize = (dom, options = {}) => {
  const { xmlMode, decodeEntities, spaceInSelfClosing } = options;
  const [textChars, attributeChars, escapedModes] = decodeEntities
    ? DECODED_ESCAPING
    : ESCAPING;
  let output = "";
  // Nodes and end tags to output, in reverse order, and their modes
  // (separate arrays to avoid allocations): bit 1 for XML, bit 0 for SVG
  // and MathML content, which are written with XML syntax too
  const stack = [];
  const modes = [];

  // The given nodes are written as in the whole DOM: the nearest ancestor
  // with a foreign context decides. The modes found for the ancestors on
  // the way are remembered for the next nodes, so that each is visited once.
  const nodes = isArray(dom) ? dom : [dom];
  let ancestorModes;
  for (let i = nodes.length; i--; ) {
    const node = nodes[i];
    let ancestor = node;
    let context;
    let mode;
    while (
      (ancestor = ancestor.parent) &&
      (mode = ancestorModes?.get(ancestor)) == null &&
      (context = FOREIGN_CONTEXTS.get(ancestor.name)) == null
    );
    mode ??= inContext(xmlMode == "foreign" ? 1 : xmlMode ? 2 : 0, context);
    for (let next = node.parent; i && next != ancestor; next = next.parent) {
      (ancestorModes ??= new Map()).set(next, mode);
    }
    stack.push(node);
    modes.push(mode);
  }

  while (stack.length) {
    const node = stack.pop();
    let mode = modes.pop();
    if (isString(node)) {
      output += node;
      continue;
    }

    const { type, name, data, attribs, children, parent } = node;

    if (isTag(node)) {
      // The content of elements like <foreignObject> is HTML, while they are
      // still written as in SVG
      const context = FOREIGN_CONTEXTS.get(name);
      if (context) mode |= 1;
      const childMode = inContext(mode, context);

      output += `<${name}`;
      for (const key in attribs) {
        const value = attribs[key];
        // A slash keeps a name like "=x" from being the value of the
        // attribute before it
        output += key[0] == "=" ? ` /${key}` : ` ${key}`;
        if (value || mode) output += `="${escape(value, attributeChars)}"`;
      }
      // Like when parsing, elements with HTML content (e.g. <foreignObject>)
      // aren't self-closing
      if (childMode && !children?.length) {
        output += spaceInSelfClosing ? " />" : "/>";
      } else {
        output += ">";
        if (mode || !VOID_ELEMENTS.has(name)) {
          stack.push(`</${name}>`);
          modes.push(0);
        }
        for (let i = children?.length ?? 0; i--; ) {
          stack.push(children[i]);
          modes.push(childMode);
        }
      }
    } else if (type == "directive") {
      output += `<${data}>`;
    } else if (type == "comment") {
      // Escape ">" where it would end the comment early, as in the data of
      // "<![CDATA[-->" (a comment in HTML), where "<!-->" and "<!--->" also
      // do in HTML
      output += `<!--${data.replace(mode & 2 ? /(--!?)>/g : /(^-?|--!?)>/g, "$1&gt;")}-->`;
    } else if (type == "cdata") {
      output += `<![CDATA[${children[0].data}]]>`;
    } else if (data) {
      output += escape(data, textChars, !(mode & escapedModes) && parent);
    }
  }

  return output;
};

const link = (node, parent, prev, next) => {
  node.parent = parent;
  node.prev = prev;
  node.next = next;
  if (prev) prev.next = node;
  if (next) next.prev = node;
};

// Inserts the node between `prev` and `next`
const insert = (node, parent, prev, next) => {
  link(node, parent, prev, next);
  if (parent) {
    const siblings = parent.children;
    siblings.splice(prev ? siblings.lastIndexOf(prev) + 1 : 0, 0, node);
  }
};

// Unlinks the nodes from their siblings and parents, but keeps their own
// links. Each affected sibling list is compacted once, so removing many
// nodes is linear.
const unlink = (nodes, dom) => {
  const removed = new Set(nodes);
  const lists = new Set(isArray(dom) ? [dom] : []);
  for (const { parent, prev, next } of removed) {
    if (prev) prev.next = next ?? null;
    if (next) next.prev = prev ?? null;
    if (parent) lists.add(parent.children);
  }
  for (const list of lists) {
    let length = 0;
    for (const node of list) if (!removed.has(node)) list[length++] = node;
    list.length = length;
  }
};

const remove = (nodes, dom) => unlink([nodes].flat(Infinity), dom);

const replace = (node, replacement, dom) => {
  const { parent, prev, next } = node;
  link(replacement, parent, prev, next);
  const siblings = parent?.children ?? dom;
  if (siblings) {
    const index = siblings.lastIndexOf(node);
    if (index >= 0) siblings[index] = replacement;
  }
};

const appendChild = (tag, child, dom) => {
  if (dom) remove(child, dom);
  insert(child, tag, tag.children.at(-1) ?? null, null);
};

const prependChild = (tag, child, dom) => {
  if (dom) remove(child, dom);
  insert(child, tag, null, tag.children[0] ?? null);
};

const append = (node, next) => insert(next, node.parent, node, node.next);

const prepend = (node, prev) => insert(prev, node.parent, node.prev, node);

const find = (test, nodes, tagsOnly, limit = Infinity) => {
  const result = [];
  if (limit <= 0) return result;

  // Read siblings in place for name searches. Predicates can edit the
  // DOM, so keep a snapshot of each sibling list as we enter it.
  const byName = isString(test);
  const siblings = (list) => (byName ? list : list.slice());
  const stack = [];
  let list = isArray(nodes) ? siblings(nodes) : [nodes];
  let i = 0;

  while (true) {
    if (i >= list.length) {
      if (!stack.length) break;
      i = stack.pop();
      list = stack.pop();
      continue;
    }
    let node = list[i++];
    while (node && (!tagsOnly || isTag(node))) {
      if (byName ? node.name === test : test(node)) {
        if (result.push(node) >= limit) return result;
      }
      // Follow an only child directly, without copying its array or
      // saving a position on the stack.
      const { children } = node;
      if (!children?.length) break;
      if (children.length == 1) node = children[0];
      else {
        if (i < list.length) stack.push(list, i);
        list = siblings(children);
        i = 0;
        break;
      }
    }
  }

  return result;
};

const create = (name, ...definitions) => {
  const children = [];
  const attribs = {};
  let linked;

  const add = (list) => {
    for (let i = 0; i < list.length; i++) {
      const definition = list[i];
      if (!definition) continue;
      if (isArray(definition)) add(definition);
      else if (isString(definition)) {
        children.push(dataNode("text", definition));
      } else if (typeof definition == "object") {
        const { type, parent, prev, next } = definition;
        if (
          type == "text" || type == "comment"
            ? isString(definition.data)
            : isTag(definition) && isString(definition.name)
        ) {
          linked ||= parent || prev || next;
          children.push(definition);
        } else {
          Object.assign(attribs, definition);
        }
      }
    }
  };
  add(definitions);

  let tagName = name;
  if (name.includes(".")) {
    let classes;
    [tagName, ...classes] = name.split(".");
    attribs.class = [attribs.class, ...classes].filter(Boolean).join(" ");
  }
  tagName ||= "div";

  const node = elementNode(tagType(tagName), tagName, attribs, children);

  if (linked) unlink(children);
  for (let i = 0; i < children.length; i++) {
    link(children[i], node, children[i - 1] ?? null, null);
  }

  return node;
};

const filterNodes = (test, nodes, limit) => find(test, nodes, false, limit);

const findOne = (test, nodes) => find(test, nodes, true, 1)[0] ?? null;

const findAll = (test, nodes) => find(test, nodes, true);

export {
  parse,
  serialize,
  Parser,
  create,
  isTag,
  remove,
  replace,
  appendChild,
  prependChild,
  append,
  prepend,
  filterNodes,
  findOne,
  findAll,
};
