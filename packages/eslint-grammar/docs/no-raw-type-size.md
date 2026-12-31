# No raw type size

Law module: `type/no-raw-type-size.ts`. Finding code: `FE_RAW_TYPE_SIZE`.

Type is a Grammar role. An app draws text with `<Text role="label.item">`, or puts the public class of a role (`starci-type-label-item`, dots as dashes) on an element of its own. The ten roles are figure, title.page, title.section, label.item, body, label.field, label.group, caption, badge and code.

## `starci-grammar/no-raw-type-size`

In product source it reports:

- a Tailwind text-size utility in a class string: `text-xs`, `text-sm`, `text-base`, `text-lg`, `text-xl`, `text-2xl` and larger, or an arbitrary length (`text-[13px]`), with any variant prefix or `/leading` suffix;
- a weight, face, style, case, leading or tracking utility in a class list: `font-medium`, `font-serif`, `italic`, `uppercase`, `leading-6`, `tracking-wide` (`font-mono` passes);
- a `fontFamily` that names a face, as a key or an attribute (a token or `inherit` passes);
- a `fontSize` key of an object (a JSX `style`, a style constant, a chart option) and a `fontSize` JSX attribute;
- a CSS `font-size` declaration written in a string or a template literal.

It leaves alone colour utilities (`text-muted`), the role classes, the app's theme layer (`modules/brand/`, the tokens), Grammar's own sources, and Fragment regions. App stylesheets are judged by the CSS canon: `starci/token-only` refuses a `font-size` that is not a token, and `starci/no-grammar-private-token` refuses the Grammar's type tokens.

**Invalid**

```tsx
<span className="text-sm font-medium">{name}</span>
<div style={{ fontSize: 12 }}>{note}</div>
```

**Valid**

```tsx
<Text role="label.item">{name}</Text>
<span className="starci-type-caption">{note}</span>
```
