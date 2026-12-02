# Button variant props

Source: `src/core/leaf/Button/index.tsx` (`ButtonVariant`, `ButtonLook`, `BUTTON_VENDOR_VARIANT`) and each control's exported props (0.55.0).

| Component | Prop | Values | Availability |
| --- | --- | --- | --- |
| Button | `variant` | `primary`, `border`, `danger`, `link` | Optional; default `border` |
| Button | `tone` | `accent`, `info`, `success`, `warning` | Only with `variant="primary"` |
| IconButton | `variant` | `primary`, `border`, `danger`, `link` | Optional; default `border`; `link` for an icon action with no plate (a row's "...", a pane head's upload, a side panel tab) |
| EmptyNotice | `actionVariant` | `primary`, `border` | Optional; default `primary` |
| ItemAction (ListRow, SurfaceCard tiles) | `variant` | `primary`, `border`, `danger` | Optional; default `border` |
| AlertAction | `isDestructive` | boolean | Optional: the action draws `danger` |

The vendor mapping: `primary` is HeroUI `primary`, `border` is `outline`, `danger` is `danger`, `link` is `ghost` repainted by Grammar (0.64.51, owner 2026-12-02 "icon as link": no plate, muted ink, the hover tint and the focus ring, accent ink while pressed or active; the one 40 box). `link` is for icon-only actions and for a secondary action beside a primary; one primary per view still holds, and text navigation stays a `Link`. A solid ink button is not a Grammar look (owner 2026-12-02).
