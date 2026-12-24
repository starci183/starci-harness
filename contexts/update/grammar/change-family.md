---
paths: [packages/grammar/src/offset-pop/, "packages/grammar/src/core/look-*.css", packages/grammar/src/core/dna.ts, contexts/grammars/core/, contexts/grammars/offset-pop/]
---
# Change one family

Common owns every renderer; a family owns its paint and its few own components.

**When** the change must be seen in Core only or in Offset Pop only.

**Do**

1. Ask first whether it is true in both. If it is, it belongs to Common, and both families are looked at.
2. Read the family's laws and look: [Core](../../grammars/core/README.md), [its look](../../grammars/core/look.md); [Offset Pop](../../grammars/offset-pop/README.md), [its look](../../grammars/offset-pop/look.md).
3. Write the departure in the family's own folder, on the component's own class, inside a layer of that family (`src/common/layers.css`): Core in `src/core/look-*.css`, Offset Pop in `src/offset-pop/`.
4. A situation only one family has gets a component of its own there, by [add-component](add-component.md). It stands in "Only here, and not here" of the family's page.
5. A Common component a family does not have is listed in `src/offset-pop/absent.ts` with what to use instead.
6. Change the family's `look.md` (what it looks like) and `README.md` (why) in the same change.
7. Look at the other family's stories of the same part, to see that nothing moved.

**Never**

- let a debt of Offset Pop drive a rule or a prop of Core or Common;
- change a Common prop, element or ARIA role from a family;
- import one family from the other, or name a family in `contexts/ui`.

**Held by** `NotInOffsetPop` (an absent name does not type-check and names the replacement); `ANATOMY_UI_NAMES_FAMILY` and `ANATOMY_FAMILY_LOOK_HEADINGS` in the contexts gate; the scope and layer of each sheet by review.
