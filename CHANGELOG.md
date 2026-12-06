# Changelog

## Unreleased

- `parse` has a new option, `removeDirectives`, which saves memory by leaving directives out of the DOM. The text on both sides of each one becomes one text node.

## 2.1.1

- Parsing is about 8–15% faster: it creates fewer short-lived objects, about a third less garbage per tag and two thirds less per comment, also when `removeComments` drops it.

## 2.1.0

- `parse` has a new option, `removeComments`, which saves memory by leaving comments out of the DOM. The text on both sides of each one becomes one text node.
