# @starci/prettier-config

The one StarCi Prettier config, for back end and front end. Prettier is the only formatter: no lint rule judges layout.

```json
{ "prettier": "@starci/prettier-config" }
```

Install it from the npm registry at the exact version in the StarCi runtime's `cli/data/pins.yaml` (see [`packages/README.md`](../README.md)).

## The choice

`printWidth: 120`, `tabWidth: 4`, `semi: false`, `singleQuote: false`, `trailingComma: "all"`; JSON, YAML and Markdown use 2 spaces.

`endOfLine` is `auto` so a Windows checkout with `core.autocrlf` is not flagged.
