# Marketing motion

Contract: [motion](../../grammars/contract.md#marketing-motion). Vendor: none (six pieces over the Grammar's own ramps).

## Job
Give a public marketing page its movements (a section rising into view, a loop of names, a figure counting up, a picture that follows the text, a scene pinned while the page scrolls, a system opening into its layers) without the page holding a keyframe, a timing or an observer of its own.

Evidence (Rule 1). The need is not one product's: a landing page, a pricing page and a launch page of any product, and a docs site's tour, each use the same ones.

## Choose

Which component: [pick/talk/motion.piece](../pick/talk/motion.piece.yaml) `motion.choose.piece` (which piece moves), `motion.choose.cover` (the picture-led card; no further piece exists for it).

Choice `motion.choose.reveal`: what a `Reveal` wraps.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| rise | one region (a section, a split, a closing band) | `kind="rise"` (the default): the region rises as one piece | judgement |
| stagger | peers that read as a set (a grid of cards, a row of steps, a list of plans) | `kind="stagger"`: each direct child rises, the next a beat after the one before | judgement |
| above the fold | the first screen of the page | no `Reveal`: what the reader sees first is already there | judgement |

## Variants
- `Reveal` takes `kind` (`rise`, `stagger`) and `finishBy` (a `vh`, `px` or `%` length, 0.64.80): the rise starts as the region enters the viewport and is done by that distance, so `finishBy="10vh"` is an early finish for a band that is mostly on screen as it arrives. Nothing else: the duration, the distance and the stagger step are the ramps (`--grammar-motion-duration-reveal`, `--grammar-motion-distance-reveal`, `--grammar-motion-stagger`).
- `Marquee` takes a `label` and its items. The pace is the ramp `--grammar-loop-marquee` (a shorter cycle on a phone). Give it enough items to fill its width once; it repeats them to close the loop; its items stand at region 32.
- `CountUp` takes `value`, the application's `locale`, `format` (`Intl.NumberFormat` options: grouping, decimals, `percent`, `compact`), `prefix` and `suffix`. The count's length is the ramp `--grammar-motion-duration-count`.
- `StickyStory` takes a `label`, two or more `steps` (`id`, `content`, `panel`) and `stage` (`start` or `end`, the side of the pinned picture in reading order). Its steps stand at region 32.
- `ScrollStage` takes `steps` (a number, two or more), a `label` for its progress dots ("Step 2 of 5") and the pinned scene as `children`; `step`, `onStepChange` and `onReducedMotionChange` are optional. The app draws the scene for the step it is told; the scene's own parts stand at section 24.
- `LayerStack` takes a `label`, two or more `layers` (`id`, `src`, the first on top), `spread` (0 packed, 1 apart) and `activeId`. It is the child of a `ScrollStage`, whose step the app maps to both.

## How each one behaves
All of them draw their **static, complete** content first, and add movement only where `prefers-reduced-motion: no-preference` holds and the browser can do it. Reduced motion, a page whose script never runs and a browser without the feature all land on the static content, so nothing is ever hidden behind a movement.

| Piece | With motion | Static (reduced motion, no script, no feature) |
| --- | --- | --- |
| `Reveal` | fades up on entering the viewport: scroll-driven (`animation-timeline: view()`) with no script where the browser has it; otherwise a small observer that hides only a region that starts below the fold and shows it on arrival | in place, opaque, never hidden |
| `Marquee` | drifts toward the start, pauses while the pointer rests on it or focus is inside it; the repeat is `aria-hidden` and `inert` | one run, wrapped onto as many lines as it needs, no repeat |
| `CountUp` | counts from zero to the value the first time it is seen; the moving figure is `aria-hidden` and the final value stays in the accessibility tree | the final value as plain text, from the server's first byte |
| `StickyStory` | on a wide screen the picture is pinned and the panel of the step in the middle of the viewport shows, driven by one scroll timeline per step (or by an observer) | the steps in order, each with its own panel below its text |
| `ScrollStage` | the scene is pinned under the site header, one viewport high, across the steps; progress dots at the side on a wide screen, none on a phone | the scene in the page's flow at its natural height, no dots; the app shows every step's content (`onReducedMotionChange` tells it) |
| `LayerStack` | the layers open and close with `spread`; the active one slides out and the others fade; a beam joins them when spread with none active | spread, every layer at full opacity, still |

## Size
No size scale. `StickyStory` pins at `--grammar-story-pin-top` and its stage and each step are `--grammar-story-height` tall.

## States
The states are the table above: static, scroll-driven, observed, counting, paused, pinned. Only `LayerStack` has a skeleton (`isLoading`: its box with one shimmer); the others draw none: each holds content the page already has and waits for no read.

## Owner split
- **Grammar owns:** every duration, easing and distance (the ramps in `src/common/ramps.css`: `--grammar-motion-*`, `--grammar-loop-marquee*`, `--grammar-story-*`, `--grammar-scroll-stage-*`, the "LAYER STACK" tokens), the feature test, the observer fallback, the reduced-motion and phone fall-backs, the accessibility of the repeat and of the stage.
- **Knowledge decides:** which piece (pick/talk), and what a `Reveal` wraps (the table above).
- **App author decides:** the content, the figures, the locale, the steps and their pictures. A `panel` is drawn twice (in the stage and under its step), so it holds no `id`.

## Rules
MOTION-1, MOTION-2, MOTION-3 (the duration is the Grammar's, never the app's); DNA `DNA-COMMON-MOTION-TOKENS-BOUND`, `DNA-COMMON-SCROLL-STAGE-PINS`, `DNA-COMMON-SCROLL-STAGE-REDUCED-STATIC`, `DNA-COMMON-SCROLL-STAGE-PHONE-NO-DOTS`, `DNA-COMMON-LAYER-STACK-PICTURE`, `DNA-COMMON-LAYER-STACK-FIRST-ON-TOP`, `DNA-COMMON-LAYER-STACK-OTHERS-FADED`, `DNA-COMMON-LAYER-STACK-REDUCED-STILL`.
