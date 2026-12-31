# No raw brand value

Law module: `surface/brand-values.ts`. Finding code: `FE_STYLE_TOKEN_ONLY` (the TypeScript half; CSS belongs to `@starci/stylelint-canon`).

## `starci-grammar/no-raw-brand-value`

A look comes from the Grammar, as a prop, a token class or a token. A colour value stands in `modules/brand/brand.css` alone, with a light and a dark value.

| Refused | Inside a `<Fragment>` |
| --- | --- |
| the `style` attribute, also in a spread object, and a style written on a DOM node | refused |
| a hex (`#fff`, `bg-[#fff]`) and a colour function (`rgba(...)`, `oklch(...)`) | refused |
| a palette class (`bg-red-500`), a colour by name in a class or an SVG paint attribute, a pixel length | the region's own |

A region takes its look from its `*.fragment.css`, moved by `data-*` attributes.

```tsx
<div className="bg-red-500" style={{ width: 12 }} />   // refused
<div className="bg-surface p-4" />
```
