# Changelog

## Unreleased

- Parsing is about 8–15% faster: it creates fewer short-lived objects, about a third less garbage per tag and two thirds less per comment, also when `removeComments` drops it.

## 2.1.0

- `parse` has a new option, `removeComments`, which leaves comments out of the DOM and joins the text on both sides of each one.
