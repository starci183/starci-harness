# Action group

Contract: [Button](../../grammars/contract.md#button). The Grammar has no group of attached buttons: every group below is separate `Button`s or a `DropdownMenu`.

## Job
Place several actions together. A decision group (one decision, unequal ranks) and a set of peer commands (equals on one
object) look alike and must not be confused.

## Choose

Which component: [pick/act/action-group.kind](../pick/act/action-group.kind.yaml) `action-group.choose.kind`. Commands on one row of a collection are `menu.choose.placement` there.

What its rows leave to this page:
- **A decision group** stands at the inline gap (GAP-2) at the footer's trailing edge, ordered way out, alternative, commit (CTA-5). Candidate gate: in a footer the commit is the last button and the gaps equal `--grammar-inline-gap`.
- **A pinned bar** holds the one primary, or a `summary` (a selection count, unsaved changes) with its `border` way out and its `primary`.
- **An approval** says what it is in the card's label, who asked and why in a `DescriptionList` 12 above the band of `actions`: the `border` way out, a `border` alternative when one exists, the `primary` named for the act ("Approve and send", never "OK"). The card holds one commit (CTA-1). Several that wait together are one `Section kind="list"`, a row each with its own named `border` action.

A decision and its way out are never drawn as equals, and a destructive command never stands among peers: each keeps its
own button so its rank and consequence stay visible.

## Variants
Peer commands share one look (`border`). A decision group's members each carry their own: the way out and the alternative `border`, the decision `primary`.

## Size
A group takes one step for all members ([../scale.md](../scale.md) rule 1). Stacking at narrow width keeps DOM
order, so the commit lands last, nearest the thumb.

## States
Pending sits on the button that started the work; its peers keep their own state (CTA-3).

## Owner split
- **Grammar owns:** each button's look, the `Cluster` gap and wrap, footer alignment in dialogs.
- **Knowledge decides:** decision group vs peers, order, gap, one commit, no destructive among peers.
- **App author decides:** which actions exist and their facts.

## Rules
CTA-1, CTA-3, CTA-5, ACTION-1. Lint: `starci-fe/single-commit-per-render`. Proof: UX-9
(destructive and commit separated by a target width), UX-10.
