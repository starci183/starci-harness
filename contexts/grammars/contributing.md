# Adding to the grammar

How a component enters `@starci/grammar`, or a prop enters a component. Read by anyone proposing one. The tiers are
the ladder below, the card's shape is the `kind` union of [contract](contract.md#card), and the situation each component
answers is a row of [pick](../ui/pick/index.yaml); a component that has no row has no job yet.

The default answer is no. Every component is a choice each later author has to make, and a wrong choice is what the owner corrects.

## The laws

Eight laws decide every addition; each names what holds it.

| Law | Says | Held by |
|---|---|---|
| 1 One job, one component | if two components could carry a job, one goes, in the same change | the question below; a [pick](../ui/pick/index.yaml) row has one component |
| 2 A fact in, a look out | a prop states a fact, no prop chooses a look, and a default needs no prop | the prop rules below; types |
| 3 Data before slots, slots before children | a typed field first, then a named slot, `children` only on a frame | tier table; `NoChildren` and `LabelChild` |
| 4 Wrong composition fails in order | it does not compile, then does not lint, then does not render | types, the R-numbered rules, a development throw, DNA laws |
| 5 The app owns its paint, the grammar its structure | neither reaches into the other | [theme](#paint), `starci/theme-layer-shape` |
| 6 A claim names its enforcer | CONTRIB-8, and every enforcer runs | [who holds each proof](../ui/proof.md#who-holds-each-proof) |
| 7 One component owns its look | a component's paint, edge, corner, type and shadow are set only in its own section; a parent varies a child by context the child reads or by a fact prop, never by a rule that reaches into the child | `component-owns-look` (stylelint-canon), the lock layer |
| 8 No interim (owner 2026-12-18: "k tạm kỉ luật để hoàn thiện cả harness lẫn 3 repo") | a gap is filled in Grammar first and the app follows; no app fills it on its own, not even "for now" | `fragment-reason-form`: a Fragment reason reads `external: <product>` only |

## Something looks wrong: fix it at its root

The owner, 2026-12-22, settled what an agent does when a picture is ugly, crowded or off: it does not patch the page it is on. It asks where the
fault lives and mends it there, by itself when the fault is plain and after the owner's word when it is taste.

Choice `finding.choose.root`: where a finding is fixed. The first row that applies wins.

| Row | When | Fix | Written as |
| --- | --- | --- | --- |
| page | the Grammar draws it right elsewhere; this page took the wrong component, too many, or a wrong order | that page | `root: page` |
| grammar | the component is used as its page says and every page that uses it looks wrong the same way | the Grammar, once; every page follows | `root: grammar` |
| law | the rules were kept and it is still wrong, or no rule speaks of it | the rule in the harness, with the picture as its reason | `root: law` |

Choice `finding.choose.authority`: who may decide the fix.

| Row | When | Who |
| --- | --- | --- |
| plain | it breaks a written rule; it can be measured (contrast, overflow, a target too small); two or more strong colours compete in one part; a colour carries no meaning | the agent fixes it and says so |
| taste | it changes a base colour, the typeface or the corners; it adds or removes a component; it changes what the owner settled; two agents disagree | the agent draws before and after and the owner decides |

**One hand on the Grammar.** An agent on a page never opens the Grammar in the middle of its work. It writes the finding (the picture, the rule, `root`); one
agent holds the Grammar, gathers the findings that say the same thing, and fixes the cause once. Then every shape that draws with the part is shot again; one
that got worse stops the change. The rule goes into the harness in the same change, or the next agent repeats the fault.

Five that happened: a page of raised boxes became lines on the ground (`page`); the orange notice in a dialog lost its ground (`grammar`); the red and green
step bar was drawn in four ways and the owner took the grey one (`grammar`, taste); a failed read shown as a red alert got its own rule (`law`); Offset Pop
looked like Core with outlines because its law forbade any other arrangement (`law`, taste).

**Known gap**: nothing measures that a finding was put at the right root; the reviewer names it and the holder of the Grammar may move it.

## The question to ask first

Before writing anything, answer these in order. Stop at the first that settles it.

1. **Does a component already do this job?** Search the folders of `src/core/<tier>` (the set is what they hold), the
   [pick](../ui/pick/index.yaml) files and the Choose tables. If yes, use it.
2. **Does an existing `kind`, slot or field cover it?** Add a field, not a component.
3. **Is it a capability or a feature?** Name three unrelated products that would use it, chat, billing and a game say. If you cannot, it
   belongs in the app. A feature that looks generic is still a feature: a pricing tick, a leaderboard medal, a conversation list.
4. **Does one screen need it, or the product?** One screen is not a reason. A role two products would use is. An app never fills the
   gap in the meantime (law 8): a `Fragment` is only for drawing another company's product (`external: ChatGPT`), never a stop-gap.
5. **What is removed or narrowed by adding it?** A new component that overlaps an old one replaces it in the same change.

Write the answers in the change's description. No answer, no component.

## Field, context or component

When question 1 or 2 did not settle it, decide which one it is. Stop at the first row that holds.

| Step | When | Add | Example |
|---|---|---|---|
| 1 Compose | existing components composed together give it | nothing | an icon, a title and a line of text is `SurfaceCard` with `IconTile`, `Heading` and `Text` |
| 2 Context | it changes only because of where it sits | the parent provides a context; the child reads it and switches its own look in its own section | an `IconTile` inside a `Stepper` marker draws without its plate: `Stepper` provides `MarkerContext`, and `IconTile` stamps `data-grammar-in-marker` on itself |
| 3 Fact field | same role, same anatomy, same element and ARIA role, same core behaviour, and the difference is a fact the caller knows | one optional prop, a closed named union, stating a fact | `Badge kind="count"`, `Dialog presentation="inline"`, `Tabs advance={{ every: 6000 }}`, `Dialog progress={0..1}` |
| 4 Component | a new role (it needs a new noun), another element or ARIA role, a required part added or removed, a new state machine, or the new prop would make half of the old props meaningless | a new component, and what it overlaps is removed in the same change | `ProductFrame` (holds a screen at its design size and scales the whole block to fit), `CheckList`, `VideoPlayer`, `ResizableSplitPane` |

A prop never chooses a look (law 2). These are wrong, with the right form beside them:

| Wrong | Why | Right |
|---|---|---|
| `IconTile plate="none"` | chooses a look | context: the marker the tile sits in |
| `Footer groupLabel="strong"` | chooses a look | the Footer's own default decides the label's weight |
| `Page inset="compact"` | chooses a look | `Page fill="container"` states the fact, and the Page picks its own inset |
| `Tabs indicator="progress"` | chooses a look | `Tabs advance` states the behaviour, and the progress bar follows from it |
| `Hero align="center"` | chooses a look | the Hero centres itself when it has no media |
| `IconTile shape="square"` | a look, and refused by the owner (2026-12-18: "không vuông") | none: every tile is round |

Names are roles, in English, never a page (`CheckList`, not `SiteFooterStrong`). A name that means the same as an existing one goes
back to step 3. When unsure, draft both forms with a usage snippet each, decide by this table, and ask the owner with the snippets if
it is still open. Never add one to close an item.

## One job

One sentence, no "and". The sentence becomes the Job section of its page. If the props need a mode that changes what the thing is, it is
two components, or one frame with a typed `kind`. A `layout` whose item type changes between values is the warning sign.

## Naming

The name says what it does as a UI role, in English, never a product feature. `PaneGrid`, not a chat
layout. A prop name states a fact (`isDisabled`, `tone`), never a look (`rounded`, `big`), except the Button's one `variant` (primary, border, danger). Vendor names stay when the vendor has
one. No two names mean the same, and nothing is aliased: a renamed thing is renamed in every app in the same change and the old spelling is gone.

## Which tier

The folder is the tier and a check holds it (`data-tier` equals the folder). Pick by what it does, not by size. One ladder serves
the grammar and apps, with `block` added in apps; a tier imports nothing above it.

Choice `tier.choose.component`: which tier a component belongs to. The first row that applies wins.

| Row | When | Tier | State | May import | Props | `children` | Held by |
| --- | --- | --- | --- | --- | --- | --- | --- |
| frame | it owns a region: tracks, an inset, a scroll, a ground, or an overlay; it adds no content of its own | frame | layout or a portal | everything below | role props | yes: this is the tier's job | `starci-grammar/tier-props`; imports by R26 `FE_GRAMMAR_TIER_DIRECTION`, the folder stamp by `FE_GRAMMAR_TIER_STAMP` |
| composite | it draws a fixed anatomy from fields | composite | none beyond a branch's | branches, leaves, lower composites | typed data, `on*`, at most 3 `ReactNode` slots each named for its role | never: `NoChildren` | `starci-grammar/tier-props`; the same R26 checks |
| branch | it holds its own interaction state and reads no data | branch | `useState` for open, selected or draft | leaves, branches | typed data (`items`, `options`), `on*`, named slots | never: `NoChildren` | `starci-grammar/tier-props` |
| leaf | one element or one vendor part | leaf | none beyond the vendor's | the vendor, tokens, leaves | atoms, `on*`, `isLoading` | a string or none: `LabelChild` | `starci-grammar/tier-props` |
| block | an app world: it reads data through hooks (apps only) | block | the app's hooks | composites and below, never a block | `{ shape?, props, on? }` | never | `starci-fe/tier-children`; R26 |

A prop type extends `NoChildren` (`{ children?: never }`) or `LabelChild` (`{ children?: string }`) in a tier that takes no
`children`, so nested JSX fails to compile for every caller. `children` outside a frame, or any new exception, needs the owner's
yes. Each exception has its reason and its holder; no other exists.

| Exception | Reason | Held by |
| --- | --- | --- |
| `Text` inline content | a sentence holds `Code`, `Link`, `Kbd` | R357 `text-inline-only` refuses a block component in it |
| `Tooltip` behind a leaf | `disabledReason` needs one; the leaf uses the vendor part | the import check sees no upward edge |
| `DataTable` `render` per column | a cell draws from row data; a client branch | R361: no function prop from a server file |
| Vendor field props over budget | parity forwards them | the budget counts own props only |

Import the vendor part rather than climb. A frame is the only tier that takes `children`, and a `Dialog` or `Drawer` body is a
frame's, so overlays need no exception.

## Props

- **Data before slots, slots before children.** A typed field if the content has a shape, a named slot if it does not, `children` only on a frame.
- **A budget.** Leaf 8, branch 12, composite 12 with at most 3 `ReactNode` slots, frame 10. Vendor props forwarded for
  parity do not count. Over budget means two components.
- **No look props.** No `variant` (the Button's four looks excepted), `className`, `style`, colour, radius or size in pixels. A look is resolved from context or kind.
- **Illegal states do not compile.** Use a discriminated union, and make a field required when the look depends on it, as `empty` on a list.
- **Default right.** The component with no optional prop looks correct. A prop that almost everyone sets is a wrong default.
- **No render callbacks on anything a server component may use.** Pre-rendered `ReactNode` fields cross the client boundary; functions do not.

## Composition

State what it may hold and where it may sit, then make the wrong form fail: type first, then lint, then a development throw from context, then a DNA law
on the render. A one-file lint alone is not enough when the usual caller is a wrapper in another file: add the case to the render graph
(`FE_SURFACE_NESTING`). A surface is never placed in a surface. It reads the surface context itself; a caller never passes depth.

## Where it goes

| What | Where |
|---|---|
| The component | `packages/grammar/src/core/<tier>/<Name>/index.tsx`; the tier is chosen by the table above |
| Its look | its own section of `packages/grammar/src/common/styles.css` or its own `components-<group>.css`, selected by its own class or by stamps it sets on itself; never `.parent .child` |
| A family's departure | `src/core/` or `src/offset-pop/`, only for that family, on the component's own class |
| Context it reads | beside the parent that provides it, exported from the same tier |
| Stories | `packages/grammar/src/stories/<Name>.stories.tsx`, every state, both families, light and dark |
| Role and laws | `contexts/grammars/contract.yaml` and `contract.md`; laws measure the component on its own stories and on the stories where it sits inside another component |
| Lint for what a type cannot stop | `packages/eslint-grammar-common` (spec, `why`, doc page, R-number in `hfs/rules.yaml`) |
| Choose row, only for what a type cannot decide | `contexts/ui/components/<role>.md` |

Example: the Stepper marker, done right.

```tsx
// src/core/composite/Stepper/index.tsx
<MarkerContext.Provider value={true}>
    <IconTile icon={HeroCheckCircle} tone="success" size="item" />
</MarkerContext.Provider>

// src/core/leaf/IconTile/index.tsx
const inMarker = useContext(MarkerContext)
<span className="starci-core-icon-tile" data-grammar-in-marker={inMarker ? "" : undefined} ...>
```
```css
/* IconTile's own section */
.starci-core-icon-tile[data-grammar-in-marker] { background: transparent; color: inherit; }
/* Deleted from offset-pop/components-navigation.css:85: the Stepper rule that reached into the tile */
```

## Paint

An app must be able to theme it with HeroUI's tokens alone.

- Read HeroUI tokens first, with no literal fallback and no private token in front.
- Each Grammar has its own style: Core takes every colour from HeroUI's palette tokens (accent, default, success, warning, danger, their soft and foreground pairs, and HeroUI's ground and text tokens) and keeps no palette of its own; Offset Pop and the other Grammars may choose their own. A debt of one Grammar never drives a rule of Core. An app adds a tone (an `info` tone, say) with four tokens in its theme and one `GrammarToneRegistry` declaration; no Core rule reads an undeclared tone token (`npm run check:tones`, `DNA-COMMON-TONE-CUSTOM-COMPLETE`).
- Never write a colour, radius, font family, shadow or duration in a component rule or in TS. Size and weight come from the Common type ramp.
- A tone on its tint uses `x-soft` with `x-soft-foreground`; a mark alone uses `x`. Words painted in a tone always read `x-soft-foreground`, with or without a ground, never `x` itself; a tinted ground under them is always `x-soft` (owner 2026-12-08: "text dùng <color> nhớ dùng color-soft-foreground, còn nếu kèm bg thì bg-soft"). `x` alone is for a mark: a dot, a border, a ring, a wire, an effect.
- A step card's two edge chips, the run status centred on the top edge and the trigger count centred on the bottom edge, follow the node, not the rule above (owner 2026-12-08): no tinted ground (the card's own surface, only so the card's border does not run through), the node's tone on the chip's border and effects only, words in `x-foreground`. A chip inside the card (the mode badge "Hỏi trước", a status) is the ordinary Chip.
- Never add a token an app must set. A new token derives from HeroUI's with a default.
- Never judge an app's colours. Contrast belongs to a family's own defaults, in its own stories.
- No character is a glyph (owner 2026-12-02): no emoji and no Unicode arrow, check, cross, star or triangle (→ ⇄ ↻ ✓ ✗ ★ ▲) stands for a mark in a
  component, a label, a constant or a story; a mark is a Heroicons outline icon through `Icon` (`leaf/Icon/heroicons.tsx`: check, arrow-path, arrow
  up and down, minus, the run-state set) or the part is redesigned. Content keeps its characters: an emoji reaction a person sends, a Markdown terminal
  line's `✓`/`✕` the writer typed. In an app `starci-grammar/no-typed-arrow` (`FE_NO_TYPED_ARROW`) refuses arrows and the checks and crosses in
  rendered text; the Grammar's own source and stories have no such check (its lint ignores stories) and are held by review.

## Accessibility

Name it: every region, icon-only control and overlay has an accessible name the app supplies. Keep the vendor's roles, keyboard and focus (the
parity gate). State non-colour cues. Meet the target floors without redrawing the box. Stop motion under reduced motion. Say what a live region
announces, and when.

## Server safety

A server component imports Grammar components from `@starci/grammar/common`, so a module that calls a React hook, `createContext` or a region wrapper (`withRegionLoading`, `withRegionInert`, `withRegionGeometry`) begins with `"use client"`. Without it the import fails at render with "Attempted to call withRegionLoading() from the server". `npm run check:client` in `packages/grammar` (part of `npm test`) walks `src/core`, `src/common` and `src/offset-pop` and fails on a module that needs the directive and lacks it as its first statement; a frame that only calls `createElement` stays server-safe. The check also reads the other direction: on the server every export of a `"use client"` module is a reference, so a module without the directive that a public entry reaches renders it, holds it or compares it, and never calls it or reads a property of it ("Attempted to call isTabTuple() from the server", at request time, with a green build). A helper or a constant both sides need stands in its own module without the directive (`PageHeader/tabTuple.ts`, `stepCardSize.ts`). An app's server components have the same need, so a public value (not a component, a context or a hook) that reaches `/common`, `/core`, `/offset-pop` or a `/core/ext` entry through a `"use client"` module fails the check too, and an entry file itself carries no directive. The few that only work on the open page (`toastQueue`, `createToastQueue`, `schemeOf`, `resolveOverlayContainer`, `startScheduleDrag`) are named with their reason in the check's `NEEDS_BROWSER`.

## Skeleton parity

A component that shows content takes `isLoading` (a frame or list component also an `error` slot beside its `empty` slot), and the loading box equals the ready box. Known text stays real, unresolved values lay out
unseen under a shimmer, nothing focusable remains, and the owner of the data carries `aria-busy`. No DNA law measures that the two boxes are equal yet; the `SkeletonParity` stories draw the loading and the ready render, and their committed pictures show a jump.

## What ships with it

All of it, in one change.

| Item | Where |
|---|---|
| Stories: every shape, loading, empty, error, long text | `packages/grammar/src/stories` |
| Contract role: tier, slots, variants, states, laws with measures | `contexts/grammars/contract.yaml`, `contract.md` |
| Lint for each way it can go wrong that a type cannot stop | `eslint-grammar-common` (a rule that holds in every grammar) or `eslint-canon-fe`, with a spec, a `why`, a doc page, an R-number in `hfs/rules.yaml` |
| Vendor entry if it wraps HeroUI | `contexts/vendor/wrappers.yaml`, with the rule it applies or a reason for any override |
| A Choose row only for what a type cannot decide | `contexts/ui/components/<role>.md` |
| Version and changelog | `packages/grammar`, CONTRIB-20 |

Rewrite what it changes rather than adding beside it (CONTRIB-6). Delete what it replaces in the same change (law 1 above).

## Patch or minor

The canon pins give the Grammar family a same-minor range (`~0.21.38`), so a patch reaches every app
inside it with no release of `@starci/hfs`, the canons or the CLI: an app takes it by raising its pin and lockfile, and R15 accepts
it. A minor moves the range, and with it the whole family. Which one a change is follows from what the rest of the family reads:

- **A patch:** a CSS or renderer fix, a new optional prop, a new component, a story, a new DNA law, a runtime copy of `@starci/hfs`
  data an `eslint-grammar-*` package bundles (it moves only with an hfs release, which releases the family anyway).
- **A minor:** a lint rule an `eslint-grammar-*` package adds or changes (its `src/`), a component or prop removed or renamed, a DNA law
  id removed or renamed, a `deprecated` or `forbidden` entry of [contract.yaml](contract.yaml) changed, and a Grammar fact
  `eslint-canon-fe` needs. A minor raises the canon pins' range in `@starci/hfs` (`knowledge/hfs/canon-pins.yaml` and
  [stack/pins.yaml](../stack/pins.yaml)), which releases hfs, the canons and the CLI with it.
