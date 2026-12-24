# Wizard

Contract: [Wizard](../../grammars/contract.md). Vendor: none (composite over Grammar form controls and step progress).

## Job
Guide the reader through a multi-step questionnaire or assessment one prompt at a time and transition cleanly to a settled outcome panel.

## Choose

Which component: [pick/go/wizard.role](../pick/go/wizard.role.yaml) `wizard.choose.role`.

## Variants
- `steps` holds the prompts as data (`id`, `label`, `title`, `description`, `content`, `isNextDisabled` with its `nextDisabledReason`); `labels` holds every word of the frame (`progress`, `back`, `next`, `finish`, `restart`, `stepOf`). It takes no children.
- The step is its own state, or the app's with `activeStepId` and `onStepChange`. `allowStepSelect` lets the reader jump between steps; without it the progress is a bar read in order.
- `onComplete` runs on the last step's commit, `isSubmitting` holds it pending; `result` draws the settled outcome once `isComplete`, with `onRestart` to begin again.
- One primary commit advances each step; Back stays `border`.

Stories `composites-wizard--assessment-flow`, `--jumpable-deployment-steps`, `--loading-and-submitting`.

## Size
Steps keep the single `40px` control size (`scale.one-control-size`); progress bar, prompt, and actions stand at the section gap (24), inline 8 between the actions.

When a step's heading is its own label, the bar does not print the label a second time.

## States
Active step, disabled commit until the step has a valid answer, transitioning/loading with skeleton parity, and settled `result` panel.

## Owner split
- **Grammar owns:** step progress bar, prompt framing, keyboard focus management between steps, action bar rhythm, and result panel handoff.
- **Knowledge decides:** when a flow is `Wizard` vs `Form` vs `Stepper`.
- **App author decides:** step definitions, labels, validation, handlers, and result data.

## Rules
CTA-1 (R319 one commit per render), `STATE-8`.
