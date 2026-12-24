# Quote

Contract: [Quote](../../grammar/contract.md#quote).

## Job
Show words taken from a source (a stored note, a chat line, a template) inside a pane, a card or a drawer, set apart from the surface that hosts them without becoming a surface.

## Choose

Which component: [pick/read/quote.words](../pick/read/quote.words.yaml) `quote.choose.words`.

Choice `quote.choose.host`: where a `Quote` stands.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| pane | the words sit in a `PaneSection` band | `Quote` directly in the band, on no card (`pane-grid.choose.frame:cards`) | judgement |
| card | the words belong to the subject of a card | `Quote` in the card's content | judgement |
| drawer | the words are part of a task beside the page | `Quote` in the drawer body | judgement |

- Two sources that disagree stand side by side in a `Cluster`, each naming its source.
- `source` and `byline` are optional facts; a quote with neither is the words alone.
- Replied-to chat messages use `ReplyStrip`, never `Quote`.

## Rules
STATE-8. The name says a role, never a product feature.
