---
paths: ["packages/grammar/src/core/**/index.tsx", "packages/grammar/src/core/*Context.tsx"]
---
# Add or change a prop

A prop carries a fact the caller knows at run time; the component turns it into a look.

**When** you add or change a prop, a `kind` value, a slot, a default or a context.

**Do**

1. Ask who knows the value. The data knows it: a prop. The place knows it: a context the parent provides and the child reads. The developer prefers it: nothing; mend the default.
2. Say it in this order: a typed field, a named slot, `children` only on a frame.
3. Make an illegal state not compile: a discriminated union, and a field required when the look depends on it, as `empty` on a list.
4. Keep the default right. A prop almost everyone sets is a wrong default.
5. Stay in the budget: leaf 8, branch 12, composite 12, frame 10 own props. Over it, the component is two.
6. Name the fact (`isDisabled`, `tone`), never the look (`rounded`, `big`). No two names mean the same.
7. Put a context beside the parent that provides it, exported from the same tier.
8. In doubt, write both forms as a caller would, and take the one with no look in it.

| Wrong | Right |
| --- | --- |
| `IconTile plate="none"` | context: the marker it sits in |
| `Footer groupLabel="strong"` | the Footer decides its label's weight |
| `Page inset="compact"` | `Page fill="container"` states the fact; the Page picks its inset |
| `Tabs indicator="progress"` | `Tabs advance={{ every: 6000 }}` states the behaviour; the bar follows |
| `Hero align="center"` | the Hero centres itself when it has no media |
| `IconTile shape="square"` | nothing: every tile is round |
| `density`, `ground`, `emphasis` on any component | the host's context, or a fact of the content (`artworkInk`) |

**Never**

- `variant` (Button and IconButton excepted: `primary`, `border`, `danger`, `link`), `className`, `style`, a colour, a radius or a size in pixels;
- a function prop that returns nodes on anything a server component may use; pass the nodes;
- an alias, a `deprecated` value, or an old name still accepted ([remove-or-rename](remove-or-rename.md)).

**Held by** types; `starci-grammar/tier-props` for `className` and `children`; R361 in an app for a function handed over from a server file. The budget, the names and "no look" are review: the reviewer asks "who knows this value?" of every new prop.
