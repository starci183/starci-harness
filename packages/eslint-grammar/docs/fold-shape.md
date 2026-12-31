# A fold never hides what is wrong

Law module: `surface/fold-shape.ts`. Finding code: `FE_FOLD_SHAPE`.

## `starci-grammar/fold-shape`

An `Alert` with `tone="negative"` (danger) or `tone="cautionary"` (warning) inside an Accordion item's `content` or a `Disclosure` `body` is a finding:
what is wrong stands open. An alert in a `Dialog` or `Drawer` is not judged, nor is the answer to an action of the folded content (its render is guarded
by a condition and the same content holds a form control or a `Form`).

The rule reads the JSX of the file and one step through a same-file `const`, component or helper; what it cannot read is never reported.
