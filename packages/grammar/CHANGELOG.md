# Changelog

Earlier release notes are in Git at `85624cbbe`.

## 0.64.139 - 2026-12-29

- Removed: `isDivided` of `PrimaryRailLayout` and of `Grid kind="main-rail"`, with its line and `data-grammar-layout-divided`. Two separate subjects each stand on their own ground, parted by the region gap. `DescriptionList isDivided` stays.
- Look: a two-column layout draws no line between its columns.
- Changed: the check of the model pages reads `contexts/grammar/<family>/models/`, one folder for each yaml and its picture (was `page/` and `pages/`).
  App follow-up: remove `isDivided` from every `Grid kind="main-rail"` and `PrimaryRailLayout`; the prop is gone and the types refuse it.
  Before: `<G.Grid kind="main-rail" isDivided primary={primary} rail={rail} />`. After: `<G.Grid kind="main-rail" primary={primary} rail={rail} />`.
  Before: `<PrimaryRailLayout isDivided primary={primary} rail={rail} />`. After: `<PrimaryRailLayout primary={primary} rail={rail} />`.
  Each of the two subjects stands on its own ground; an app style or test that reads `data-grammar-layout-divided` goes too.

## 0.64.138 - 2026-12-26

- Fixed: a link inside rendered prose keeps its line on a phone. App follow-up: none.
- Fixed: a `pane` graph no longer makes its pane scroll by the pane's foot, the frame's border and the legend; a `PlacedGraph` longer than its frame opens at the zoom a flow is read at (0.75, was 0.85) and is panned; a plain incoming message with a footer runs as wide as one without. A `ChatFrame` whose empty content is taller than the thread opens at its beginning. App follow-up: none.
- Added: `ChatFrame column="reading"`, a 720px centred column for head, thread and footer; a short talk and a first visit begin under the head. Without it the layout is unchanged.
