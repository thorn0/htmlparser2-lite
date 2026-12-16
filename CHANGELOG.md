# Changelog

## 2.3.7

- Faster parsing with `normalizeWhitespace` when tags are separated by a space or a line break.
- Added benchmarks for whitespace normalization and document edits with varied and unique attribute values.
- Both bundles are about 5.63 KB gzipped, up from 5.61 KB.

## 2.3.6

- Fixed cases where regular expressions kept the last document in memory after parsing or serialization.
- Faster parsing of large inline scripts with many `<` comparisons.
- Faster serialization of short text and attribute values with `decodeEntities` enabled.
- `normalizeWhitespace` can be slightly slower on documents with many short text nodes.
- Added browser benchmarks for edits with entity decoding and memory benchmarks for large document edits.
- Both bundles are about 5.61 KB gzipped, up from 5.37 KB.

## 2.3.5

- Faster parsing of adjacent tags and scanning of tag and attribute names.
- Faster serialization with fewer temporary allocations for repeated tag names.
- Local benchmarks for HTML, RSS and SVG edits in Node and the browser.
- Both bundles are about 5.37 KB gzipped, up from 5.25 KB.

## 2.3.4

- Numeric references without digits, such as `&#x;`, stay literal when decoding HTML in the browser.
- Faster decoding of repeated named HTML references.
- Faster `findOne` and predicate queries with fewer temporary allocations.
- Both bundles are about 5.25 KB gzipped, up from 5.06 KB.

## 2.3.3

- Faster `create` and `remove`, especially when removing a single node from a long list of siblings.
- Less memory allocated when building the DOM.
- Faster serialization of text and attributes that need escaping.
- Faster decoding of adjacent character references. Long text with widely spaced references can be slightly slower.
- Smaller UMD and ES module bundles.

## 2.3.2

- Faster HTML entity decoding, especially for numeric character references.

## 2.3.1

- Faster parsing of short comments and closing of elements left open at the end of input.
- `serialize` uses less temporary memory for deeply nested elements.
- Smaller UMD and ES module bundles.
- Added local benchmarks for browsers, comparisons with htmlparser2 12 and V8 heap allocations.

## 2.3.0

- `Parser` now passes a final `isImplied` boolean to `onopentag` and `onclosetag`, as in `htmlparser2` 12. It tells you whether the parser inferred the tag. Existing handlers can ignore the extra argument.

## 2.2.4

- Faster parsing of comments, CDATA sections, XML processing instructions and text-only elements like `<script>` and `<style>`.
- `serialize` skips unnecessary escaping of raw text, especially useful for large inline scripts.
- `findOne` by tag name is faster on long lists because it can stop at the first match without copying the remaining siblings.

## 2.2.3

- Faster XML entity decoding (`xmlMode: true, decodeEntities: true`): `decodeXML` now scans references directly instead of running a regex callback per match.

## 2.2.2

- Browser entity decoding (`decodeEntities: true` in HTML mode) now shares a bounded cache across parses instead of rebuilding it on every call, and `create` is faster for common calls without attached donor nodes or nested arrays.

## 2.2.1

- Faster parsing of HTML and XML, including short snippets. The parser scans tag and attribute names directly, skips repeated work for matching end tags and allocates less memory for shallow documents.

## 2.2.0

- `parse` has a new option, `removeDirectives`, which saves memory by leaving directives out of the DOM. The text on both sides of each one becomes one text node.

## 2.1.1

- Parsing is about 8–15% faster: it creates fewer short-lived objects, about a third less garbage per tag and two thirds less per comment, also when `removeComments` drops it.

## 2.1.0

- `parse` has a new option, `removeComments`, which saves memory by leaving comments out of the DOM. The text on both sides of each one becomes one text node.
