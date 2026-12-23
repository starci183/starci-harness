# UI knowledge

How an agent decides a user interface on any grammar, so that every app built from the same grammar and the
same knowledge comes out the same. Knowledge decides **when and why**; the grammar package owns **what it looks
like**; the app author decides only what the product supplies (facts, copy, routes, data).

Any change a user can see goes board first (the canvas in an app without a board), then code, then the gallery shot from the code, then one review of the whole gallery: [PROJECT-GALLERY-7](../project/gallery.md#project-gallery-7-a-ui-change-goes-board-first-then-code-then-the-gallery-then-one-review) owns the order.

## Which component: pick first

Before any code of a screen, run `starci contexts pick "<the request>"`, or open [pick/](pick/index.yaml): nine folders by what the reader does there, one file per choice between
components. Take each part of the screen in turn. A family that answers a row another way says so in its own `contexts/grammars/<family>/pick/`, and the verb answers for the app's
family. A pick is a suggestion: another component is right when the part's `why` says so.

## The system in one page

```text
product spec (.starciwork)
  -> COMPOSITION   regions, rank, actions, states, emphasis   decided before any DOM; no CSS value repairs it
  -> PRESENTATION  values on app-owned boundaries             space, type, paint, room; the grammar owns the inside
  -> RENDER        the grammar's components at their sizes     scale.md places every control on one ramp
  -> PROOF         observe the rendered page only             gating lenses + scored lenses + thresholds
```

| File | Holds | Read it when |
| --- | --- | --- |
| [content.md](content.md) | business first: the app's `audience`, business concepts never system internals, wrong versus right for each situation, "Chi tiết kỹ thuật" | writing any copy, a summary, or an error a reader sees |
| [pick/](pick/index.yaml) | every choice between components: the situation, the component, what is wrongly taken in its place, its code, story and check | starting any screen: say what the reader does, then follow the row |
| [composition.md](composition.md) | hierarchy, action and CTA, accent, state and feedback, collection, layout, responsive, taste, coverage | writing a spec or a direction, choosing what goes on a page |
| [the layout page](../grammars/core/layout.md) | one page per grammar ([core](../grammars/core/layout.md), [offset-pop](../grammars/offset-pop/layout.md)): how each place is drawn there and its whole pages (list, detail, settings, something broken, form, empty) | starting any page: copy the one with the same job, from the app's own grammar |
| [the look page](../grammars/core/look.md) | one page per grammar ([core](../grammars/core/look.md), [offset-pop](../grammars/offset-pop/look.md)), the same headings in both: how a field, a button, a card, a notice and the rest are drawn there | drawing or judging anything these pages describe in neutral words, from the app's own grammar |
| [loading.md](loading.md) | what drives a loading flag, who draws the skeleton, the laws of a loading state (R367) | drawing a region that waits for reads |
| [scale.md](scale.md) | the one size ramp, the touch floor, density, how every control aligns | choosing a size, or building a grammar component |
| [components/](components/README.md) | one page per component role: job, choice against neighbours, variants, sizes, states, owner split | picking a component |
| [presentation.md](presentation.md) | space, type, paint, room and how they relate | writing layout classes on an app-owned boundary |
| [proof.md](proof.md) + [proof/thresholds.yaml](proof/thresholds.yaml) | lenses, verdict arithmetic, every numeric threshold as data | auditing a render or running UAT |

## Who owns what

| Owner | Owns | Never holds |
| --- | --- | --- |
| `contexts/ui` | the choice and the reason: which component, which rank, which step of the ramp, which owner | a family's values, class names, the Button vendor mapping, lint logic |
| the grammar contract ([../grammars/contract.md](../grammars/contract.md)) and the package that implements it (`@starci/grammar`, grammars [core](../grammars/core/README.md) and [offset-pop](../grammars/offset-pop/README.md)) | components, props, anatomy, token and role names, the size ramp values, the intent x placement map | product facts |
| [../grammars/](../grammars/README.md) | why each family chooses its values, its departures | universal rules |
| [../vendor/heroui.md](../vendor/heroui.md) | what HeroUI ships and what a grammar must keep | when to use a component |
| lint packages (`starci-fe/*`, `starci-grammar/*`) | what is checked on app code | reasoning; knowledge cites the rule id |
| the product's `.starciwork` | brand direction, accepted page archetypes, the spec's acceptance assertions | universal rules |

Ownership words used across these files, defined once:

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
depends on it links there. A component that one grammar lacks keeps its page here; that grammar's README says what replaces it ([offset-pop](../grammars/offset-pop/README.md#only-here-and-not-here)).

## Reading order

| Reader | Order |
| --- | --- |
| spec or direction writer | this file, composition.md LAYOUT-7 and LAYOUT-8 (place every region, then its ground), the layout page of the app's grammar, then the [pick](pick/index.yaml) of each placed region and its component page |
| implementer | the placed regions of the screen's `screen.yaml`, the layout and look pages of the app's grammar, composition.md (action, state), the [pick](pick/index.yaml) of each part, the components used, scale.md, presentation.md |
| grammar author | scale.md, components/*, presentation.md, ../vendor/heroui.md, ../grammars/ |
| auditor, UAT | proof.md, proof/thresholds.yaml, then the composition rule being tested |

## How the rules work

- **Ids are addresses.** `CTA-6`, `GAP-2`, `TASTE-5` are stable ordinal addresses, not severities or scale
  positions. A spec's acceptance assertions cite them; grammar `data-contract` stamps cite them. A closed id is
  never reused.
- **No two readings.** If an author could still decide two ways under these rules, that is a defect in the
  knowledge: write the rule that removes the choice, or a grammar API change
  that removes it.
- **Feedback is fixed at its root, never piles up.** An owner correction becomes a stricter general rule in the rule it
  corrects or a grammar API that removes the choice ([contexts/README.md](../README.md#feedback-is-fixed-at-its-root)).
  It is never a case note beside the rule. Each rule has one place for that correction to land: its own table or its threshold key.
- **Present tense.** A decision is stated as the rule itself, as the tree is; its history lives in git.
- **Necessary, not sufficient.** Passing every rule does not ship a page; the owner's review still decides. A
  rejected render means a rule is missing or wrong: fix the surface, then fix the rule.
- **Names are the contract's.** Component, prop, token and role names are the grammar contract's
  ([../grammars/contract.md](../grammars/contract.md)); ui/ never writes a value or one family's look.
  Verify against the installed package; a missing capability is a gap to record, never an API to invent.
- Product records (a brand direction, a worked console example) live in that product's `.starciwork`, never here.
