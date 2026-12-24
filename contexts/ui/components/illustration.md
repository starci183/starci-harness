# Illustration

Contract: [Illustration](../../grammar/contract.md#illustration). Vendor: none (a native `picture` in a reserved box).

## Job
Draw decorative and generated character (mascot) art: it says nothing the words beside it do not, and the page reads the same without it.

## Choose

Which component: [pick/recognise/illustration.place](../pick/recognise/illustration.place.yaml) `illustration.choose.place`.

The product's generated character (a first-run wizard, a split sign-in, a 404 or a 500) stands in an `EntryFrame` `artwork`, a page-level `EmptyNotice` or a bounded layout track,
and names its provenance in a non-empty `assetSlot` (R338, R339). A 404 and a 500 are the only empty states with art ([empty-state](empty-state.md)). A working page carries none (DISCIPLINE-3).

Choice `illustration.choose.ratio`: `1:1` or `4:3` for art beside a headline, `16:9` or `21:9` for a band, `fill` for art that takes the whole box
of its host. A crop that differs on a phone (a wide band becomes a taller picture) is `compact`: another file and, when its shape differs,
its own `ratio`, drawn below 48rem through a `picture` source.

Choice `illustration.choose.meaning`: decorative by default (`alt` empty, `aria-hidden`); a non-empty `alt` only when the art carries a fact
the copy does not.

## Use
Art with a transparent ground takes `fit="contain"`, so nothing of it is cut. The app bounds the width with a layout track; in a page-level `EmptyNotice` the grammar sets it. The first screen's art takes `loading="eager"`.
The file is named by `src` or by a `staticsKey` ([image](image.md) `image.choose.source`).

## Rules
BRAND-2, DISCIPLINE-3, DISCIPLINE-4, A11Y-2; R338; R339 (`FE_ILLUSTRATION_ASSET_SLOT_MISSING`, lint `starci-grammar/illustration-asset-slot-required`: every `Illustration` in product source names a non-empty `assetSlot`); lint `starci-grammar/no-raw-media` (R442).
