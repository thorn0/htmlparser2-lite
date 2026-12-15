const {
  page,
  snippet,
  mixed,
  feed,
  transforms,
  fileCases,
} = require("./cases.mjs");

// Compare only operations supported by both libraries with identical inputs.
// htmlparser2 returns a Document, whereas lite returns its children directly.
module.exports = (lib, upstream, pages = []) => {
  const { Parser, DomUtils } = lib;
  const html = { decodeEntities: false };
  const xml = { ...html, xmlMode: true };
  const api = upstream
    ? {
        parse: (input, options) => lib.parseDocument(input, options).children,
        findAll: (name, nodes) =>
          DomUtils.findAll((node) => node.name === name, nodes),
        remove(nodes) {
          for (let i = nodes.length; i--;) DomUtils.removeElement(nodes[i]);
        },
        serialize: DomUtils.getOuterHTML,
      }
    : lib;
  const parse = (input, options = html) => {
    return () => api.parse(input, options).length;
  };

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
  const dom = api.parse(page, html);
  return {
    "parse/snippet": parse(snippet),
    "parse/page": parse(page),
    "parse/mixed": parse(mixed),
    "parse/feed": parse(feed, xml),
    "events/page": events(page),
    "events/mixed": events(mixed),
    "events/feed": events(feed, xml),
    "serialize/page": () => api.serialize(dom, html),
    "findAll/links": () => api.findAll("a", dom).length,
    ...transforms(api),
    ...fileCases(api, pages),
  };
};
