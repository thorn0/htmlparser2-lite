const words = (names) => names.split(" ");
const VOID_ELEMENTS = new Set(
  words(
    "area base basefont br col command embed frame hr img input isindex keygen link meta param source track wbr",
  ),
);
// "svg" and "math" for the elements whose content is SVG and MathML, false
// for the elements in those whose content is HTML
const FOREIGN_CONTEXTS = new Map([
  ["svg", "svg"],
  ["math", "math"],
  ["mi", false],
  ["mo", false],
  ["mn", false],
  ["ms", false],
  ["mtext", false],
  ["annotation-xml", false],
  ["foreignObject", false],
  ["desc", false],
  ["title", false],
]);

// The case of SVG tag names, which are lowercased with the other ones
const SVG_TAG_NAMES = new Map(
  words(
    "altGlyph altGlyphDef altGlyphItem animateColor animateMotion animateTransform clipPath foreignObject glyphRef linearGradient radialGradient textPath" +
      " feBlend feColorMatrix feComponentTransfer feComposite feConvolveMatrix feDiffuseLighting feDisplacementMap feDistantLight feDropShadow feFlood feFuncA feFuncB feFuncG feFuncR feGaussianBlur feImage feMerge feMergeNode feMorphology feOffset fePointLight feSpecularLighting feSpotLight feTile feTurbulence",
  ).map((name) => [name.toLowerCase(), name]),
);

const TEXT_ONLY = new Map();
for (const name of words(
  "title textarea script style xmp iframe noembed noframes plaintext",
)) {
  TEXT_ONLY.set(name, {
    _raw: name != "title" && name != "textarea",
    _close: `</${name}>`,
    _end:
      name == "plaintext" ? null : new RegExp(`</${name}[\t\n\f\r />]`, "gi"),
  });
}

const IMPLIED_CLOSE = new Map();
const addCloseRule = (opened, closed = opened) => {
  const closes = new Set(words(closed));
  for (const name of words(opened)) IMPLIED_CLOSE.set(name, closes);
};

addCloseRule("tr", "tr th td");
addCloseRule("th", "th td");
addCloseRule("td", "td thead th");
addCloseRule("body", "head link script");
addCloseRule("a");
addCloseRule("li");
addCloseRule(
  "p address article aside blockquote details div dl fieldset figcaption figure footer form header hr main nav ol pre section table ul",
  "p",
);
addCloseRule("h1 h2 h3 h4 h5 h6", "h1 h2 h3 h4 h5 h6 p");
addCloseRule(
  "select input button datalist textarea output",
  "select input button datalist textarea option optgroup",
);
addCloseRule("option");
addCloseRule("optgroup", "optgroup option");
addCloseRule("dd dt");
addCloseRule("rt rp");
addCloseRule("thead tbody tfoot", "thead tbody tfoot tr td th");

// In tags and attributes, whitespace is space or tab through carriage
// return except vertical tab. A tag name ends there, at "/" or ">",
// or at the end of the input (charCodeAt returns NaN).
const SLASH = 47;
const LT = 60;
const GT = 62;
const EQ = 61;
const isSpace = (c) => c == 32 || (c >= 9 && c <= 13 && c != 11);
const isNameChar = (c) => c > GT || (c < GT && c != SLASH && !isSpace(c));
const isDigit = (c) => c >= 48 && c <= 57;
// Setting bit 5 maps ASCII uppercase letters to lowercase.
const isLetter = (c) => (c | 32) >= 97 && (c | 32) <= 122;

// Parses share the regular expressions. Set lastIndex immediately before
// use and read it before any callback, which can start another parse.
const COMMENT_END = /--!?>/g;
const EMPTY_INPUT = /^$/;
const releaseRegExpInput = () => EMPTY_INPUT.test("");

const trimComment = (data) => {
  if (data.endsWith("--!")) return data.slice(0, -3);
  if (data.endsWith("--")) return data.slice(0, -2);
  if (data.endsWith("-")) return data.slice(0, -1);
  return data;
};

const tagType = (name) =>
  name == "script" || name == "style" ? name : "tag";

const isTag = ({ type }) => type == "tag" || type == "script" || type == "style";
const isString = (value) => typeof value == "string";
const { isArray } = Array;

