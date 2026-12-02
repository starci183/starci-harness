# Button variant props

Source: `src/core/leaf/Button/index.tsx` (`ButtonVariant`, `ButtonLook`, `BUTTON_VENDOR_VARIANT`) and each control's exported props (0.55.0).

| Component | Prop | Values | Availability |
| --- | --- | --- | --- |
| Button | `variant` | `primary`, `border`, `danger`, `link` | Optional; default `border` |
| Button | `tone` | `accent`, `info`, `success`, `warning` | Only with `variant="primary"` |
| IconButton | `variant` | `primary`, `border`, `danger`, `link` | Optional; default `border`; `link` only in a tight spot (a row's "...", a narrow head's upload, a side panel tab, attach inside the composer) |
| EmptyNotice | `actionVariant` | `primary`, `border` | Optional; default `primary` |
| ItemAction (ListRow, SurfaceCard tiles) | `variant` | `primary`, `border`, `danger` | Optional; default `border` |
| AlertAction | `isDestructive` | boolean | Optional: the action draws `danger` |

The vendor mapping: `primary` is HeroUI `primary`, `border` is `outline`, `danger` is `danger`, `link` is `ghost` repainted by Grammar (0.64.51, corrected 0.64.53): it paints nothing in any state, its content clear at rest, 0.6 on hover and press, the accent ink when selected, 0.3 when disabled, the focus ring kept, the hand cursor; the one 40 box.

`link` is ONLY for a button in a TIGHT spot (owner 2026-12-03): a per-row or per-cell action repeated down a list or table (a row "...", a table cell's actions); an action inside a narrow frame head (the explorer head, a side panel's tab strip, a pane head); an action inside another control (inside an input or the composer: attach, mic); one of several same-kind icon actions side by side. `border` or `primary` is for page header actions, dialog and form footers, an empty state's call to action, and a single row-level action a person must take now ("Sửa" on a broken account). At most one primary per view; text navigation stays a `Link`; every button is 40 tall, and its hover shows the hand cursor (a plated button its tint, `link` its dimming). Lint `starci-grammar/link-placement` warns on `variant="link"` in a `Page` or `PageHeader` `actions`, a `Dialog` or `Drawer` `footer`, and an `EmptyNotice` or `EmptyState` action. A solid ink button is not a Grammar look (owner 2026-12-02).
