const { page, snippet, mixed, feed, consume } = require("./cases.mjs");

// Compare only operations supported by both libraries with identical inputs.
// htmlparser2 returns a Document, whereas lite returns its children directly.
module.exports = (lib, upstream) => {
  const { Parser, DomUtils } = lib;
  const html = { decodeEntities: false };
  const xml = { ...html, xmlMode: true };
  const parse = (input, options = html) =>
    upstream
      ? () => lib.parseDocument(input, options).children.length
      : () => lib.parse(input, options).length;

  // A parser in htmlparser2 must be reset or recreated after end().
  // Include construction on both sides and reuse the same callbacks.
  const events = (input, options = html) => {
    let count;
    const add = (s) => {
      count += s.length;
    };
    const handler = { onopentag: add, onclosetag: add, ontext: add };
    return () => {
      count = 0;
      new Parser(handler, options).end(input);
      return count;
    };
  };
  const dom = upstream
    ? lib.parseDocument(page, html).children
    : lib.parse(page, html);
  const isLink = (node) => node.name === "a";
  const serialize = upstream ? DomUtils.getOuterHTML : lib.serialize;
  return {
    "parse/snippet": parse(snippet),
    "parse/page": parse(page),
    "parse/mixed": parse(mixed),
    "parse/feed": parse(feed, xml),
    "events/page": events(page),
    "events/mixed": events(mixed),
    "events/feed": events(feed, xml),
    "serialize/page": () => consume(serialize(dom, html)),
    "findAll/links": upstream
      ? () => DomUtils.findAll(isLink, dom).length
      : () => lib.findAll("a", dom).length,
  };
};
