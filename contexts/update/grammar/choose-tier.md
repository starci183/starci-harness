---
paths: ["packages/grammar/src/core/{leaf,branch,composite,frame}/", packages/grammar/src/core/tier.ts]
---
# Choose a tier

The folder is the tier, and the tier says what a component may import, hold and take.

**When** you choose a folder for a component, move one, or want to give one `children`.

## Which tier

Choice `tier.choose.component`: which tier a component belongs to. The first row that applies wins; choose by what it does, not by its size.

| Row | When | Tier | State | May import | Props | `children` | Held by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| frame | it owns a region (tracks, inset, scroll, ground, overlay) and adds no content | frame | layout or a portal | everything below | role props | yes | `starci-grammar/tier-props`; R26 |
| composite | it draws a fixed anatomy from fields | composite | none beyond a branch's | branches, leaves, lower composites | typed data, `on*`, at most 3 `ReactNode` slots | never: `NoChildren` | the same |
| branch | it holds its own interaction state and reads no data | branch | `useState` for open, selected, draft | leaves, branches | typed data, `on*`, named slots | never: `NoChildren` | the same |
| leaf | one element or one vendor part | leaf | none beyond the vendor's | the vendor, tokens, leaves | atoms, `on*`, `isLoading` | a string or none: `LabelChild` | the same |
| block | it reads data through hooks (apps only) | block | the app's hooks | composites and below, never a block | `{ shape?, props, on? }` | never | `starci-fe/tier-children`; R26 |

These exceptions stand and no other: `Text` holds inline `Code`, `Link` and `Kbd` (R357); `Tooltip` behind a leaf, through the vendor part, for `disabledReason`; `DataTable` `render` per column, in a client branch (R361); vendor field props do not count in the budget.

**Do**

- Import the vendor part rather than climb a tier. An overlay's body is a frame's, so it needs no exception.
- Say what the component may hold and where it may sit, then make the wrong form fail: a type first, then lint, then a development throw from context, then a DNA law.
- When the usual caller is a wrapper in another file, a one-file lint is not enough: add the case to the render graph (`FE_SURFACE_NESTING`, R356).
- Let a surface read the surface context itself.

**Never** put a surface in a surface, pass depth as a prop, or add an exception without the owner's yes.

**Held by** `NoChildren` and `LabelChild` (the caller's JSX does not compile), `starci-grammar/tier-props`, and R26: `FE_GRAMMAR_TIER_DIRECTION` for imports, `FE_GRAMMAR_TIER_STAMP` for the folder. The number of slots is review.
