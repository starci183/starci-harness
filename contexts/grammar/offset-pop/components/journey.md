# Journey

Contract: [Journey](../../contract.md). Offset Pop only (`@starci/grammar/offset-pop`); Vendor: none. Laws: [offset-pop](../README.md) TOON-3 to TOON-8.

## Job
Say where the reader is in a flow of stops.

## Choose

Which component: [pick/state/journey.role](../pick/state/journey.role.yaml) `journey.choose.role`. On a view about money either kind takes `tone="plain"`: the pawn only stands.
The stops stand 12 apart.

## API

`label`, `steps` (`id`, `label`, `description`, `state`, `mark`, `meta`, `action`, `isDisabled`), `currentStepId`, `kind` (`road` or `strip`),
`tone` (`plain`), `onStepSelect`, `labels` (`complete`, `current`, `running`, `upcoming`, `error`, `paused`, `locked`, `position` with
`{current}` and `{total}`; English when left out), `isLoading`. The state of a stop is Stepper's: its own `state`, else its place
(before the current stop done, after it not reached). `action` and `meta` are drawn by the road; a strip has no action.

## States

Done (stamp), current (pawn on a stone, speech card with the one action), running (pawn hopping), failed (pawn fallen in a hole, icon and
word, dashed card), paused (pawn asleep, barrier on the road, icon and word), not reached (dashed ring with its number), locked (`isDisabled`
and not reached: a lock), loading (the same road dashed). A road of more than seven stops scrolls in its own box to the current one. A strip
too narrow for its stops shows the pawn, the current name and the count. When the current stop moves forward the pawn jumps once, then the
stop it left is stamped; the first paint and going back move nothing; reduced motion shows the last frame.

## Keyboard

With `onStepSelect` every finished stop is a button: Tab reaches each, arrows and Home/End move between them, Enter or Space opens it. The
current stop carries `aria-current="step"`; every stop's state is said in words.

## Look

Road: a winding path, inked pink where walked and dashed where not. Strip: one tile per stop. One character, the pawn (TOON-7).
