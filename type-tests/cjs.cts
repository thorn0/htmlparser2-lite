import htmlparser = require("htmlparser2-lite");

const dom: htmlparser.DomNode[] = htmlparser.parse("<p>a</p>");
console.log(htmlparser.serialize(dom), htmlparser.findOne("p", dom)?.name);

const handler: htmlparser.Handler = {
  onopentag(name, attribs) {
    console.log(name, attribs.id);
  },
  onclosetag(name) {
    console.log(name);
  },
};
handler.onopentag?.("p", {}, true);
handler.onclosetag?.("p", false);
