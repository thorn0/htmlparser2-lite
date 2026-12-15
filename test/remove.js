const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const htmlparser = require("../dist/htmlparser2-lite");

describe("htmlparser.remove", () => {
  test("with 2 args", () => {
    const dom = htmlparser.parse("<a></a><b></b>");
    const b = dom[1];
    assert.notEqual(b.prev, null);
    assert.equal(b.prev, dom[0]);
    htmlparser.remove(dom[0], dom);
    assert.equal(dom.length, 1);
    assert.equal(dom[0], b);
    assert.equal(b.prev, null);
  });

  test("can be passed to Array.prototype.forEach", () => {
    const dom = htmlparser.parse("<p><a></a><b></b><a></a>");
    const links = htmlparser.findAll((n) => n.name === "a", dom);
    const b = htmlparser.findOne((n) => n.name === "b", dom);
    assert.equal(links.length, 2);
    assert.notEqual(b.prev, null);
    links.forEach(htmlparser.remove);
    assert.equal(b.prev, null);
    assert.equal(dom[0].children.length, 1);
  });

  test("removing a child leaves unrelated roots and the child's links intact", () => {
    const dom = htmlparser.parse("<p><a></a><b></b><i></i></p><hr>");
    const [parent, hr] = dom;
    const children = parent.children;
    const [a, b, i] = children;
    htmlparser.remove(b, dom);
    assert.deepEqual(dom, [parent, hr]);
    assert.equal(parent.children, children);
    assert.deepEqual(children, [a, i]);
    assert.equal(a.next, i);
    assert.equal(i.prev, a);
    assert.equal(b.parent, parent);
    assert.equal(b.prev, a);
    assert.equal(b.next, i);
  });

  test("removes every occurrence of a single node", () => {
    const [a, b, c] = htmlparser.parse("<a></a><b></b><c></c>");
    const dom = [a, b, b, c, b];
    htmlparser.remove(b, dom);
    assert.deepEqual(dom, [a, c]);
    assert.equal(a.next, c);
    assert.equal(c.prev, a);
  });

  test("removes nested batches across parents with repeated targets", () => {
    const dom = htmlparser.parse(
      "<p><a></a>BC<i></i>D</p><div>EF<b></b></div>",
    );
    const [p, div] = dom;
    const [a, bc, i, d] = p.children;
    const [ef, b] = div.children;
    htmlparser.remove([i, [ef, [bc, i]]], dom);
    assert.deepEqual(dom, [p, div]);
    assert.deepEqual(p.children, [a, d]);
    assert.equal(a.next, d);
    assert.equal(d.prev, a);
    assert.deepEqual(div.children, [b]);
    assert.equal(b.prev, null);
  });

  test("can remove multiple nodes", () => {
    const dom = htmlparser.parse("<a></a><b></b><a></a>");
    assert.equal(dom.length, 3);
    const links = htmlparser.findAll((n) => n.name === "a", dom);
    assert.notEqual(dom[1].prev, null);
    htmlparser.remove(links, dom);
    assert.equal(dom[0].prev, null);
    assert.equal(dom.length, 1);
  });

  test("can remove multiple nodes when passed array is `children` array of parent node", () => {
    const dom = htmlparser.parse(
      /* HTML */ `<section name="section_phase">
        <field name="title" />
        <field name="description" />
      </section>`,
      { xmlMode: true },
    );
    assert.equal(dom.length, 1);
    const nodesToRemove = dom[0].children;
    assert.equal(nodesToRemove.length, 5);
    htmlparser.remove(nodesToRemove, dom);
    assert.equal(
      htmlparser.serialize(dom, { xmlMode: true }),
      `<section name="section_phase"/>`,
    );
  });
});
