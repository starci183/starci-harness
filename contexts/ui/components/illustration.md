# Illustration

Contract: [Illustration](../../grammars/contract.md#illustration). Vendor: none (a native `picture` in a reserved box).

## Job
Draw decorative and generated character (mascot) art: it says nothing the words beside it do not, and the page reads the same without it.

## Choose

Which component: [pick/recognise/illustration.place](../pick/recognise/illustration.place.yaml) `illustration.choose.place`.

The product's generated character (a first-run wizard, a split sign-in, a 404 or a 500) stands with `fit="contain"` on a transparent ground with no plate, in an `EntryFrame` `artwork`, a page-level `EmptyNotice` or a bounded layout track,
and names its provenance in a non-empty `assetSlot` (R338, R339). A 404 and a 500 are the only empty states with art ([empty-state](empty-state.md)). A working page carries none (DISCIPLINE-3).
Art beside a headline stands a section step (24) from it.

Choice `illustration.choose.ratio`: `1:1` or `4:3` for art beside a headline, `16:9` or `21:9` for a band, `fill` for art that takes the whole box
of its host. A crop that differs on a phone (a wide band becomes a taller picture) is `compact`: another file and, when its shape differs,
its own `ratio`, drawn below 48rem through a `picture` source.

Choice `illustration.choose.meaning`: decorative by default (`alt` empty, `aria-hidden`); a non-empty `alt` only when the art carries a fact
the copy does not.

## Variants
`fit` is `cover` (the default, the art fills its box) or `contain` (the whole art on a transparent ground). The file is named by `src` or by a
`staticsKey` ([image](image.md) `image.choose.source`).

## Size
Its width is its host's; the app bounds it with a layout track. In an `EmptyNotice` of page scope the art is the state step, set by the grammar:
160px at 1440 and 120px below 48rem (`--grammar-illustration-state`).

## States
Loading: a shimmer in the ready box. Error: the plate with no mark (the page stays whole without the art). Region loading draws the ready box
under a shimmer. The file is `loading="lazy"` by default; the first screen's art takes `loading="eager"`.

## Owner split
- **Grammar owns:** the ratio box, the compact breakpoint, the states, the radius, the statics resolution, the state step.
- **Knowledge decides:** where art may stand (the table above) and that it is decorative.
- **App author decides:** the files and their crops, the compact ratio, the statics base URL.

## Rules
BRAND-2, DISCIPLINE-3, DISCIPLINE-4, A11Y-2; R338; R339 (`FE_ILLUSTRATION_ASSET_SLOT_MISSING`, lint `starci-grammar/illustration-asset-slot-required`: every `Illustration` in product source names a non-empty `assetSlot`); lint `starci-grammar/no-raw-media` (R442).
