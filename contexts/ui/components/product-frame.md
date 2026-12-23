# Product frame and demo stage

Contract: [ProductFrame](../../grammars/contract.md). Vendor: none (frame primitives over Grammar tokens).

## Job
Display a real Grammar screen scaled uniformly from its design dimensions to fit a bounded slot, or choreograph timed demo overlays over one without inline `style`.

## Choose

Which component: [pick/talk/product-frame.role](../pick/talk/product-frame.role.yaml) `product-frame.choose.role`.

## Parts of a demo
All come from `@starci/grammar/core/ext/demo`, with `@starci/grammar/core/ext/demo.css` after the Grammar's styles. Coordinates are the stage's own, passed as props, never `style`.
- `DemoStage` (`label`, `width`, `height`, optional `camera`, `presence`, `isAmbientFloat`): the canvas. Its children are `DemoStageScene`s, each holding a real screen, and the overlays `DemoStageSpotlight`, `DemoStagePointer`, `DemoStageBeam`, `DemoStageToast`, each driven by its `progress` or `presence` (0 to 1).
- `DemoStageTiles` (`label`, `tiles`, `frame`, `stageWidth`, `stageHeight`, `tangle`, `outcome`, `resolveAt`): one picture; under reduced motion the tiles rest fully drawn.
- `DemoStageCarry` (`card`, `from`, `to`, `progress`, `lift`): a picture of the carried card under the pointer; the live card stays the `Board`'s, hidden while its row is `carriedId`.

## Variants
`width` and `height` declare the authored design dimensions of the screen; Grammar computes the scale factor and clips the frame with its surface corner and hairline border.

## Size
Container-owned: fills its host width and preserves the `width / height` ratio.

## States
Ready (scaled live subtree), inert when non-interactive, loading skeleton holding the exact ratio box.

## Owner split
- **Grammar owns:** uniform scaling, aspect-ratio box, surface border/corner/shadow, progress-driven overlay mechanics.
- **Knowledge decides:** when a screen is `ProductFrame`, `DemoStage`, or an `external:` Fragment.
- **App author decides:** authored `width`, `height`, title, and the Grammar screen composed inside.

## Rules
Lint: `starci-grammar/no-component-reach`, `starci-grammar/fragment-reason-form`, `starci-grammar/ext-boundary`; no `style` or `transform: scale()` by hand. DNA `DNA-COMMON-PRODUCT-FRAME-CLIP`, `DNA-COMMON-PRODUCT-FRAME-RADIUS`, `DNA-COMMON-DEMO-STAGE-OVERLAYS-DECORATIVE`, `DNA-COMMON-DEMO-STAGE-TILES-PICTURE`, `DNA-COMMON-DEMO-STAGE-TILE-SURFACE`, `DNA-COMMON-DEMO-STAGE-CARRY-DECORATIVE`.
