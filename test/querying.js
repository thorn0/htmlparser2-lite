const { test } = require("node:test");
const assert = require("node:assert/strict");
const htmlparser = require("../dist/htmlparser2-lite");

test("findAll", () => {
  const dom = htmlparser.parse("<a><b><c></c></b></a>");
  const result = htmlparser.findAll("b", dom);
  assert.equal(result.length, 1);
  assert.equal(result[0].name, "b");
});

test("findAll with predicate", () => {
  const dom = htmlparser.parse("<a><b><c></c></b></a>");
  const result = htmlparser.findAll((node) => node.name === "b", dom);
  assert.equal(result.length, 1);
  assert.equal(result[0].name, "b");
});

test("findAll with predicate and multiple matches", () => {
  const dom = htmlparser.parse("<a><b><c></c></b><b><c></c></b></a>");
  const result = htmlparser.findAll((node) => node.name === "b", dom);
  assert.equal(result.length, 2);
  assert.equal(result[0].name, "b");
  assert.equal(result[1].name, "b");
});

test("findOne", () => {
  const dom = htmlparser.parse("<a><b><c></c></b></a>");
  const result = htmlparser.findOne("b", dom);
  assert.equal(result.name, "b");
});

test("findOne with predicate", () => {
  const dom = htmlparser.parse("<a><b><c></c></b></a>");
  const result = htmlparser.findOne((node) => node.name === "b", dom);
  assert.equal(result.name, "b");
});

test("findOne with predicate and multiple matches", () => {
  const dom = htmlparser.parse(
    "<a><b id=1><c></c></b><d><b id=2></b></d><b id=3><c></c></b></a>",
  );
  const result = htmlparser.findOne((node) => node.name === "b", dom);
  assert.equal(result.name, "b");
  assert.equal(result.attribs.id, "1");
});

test("findOne by name stops before reading later siblings or children", () => {
  const dom = htmlparser.parse("<ul><li><a>first</a></li></ul>");
  const items = dom[0].children;
  const link = items[0].children[0];
  for (const list of [dom, items, link.children]) {
    Object.defineProperty(list, list.length, {
      get() {
        assert.fail("read past the first match");
      },
    });
  }
  assert.equal(htmlparser.findOne("a", dom), link);
});

test("predicates can edit the current sibling list during a search", () => {
  const dom = htmlparser.parse("<ul><li>1<li>2<li>3</ul><p>4");
  const seen = [];
  htmlparser.findAll((node) => {
    seen.push(node.name);
    if (node.name == "ul") htmlparser.remove(node, dom);
    if (node.name == "li") htmlparser.remove(node);
    return false;
  }, dom);
  assert.deepEqual(seen, ["ul", "li", "li", "li", "p"]);
});

test("filterNodes stops at its limit across levels and roots", () => {
  const dom = htmlparser.parse("<a>1<b>2</b>3</a>4<c>5</c>");
  const text = (node) => node.type == "text";
  for (const limit of [0, 1, 3, 4, 5]) {
    assert.deepEqual(
      htmlparser.filterNodes(text, dom, limit).map((node) => node.data),
      ["1", "2", "3", "4", "5"].slice(0, limit),
    );
  }
});