- **An hfs minor:** `eslint-grammar-common` peers `@starci/hfs` by a same-minor range, so every hfs minor cuts the family as a patch
  whose peer range names the new hfs line, in the commit that raises hfs ([CONTRIBUTING.md](../../CONTRIBUTING.md) CONTRIB-20). A
  Grammar change cut on a branch of an older hfs minor serves that line only; the newer line takes its own patch with the change merged
  (`starci npm publish-local` warns `PUBLISH_LOCAL_PEER_LINE` on the first and refuses `PUBLISH_LOCAL_PEER_ORPHAN` on an hfs no Grammar
  release installs beside).

No release check judges it; the author does. The three packages keep one version either way ([packages/README.md](../../packages/README.md) "Grammar family versions").

## Proof by reading

Lint passing says nothing about looks, and a picture proves nothing a reader of the code cannot see: the Grammar takes no shots
([proof](../ui/proof.md) GRAMMAR-NO-TESTS, the owner on 2026-11-26: "Grammar chụp hình làm gì code ra story dc r? Đọc code là dc
mà? Bỏ vụ chụp hình đi, xoá luôn"). A Grammar lane that changes a component changes, in the same lane, its four records:

1. **The code**: the component's folder under `src/<family>/` (its TSX and its CSS).
2. **Its stories**: a story under `src/stories/` that names the component draws every state the change adds or moves, in **both
   families** (Core and Offset Pop) and **light and dark** through the Storybook toolbar, with **real content** (the longest
   translated label, an empty value, a large count; Lorem ipsum hides the failure), **beside its neighbours** (in a card, a pane and a
   row of controls) and, where paint is in question, under a **foreign theme** (HeroUI's tokens set to an unrelated palette, radius and
   font). The story is the proof; a state no story draws is unproven.
3. **Its contract row**: the component's role in [contract.yaml](contract.yaml) (`roles[]`, its `dna` ids and the `mustKeep` laws
   it owns), rewritten to what the component does now.
4. **Its family section**: the part of [common.md](common.md), [core.md](core/README.md) or [offset-pop.md](offset-pop/README.md) that says how that
   family fills the role, rewritten the same way (CONTRIB-6).

The harness FAST gate (`starci check --level dev`) prints a `grammar-proof` notice for a component changed without a story that
names it, or without a change to `contract.yaml` or its family's context; the notice does not fail the gate, and the reviewer reads
it. Before review, measure the static laws with `starci dna check --storybook packages/grammar/storybook-static` (it reads the
rendered DOM of the stories and takes no picture); add a narrow container (a drawer or a rail) to a story if the component answers its
container. Every law must be measured, not merely pass: a law with zero matches is not exercised.

## Review of a Grammar change

The reviewer reads the four records above, never a picture: the code against its contract row and family section, the stories for
every state the change claims. The owner reviews anything that changes how a component looks. A green check does not stand in for
this, and a rejection means a rule is missing or wrong: the fix lands in a type, a law or the rule, then the component. The UI audit of
the app screens that use the component is the app's own proof ([project/gallery.md](../project/gallery.md)), run in the app.
