---
paths: ["packages/grammar/src/core/<tier>/<Name>/", packages/grammar/src/common/registry.tsx]
---
# Add a component

A component enters the Grammar only when nothing there can do its job.

**When** you are about to create a folder under `packages/grammar/src/core/<tier>/`.

**Do**

1. Answer in order, in the change's description, and stop at the first that settles it. No answers, no component.
   1. Does a component already do this job? Search `src/core/<tier>`, the [situations](../../ui/situations.md) and the Choose tables. Use it.
   2. Does a `kind`, slot or field cover it? Go to [add-prop](add-prop.md).
   3. Is it a capability or a feature? Name three unrelated products that would use it (chat, billing, a game). If you cannot, it stays in the app.
   4. Do two products need the role? One screen is not a reason.
   5. What does it replace? That goes in the same change ([remove-or-rename](remove-or-rename.md)).
2. Take the first step that holds:

   | Step | When | Add |
   | --- | --- | --- |
   | 1 compose | existing components together give it | nothing: an icon, a title and a line is `SurfaceCard` with `IconTile`, `Heading`, `Text` |
   | 2 context | it changes only because of where it sits | a context the child reads ([change-look](change-look.md)) |
   | 3 fact | same role, anatomy, element and behaviour; the difference is a fact the caller knows | one optional prop ([add-prop](add-prop.md)) |
   | 4 component | a new noun, another element or ARIA role, a required part more or less, a new state machine, or a prop that would make half of the old props meaningless | a component |

3. Draw it for the owner before it is built: a new component is the taste row of [who decides](README.md#who-decides).
4. State its job in one sentence with no "and". A mode that changes what the thing is makes it two components, or one frame with a typed `kind`.
5. Name it as a UI role in English (`CheckList`, `PaneGrid`), never a page or a feature. The vendor's name stays when it has one.
6. Choose its tier ([choose-tier](choose-tier.md)) and ship all of it in one change: its folder; its CSS section; stories; its role and laws in `contexts/grammars/contract.yaml` and `contract.md`; its row of [situations](../../ui/situations.md), since a component without one has no job; `contexts/vendor/wrappers.yaml` if it wraps HeroUI; a row in `contexts/ui/components/<role>.md` only for what a type cannot decide; lint only for what a type cannot stop ([change-rule](change-rule.md)).

**Never** add one to close an item, or a second one beside what it overlaps.

**Held by** review. A wrong tier stamp or import fails R26, and a component with no loading form fails `check:loading` in the package's `npm test`.
