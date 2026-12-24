# Scale

Which step a control takes, how large its target is and how dense a surface stands. That every control has one height, and why, is the Grammar's truth
[token.size](../grammar/token/size.yaml); the sizes of avatars, tiles and icons are [avatar.size](../grammar/rule/size/avatar.size.yaml),
[tile.size](../grammar/rule/size/tile.size.yaml) and [icon.size](../grammar/rule/icon/icon.size.yaml).

## The ramp

Emphasis never comes from size: it is the look's job ([composition.md](composition.md) CTA-6), and rank is the type's job.

Choice `scale.choose.step`: which step a button or any other control takes. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| hero | the one conversion call to action of a landing hero | `lg`, once per view | candidate: at most one `lg` control per view |
| standalone | every other control, wherever it stands | nothing: omit `size`; there is no smaller step | lint `starci-grammar/one-control-size`, `starci-fe/control-height` |

A control that fills its parent keeps its step. A long label wraps there or the control fills its parent; the label never changes the step.

## Drawn height and target size are two facts

The drawn box is the step. The **target** (the area a pointer or a finger can press) has its own floor: `target.coarse` on a coarse pointer or a narrow viewport,
`target.fine` on a fine pointer, both in [proof/thresholds.yaml](proof/thresholds.yaml). It applies to **every** interactive target: chips, list options, segments,
calendar days and the clear and step glyphs of a field included. How the Grammar meets it without redrawing a control is [token.target](../grammar/token/target.yaml).
Proof: A11Y-4, TASTE-11, UX-9.

## Density

Density is the share of a surface doing work. It is reached by grouping, ordering and spacing, **never by shrinking** a target below the floor or a control below its step.
A denser surface steps the **space** down (region to section gap, section to row gap). The bands per kind of surface are `density.*` in
[proof/thresholds.yaml](proof/thresholds.yaml): `console`, `catalog`, `form`, `reader`, `landing`.
