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

How an `Alert` is drawn, its ground, its box and its mark, is the family's ([core](../../grammars/core/look.md#notice), [offset-pop](../../grammars/offset-pop/look.md#notice); bare Common keeps the tone's soft pair, `DNA-COMMON-ALERT-TONE-PAIR-*`). In every family the mark is an outline glyph or
a sign of the tone, pending's is a spinner; the title is 14/20 at 500 and the description 14/20 at 400 (the label.item role). Its meaning picks the tone: informative
the built-in info tone (never the accent pair: an accent close to danger reads as an error; an app may write its own `--informative-soft` pair), affirmative success, cautionary warning, negative danger, and
neutral, pending and unavailable the default pair. A `Toast` and the `AlertDialog` follow the same meaning (the dialog's informative icon tile uses the info soft pair `--info-soft` / `--info-soft-foreground`, never `--accent` or `--default-soft`, `DNA-COMMON-ALERTDIALOG-TONE-INFORMATIVE`); an app that writes `--informative` tokens keeps its own. A toast's look is its own: see "Toast" below. A `Meter` is a measure, not a notice: a neutral or pending reading keeps the accent (ACCENT-4), and `tone="foreground"` fills it with `--foreground` on the empty track, the measure that spends no accent (ACCENT-6; `Progress` takes the same tone). The empty track of every measure (`Progress` and its steps, `Meter` and its segments, `ProportionBar`) is one visible neutral, the theme hook `--starci-core-track` ([core](../../grammars/core/look.md#progress), [offset-pop](../../grammars/offset-pop/look.md#progress)). An alert's buttons take the look the banner gives them (`DNA-COMMON-ALERT-ACTION-IN-TONE`): see "Buttons in a banner" below.

## Alert form slot
An `Alert` that asks for a decision holds the fields of the draft in `form` (a `Section kind="list" layout="keyValue"` or a few fields), a named slot, since a composite takes no `children`. The form stands under the description on the text's edge, and the actions move to a row of their own under it, at the end: `secondaryAction` (`alternative`, "Reject") then `action` (the tone's intent, "Approve"). Not with an `action` of `kind: "row"` (a development error). Loading keeps the box with the form as geometry. Story `Overlays/Alert form slot (0.46.2)`.

## Variants
Tone reports a real outcome (ACCENT-5); informative uses the info meaning tone (never brand `--accent`) and spends none of the brand accent budget (accent budget: [composition.md](../composition.md) ACCENT-6). The action's variant per tone is the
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
A button inside an `Alert` (info, warning, danger, success, and the accent, neutral or an app's own pair alike)
is painted by the banner, so it parts from the banner's ground and an app passes no look for it ([core](../../grammars/core/look.md#notice), [offset-pop](../../grammars/offset-pop/look.md#notice)). Its label is at the button label
weight 500 (the label.item role), and its shape is Grammar's button pill (`--grammar-radius-pill`). Tokens only, so light and dark both hold.
A banner's button is never the danger fill unless the press destroys something.

| prop | for | look |
| --- | --- | --- |
| `action` | the one thing the banner offers ("Thử lại", "Nạp thêm") | the banner's button, the `border` rank |
| `secondaryAction` | a second decision beside `action` ("Từ chối" beside "Duyệt") | the banner's button, the `border` rank |
| `actions` | several EQUAL actions ("Nhắn Quảng cáo / Nhắn Chăm sóc khách / Nhắn Mạng xã hội") | each the same, in order, none primary |
| any, `isDestructive` | the action destroys | `danger` |

Each takes `onAction` (a command) or `href` (a destination, an anchor). `actions` never stands beside `action` or `secondaryAction` (the types refuse it,
and a development error names it). The dismiss stays the `border` icon button. No banner action carries a start icon. The paint is the stylesheet's (`.starci-core-alert .starci-core-button`), so a Grammar `Button` an app writes in
the banner's copy takes it too; still, pass the buttons through `action` or `actions`, the slot that lays them out and stacks them on a phone. A
negative banner's retry ("Thử lại") is its `action`, the one look of a recovery in a banner; a destructive decision belongs to an
`AlertDialog`, never to a banner's action. Story `Overlays/Alert actions in tone (0.55.1)`.

## Toast
One toast look: `Toaster` with `toastQueue`. Every toast renders Grammar's `Toast` on one shared
queue (`toastQueue`), and a queue is drawn by one region: when an app mounts several `Toaster`s, the first
`Toaster` draws and the others render nothing, so a toast never appears twice.

| Kind | Tone | Mark (Heroicons 24 outline) | Stays |
| --- | --- | --- | --- |
| error | negative | `x-circle` | until closed |
| success | affirmative | `check-circle` | 5 s |
| warning | cautionary | `exclamation-triangle` | 5 s |
| info | informative, neutral, unavailable | `information-circle` | 5 s |
| pending | pending | the 24px spinner | until updated or closed |

- **Look:** the ground, the edge and what the mark stands in are the family's ([core](../../grammars/core/look.md#notice), [offset-pop](../../grammars/offset-pop/look.md#notice)); the mark is the glyph of the tone, never a dot (`DNA-COMMON-TOAST-TONE-INFORMATIVE`).
- **Words:** a one-line title that says the result, 14 at 500; at most one description line under it, the reason or the next step, 14 at 400,
  cut with an ellipsis (`DNA-COMMON-TOAST-TYPE`).
- **Action:** at most one, the `border` button, whatever the ground; pressing it runs the action and closes the toast.
- **Close:** the `border` `IconButton`, named by the app (`dismissLabel`); Escape on a focused toast closes it too.
- **Timing:** a success, warning or info toast closes after 5 s; an error, a pending toast and any toast that carries an action stay until
  closed (WCAG 2.2.1). The timer pauses while the stack is hovered or holds focus, or the page is hidden.
- **Stack:** at most `maxVisible` (3) toasts are drawn, the newest nearest the screen edge (at the bottom of a bottom stack); the rest collapse
  into one row whose words are the app's, `moreLabel(n)` ("+2 thông báo"; plain `+N` when the app gives none).
- **Placement:** bottom end on a desktop (`bottom-end` / `bottom end`), the full-width bottom band inside the page inset on a phone (390).
  While a dialog or a drawer with a footer is open on a phone, the band stands at the top instead, so a toast never covers the overlay's commands. The Toaster does it; an app passes nothing.
- **Announcement:** an error is announced assertively, every other toast politely, once per update.

`Toaster` props: `label`, `dismissLabel`, `moreLabel?`, `queue?`, `placement?`, `maxVisible?`. `toastQueue.add({ title, description?, meta?, tone?, action?, timeout? })` answers an id (`meta` joins the description after a middle dot); `update(id, partial)` merges, `replace(id, options)` turns the toast into another (one act is one toast: a check that starts pending is updated in place to its result), `dismiss(id)`, `clear()`. A pending toast is the one act's own progress where the act's outcome is itself a toast; running work that has a place on the page keeps the initiator's pending (UX-4). Laws `DNA-COMMON-ONE-TOASTER`, `DNA-COMMON-TOASTER-LIVE`, `DNA-COMMON-TOAST-TYPE`. Stories `Overlays/Toast Error`, `Toast Success`, `Toast Warning`, `Toast Info`, `Toast stack (5 toasts, +N row)`, `Toast stack at 390 (full-width bottom)`, `ToasterWithMeta`.
