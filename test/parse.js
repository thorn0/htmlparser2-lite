const { test } = require("node:test");
const assert = require("node:assert/strict");
const htmlparser = require("../dist/htmlparser2-lite");

test("filtered, single and multiple roots have independent sibling lists", () => {
  const options = { removeComments: true, removeDirectives: true };
  const skipped = "<!DOCTYPE html><!-- hidden -->";
  const empty = htmlparser.parse(skipped, options);
  const single = htmlparser.parse(skipped + "<br>", options);
  const roots = htmlparser.parse(skipped + "<br><p>x</p>tail", options);
  assert.deepEqual(empty, []);
  assert.notEqual(empty, htmlparser.parse(skipped, options));
  assert.equal(single.length, 1);
  assert.equal(single[0].parent, null);
  assert.equal(single[0].next, null);
  assert.equal(roots.length, 3);
  for (const [i, node] of roots.entries()) {
    assert.equal(node.parent, null);
    assert.equal(node.prev, roots[i - 1] ?? null);
    assert.equal(node.next, roots[i + 1] ?? null);
  }
  assert.equal(roots[1].children[0].parent, roots[1]);
});

test("attribute decoders see the opening tag name's position", () => {
  const positions = [];
  const parser = new htmlparser.Parser(
    {},
    {
      decodeEntities(value) {
        positions.push([parser.startIndex, parser.endIndex]);
        return value;
      },
    },
  );
  parser.end('a<img title="&amp;"><b x="&lt;">');
  assert.deepEqual(positions, [
    [1, 4],
    [20, 21],
  ]);
});

test("empty elements own separate child arrays on every close path", () => {
  const [root] = htmlparser.parse("<main><br><svg/><p><p></p><span>", {
    withStartIndices: true,
    withEndIndices: true,
  });
  const nodes = root.children;
  assert.deepEqual(
    nodes.map((node) => node.name),
    ["br", "svg", "p", "p", "span"],
  );
  assert.equal(new Set(nodes.map((node) => node.children)).size, nodes.length);
  for (const node of nodes) {
    assert.deepEqual(node.children, []);
    assert.equal(node.parent, root);
  }
  assert.deepEqual(
    nodes.map((node) => node.startIndex),
    [6, 10, 16, 19, 26],
  );
  assert.deepEqual(
    nodes.map((node) => node.endIndex),
    [9, 15, 18, 25, 31],
  );
});

test("basic use case", () => {
  const dom = htmlparser.parse("<div>z<!--x--></div>");
  assert.equal(dom.length, 1);
  assert.equal(dom[0].type, "tag");
  assert.equal(dom[0].name, "div");
  assert.deepEqual(dom[0].attribs, {});
  assert.equal(dom[0].children.length, 2);
  assert.equal(dom[0].children[0].type, "text");
  assert.equal(dom[0].children[0].data, "z");
  assert.equal(dom[0].children[1].data, "x");
});
