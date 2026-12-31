# Control height (CONTROL-HEIGHT-1)

One control height, 40 on a desk and 44 on a phone, is the default of every standalone Grammar control: Button, IconButton, Input, SearchField, Select, Tabs, Switch, the chrome Avatar, Textarea and the composer send button. Grammar draws it; an app never states it.

| Rule | Finding code | Required behavior |
| --- | --- | --- |
| `starci-grammar/control-height` | `FE_CONTROL_HEIGHT` | Omit `size` on a control (or pass `md`/`control`, the same height). `size="lg"` (48px) is only for a landing hero call to action; `xl` is never used. Controls that share one JSX row share one size, so a row never mixes `sm` with the default. `sm` draws no smaller control; `starci-grammar/one-control-size` takes it out. |

```tsx
<IconButton label="Notifications" source={bell} />
<Switch label="Dark mode" size="control" />
```
