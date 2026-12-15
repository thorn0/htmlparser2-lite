# htmlparser2-lite

[![npm](https://img.shields.io/npm/v/htmlparser2-lite.svg)](https://www.npmjs.com/package/htmlparser2-lite) [![npm bundle size (minified)](https://img.shields.io/bundlephobia/min/htmlparser2-lite.svg)](https://unpkg.com/htmlparser2-lite) [![npm bundle size (minified + gzip)](https://img.shields.io/bundlephobia/minzip/htmlparser2-lite.svg)](https://bundlephobia.com/result?p=htmlparser2-lite)

> [Fast & forgiving HTML/XML parser](https://github.com/fb55/htmlparser2) for the browser, < 6 KB gzipped, no dependencies

A compact reimplementation of [`htmlparser2`](https://github.com/fb55/htmlparser2) and friends: the API of `htmlparser2` 3.x with the [parsing rules](#parsing-rules) of `htmlparser2` 12. It passes the [`htmlparser2`](https://github.com/fb55/htmlparser2/tree/v3.10.1/test/Events) 3.x and [`domhandler`](https://github.com/fb55/domhandler/tree/v2.4.2/test/cases) 2.x test suites, except for the unsupported features listed below and the cases where the parsing rules have changed since.

## Usage

```js
import { parse, serialize, findAll } from "htmlparser2-lite";

const dom = parse('<p>Hello <a href="/x">world</a>');
for (const link of findAll("a", dom)) link.attribs.target = "_blank";
serialize(dom); // '<p>Hello <a href="/x" target="_blank">world</a></p>'
```

Also works with `require("htmlparser2-lite")`, AMD, and as a `<script>` that defines the `htmlparser` global:

```html
<script src="https://unpkg.com/htmlparser2-lite"></script>
<script>
  const dom = htmlparser.parse("<p>Hello</p>");
</script>
```

### Parser events

Use `Parser` to receive events without building a DOM. As in `htmlparser2` 12, both tag callbacks receive a final boolean argument, `isImplied`. Handlers that don't need it can omit it.

```js
import { Parser } from "htmlparser2-lite";

new Parser({
  onopentag(name, attribs, isImplied) {
    console.log("open", name, isImplied);
  },
  onclosetag(name, isImplied) {
    console.log("close", name, isImplied);
  },
}).end("<p><b></p>");
// open p false
// open b false
// close b true
// close p false
```

- `onopentag(name, attribs, isImplied)` receives `false` for an explicit start tag. In HTML, a stray `</p>` or `</br>` produces an open with `true` and empty attributes, followed by a close with `false`.
- `onclosetag(name, isImplied)` receives `false` only for the element matched by an explicit end tag. It receives `true` when a start tag, an ancestor's end tag or the end of the input closes the element. Void elements like `<br>` and recognized self-closing tags like `<x/>` in XML also close with `true`. In ordinary HTML the slash in `<x/>` is ignored unless `recognizeSelfClosing` is enabled.

## Options

`parse(markup, options)` and `new Parser(handler, options)`:

| Option | Default | Effect |
| --- | --- | --- |
| `xmlMode` | `false` | Parse XML: `<script>`, `<title>` etc. contain markup, no elements are void or closed implicitly, `/>` closes elements, CDATA sections are recognized, `<!x>` and `<?x?>` are directives |
| `lowerCaseTags` | `true` in HTML, `false` in XML | Lowercase tag names |
| `lowerCaseAttributeNames` | `true` in HTML, `false` in XML | Lowercase attribute names |
| `recognizeCDATA` | `false` (always on in XML) | Parse CDATA sections as CDATA instead of comments (or, in SVG and MathML, text) |
| `recognizeSelfClosing` | `false` (always on in XML, SVG and MathML) | Close elements written as self-closing (`<x/>`) |
| `decodeEntities` | `false` | Decode character references, see [below](#decoding-character-references) |

Here and below, "in SVG and MathML" means inside `<svg>` and `<math>`, except inside `<foreignObject>`, `<desc>`, `<title>`, `<mi>`, `<mo>`, `<mn>`, `<ms>`, `<mtext>` and `<annotation-xml>` there, whose content is HTML again.

`parse` only:

| Option | Default | Effect |
| --- | --- | --- |
| `normalizeWhitespace` | `false` | Replace each run of whitespace in text with a single space |
| `removeComments` | `false` | Leave comments out, to save memory where they aren't needed: no nodes are created for them, also for the markup parsed as comments (e.g. `<?xml?>` in HTML). The text on both sides of a comment becomes one text node, whose `startIndex` and `endIndex` then include the comment |
| `removeDirectives` | `false` | Leave directives out, to save memory where they aren't needed: no nodes are created for the doctype, and in XML for `<?xml?>` and the other `<?…?>` and `<!…>`. The text on both sides of a directive becomes one text node, whose `startIndex` and `endIndex` then include the directive |
| `withStartIndices` | `false` | Set `startIndex` of nodes: the index of their first character in the input |
| `withEndIndices` | `false` | Set `endIndex` of nodes: the index of their last character (for elements, of their end tag) |

`serialize(dom, options)`:

| Option | Default | Effect |
| --- | --- | --- |
| `xmlMode` | `false` | `true`: output XML. `"foreign"`: output HTML as inside SVG or MathML (which `false` switches to inside `<svg>` and `<math>`) |
| `spaceInSelfClosing` | `false` | Write self-closing elements as `<x />` instead of `<x/>` |
| `decodeEntities` | `false` | For a DOM parsed with `decodeEntities`: escape `&`, `<`, `>` in text and `&`, `<`, `"` in attribute values (not just `<` and `"`) |

The text of the elements whose text is raw in HTML (`<script>`, `<style>`, `<xmp>`, `<iframe>`, `<noembed>`, `<noframes>`, `<plaintext>`) isn't escaped, except in SVG and MathML. That's in XML output too, unless `decodeEntities` is set, so that HTML can be written with XML syntax (e.g. parsed with `recognizeSelfClosing` and serialized with `xmlMode: true`).

Nodes that are part of a DOM are written as in the whole DOM, e.g. the content of an element inside `<svg>` as SVG.

So that the output is parsed into the same elements, elements like `<foreignObject>` aren't self-closing (as when parsing), `>` is escaped as `&gt;` in comments where it would end them early (e.g. `<![CDATA[-->]]>` is a comment in HTML), and an attribute name starting with `=` is written after a `/` (not to be the value of the attribute before it).

See the [type definitions](https://github.com/thorn0/htmlparser2-lite/blob/master/src/htmlparser2-lite.d.ts) for details.

## Decoding character references

By default, character references like `&amp;` stay as they are. With the `decodeEntities` option, they're decoded in text and attribute values (not in comments, CDATA, and in HTML, not in the elements whose text is raw, like `<script>` and `<style>`):

- In HTML mode, `decodeEntities: true` requires a DOM. It decodes most numeric references and the five XML entities directly and uses the browser for the rest.
- In XML mode, `decodeEntities: true` decodes the XML entities and numeric references, which works everywhere.
- Where there's no DOM (Node, workers), pass a function, e.g. using the [`entities`](https://github.com/fb55/entities) package:

  ```js
  import { decodeHTML, decodeHTMLAttribute } from "entities";

  const dom = parse(html, {
    decodeEntities: (text, inAttribute) =>
      inAttribute ? decodeHTMLAttribute(text) : decodeHTML(text),
  });
  ```

  `inAttribute` tells attribute values from text, because HTML decodes them differently: in attribute values, a named reference without `;` followed by `=` or a letter or digit isn't decoded, so that URLs keep their query parameters (`?a=1&copy=2` stays as it is, while in text it's `?a=1©=2`).

To serialize a decoded DOM, pass `decodeEntities: true` to `serialize` as well. By default, it escapes only `<` in text and `"` in attribute values, because text that wasn't decoded is still escaped. With the option, it escapes `&` and `>` too (in attribute values, `&` and `<`), so that decoded text is escaped again.

## Includes

- `Parser`: [`htmlparser2`](https://github.com/fb55/htmlparser2) 3.x's parser API with the [`isImplied` argument](#parser-events) of `htmlparser2` 12
- `parse`: builds a DOM compatible with [`domhandler`](https://github.com/fb55/domhandler) 2.x (except that in XML mode, `<script>` and `<style>` elements have the type `tag`, like in later versions)
- `serialize`: [`dom-serializer`](https://github.com/cheeriojs/dom-serializer) with a fix for [#26](https://github.com/cheeriojs/dom-serializer/issues/26)
- The most useful parts of [`domutils`](https://github.com/fb55/domutils)
- A `create` utility function for simple DOM node creation
- [TypeScript type definitions](https://github.com/thorn0/htmlparser2-lite/blob/master/src/htmlparser2-lite.d.ts)

## Excludes

- Streaming: the whole input is passed to `Parser#end`. There are no `write`, `parseComplete`, `reset`, `pause`, `resume` methods and no events useful only for streaming: `onopentagname`, `onattribute` (use `onopentag`), `oncommentend`, `onreset`, `onparserinit`, `onerror`
- [`FeedHandler`](https://github.com/fb55/htmlparser2/blob/v3.10.1/lib/FeedHandler.js), `DomHandler`, `Tokenizer`
- The `withDomLvl1` option
- Some functions from `domutils`
- [Automatic fix-up](https://github.com/cheeriojs/dom-serializer/commit/78093e974872c5250922b07542095785ea4637e9) of mixed-case attribute names when serializing, e.g. of `viewbox` in SVG to `viewBox`. Set the `lowerCaseAttributeNames` option of the parser to `false` to retain the casing. (The names of SVG elements get their case when parsing, see the [parsing rules](#parsing-rules).)

## Parsing rules

The parsing rules are those of `htmlparser2` 12, which follows the HTML spec more closely than 3.x did. Compared to 3.x, in HTML:

- `<!-->` and `<!--->` are empty comments, and comments also end with `--!>`
- `<!…>` (except for `<!doctype…>`), `<?…>`, and `</` followed by anything but a letter or `>` start comments ending at the next `>` (e.g. `<?xml?>` is the comment `?xml?`). `</>` is ignored.
- Tags start with a letter, so `<1>` is text
- The content of `<title>`, `<textarea>` (decoded, see [`decodeEntities`](#decoding-character-references)), `<xmp>`, `<iframe>`, `<noembed>`, `<noframes>` and `<plaintext>` (till the end of the input) is text, like that of `<script>` and `<style>`. In SVG and MathML, all of them contain markup, `<script>` and `<style>` too. With `recognizeSelfClosing`, `<script/>` etc. are empty.
- `<![CDATA[…]]>` is text in SVG and MathML
- Unterminated `<![CDATA[` is a comment till the end of the input
- More elements are closed implicitly (e.g. `<p>` by `<div>`, `<dt>` by `<dd>`, `<td>` by `<th>`, `<thead>` by `<tbody>`)
- A `<form>` in another one is ignored
- SVG element names get their case (e.g. `clipPath`), and `<image>` outside SVG and MathML is `<img>`
- An `<svg/>` closed by `/>` doesn't make `/>` close the elements after it

## Differences from `htmlparser2` 12

- Implied closes follow the development version of htmlparser2 (unreleased as of 12.0.0): `<th>` closes an open `<td>` too, and `<thead>`, `<tbody>` and `<tfoot>` close open table sections, rows and cells (e.g. `<table><td>a<th>b` gives sibling cells, not a `<th>` inside the `<td>`).
- An unterminated tag at the end of the input, and in XML, an unterminated `<!…>` or `<?…?>` there, is dropped. htmlparser2 turns a part of it into text in some cases, e.g. `</a b` into `b`, and in XML, `<?x` into `x`.
- The data of an XML processing instruction includes the final `?` (e.g. `?xml version="1.0"?`), so that it's serialized as it was.
- `startIndex` and `endIndex` are the exact range of each node's markup, and an element closed implicitly by a start tag ends right before that tag. In htmlparser2, the ranges are off in some cases.
- Text comes in one `ontext` event up to the next markup, including any `<` that doesn't start markup. htmlparser2 can split it, e.g. at such a `<`.
- In `<title>` and `<textarea>`, `decodeEntities` also decodes references after a partial end tag. For example, `<title><&amp;</title>` gives `<&` here and `<&amp;` in htmlparser2 12.0.0.
- With `lowerCaseTags: false`, the end tag that ends the text of `<script>`, `<style>` etc. closes the element whatever the case of their names (e.g. `</style>` closes `<STYLE>`). In htmlparser2, the markup after it is then inside the element.
- In XML, `</` followed by `/` is text. htmlparser2 makes `<//x>` the comment `/x`.
- In XML, `/>` always closes the element here. In htmlparser2, explicitly setting `recognizeSelfClosing: false` disables this even in XML.

## Security

htmlparser2-lite isn't a sanitizer. It follows the parsing rules of `htmlparser2` 12, not the tree construction rules of the HTML spec, so browsers can parse markup that looks harmless in its DOM into other elements, also after `serialize`. For untrusted HTML that is rendered, use a sanitizer that uses the browser's own parser, e.g. [DOMPurify](https://github.com/cure53/DOMPurify) in the browser. For example:

- `<noscript><p title="</noscript><img src=x onerror=alert(1)>">` is a `<p>` with a `title` here. With scripting enabled, browsers parse the content of `<noscript>` as text, which `</noscript>` ends, so `<img>` is an element.
- `<svg><p><style><!--</style><img src=x onerror=alert(1)>-->` is a comment in `<style>` here. In browsers, `<p>` leaves SVG, so the content of `<style>` is text, which `</style>` ends, so `<img>` is an element.

What `serialize` does ensure is that for a DOM returned by `parse` and not modified, htmlparser2-lite parses the output into the same elements and attributes, if `serialize` gets `xmlMode: true` for a DOM parsed with it and `decodeEntities: true` for one parsed with `decodeEntities`, and the output is parsed with the options that the DOM was parsed with (plus `recognizeSelfClosing` for HTML written with `xmlMode: true`). Exceptions: with `decodeEntities` off, `<` in text and `"` in attribute values come back as `&lt;` and `&quot;`, and in XML, text that ends with `<` or `</` at the end of the input in `<script>`, `<xmp>` etc. is written raw before the end tag (`<script><` gives `<script><</script>`, which `decodeEntities` on for both avoids). A modified DOM can be written into other elements, e.g. `</script>` in the text of a `<script>` ends it.

## Performance

On Node 24 with `decodeEntities: false` for both parsers, `htmlparser2-lite` built a DOM about 2–3× as fast as `htmlparser2` 12 and parsed events about twice as fast in the [benchmark suite](#benchmarks). Run `yarn bench:htmlparser2` to compare on your machine, including serialization with `dom-serializer` and tag queries with `domutils`.

Time grows linearly with the size of the input for any markup, so even malicious HTML can't make parsing hang, and elements can be nested arbitrarily deep. The same goes for `serialize`, `remove` and `create` when they get many nodes at once, so pass all the nodes to remove in one call rather than removing them one by one.

## Browser support

The code is ES2022, it targets [Baseline](https://web.dev/baseline) Widely available browsers and their downstream browsers (browserslist query `baseline widely available with downstream`).

## Migrating from `htmlparser2-20kb`

- The ES module has named exports only: replace `import htmlparser from "htmlparser2-20kb"` with `import * as htmlparser from "htmlparser2-lite"` (or import the functions you use)
- Replace `DomHandler` with `parse`, `getAttribValue(el, name)` with `el.attribs[name]`, `hasAttrib(el, name)` with `Object.hasOwn(el.attribs, name)`, `getSiblings(node)` with `node.parent.children` (for top-level nodes, whose `parent` is `null`, the array returned by `parse`)
- `filter` is renamed to `filterNodes`, so that linters (e.g. `eslint-plugin-unicorn`) don't mistake it for `Array#filter`. Its `recursive` parameter is removed, so `limit` is the third parameter now: replace `filter(test, nodes, true, limit)` with `filterNodes(test, nodes, limit)`, and `filter(test, nodes, false)` with `[nodes].flat().filter(test)` (`nodes` can be a node or an array).
- Replace `parser.write(a); parser.write(b); parser.end()` with `parser.end(a + b)`, and `parser.parseComplete(html)` with `parser.end(html)`. Handle attributes in `onopentag` instead of `onattribute`.
- See the [parsing rules](#parsing-rules), which have changed
- `serialize` escapes `<` in the text of `<noscript>`, and of `<script>`, `<style>` etc. in SVG and MathML (their content is markup when parsing), and leaves the text of `<SCRIPT>` etc. raw whatever the case of the name. It doesn't self-close empty `<foreignObject>`, `<desc>`, `<mi>` etc., and escapes `>` in comments where it would end them early. It ignores nodes of type `root`, pass their `children` instead.

## Size comparison

The current `htmlparser2` on Bundlephobia: https://bundlephobia.com/result?p=htmlparser2

## Development

- `yarn build`: builds `dist/` (`htmlparser2-lite.js` UMD, `htmlparser2-lite.mjs` ES module, types and package metadata) from `src/`, runs the tests and checks the types
- `yarn test`: runs the tests against the built files, including small seeded versions of the fuzzers (`test/round-trip.js`, `test/htmlparser2.js`)
- `yarn fuzz`: runs the fuzzers against the built files, which report the smallest inputs that fail:
  - `node fuzz/round-trip.js [inputs] [seed]`: markup parsed, serialized and parsed again must give the same DOM
  - `node fuzz/htmlparser2.js [inputs] [seed]` compares DOMs, text and tag events (including `isImplied`) with `htmlparser2` 12, except for the [documented differences](#differences-from-htmlparser2-12). It tests HTML and XML with entity decoding on and off.
- `node fuzz/browser.js [inputs] [seed]` writes `tmp/entities.html`. Open it to compare both built bundles with the browser's HTML decoder in text and attributes.

### Benchmarks

Run these from the repository root with Node 24 after `yarn install`.

```sh
yarn bench
yarn bench --baseline HEAD
yarn bench --baseline HEAD --control
yarn bench --baseline npm:2.3.3 --control
yarn bench --baseline HEAD --size-only
yarn bench --baseline v2.3.0 --filter "events/"
yarn bench --filter "^transform/"
yarn bench --baseline v2.3.0 --allocations
yarn bench:htmlparser2
yarn bench:browser --baseline v2.3.0
```

`yarn bench` reports minified and gzipped sizes and time per operation for the UMD and ES module builds. It compiles the working copy of `src/htmlparser2-lite.js` and, with `--baseline`, the same file from a Git revision. Both use the current build settings. The command leaves `dist/` untouched.

Use `--baseline npm:<exact version>` in Node or the browser to compare against the published bundles. The runner installs the specified version of `htmlparser2-lite` with npm in a temporary directory under `tmp/` with install scripts disabled.

Use `--size-only` to skip timing or `--filter` with a case-insensitive regular expression to run selected workloads. The build requires each gzipped bundle to stay below 6,000 bytes.

Each `transform/` workload parses a fresh document, queries and edits it, then serializes it. The built-in workloads rewrite HTML links, trim an RSS feed to 20 items, and recolor SVG paths. The runner compares the full output before timing.

By default, each format runs in four fresh Node processes with equal warmup for both builds. The runner alternates the order of the builds and reverses the workload order in half the processes. It skips the `events/flags` workload if either build lacks `isImplied`.

Times are medians in microseconds per operation. The time change is the median of paired percentage changes within each process, then the median across processes. Positive means slower. The `faster` column counts the processes where the working copy was faster.

Use `--control` in Node or the browser to measure two independent copies of the current build. Controlled timing runs collect eight paired samples instead of four. `A/A |Δ|` shows the median absolute difference between copies, using the paired percentage change from each run. With a baseline, the runner uses all six load orders and reports `run MAD`, the median absolute deviation of the per-run changes in percentage points. Repeat changes close to either measure of noise on an idle machine.

#### Allocations

Use `--allocations` to estimate V8 heap bytes allocated per operation. The runner adds bytes reclaimed by garbage collection during a batch to the change in used heap. This includes temporary objects. It excludes memory outside the V8 heap. Positive changes mean more allocation. Small differences can come from the profiler itself.

If a heap estimate is nonpositive or nonfinite, the runner retries the whole paired sample up to twice, doubling the batch size each time.

After `yarn build`, run `yarn bench:memory` to profile the UMD bundle in Node. Each process parses ten documents of 25,000 items each. HTML decoding uses the test DOM backed by `entities`. The `distinct` case uses unique unknown references.

- `peak` estimates additional heap during parsing, sampled before garbage collections and at the end of each parse.
- `live` measures the largest heap increase with one DOM held after garbage collection.
- `retained` measures the change from the warmed-up heap after releasing all documents and collecting garbage.

#### Comparing with htmlparser2

`yarn bench:htmlparser2` uses the installed `htmlparser2` 12 as the baseline. Both parsers get the same inputs with entity decoding disabled. Event workloads construct a fresh parser per call. Serialization and queries use trees built in advance by each parser. The link query uses a tag name in lite and a predicate in `domutils`.

#### Local files

Both runners accept repeated `--html`, `--xml`, `--rss` and `--svg` flags for local UTF-8 files. The report maps each filename to a number. Use `--filter "file-"` to run only these workloads.

```sh
yarn bench --baseline v2.3.4 --control --filter "transform/file-" --html page.html --rss feed.rss --svg chart.svg
yarn bench:browser --baseline v2.3.4 --filter "file-" --html page.html --xml data.xml
```

- `parse/file-N` measures parsing in Node. The browser reports `browser/file-N` and `browser/file-N-decoded` with entity decoding off and on.
- `serialize/file-N` serializes an unedited DOM built before timing.
- `transform/file-N` sets `rel="noreferrer"` on HTML links with a nonempty `href`, keeps the first 20 RSS items, or sets the stroke of SVG paths to `currentColor`. Generic XML files have no edit workload.

#### Browser runs

`yarn bench:browser` writes an offline page to `tmp/bench.html`. Open the printed URL in a browser and keep the tab in the foreground until it finishes. By default, each format runs four times with fresh copies of the bundles in the same tab. HTML entity benchmarks cover decimal, hexadecimal, named and mixed references in text and attributes. Warm cases repeat one input. Cold cases rotate through three disjoint sets of numeric references. `browser/unknown-new` cycles through more unknown names than the cache holds. `browser/unknown-repeat` repeats three unknown names.

## Releases

Update the version in `src/package.json` and the changelog, then commit the changes. Push a new tag of the form `vMAJOR.MINOR.PATCH` matching that version. The [publish workflow](https://github.com/thorn0/htmlparser2-lite/blob/master/.github/workflows/publish.yml) runs `yarn build` and publishes the tested `dist/` directory via [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/).
