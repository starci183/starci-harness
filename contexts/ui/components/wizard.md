# Wizard

Contract: [Wizard](../../grammar/role/wizard.yaml).

## Job
Guide the reader through a multi-step questionnaire or assessment one prompt at a time and transition cleanly to a settled outcome panel.

## Choose

Which component: [pick/go/wizard.role](../pick/go/wizard.role.yaml) `wizard.choose.role`.

## Use
- `steps` holds the prompts as data, `labels` every word of the frame. A step that cannot go on says why in `nextDisabledReason`.
- The step is its own state, or the app's with `activeStepId` and `onStepChange`. `allowStepSelect` lets the reader jump between steps.
- `onComplete` runs on the last step's commit, `isSubmitting` holds it pending; `result` draws the settled outcome once `isComplete`, with `onRestart` to begin again.
- One primary commit advances each step (CTA-1).

Stories `composites-wizard--assessment-flow`, `--jumpable-deployment-steps`, `--loading-and-submitting`.

## Rules
CTA-1 (R319 one commit per render), STATE-8.
