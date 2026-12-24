# Product frame and demo stage

Contract: [ProductFrame](../../grammar/contract.md#productframe), [Demo choreography](../../grammar/contract.md#demo-choreography). Vendor: none.

## Job
Show a real Grammar screen scaled uniformly from its design size into a bounded slot, or choreograph timed demo overlays over one, without inline `style` or a `transform: scale()` by hand.

## Choose

Which component: [pick/talk/product-frame.role](../pick/talk/product-frame.role.yaml) `product-frame.choose.role`.

## Use
- `ProductFrame`: `width` and `height` are the size the screen was drawn for, not the size it takes; it fills its host.
- `DemoStage`: its children are `DemoStageScene`s, each holding a real screen, and the overlays, each driven by its own `progress` or `presence` (0 to 1). Coordinates are the stage's own, passed as props.
- A card carried across a stage: [demo.carry](../../grammar/rule/motion/demo.carry.yaml).

## Rules
Lint: `starci-grammar/no-component-reach`, `starci-grammar/fragment-reason-form`.
