# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.64.138 - 2026-12-26

- Fixed: a link inside rendered prose keeps its line on a phone. App follow-up: none.
- Fixed: a `pane` graph no longer makes its pane scroll by the pane's foot, the frame's border and the legend; a `PlacedGraph` longer than its frame opens at the zoom a flow is read at (0.75, was 0.85) and is panned; a plain incoming message with a footer runs as wide as one without. A `ChatFrame` whose empty content is taller than the thread opens at its beginning. App follow-up: none.
- Added: `ChatFrame column="reading"`, a 720px centred column for head, thread and footer; a short talk and a first visit begin under the head. Without it the layout is unchanged.
