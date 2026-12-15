// A stand-in for the DOM APIs that `decodeEntities: true` uses in HTML mode,
// decoding like a browser does, with the entities package. It also checks that
// only single character references are passed to it.
const { decodeHTML, decodeHTMLAttribute } = require("entities");

const REFERENCE = /^&[#\w]+[;=]?$/;

const createElement = () => ({
  firstChild: null,
  textContent: "",
  set innerHTML(html) {
    const [, attribute] = /^<a title="([^"]*)">$/.exec(html) ?? [];
    const reference = attribute ?? html;
    if (reference.startsWith("&#") && !/^&#(?:\d|x[\da-f])/i.test(reference)) {
      throw Error(`Numeric reference without digits: ${reference}`);
    }
    if (!REFERENCE.test(reference)) {
      throw Error(`Not a single character reference: ${html}`);
    }
    if (attribute != null) {
      this.firstChild = { title: decodeHTMLAttribute(attribute) };
    } else {
      this.textContent = decodeHTML(html);
    }
  },
});

globalThis.document = {
  implementation: { createHTMLDocument: () => ({ createElement }) },
};
