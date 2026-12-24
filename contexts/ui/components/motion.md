# Marketing motion

Contract: [motion](../../grammar/contract.md#marketing-motion), which says what each piece does with motion and without it. Vendor: none.

## Job
Give a public marketing page its movements (a section rising into view, a loop of names, a figure counting up, a picture that follows the text, a scene pinned while the page scrolls, a system opening into its layers) without the page holding a keyframe, a timing or an observer of its own.

The need is not one product's: a landing page, a pricing page, a launch page and a docs site's tour each use the same ones.

## Choose

Which component: [pick/talk/motion.piece](../pick/talk/motion.piece.yaml) `motion.choose.piece` (which piece moves), `motion.choose.cover` (the picture-led card; no further piece exists for it).

Choice `motion.choose.reveal`: what a `Reveal` wraps.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| rise | one region (a section, a split, a closing band) | `kind="rise"` (the default): the region rises as one piece | judgement |
| stagger | peers that read as a set (a grid of cards, a row of steps, a list of plans) | `kind="stagger"`: each direct child rises, the next a beat after the one before | judgement |
| above the fold | the first screen of the page | no `Reveal`: what the reader sees first is already there | judgement |

## Use
- `Reveal`: a band that is mostly on screen as it arrives finishes early with `finishBy="10vh"`.
- `Marquee`: give it enough items to fill its width once; it repeats them itself.
- `CountUp`: pass the application's `locale`, and the grouping, decimals, `percent` or `compact` as `Intl.NumberFormat` options in `format`.
- `StickyStory`: two or more `steps`. A step's `panel` is drawn twice (in the stage and under its step), so it holds no `id`.
- `ScrollStage`: two or more `steps`. The app draws the scene for the step it is told, and every step's content at once when `onReducedMotionChange` says so.
- `LayerStack`: the child of a `ScrollStage`, whose step the app maps to `spread` and `activeId`.
- A piece holds content the page already has, so it waits for no read; only `LayerStack` takes `isLoading`.

## Rules
MOTION-1, MOTION-2, MOTION-3.
