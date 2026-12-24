# Action group

Contract: [Button](../../grammar/contract.md#button), [Cluster](../../grammar/role/cluster.yaml). The Grammar has no group of attached buttons: every group below is separate `Button`s or a `DropdownMenu`.

## Job
Place several actions together. A decision group (one decision, unequal ranks) and a set of peer commands (equals on one object) look alike and must not be confused.

## Choose

Which component: [pick/act/action-group.kind](../pick/act/action-group.kind.yaml) `action-group.choose.kind`. Commands on one row of a collection are `menu.choose.placement` there.

- **A decision group** is ordered way out, alternative, commit (CTA-5): the first two `border`, the decision `primary`. Candidate gate: in a footer the commit is the last button.
- **Peer commands** share one look (`border`).
- **A pinned bar** holds the one primary, or a `summary` (a selection count, unsaved changes) with its `border` way out and its `primary`.
- **An approval** says what it is in the card's label, who asked and why in a `DescriptionList` above the band of `actions`; its `primary` is named for the act ("Approve and send", never "OK"). The card holds one commit (CTA-1). Several that wait together are one `Section kind="list"`, a row each with its own named `border` action.

A decision and its way out are never drawn as equals, and a destructive command never stands among peers: each keeps its own button so its rank and consequence stay visible. Pending sits on the button that started the work; its peers keep their own state (CTA-3).

## Rules
CTA-1, CTA-3, CTA-5, ACTION-1. Lint: `starci-fe/single-commit-per-render`. Proof: UX-9 (destructive and commit separated by a target width), UX-10.
