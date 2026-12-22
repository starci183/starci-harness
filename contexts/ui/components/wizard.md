# Wizard

Contract: [Wizard](../../grammars/contract.md). Vendor: none (composite over Grammar form controls and step progress).

## Job
Guide the reader through a multi-step questionnaire or assessment one prompt at a time and transition cleanly to a settled outcome panel.

## Choose

Choice `wizard.choose.role`: which flow carries a multi-step prompt. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| guided | a multi-step questionnaire, diagnostic, or assessment advancing one prompt per screen with forward/back navigation to a terminal `result` summary | `Wizard` (`label`, `steps`, `currentStepId`, `onNext`, `onBack`, `result` panel) | type: typed `steps` and `result` (`NoChildren`); R319 one commit per render |
| single-form | a single-page submission of grouped fields | `Form` with `Fieldset` and `Grid kind="form"` | lint `starci-grammar/field-label` |
| progress | live progress of an ongoing background run or multi-stage process | `Stepper` (`list-table.choose.role:process`) | type: `currentStepId` and typed `steps` |

## Variants
`steps` holds typed prompts; `result` renders the settled outcome view once the final step completes. One primary commit advances each step; secondary navigation (`onBack`) stays `border`.

## Size
Steps keep the single `40px` control size (`scale.one-control-size`); progress bar, prompt, and actions stand at the section gap (24).

When a step's heading is its own label, the bar does not print the label a second time.

## States
Active step, disabled commit until the step has a valid answer, transitioning/loading with skeleton parity, and settled `result` panel.

## Owner split
- **Grammar owns:** step progress bar, prompt framing, keyboard focus management between steps, action bar rhythm, and result panel handoff.
- **Knowledge decides:** when a flow is `Wizard` vs `Form` vs `Stepper`.
- **App author decides:** step definitions, labels, validation, handlers, and result data.

## Rules
CTA-1 (R319 one commit per render), `DNA-COMMON-ONE-CONTROL-SIZE`, `STATE-8`.