const lowerCase = (str, enabled) => (enabled ? str.toLowerCase() : str);

// In XML the directive name ends at whitespace or a slash
const xmlDirectiveName = (value) => {
  let i = 0;
  while (i < value.length && value[i] != "/" && value[i].trim()) i++;
  return value.slice(0, i);
};

const ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

const needsEscape = (str, extra) => {
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c == 38 || c == LT || c == extra) return true;
  }
  return false;
};

const escape = (str, chars, parent) => {
  if (
    chars.length == 1
      ? !str.includes(chars)
      : str.length <= 12 && !needsEscape(str, chars.charCodeAt(2))
  )
    return str;
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i];
    let start = 0;
    let out = "";
    let end;
    while ((end = str.indexOf(char, start)) >= 0) {
      if (
        !start &&
        parent &&
        TEXT_ONLY.get(parent.name?.slice(0, 10).toLowerCase())?._raw
      ) {
        return str;
      }
      out += str.slice(start, end) + ESCAPES[char];
      start = end + 1;
    }
    if (start) str = out + str.slice(start);
  }
  return str;
};

const isC1Control = (point) => (point & ~0x1f) == 0x80;
const isSurrogate = (point) => (point & ~0x7ff) == 0xd800;

// inAttribute is undefined in XML.
const decodeReferences = (text, inAttribute) => {
  let out = "";
  let last = 0;
  let pos = 0;
  while (text.startsWith("&", pos) || (pos = text.indexOf("&", pos)) >= 0) {
    const amp = pos++;
    let decoded;
    const c1 = text.charCodeAt(pos);
    if (c1 == 35) {
      const radix = (text.charCodeAt(++pos) | 32) == 120 ? 16 : 10;
      if (radix == 16) pos++;
      const start = pos;
      let codePoint = 0;
      let c;
      // At the end charCodeAt returns NaN, which isn't a digit.
      while (true) {
        c = text.charCodeAt(pos);
        let digit;
        if (isDigit(c)) digit = c - 48;
        else if (radix == 16 && (c | 32) >= 97 && (c | 32) <= 102)
          digit = (c | 32) - 87;
        else break;
        if (codePoint <= 0x10ffff) codePoint = codePoint * radix + digit;
        pos++;
      }
      if (pos == start) continue;
      if (c == 59 && (inAttribute == null || !isC1Control(codePoint))) {
        pos++;
        decoded = String.fromCodePoint(
          codePoint == 0 || codePoint > 0x10ffff || isSurrogate(codePoint)
            ? 0xfffd
            : codePoint,
        );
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
    if (!decoded) {
      if (inAttribute == null) continue;
      // Only &[#\w]+[;=]? may reach innerHTML.
      let c;
      while (
        isLetter((c = text.charCodeAt(pos))) ||
        isDigit(c) ||
        c == 35 ||
        c == 95
      ) pos++;
      if (pos == amp + 1) continue;
      if (c == 59 || c == 61) pos++;
      decoded = decodeBrowser(text.slice(amp, pos), inAttribute);
    }
    if (amp > last) out += text.slice(last, amp);
    out += decoded;
    last = pos;
  }
  return out + text.slice(last);
};

const MAX_SHORT_REFERENCE = 12;
const MAX_CACHED_REFERENCES = 4096;
let decoderElement;
let browserCache;
let browserCacheSize = MAX_CACHED_REFERENCES;

const decodeBrowser = (reference, inAttribute) => {
  if (browserCacheSize >= MAX_CACHED_REFERENCES) {
    browserCache = [Object.create(null), Object.create(null)];
    browserCacheSize = 0;
  }
  const cache = browserCache[Number(inAttribute)];
  const slot =
    reference.charCodeAt(1) + reference.charCodeAt(reference.length - 2);
  const entry = cache[slot];
  if (entry?.[0] === reference) return entry[1];
  const cached = cache[reference];
  if (cached != null) return cached;
  decoderElement.innerHTML = inAttribute
    ? `<a title="${reference}">`
    : reference;
  const value = inAttribute
    ? decoderElement.firstChild.title
    : decoderElement.textContent;
  cache[reference] = value;
  browserCacheSize++;
  if (reference.length <= MAX_SHORT_REFERENCE) {
    if (entry) {
      entry[0] = reference;
      entry[1] = value;
    } else {
      cache[slot] = [reference, value];
    }
  }
  return value;
};

const decodeXML = (text) => decodeReferences(text);

const createBrowserDecoder = () => {
  const doc = globalThis.document;
  if (!doc) throw Error("decodeEntities: true needs a DOM");
  decoderElement ??= doc.implementation
    .createHTMLDocument()
    .createElement("div");
  return decodeReferences;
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
  const length = input.length;
  const { xmlMode, decodeEntities, recognizeSelfClosing, recognizeCDATA } =
    options;
  const lowerCaseTags = options.lowerCaseTags ?? !xmlMode;
  const customDecoder = typeof decodeEntities == "function";
  const decode = customDecoder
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
    if (!lowerCaseTags) return name;
    name = name.toLowerCase();
    if (xmlMode) return name;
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

  let hasReferences;
  // The text of the input from `start` to `end`, `raw` if it isn't decoded
  const text = (start, end, raw) => {
    if (end > start) {
      setPosition(start, end - 1);
      const data = input.slice(start, end);
      handler.ontext?.(
        !raw &&
          decode &&
          (hasReferences ??= input.includes("&", start)) &&
          data.includes("&")
          ? decode(data, false)
          : data,
      );
    }
  };

  // The start of the text not emitted yet
  let index = 0;

  scan: while (index < length) {
    // Scan tag names directly to avoid allocating a match array per tag.
    // A "<" that starts no token stays in the pending text.
    let start = index;
    let other;
    let closing;
    let tag;
    let end;
    while (
      input.charCodeAt(start) == LT ||
      (start = input.indexOf("<", start)) >= 0
    ) {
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
      if (closing ? !xmlMode && from < length : first == 33 || first == 63) {
        other = input[start + 1];
        end = start + 2;
        break;
      }
      start++;
    }
    if (start < 0) {
      text(index, length);
      break;
    }
    text(index, start);
    index = end;

    if (other) {
      // Find the content and closing delimiter before emitting any events.
      const comment = other == "!" && input.startsWith("--", index);
      const cdata =
        !comment && other == "!" && input.startsWith("[CDATA[", index);
      let from = index;
      let close;
      let width;
      if (comment) {
        from += 2;
        // In HTML, <!--> and <!---> are empty comments.
        if (!xmlMode && (input[from] == ">" || input.startsWith("->", from))) {
          close = from;
          width = input[from] == ">" ? 1 : 2;
        } else {
          close = input.indexOf("--", from);
          if (close < 0 || input[close + 2] == ">") width = 3;
          else if (input.startsWith("!>", close + 2)) width = 4;
          else {
            COMMENT_END.lastIndex = close;
            close = COMMENT_END.exec(input)?.index ?? -1;
            width = COMMENT_END.lastIndex - close;
            if (close >= 0) releaseRegExpInput();
          }
        }
      } else {
        if (cdata) from += 7;
        let search = from;
        // In XML the ">" in "<!>" or "<!->" is part of the declaration.
        if (xmlMode && other == "!" && !cdata) {
          if (input[search] == "-") search++;
          if (input[search] == ">") search++;
        }
        const delimiter = cdata ? "]]>" : xmlMode && other == "?" ? "?>" : ">";
        close = input.indexOf(delimiter, search);
        width = delimiter.length;
      }
      const closed = close >= 0;
      const data = input.slice(from, closed ? close : length);
      index = closed ? close + width : length;
      setPosition(start, index - 1);
      if (comment) {
        // Drop a partial "--!>" at the end of the input in HTML.
        handler.oncomment?.(closed || xmlMode ? data : trimComment(data));
      } else if (cdata) {
        if (xmlMode || (closed && recognizeCDATA)) {
          if (closed || data) {
            handler.oncdatastart?.();
            setPosition(from, from + data.length - 1);
            handler.ontext?.(data);
            setPosition(start, index - 1);
            handler.oncdataend?.();
          }
        } else if (closed && foreignContext) {
          handler.ontext?.(data);
        } else {
          // In HTML the comment includes the CDATA delimiters inside "<!…>".
          handler.oncomment?.(
            input.slice(start + 2, closed ? index - 1 : index),
          );
        }
      } else if (closing) {
        // "</>" is ignored
        if (data) handler.oncomment?.(data);
      } else if (
        !xmlMode &&
        (other == "?" || data.slice(0, 7).toLowerCase() != "doctype")
      ) {
        handler.oncomment?.(other == "?" ? "?" + data : data);
      } else if (closed) {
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
      continue;
    }

    if (closing) {
      if (tag) {
        index = input.indexOf(">", index);
        if (index < 0) break;
      }
      setPosition(start, index++);
      if (!tag) pop(false);
      else closeTag(tagName(tag));
      continue;
    }

    if (customDecoder) setPosition(start, index - 1);
    const name = tagName(tag);
    const attribs = {};
    let slash = false;
    let firstAttribute = true;
    // Scan attributes without allocating a regexp match for each one.
    // Drop the whole tag if it ends before ">" or a closing quote.
    let c;
    while ((c = input.charCodeAt(index)) != GT) {
      if (index >= length) break scan;
      if (c == SLASH || isSpace(c)) {
        slash ||= c == SLASH;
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
        while (isSpace((c = input.charCodeAt(++index))));
        if (c == 34 || c == 39) {
          // Double or single quotes
          from = index + 1;
          index = input.indexOf(input[index], from);
          if (index < 0) break scan;
          value = input.slice(from, index++);
        } else {
          // An unquoted value includes slashes, even before ">".
          from = index;
          while (index < length && c != GT && !isSpace(c)) {
            c = input.charCodeAt(++index);
          }
          value = input.slice(from, index);
        }
      }
      // The first occurrence wins. A new tag has no keys to check yet.
      if (firstAttribute || !Object.hasOwn(attribs, key)) {
        attribs[key] =
          decode && value.includes("&") ? decode(value, true) : value;
      }
      firstAttribute = false;
    }
    index++;

    if (!xmlMode && stack.length) {
      // A <form> in another one is ignored
      if (name == "form" && isOpen(name)) continue;
      // Elements closed implicitly by this tag end right before it
      const closes = IMPLIED_CLOSE.get(name);
      while (closes?.has(stack.at(-1))) {
        setPosition(start, start - 1);
        pop(true);
      }
    }
    setPosition(start, index - 1);

    // The element's own context determines whether the slash closes it
    // (e.g. <svg/>). Elements closed immediately never need a stack entry.
    const isVoid = !xmlMode && VOID_ELEMENTS.has(name);
    const context =
      xmlMode || isVoid ? null : (FOREIGN_CONTEXTS.get(name) ?? foreignContext);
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
      openCounts ??= Object.create(null);
      openCounts[name] = (openCounts[name] | 0) + 1;
    }
    if (context != null) {
      (foreignContexts ??= []).push(foreignContext);
      foreignContext = context;
    }

    if (textOnly) {
      let textEnd = length;
      let close = -1;
      const endTagRegExp = textOnly._end;
      if (endTagRegExp) {
        // Skip text before the first possible end tag, e.g. inline CSS.
        const firstLt = input.indexOf("<", index);
        const lt = firstLt < 0 ? -1 : input.indexOf("/", firstLt + 1) - 1;
        if (lt >= 0 && input.startsWith(textOnly._close, lt)) {
          textEnd = lt;
          close = lt + name.length + 2;
        } else if (lt >= 0) {
          endTagRegExp.lastIndex = lt;
          if (endTagRegExp.test(input)) {
            // The match is "</", the name and one delimiter (space, / or >).
            // Save both positions before ontext can start another parse.
            const delimiter = endTagRegExp.lastIndex - 1;
            releaseRegExpInput();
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
  setPosition(length, length - 1);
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
const addNode = (builder, node, open) => {
  const parent = builder._current;
  const prev = builder._prev;
  link(node, parent, prev, null);
  if (builder._withStartIndices) node.startIndex = builder.startIndex;
  if (builder._withEndIndices) node.endIndex = builder.endIndex;
  const owner = parent || builder;
  if (prev) owner.children.push(node);
  else owner.children = [node];
  if (open) {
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
    elementNode(this._xmlMode ? "tag" : tagType(name), name, attribs, null),
    true,
  );
}

function onclosetag() {
  const element = this._current;
  element.children ??= [];
  if (this._withEndIndices) element.endIndex = this.endIndex;
  this._current = element.parent;
  this._prev = element;
}

function oncdatastart() {
  addNode(this, { type: "cdata", children: null }, true);
}

function ontext(data) {
  const builder = this;
  const prev = builder._prev;
  const append = prev?.type == "text";
  // Only the new text is normalized, and the existing text isn't even
  // read, so that appending many pieces takes linear time. Whether the
  // last text node ends with a space is remembered.
  if (builder._normalizeWhitespace) {
    if (data.length <= 2 && data && !data.trim()) data = " ";
    else {
      data = data.replace(/\s+/g, " ");
      if (data.includes(" ")) releaseRegExpInput();
    }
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
  if (options === DEFAULT_OPTIONS && !markup?.includes("<")) {
    return markup ? [dataNode("text", markup)] : [];
  }
  const builder = {
    children: null,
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
  return builder.children ?? [];
};

const FOREIGN_MODE = 1;
const XML_MODE = 2;
const MAX_CACHED_NAMES = 32;

const inContext = (mode, context) => {
  if (context == null) return mode;
  return context ? mode | FOREIGN_MODE : mode & ~FOREIGN_MODE;
};

// Uses a stack instead of recursion to support any nesting depth
const serialize = (dom, options = {}) => {
  const { xmlMode, decodeEntities, spaceInSelfClosing } = options;
  const initialMode =
    xmlMode == "foreign" ? FOREIGN_MODE : xmlMode ? XML_MODE : 0;
  // Decoded text needs "&" escaped too, and in XML, ">" in text ("]]>"),
  // "<" in attribute values and the content of raw text elements.
  const textChars = decodeEntities ? "&<>" : "<";
  const attributeChars = decodeEntities ? '&<"' : '"';
  const escapeRawTextModes = decodeEntities
    ? XML_MODE | FOREIGN_MODE
    : FOREIGN_MODE;
  let output = "";
  // Nodes and their modes, in reverse output order. End tags need only the string.
  const stack = [];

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
    mode ??= inContext(initialMode, context);
    for (let next = node.parent; i && next != ancestor; next = next.parent) {
      (ancestorModes ??= new Map()).set(next, mode);
    }
    stack.push(mode, node);
  }

  let attributes;
  let attributeMisses = 0;
  let tags;
  let reused = false;
  while (stack.length) {
    const node = stack.pop();
    if (isString(node)) {
      output += node;
      continue;
    }

    let mode = stack.pop();
    const { type } = node;

    if (isTag(node)) {
      const { name, attribs, children } = node;
      const tag = tags?.get(name);
      let context, isVoid, start, end;
      if (tag) {
        reused = true;
        context = tag._context;
        isVoid = tag._void;
        start = tag._start;
        end = tag._end;
      } else {
        context = FOREIGN_CONTEXTS.get(name);
        isVoid = VOID_ELEMENTS.has(name);
        start = `<${name}`;
        end = `</${name}>`;
        if (output && tags !== null) {
          tags ??= new Map();
          if (tags.size < MAX_CACHED_NAMES) {
            tags.set(name, {
              _context: context,
              _void: isVoid,
              _start: start,
              _end: end,
            });
          } else if (!reused) tags = null;
        }
      }

      // The content of elements like <foreignObject> is HTML, while they are
      // still written as in SVG
      if (context) mode |= FOREIGN_MODE;
      const childMode = inContext(mode, context);

      output += start;
      for (const key in attribs) {
        const value = attribs[key];
        let cacheAttribute = false;
        if (
          decodeEntities &&
          tag &&
          value &&
          attributeMisses < MAX_CACHED_NAMES
        ) {
          const cached = (attributes ??= new Map()).get(key);
          if (cached && cached._value === value) {
            attributeMisses = 0;
            output += cached._output;
            continue;
          }
          attributeMisses++;
          cacheAttribute = !cached && attributes.size < MAX_CACHED_NAMES;
        }
        // A slash keeps a name like "=x" from being the value of the
        // attribute before it
        const prefix = key[0] == "=" ? ` /${key}` : ` ${key}`;
        const suffix =
          value || mode ? `="${escape(value, attributeChars)}"` : "";
        if (cacheAttribute)
          attributes.set(key, { _value: value, _output: prefix + suffix });
        output += prefix;
        output += suffix;
      }
      // Like when parsing, elements with HTML content (e.g. <foreignObject>)
      // aren't self-closing
      if (childMode && !children?.length) {
        output += spaceInSelfClosing ? " />" : "/>";
      } else {
        output += ">";
        if (mode || !isVoid) stack.push(end);
        for (let i = children?.length; i--; ) {
          stack.push(childMode, children[i]);
        }
      }
    } else if (type == "directive") {
      output += `<${node.data}>`;
    } else if (type == "comment") {
      // Escape ">" where it would end the comment early, as in the data of
      // "<![CDATA[-->" (a comment in HTML), where "<!-->" and "<!--->" also
      // do in HTML
      let data = node.data;
      if (!(mode & XML_MODE) && (data[0] == ">" || data.startsWith("->")))
        data = data.replace(">", "&gt;");
      if (data.includes("--"))
        data = data.replaceAll("-->", "--&gt;").replaceAll("--!>", "--!&gt;");
      output += `<!--${data}-->`;
    } else if (type == "cdata") {
      output += `<![CDATA[${node.children[0].data}]]>`;
    } else {
      const { data } = node;
      if (!data) continue;
      const rawTextParent = mode & escapeRawTextModes ? null : node.parent;
      output += escape(data, textChars, rawTextParent);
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
    if (nodes.length == 1) {
      length = list.indexOf(nodes[0]);
      if (length < 0) continue;
      if (list.indexOf(nodes[0], length + 1) < 0) {
        list.splice(length, 1);
        continue;
      }
    } else {
      while (length < list.length && !removed.has(list[length])) length++;
    }
    for (let i = length + 1; i < list.length; i++) {
      if (!removed.has(list[i])) list[length++] = list[i];
    }
    list.length = length;
  }
};

const remove = (nodes, dom) =>
  unlink(isArray(nodes) ? nodes.flat(Infinity) : [nodes], dom);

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
  const result = tagsOnly && limit == 1 ? null : [];
  if (limit <= 0) return result;

  // Read siblings in place for name searches. Predicates can edit the
  // DOM, so keep a snapshot of each sibling list as we enter it.
  const byName = isString(test);
  const stack = [];
  let spare;
  let list = isArray(nodes) ? (byName ? nodes : nodes.slice()) : [nodes];
  let i = 0;

  while (true) {
    if (i >= list.length) {
      if (!stack.length) break;
      spare = list;
      i = stack.pop();
      list = stack.pop();
      continue;
    }
    let node = list[i++];
    while (node && (!tagsOnly || isTag(node))) {
      if (byName ? node.name === test : test(node)) {
        if (!result) return node;
        if (result.push(node) >= limit) return result;
      }
      // Follow an only child directly, without copying its array or
      // saving a position on the stack.
      const { children } = node;
      if (!children?.length) break;
      if (children.length == 1) node = children[0];
      else {
        if (i < list.length) stack.push(list, i);
        if (!byName && spare?.length === children.length) {
          list = spare;
          spare = null;
          for (let j = 0; j < list.length; j++) list[j] = children[j];
        } else list = byName ? children : children.slice();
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
    for (const definition of list) {
      if (!definition) continue;
      if (isArray(definition)) add(definition);
      else if (isString(definition)) {
        children.push(dataNode("text", definition));
      } else if (typeof definition == "object") {
        const { type } = definition;
        if (
          type == "text" || type == "comment"
            ? isString(definition.data)
            : isTag(definition) && isString(definition.name)
        ) {
          linked ||= definition.parent || definition.prev || definition.next;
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
    const classes = name.split(".");
    tagName = classes[0];
    classes[0] = attribs.class;
    attribs.class = classes.filter(Boolean).join(" ");
  }
  tagName ||= "div";

  const node = elementNode(tagType(tagName), tagName, attribs, children);

  if (linked) unlink(children);
  let prev = null;
  for (const child of children) {
    link(child, node, prev, null);
    prev = child;
  }

  return node;
};

const filterNodes = (test, nodes, limit) => find(test, nodes, false, limit);

const findOne = (test, nodes) => find(test, nodes, true, 1);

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
