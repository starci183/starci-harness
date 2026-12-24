# UI knowledge

How an agent decides a user interface on any grammar, so that every app built from the same grammar and the
same knowledge comes out the same. Knowledge decides **when and why**; the grammar package owns **what it looks
like**; the app author decides only what the product supplies (facts, copy, routes, data).

Any change a user can see goes board first (the canvas in an app without a board), then code, then the gallery shot from the code, then one review of the whole gallery: [PROJECT-GALLERY-7](../project/gallery.md#project-gallery-7-a-ui-change-goes-board-first-then-code-then-the-gallery-then-one-review) owns the order.

## Start here

- **Asked for a screen:** [think.md](think.md), then the top of the grammar's layout page and the one model page nearest the job ([core](../grammar/core/layout.md),
  [offset-pop](../grammar/offset-pop/layout.md)), then its choices, read whole ([core](../grammar/core/pick.md), [offset-pop](../grammar/offset-pop/pick.md)), and one choice file per part.
  Your answers go into the page's `shape.yaml` before any code.
- **Asked to judge one:** [audit.md](audit.md), and the picture before any rule.

A row suggests: another component is right when the part's `why` says so. Everything below is opened when a row or a question names it.

## The system in one page

```text
product spec (.starcistacks)
  -> COMPOSITION   regions, rank, actions, states, emphasis   decided before any DOM; no CSS value repairs it
  -> PRESENTATION  values on app-owned boundaries             space, type, paint, room; the grammar owns the inside
  -> RENDER        the grammar's components at their sizes     scale.md places every control on one ramp
  -> PROOF         observe the rendered page only             gating lenses + scored lenses + thresholds
```

| File | Holds | Read it when |
| --- | --- | --- |
| [content.md](content.md) | business first: the app's `audience`, business concepts never system internals, wrong versus right for each situation, "Chi tiết kỹ thuật" | writing any copy, a summary, or an error a reader sees |
| [think.md](think.md) | how a request becomes parts, and a part a component | first, for any screen |
| [audit.md](audit.md) | how a picture is judged by someone who did not build it | first, for any audit |
| [pick/](pick/index.yaml) | one file per choice between components: the situation, the component, what is wrongly taken in its place | the index of your grammar (`pick.md`) names the file |
| [composition.md](composition.md) | hierarchy, action and CTA, accent, state and feedback, collection, layout, responsive, taste, coverage | writing a spec or a direction, choosing what goes on a page |
| [the layout page](../grammar/core/layout.md) | one page per grammar ([core](../grammar/core/layout.md), [offset-pop](../grammar/offset-pop/layout.md)): how each place is drawn there, and its whole pages by the reader's job: a picture, a table of regions and places, a link to the page's file | starting any page: open the file of the one with the same job, from the app's own grammar |
| [the look page](../grammar/core/look.md) | one page per grammar ([core](../grammar/core/look.md), [offset-pop](../grammar/offset-pop/look.md)), the same headings in both: how a field, a button, a card, a notice and the rest are drawn there | drawing or judging anything these pages describe in neutral words, from the app's own grammar |
| [loading.md](loading.md) | what drives a loading flag, who draws the skeleton, the laws of a loading state (R367) | drawing a region that waits for reads |
| [scale.md](scale.md) | the one size ramp, the touch floor, density, how every control aligns | choosing a size, or building a grammar component |
| [components/](components/README.md) | one page per component role: job, choice against neighbours, variants, sizes, states, owner split | picking a component |
| [presentation.md](presentation.md) | space, type, paint, room and how they relate | writing layout classes on an app-owned boundary |
| [proof.md](proof.md) + [proof/thresholds.yaml](proof/thresholds.yaml) | lenses, verdict arithmetic, every numeric threshold as data | auditing a render or running UAT |

## Who owns what

