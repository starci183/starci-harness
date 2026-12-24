# Diagram: MermaidDiagram

Contract: [Diagram](../../grammar/contract.md#diagram). Canvas: the core's graph ext ([graph](graph.md)).

## Job
Draw an authored structure the reader follows (a flow, a sequence, the states of a thing) on the same canvas as every graph of the Grammar, without the page jumping while it draws.

## Choose

Which component: [pick/measure/diagram.renderer](../pick/measure/diagram.renderer.yaml) `diagram.choose.renderer`; which graph for data, `graph.choose.map`.

Authors keep writing Mermaid. `source` is the fence's text, `label` names what it shows, `caption` is one line that says what to look at. Inside `Markdown`, its `renderDiagram` slot hands each `mermaid` fence to this component. An app imports `MermaidDiagram` from `@starci/grammar/core/ext/graph`, never `mermaid`.

`height` reserves the box (`sm`, `md`, `lg`): pick the step the finished drawing fills, so the loading box is the ready box.

## Write the source

- **A branch is an if/else**: a `{…?}` decision with one labelled edge for each answer, in the order the reader should meet them (the main answer first), the branches rejoining with plain arrows ([diagram.decision](../../grammar/rule/ext/diagram.decision.yaml)).
- **A switch** is a decision with three or more labelled edges, the default ("Khác") last.
- **Parallel**: `F@{ shape: fork, label: "Song song" }` splits and `J@{ shape: join }` merges; the label is short or absent.
- **A loop** is a decision its body leads back to (`L{Còn nữa?}`, `L -->|Có| Body`, `Body --> L`, `L -->|Không| Out`): write the answer into the body first.
- **A foreach** is a subgraph with `class E foreach`, titled with the author's words ("Với mỗi đơn ×3"), and plain links to and from its id.
- **Shapes** are the source's: `[(db)]` a cylinder, `((x))` a circle, `([x])` a stadium; a dotted link (`-.->`) is dashed.
- **Any other kind** (gantt, pie, journey) is Mermaid's own drawing in the Grammar's theme.

## An architecture flowchart
Services, stores and the calls between them, all in plain Mermaid. What each line carries is read from its ends ([diagram.edge-kind](../../grammar/rule/ext/diagram.edge-kind.yaml)).

- **A port** goes at the end of the service's label (`O[orders :4001]`).
- **"The learner edits here"** is `class O edit`; `labels.edit` says it to a screen reader.
- **An icon** is Mermaid's own `R@{ icon: "redis" }`, on a subgraph too. The names Grammar draws itself: [identity-mark](identity-mark.md) "A product's logo", row technologies; `icons` adds a name or overrides one. A name neither has draws nothing.
- **A description** is Mermaid's own tooltip (`click O call note() "Takes the order"`): pressing the step opens it.

## Tones and legend
A node takes a tone by `tones={{ B: "danger" }}` or by `class B danger` in the source: `danger` for the faulty step, `success` for the fix, `accent` for a part the change touches, `info` for a second, neutral flow beside the accent one. A colour the source writes (`classDef`, `style`) never paints, and an app passes no colours.

An edge takes one to tell two flows apart (a read path and a write path): by its id and class (`A r1@--> R`, then `class r1,r2 info`), or by its place among the links counted from 1, `edgeTones={{ 2: "info" }}`. A sequence's message: `messageTones={{ 5: "danger" }}`. `legend` names what each tone means.

## Rules
STATE-8, OVERFLOW-4. Stories `Content/Lesson diagrams (0.55.1)`.
