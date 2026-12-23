# Quote

Contract: [Quote](../../grammars/contract.md#quote).

## Job
Show words taken from a source (a stored note, a chat line, a template) inside a pane, a card or a drawer, set apart from the
surface that hosts them without becoming a surface.

## Choose

Which component: [pick/read/quote.words](../pick/read/quote.words.yaml) `quote.choose.words`.

Choice `quote.choose.host`: where a `Quote` stands.

| Row | When | Choose | Measure |
| --- | --- | --- | --- |
| pane | the words sit in a `PaneSection` band | `Quote` directly in the band, on no card (a side pane is itself the face and holds no card, `pane-grid.choose.frame:cards`) | judgement |
| card | the words belong to the subject of a card | `Quote` in the card's content; it is not a surface, so it does not nest one | judgement |
| drawer | the words are part of a task beside the page | `Quote` in the drawer body | judgement |

Two sources that disagree stand side by side in a `Cluster`, each naming its source, row 12 from the question above and the answers below.

## Variants
None. `source` and `byline` are optional facts, not variants: a quote with neither is the words alone. Replied-to chat messages use `ReplyStrip`, never `Quote`.

## Size
It takes no step. Its words use `lg` on the page (body step when nested), and its source and byline use the caption step ([../scale.md](../scale.md)).

## States
Loading draws the ground with two skeleton lines and no source or byline (`isLoading`, STATE-8). It has no action, no
focus target and no selected state.

## Owner split
- **Grammar owns:** the `<blockquote>` anatomy, the tinted ground, the nested inset (`--grammar-inset-nested`), the radius one
  step below the host surface, no shadow, no outline, no action, the skeleton.
- **Knowledge decides:** quote against alert, message or plain text, and the host.
- **App author decides:** the words, the source word and the byline text.

## Rules
STATE-8. The name says a role, never a product feature.
