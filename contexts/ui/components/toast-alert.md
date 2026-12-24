# Toast and Alert

Contract: [Toast and Alert](../../grammar/contract.md#alert). Vendor: [Alert](../../grammar/heroui.md#alert). How they are drawn: [core](../../grammar/core/look.md#notice), [offset-pop](../../grammar/offset-pop/look.md#notice).

## Job
Report an outcome or a standing notice. Where it appears follows FEEDBACK: the smallest owner that can be corrected or recovered.

## Choose

Which component: [pick/state/toast-alert.owner](../pick/state/toast-alert.owner.yaml) `toast-alert.choose.owner`.

- An `Alert` stands on the canvas at the top of what it concerns, before the collection (HIERARCHY-3); two with one cause are one.
- What could not be read is no alert: the failure stands where the content would stand, at its size ([empty-state](empty-state.md#a-read-that-failed)). A route that failed keeps its chrome and page title (STATE-8).
- A toast never carries running work that has a place on the page (UX-4), and never alone a result that matters later (FEEDBACK-3).
- A failed write is a toast in the error tone, through the app's `modules/toast` (FE-TOAST); a failure of one field is on that field (FEEDBACK-1).

Choice `toast-alert.choose.tone`: which tone says it. The tone reports a real outcome (ACCENT-5) and never decorates.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| good | it worked, or is in good standing | `affirmative` | judgement |
| bad | it failed, is broken or blocked | `negative` | judgement |
| care | it needs care, or will go wrong | `cautionary` | judgement |
| running | its outcome is not known yet | `pending` | judgement |
| fact | a fact with no outcome | `informative`, or `neutral`; `kind="callout" tone="accent"` for a brand note that is no announcement | judgement |

## A decision inside an alert
An `Alert` that asks for a decision holds the fields of the draft in `form` (a `Section kind="list" layout="keyValue"` or a few fields), with `secondaryAction` ("Reject") and `action` ("Approve") under it. Not with an `action` of `kind: "row"`. Story `Overlays/Alert form slot (0.46.2)`.

## Buttons in a banner
The banner paints its buttons, so an app passes no look for them. Pass them through the slots, which lay them out and stack them on a phone.

| Prop | For |
| --- | --- |
| `action` | the one thing the banner offers ("Thử lại", "Nạp thêm"); a negative banner's retry is this |
| `secondaryAction` | a second decision beside `action` ("Từ chối" beside "Duyệt") |
| `actions` | several EQUAL actions ("Nhắn Quảng cáo / Nhắn Chăm sóc khách / Nhắn Mạng xã hội"), none primary; never beside the other two |

Each takes `onAction` (a command) or `href` (a destination). `isDestructive` only on an action that destroys; a destructive decision belongs to an `AlertDialog`, never to a banner. Story `Overlays/Alert actions in tone (0.55.1)`.

## Toast
`Toaster` is mounted once, with the shared `toastQueue`.

- **Words:** a one-line title that says the result; at most one description line, the reason or the next step (`DNA-COMMON-TOAST-TYPE`). `meta` joins the description. `moreLabel(n)` is the app's words for the toasts not drawn ("+2 thông báo").
- **Action:** at most one; it closes the toast.
- **One act is one toast.** `toastQueue.add(...)` answers an id: a check that starts `pending` is updated in place to its result with `update(id, ...)` or `replace(id, ...)`. A pending toast is for an act whose outcome is itself a toast; work that has a place on the page keeps the
  initiator's pending (UX-4).
- **Timing and placement** are the grammar's: a toast with an action, an error and a pending one stay until closed.

Stories `Overlays/Toast Error`, `Toast Success`, `Toast stack (5 toasts, +N row)`, `ToasterWithMeta`.

## Rules
FEEDBACK-1..3, ACCENT-5, STATE-8. Proof: TRUTH-3, UX-4, UX-6, TASTE-5.
