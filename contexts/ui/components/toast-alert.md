# Toast and Alert

Contract: [Toast and Alert](../../grammars/contract.md#alert). Vendor: [Alert](../../vendor/heroui.md#alert).

## Job
Report an outcome or a standing notice. Where it appears follows FEEDBACK: the smallest owner that can be
corrected or recovered.

## Choose

Choice `toast-alert.choose.owner`: who reports the outcome. The first row that applies wins.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| field | a field's validation failure | the field's error, not an alert (FEEDBACK-1) | `DNA-COMMON-FIELD-ERROR-DESCRIBES` |
| progress | running work | the initiator's pending, never a toast (UX-4) | judgement |
| not read | something could not be loaded: a page, a region, a value | never an alert: the failure stands where the content would stand, at its size ([empty-state.md](empty-state.md#a-read-that-failed)) | judgement |
| wrong | the content is here and tells that a thing is broken, unpaid, blocked or stale, with a cost or a way out | one negative or cautionary `Alert` at the top of what it concerns; two that share one cause are one alert | judgement |
| route | the whole route failed to load | `EmptyNotice scope="page" isError`, chrome and page title kept (STATE-8) | judgement |
| durable | a result that matters later | a durable owner on the page, not only a toast (FEEDBACK-3) | judgement |
| toast | a transient confirmation of a settled result | a toast, announced once, pausing on hover and focus | `DNA-COMMON-TOASTER-LIVE` |
| page | something on the page needs the reader's attention | an `Alert` on the canvas, before the collection (HIERARCHY-3) | judgement |

An `Alert` has one look in Common and Offset Pop. Core has no tinted ground: a white raised card in the open, no box at all on a white card (a `SurfaceCard`, a list or accordion card, a table, a board card: only the glyph and the words), a `--default` grey box inside an overlay, ink title, muted words, and only the glyph in the tone's colour ([../../grammars/core.md](../../grammars/core.md)). Common's look: its tone's soft pair on the row (`x-soft` ground; glyph, title and description
`x-soft-foreground`, in every tone), flat, with no shadow or border, like a big chip (`DNA-COMMON-ALERT-TONE-PAIR-*`). Corner `--grammar-radius-surface` (12 at `--radius: 8px`), a 12 by 16
inset, a 12 gap; the mark is the original Heroicons 24 outline glyph at its native size and stroke, in `--<tone>-soft-foreground` on the `--<tone>-soft` box, with no tile and no plate; pending's spinner is 24 too, pulled up 2px onto the 20px title line; the title is 14/20 at 500 and the description 14/20 at 400 (the label.item role). Its meaning picks the tone: informative
the built-in info tone (blue; never the accent pair: pink/red reads as an error; an app may write its own `--informative-soft` pair), affirmative success, cautionary warning, negative danger, and
neutral, pending and unavailable the default pair. A `Toast` and the `AlertDialog` follow the same meaning (the dialog's informative icon tile uses the info soft pair `--info-soft` / `--info-soft-foreground`, blue, never `--accent` or `--default-soft`, `DNA-COMMON-ALERTDIALOG-TONE-INFORMATIVE`); an app that writes `--informative` tokens keeps its own. A toast's look is its own: see "Toast" below. A `Meter` is a measure, not a notice: a neutral or pending reading keeps the accent (ACCENT-4), and `tone="foreground"` fills it with `--foreground` on the empty track, the measure that spends no accent (ACCENT-6; `Progress` takes the same tone). The empty track of every measure (`Progress` and its steps, `Meter` and its segments, `ProportionBar`) is one visible neutral, the theme hook `--starci-core-track` (by default the foreground at 10% over the surface, a step lighter than the Switch off track), never `--default`, which a white theme sets to the surface. Its buttons take the banner's tone (`DNA-COMMON-ALERT-ACTION-IN-TONE`): see "Buttons in a banner" below.

## Alert form slot
An `Alert` that asks for a decision holds the fields of the draft in `form` (a `Section kind="list" layout="keyValue"` or a few fields), a named slot, since a composite takes no `children`. The form stands under the description on the text's edge, and the actions move to a row of their own under it, at the end: `secondaryAction` (`alternative`, "Reject") then `action` (the tone's intent, "Approve"). Not with an `action` of `kind: "row"` (a development error). Loading keeps the box with the form as geometry. Story `Overlays/Alert form slot (0.46.2)`.

## Variants
Tone reports a real outcome (ACCENT-5); informative uses the info meaning tone (blue, never brand `--accent`) and spends none of the brand accent budget (red budget: [composition.md](../composition.md) ACCENT-6). The action's variant per tone is the
contract's. A toast holds at most one action.

## Size
Width follows its region; no size prop.

## States
A toast persists long enough to read and never auto-dismisses one that carries an action; the queue and timing are
the grammar's.

## Owner split
- **Grammar owns:** alert anatomy and appearances, tone paint, the toast queue, timing, announcement.
- **Knowledge decides:** which owner reports which outcome, surface vs soft, toast vs durable owner.
- **App author decides:** the words, the tone from authority, the one action.

## Rules
FEEDBACK-1..3, ACCENT-5, STATE-8. Proof: TRUTH-3, UX-4, UX-6, TASTE-5.

## Buttons in a banner
A button inside a tinted `Alert` (info, warning, danger, success, and the accent, neutral or an app's own pair alike)
takes the banner's tone. Its fill is one step stronger than the banner's soft background (`--_alert-action`: a film of the banner's ink,
`--<tone>-soft-foreground`, at 10% over the soft box; 16% on hover and press), its label is that ink, the tone's strong text colour, at the button label
weight 500 (the label.item role), and its shape is Grammar's button pill (`--grammar-radius-pill`). Tokens only, so the light and dark pairs both hold. Never a white or
neutral outline on the tint, never a solid primary. On Core there is no tint: on the white card the buttons are the grey `--default` fill, on the grey box the white `--surface` fill, and the `action` of a negative alert is the filled primary button on both: the way out is the loudest thing on the page. It is never the danger fill, which means the press destroys something.

| prop | for | look |
| --- | --- | --- |
| `action` | the one thing the banner offers ("Thử lại", "Nạp thêm") | tinted, the `border` rank |
| `secondaryAction` | a second decision beside `action` ("Từ chối" beside "Duyệt") | tinted, the `border` rank |
| `actions` | several EQUAL actions ("Nhắn Quảng cáo / Nhắn Chăm sóc khách / Nhắn Mạng xã hội") | each tinted, in order, none primary |
| any, `isDestructive` | the action destroys | `danger` |

Each takes `onAction` (a command) or `href` (a destination, an anchor). `actions` never stands beside `action` or `secondaryAction` (the types refuse it,
and a development error names it). The dismiss stays the `border` icon button. No banner action carries a start icon. The paint is the stylesheet's (`.starci-core-alert .starci-core-button`), so a Grammar `Button` an app writes in
the banner's copy takes it too; still, pass the buttons through `action` or `actions`, the slot that lays them out and stacks them on a phone. A
negative banner's retry ("Thử lại") is the same tinted button, the one look of a recovery in a banner; a destructive decision belongs to an
`AlertDialog`, never to a banner's action. Story `Overlays/Alert actions in tone (0.55.1)`.

## Toast
One toast look: `Toaster` with `toastQueue`. Every toast renders Grammar's `Toast` on one shared
queue (`toastQueue`), and a queue is drawn by one region: when an app mounts several `Toaster`s, the first
`Toaster` draws and the others render nothing, so a toast never appears twice.

| Kind | Tone | Mark (Heroicons 24 outline) | Ground | Stays |
| --- | --- | --- | --- | --- |
| error | negative | `x-circle` | `--danger-soft`, words and mark `--danger-soft-foreground` | until closed |
| success | affirmative | `check-circle` | `--success-soft`, words and mark `--success-soft-foreground` | 5 s |
| warning | cautionary | `exclamation-triangle` | `--warning-soft`, words and mark `--warning-soft-foreground` | 5 s |
| info | informative, neutral, unavailable | `information-circle` | the white `--surface`, `--border`, the mark `--muted` | 5 s |
| pending | pending | the 24px spinner | as info | until updated or closed |

- **Mark:** the bare 24px glyph at its native stroke, never a dot, a tile or a plate (`DNA-COMMON-TOAST-TONE-INFORMATIVE`).
- **Border:** a result toast's border is a 24% film of its soft foreground over the soft ground (the tone border; HeroUI ships no
  `--<tone>-border`); an info toast's is the hairline `--border`.
- **Words:** a one-line title that says the result, 14 at 500; at most one description line under it, the reason or the next step, 14 at 400,
  cut with an ellipsis (`DNA-COMMON-TOAST-TYPE`). On a result ground both are the soft foreground; on info the title is the foreground
  and the description muted.
- **Action:** at most one, the bordered button on white, whatever the ground; pressing it runs the action and closes the toast.
- **Close:** the bordered `IconButton`, named by the app (`dismissLabel`); Escape on a focused toast closes it too.
- **Timing:** a success, warning or info toast closes after 5 s; an error, a pending toast and any toast that carries an action stay until
  closed (WCAG 2.2.1). The timer pauses while the stack is hovered or holds focus, or the page is hidden.
- **Stack:** at most `maxVisible` (3) toasts are drawn, the newest nearest the screen edge (at the bottom of a bottom stack); the rest collapse
  into one row whose words are the app's, `moreLabel(n)` ("+2 thông báo"; plain `+N` when the app gives none).
- **Placement:** bottom end on a desktop (`bottom-end` / `bottom end`), the full-width bottom band inside the page inset on a phone (390).
- **Announcement:** an error is announced assertively, every other toast politely, once per update.

`Toaster` props: `label`, `dismissLabel`, `moreLabel?`, `queue?`, `placement?`, `maxVisible?`. `toastQueue.add({ title, description?, meta?, tone?, action?, timeout? })` answers an id (`meta` joins the description after a middle dot); `update(id, partial)` merges, `replace(id, options)` turns the toast into another (one act is one toast: a check that starts pending is updated in place to its result), `dismiss(id)`, `clear()`. A pending toast is the one act's own progress where the act's outcome is itself a toast; running work that has a place on the page keeps the initiator's pending (UX-4). Laws `DNA-COMMON-ONE-TOASTER`, `DNA-COMMON-TOASTER-LIVE`, `DNA-COMMON-TOAST-TYPE`. Stories `Overlays/Toast Error`, `Toast Success`, `Toast Warning`, `Toast Info`, `Toast stack (5 toasts, +N row)`, `Toast stack at 390 (full-width bottom)`, `ToasterWithMeta`.
