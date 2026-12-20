# Product frame and demo stage

Contract: [ProductFrame](../../grammars/contract.md). Vendor: none (frame primitives over Grammar tokens).

## Job
Display a real Grammar screen scaled uniformly from its design dimensions to fit a bounded slot, or choreograph timed demo overlays over one without inline `style`.

## Choose

Choice `product-frame.choose.role`: what frames a live product preview or demo canvas. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| screen | a live product screen or interactive preview composed from real Grammar components that must scale down uniformly from its authored `width` and `height` | `ProductFrame` (`width`, `height`, optional `title` bar) | type: `width` and `height` required; lint `no-component-reach`, `no-inline-style` |
| demo-stage | a timed multi-step product demo canvas hosting spotlight, pointer, connector beam, toast overlay, or scene cross-fade layers over `ProductFrame`s | `DemoStage` of `@starci/grammar/ext/demo` (`label`, `width`, `height`, `step`, `children`, overlay slots) | lint `ext-boundary`, `no-inline-style`, `no-component-reach` |
| demo-tiles | a reel's soup of separate tools or parts that enter, tangle and then fuse into one or fly apart, frame by frame | `DemoStageTiles` of `@starci/grammar/ext/demo` (`label`, `tiles`, `frame`, `stageWidth`, `stageHeight`, `tangle`, `outcome`, `resolveAt`) inside a `DemoStage` | DNA `DNA-COMMON-DEMO-STAGE-TILES-PICTURE`, `-TILE-SURFACE`, `-TILES-REDUCED-STILL` |
| demo-carry | a reel's pointer carrying a card from one place to another (a lead moved to its next Board column) | `DemoStageCarry` (`card` = `BoardCardGhost`, `from`, `to`, `progress`, `lift`) with the `Board`'s `carriedId` set to the carried row | DNA `DNA-COMMON-DEMO-STAGE-CARRY-UNDER-POINTER`, `-CARRY-DECORATIVE` |
| external | a mockup depicting another company's product (ChatGPT, Claude, third-party phone app) | `<Fragment reason="external: <product>">` with colocated `*.fragment.css` | lint `fragment-reason-form`, `fragment-scope` |

## Variants
`width` and `height` declare the authored design dimensions of the screen; Grammar computes the scale factor and clips the frame with its surface corner and hairline border. On `@starci/grammar/ext/demo` `DemoStage`, `step` drives choreography through data attributes rather than inline `style`.

## Size
Container-owned: fills its host width and preserves the `width / height` ratio.

## States
Ready (scaled live subtree), inert when non-interactive, loading skeleton holding the exact ratio box.

## Owner split
- **Grammar owns:** uniform scaling, aspect-ratio box, surface border/corner/shadow, step-driven overlay mechanics.
- **Knowledge decides:** when a screen is `ProductFrame`, `@starci/grammar/ext/demo` `DemoStage`, or an `external:` Fragment.
- **App author decides:** authored `width`, `height`, title, and the Grammar screen composed inside.

## Rules
Lint: `starci-grammar/no-component-reach`, `starci-grammar/fragment-reason-form`, `no-inline-style`.