| Owner | Owns | Never holds |
| --- | --- | --- |
| `contexts/ui` | the choice and the reason: which component, which rank, which step of the ramp, which owner | a family's values, class names, the Button vendor mapping, lint logic |
| the grammar contract ([../grammar/contract.md](../grammar/contract.md)) and the package that implements it (`@starci/grammar`, grammars [core](../grammar/core/README.md) and [offset-pop](../grammar/offset-pop/README.md)) | components, props, anatomy, token and role names, the size ramp values, the intent x placement map | product facts |
| [../grammar/](../grammar/README.md) | why each family chooses its values, its departures | universal rules |
| [../grammar/heroui.md](../grammar/heroui.md) | what HeroUI ships and what a grammar must keep | when to use a component |
| lint and gates | enforcement: the canon lint (universal), the grammar lint (the contract's API), the HFS checks, the parity gate; a page cites a rule id and never restates what it flags | |
| the app | product facts, data, copy keys, routes, and layout CSS on the boundaries it owns | anything else |
| the product's `.starcistacks` | brand direction, accepted page archetypes, the spec's acceptance assertions, worked examples | universal rules |

Every app is built from the grammar package plus `contexts/` and comes out the same in structure. A structural choice an app
could make two ways is a gap, closed by a grammar API, a ui rule or a lint rule, never left to the app. Adding a grammar
means implementing the contract; nothing in `code/` or `ui/` changes. Which gates run, loosening, secrets and coverage
are [checks/](../checks/README.md), not this tree.

## Three layers decide an interface

Every interface decision belongs to exactly one of three layers, and no layer does another's job:

1. **DNA, by the machine.** The grammar package gives the components and the constraints that make a grammar what it
   is (a label outside its card, a full-bleed divider, no surface inside a surface, the control height, chip padding
   equal to the vendor's), and the gates refuse a violation. These are constraints, never judgement (a law nobody can measure is not in this layer); which constraints
   a grammar holds and which gate enforces each is owned by [grammar/README.md](../grammar/README.md).
2. **Choice, by the authoring model.** Which component, variant and spacing step goes where follows from the reader's question ([think.md](think.md)) and the
   grammar's choices. The rows suggest: a choice names the row it took, or the fact that made it do otherwise.
3. **Taste, by a different reviewer.** Someone who did not build the screen judges its picture by [audit.md](audit.md) and returns findings. All required gates still run.

A choice that the machine could decide moves down to layer 1 as a gate ([project/lint.md](../project/lint.md)
PROJECT-LINT-1); a choice only taste can settle stays out of layer 2 rules.

An agent never re-derives what lint enforces and never invents an API the grammar lacks.

## Ownership words

Used across these files, defined once:

| Word | Meaning |
| --- | --- |
| App | the app writes the layout class on a boundary it owns |
| a component name | the grammar already owns the value; the app passes a prop or nothing |
| gap (`—`) | no published owner exists; the app records `COMMON_CAPABILITY_MISSING` and the grammar adds the capability |
| `APP_REIMPLEMENTATION` | the app writes what a component already owns |
| `APP_OVERRIDE` | the app reaches into a component with a selector or a passed class |
| `DOUBLE_OWNER` | two owners for one distance, edge or fact |

## True in every grammar

A rule here holds in every grammar: it says which thing, when, why and who owns it. How the thing is drawn is the look page of the app's grammar, and a rule that
depends on it links there. A component that one grammar lacks keeps its page here; that grammar's README says what replaces it ([offset-pop](../grammar/offset-pop/README.md#only-here-and-not-here)).

## Reading order

| Reader | Order |
| --- | --- |
| spec or direction writer | think.md, the layout page of the app's grammar (its top, one model page), its `pick.md`, one choice file per part, then composition.md LAYOUT-7 and LAYOUT-8 (each region's place, then its ground) |
| implementer | the page's `shape.yaml` (written with think.md if it is missing), the layout and look pages of the app's grammar, the pages of the components used, then scale.md and presentation.md for the layout it writes itself |
| grammar author | scale.md, components/*, presentation.md, ../grammar/heroui.md, ../grammar/ |
| auditor, UAT | audit.md, then proof.md and proof/thresholds.yaml for what is measured |

## How the rules work

- **Ids are addresses.** `CTA-6`, `GAP-2`, `TASTE-5` are stable ordinal addresses, not severities or scale
  positions. A spec's acceptance assertions cite them; grammar `data-contract` stamps cite them. A closed id is
  never reused.
- **Rules bind what is certain.** One rule never reads two ways. What only an eye can settle stays a question of
  think.md and audit.md, with its reason and examples, and never becomes a fixed answer.
- **Feedback is fixed at its root, never piles up.** An owner correction becomes a stricter general rule in the rule it
  corrects or a grammar API that removes the choice ([contexts/README.md](../README.md#feedback-is-fixed-at-its-root)).
  It is never a case note beside the rule. Each rule has one place for that correction to land: its own table or its threshold key.
- **Present tense.** A decision is stated as the rule itself, as the tree is; its history lives in git.
- **Necessary, not sufficient.** Passing every rule does not ship a page; the owner's review still decides. After a
  rejected render, fix the surface, then the rule, choice or question that let it through.
- **Names are the contract's.** Component, prop, token and role names are the grammar contract's
  ([../grammar/contract.md](../grammar/contract.md)); ui/ never writes a value or one family's look.
  Verify against the installed package; a missing capability is a gap to record, never an API to invent.
- Product records (a brand direction, a worked console example) live in that product's `.starcistacks`, never here.
