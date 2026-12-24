# Field

Contract: [Input](../../grammar/contract.md#input). Vendor: [TextField](../../grammar/heroui.md#input). How a field is drawn: [core](../../grammar/core/look.md#field), [offset-pop](../../grammar/offset-pop/look.md#field); a switch and a choice: [core](../../grammar/core/look.md#choice), [offset-pop](../../grammar/offset-pop/look.md#choice).

## Job
Give a form of any mix of controls one rhythm: the label, the control, its help, error or counter, and the fields of one form. What each control *is* is [text-field](text-field.md) and [select](select.md).

## Choose

Which component: [pick/choose/entry-frame.role](../pick/choose/entry-frame.role.yaml) `entry-frame.choose.role`, `select.choose.role`, `text-field.choose.role`. A form is one `Form` of `Grid kind="form"` fields with one commit.

Choice `field.choose.label`: who draws the label of a control. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| prop | the control is a form field or a choice | its own `label` prop | lint `starci-grammar/field-label` |
| group | the control is a group (`RadioGroup`, `CheckboxGroup`, `Fieldset`) | the group's `label` (a `Fieldset` legend) and `description` | lint `starci-grammar/field-label` |
| none | the control stands in a bar or a row whose own text names it (a search in a toolbar, a switch in a row) | no visible label, the accessible name through `aria-label`, as the situation allows | judgement |

A `Text` or `span` placed before a control as its label is spaced by whoever placed it, so the rhythm breaks.

Choice `field.choose.rhythm`: who sets a distance of a form. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| inside | a distance between the parts of one field | nothing: the grammar sets it (FIELD-1, FIELD-2) | `starci-grammar/field-label` for the label; the field's own anatomy for the rest |
| between | the distance between two fields | the `Form`, the `Grid kind="form"`, the `Fieldset` or a field stack (`Stack gap="section"` of controls), FIELD-3. Never a gap, margin or padding on one field | `starci-grammar/gap-proximity` exempts the field stack in a `Form` or `Fieldset`; `starci-fe/no-spacing-utility` |
| fieldset | a named group of fields with actions | a `Fieldset` (FIELD-4) | judgement |
| repeated | fields of one repeated row that has its own name | `Grid kind="form" gap="row"` (FIELD-5), so the name stands nearer its own fields than the row before it | judgement |

## The rhythm

| Id | Distance | Token | Who sets it |
| --- | --- | --- | --- |
| FIELD-1 | label to control | `--grammar-inline-gap` | the control |
| FIELD-2 | control to its help, error or counter; a group's description stands an inline gap from the label and from the options | `--grammar-identity-gap` | the control |
| FIELD-3 | field to field | `--grammar-section-gap` | the form |
| FIELD-4 | `Fieldset` legend to its fields; its fields to its actions | `--grammar-inline-gap`; `--grammar-section-gap` | the `Fieldset` |
| FIELD-5 | field to field inside one repeated, named row; the rows stay a section gap apart | `--grammar-row-gap` | the form |

A field stack is exempt from the proximity law ([presentation](../presentation.md#space) G6): the form is the container, the fields are its peers. The rhythm holds in every state, loading included (STATE-8).
Story `forms--field-rhythm` shows every control kind in one `Form`.

## Options with a sentence each
`RadioGroup appearance="rows"` is the default as soon as one option has a `description` or a `reveal`, so the options read as one decision. It takes the full content width, never centred and never capped by a form
measure. `reveal` holds what only the selected option asks for (a people picker under "only the people chosen").

## Read-only
A read-only field shows no required star: nothing is asked of a reader who may only read.

## A labelled Switch needs its description (SWITCH-LABEL-DESCRIPTION)
Setting explanations are the `description` of the switch, never a loose line under it; the type asks for one unless the control is bare (`isLabelHidden`). The whole row is the hit target, the control at its end; no prop moves it.

## A Switch has two kinds (SWITCH-KIND)
- `kind="toggle"` (the default, a thumb glyph allowed) stands alone and lines up with the buttons beside it: the theme switch of a top bar (lint `starci-grammar/navbar-control-size` refuses `compact` in a bar).
- `kind="compact"` (no thumb glyph) is a setting in a settings row, a list row, a table cell or a toolbar, where a full control would outgrow its text. No lint rule reads a Switch inside a row yet: held by review.

## Rules
FIELD-1..5, G6, FONT-7, STATE-8, RADIUS-9. Lint: `starci-grammar/field-label`, `starci-grammar/gap-proximity`, `starci-fe/no-spacing-utility`. Proof: A11Y-1, TASTE-4.
