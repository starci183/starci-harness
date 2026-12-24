---
paths: [packages/grammar/src/stories/, contexts/grammars/contract.yaml, contexts/grammars/contract.md]
---
# Prove a change and review it

A Grammar change is proven by four records that say the same thing, read by another agent.

**When** you write a story, finish a change, or review one.

**Do: write all four, in the lane that changes the component**

1. **Code**: its TSX and its CSS section.
2. **Stories** in `src/stories/`: every state the change adds or moves, with loading, empty, error and long text, in both families and in light and dark through the toolbar. Use real content (the longest translated label, an empty value, a large count), beside its neighbours in a card, a pane and a row of controls. Add a narrow container if the part answers its container, and a foreign theme (another palette, radius and font on HeroUI's tokens) if paint is in question. A state no story draws is unproven.
3. **Contract**: its role in [contract.yaml](../../grammars/contract.yaml) and [contract.md](../../grammars/contract.md), rewritten to what it does now, with its `dna` ids and the `mustKeep` laws it owns.
4. **Family**: the part of [common.md](../../grammars/common.md), or of the family's `README.md` or `look.md`, that says how the role is filled, rewritten the same way (CONTRIB-6).

If the change moves nothing in 3 or 4, say so in the report; do not write a line to quiet the notice.

**Do: review**

- Read the four against each other, never a picture. Ask of each new prop who knows its value, of each CSS rule whose section it stands in, of each story which state it draws.
- Read what is not in the diff: the other family, 390 wide, dark, the leftovers of a removed name.
- Send the taste rows of [who decides](README.md#who-decides) to the owner; settle the rest.
- A rejection means a rule is missing or wrong: mend the type, law or page, then the component.

**Never**

- a spec, a snapshot, a test runner or a picture in `packages/grammar`; an assertion in a story's `play`;
- set tokens on the page root from a story: they leak into the next one. Set them on a box of the story;
- "it passes" as a proof of a look.

**Held by** `never.grammar-tests` and `never.grammar-shots` (`SHAPE_FORBIDDEN`), and `npm test` of the package (types, `check:*`, lint, build). The harness's fast gate prints a `grammar-proof` notice for a component changed without a story that names it or without its contract or family page; it never fails, and the reviewer reads it. An app's own proof is [its shapes](../../project/gallery.md).
