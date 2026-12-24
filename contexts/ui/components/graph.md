# Graph: the core's graph ext

`@starci/grammar/core/ext/graph` is used ONLY when the reader must see a structure of steps, relations or clusters. Contract: [workflow graph](../../grammar/contract.md#workflow-graph) (what a step, a line, a badge and the first view look like, each a rule with its id), [vault graph](../../grammar/contract.md#vault-graph). When it is
an ext's job and not the core's: [ext.when](../../grammar/rule/ext/ext.when.yaml).

## Choose

Which component: [pick/measure/graph.map](../pick/measure/graph.map.yaml) `graph.choose.map`; a diagram or a list at all, `diagram.choose.renderer`.

The ext ships no words, no icons, no routes and no default language: the icons, the words of the states, the labels of the controls and the legend are the app's. An app never imports its libraries (`@xyflow/react`, `elkjs`, `d3-force`, optional peers it installs).

## Use it

A graph is a Grammar component, so it needs no `Fragment` and stands inside the app's `GrammarRoot`. Import the ext's stylesheet once, in `globals.css` right after the Grammar stylesheet ([FE-CSS-2](../../code/fe/ui.md#fe-css-2-globalscss-imports-in-the-cascade-order)):

```tsx
// globals.css: @import "@starci/grammar/core/ext/graph.css";
import { FlowGraph, type FlowNode, type GraphEdge } from "@starci/grammar/core/ext/graph"

const nodes: FlowNode[] = [
    { id: "placed", label: t("placed"), status: "done", kind: "event", icon: <BoltIcon /> },
    { id: "limit", label: t("limit"), shape: "diamond", status: "done", outputs: [{ id: "yes", label: t("yes") }, { id: "no", label: t("no") }] },
    { id: "approve", label: t("approve"), status: "wait", wait: { kind: "person", label: t("needsApproval"), detail: t("waitingForManager") } },
    { id: "ship", label: t("ship"), icon: <TruckIcon /> },
]
const edges: GraphEdge[] = [
    { source: "placed", target: "limit" },
    { source: "limit", target: "approve", sourcePort: "yes", variant: "taken" },
    { source: "limit", target: "ship", sourcePort: "no" },
    { source: "approve", target: "ship" },
]

<div style={{ blockSize: "28rem" }}>
    <FlowGraph
        label={t("orderApproval")}
        nodes={nodes}
        edges={edges}
        isLoading={isLoading}
        statusLabels={{ done: t("done"), running: t("running"), wait: t("wait"), error: t("error"), skipped: t("skipped"), todo: t("todo") }}
        skippedLabel={t("skipped")}
        onNodeOpen={openStep}
    />
</div>
```

**Its height.** The graph fills its parent, so the parent has a height (`height="frame"`, the default; about 70vh on a phone, so the page still scrolls past it). A top-down flow in a wide column takes `height="content"` and its parent gives it none: it opens at full size rather than shrinking into a fixed height. `height="pane"` is a graph alone in
a pane.

## FlowGraph
One workflow run, or a workflow with no run.

- **States** (`status`) are valid when the app gives them; the graph repairs none ([graph.one-running](../../grammar/rule/ext/graph.one-running.yaml)). A failed step's `errorReason` is a business reason, never a code.
- **Branches.** A decision names its ways out in `outputs`, or takes them from the labels of its edges. `variant: "taken"` on one branch makes every other one not taken, so a skipped branch is rarely marked by hand.
- **Edges** carry two things: their run (`variant`: `taken`, `fallback`, `skipped`, `back`) and which road they are (`kind`, [graph.edge-road](../../grammar/rule/ext/graph.edge-road.yaml)). Left out, the kind is read from the graph.
- **Containers.** `container: { childIds, kind: "group" | "loop" }` makes a node a region of its own; an edge to the container's id meets the box, and a loop's `exits` are its ways out.
- **Layout.** `layout="spine"` (the default) is one straight main road from the top down; `"layered"` reads `direction`. Nobody places a node by hand unless the app turns on `editable`: it then keeps `positions` from `onPositionsChange`, and `resetLabel` names the way back to the automatic layout.
- **A long flow** takes `collapse={{ label: (n) => ... }}`: side roads the run did not reach fold behind a "+N steps" pill. A run view passes the workflow's own edges, also those the run did not take, and never folds a branch into a card's text.
- **A still picture** (a reel, a card) is `interactive={false}`; with `floorZoom` it stays readable and follows `focusId`, or the running step.
- **Legend.** `legend` draws it under the canvas; `FlowLegend` is the same row for a place of your own.

**Opening a step.** `onNodeOpen(id)` opens a `FlowStepDrawer`, never a rail of the app's own beside the graph. Its parts have one order: data in, the code that ran, what it wrote, data out, the state the run shares; a part the app does not have is left out.

```tsx
<FlowStepDrawer isOpen={open !== null} onOpenChange={(isOpen) => { if (!isOpen) setOpen(null) }} title={step.label} version={step.version}
    status={{ state: step.status, label: words[step.status] }} closeLabel={t("close")}
    sections={[{ part: "in", title: t("dataIn"), children: <CodeBlock code={json(step.input)} language="json" /> }, /* code, mutation, out, state */]} />
```

## A step canvas of the app's own
An app that draws its own workflow canvas composes the ext's parts and never restyles them. The canvas owns the frame's place, the selection and the handles; every part draws its own inside.

| Part | For | What the app gives |
| --- | --- | --- |
| `StepCard` | a plain step (an action, an AI step, an approval, a wait, code) | `kind`, `kindLabel`, `title`, `subtitle`, `mode`, `triggers`, `status` or `activity`; the frame is `stepCardFrame(status, flash, { isSelected, isDimmed, isPlaceholder })`, spread on the element at the layout's box, with no size, ground or corner of the caller's |
| `StepShape`, `StepBar` | an if, a switch, steps at once, a wait, an end, and their split and join bars | `shape`, `title`, `subtitle`, `count` |
| `LoopNode`, `RoundStrip` | a loop, and the rounds above its opened body | `line` ("For each service asked · 5 services"); `onLoopOpen` opens the body as a subgraph in place |
| `StepJump` | the end of a road back | `onJump` pans to the target, selects it and flashes it (`STEP_FLASH_MS`); the target's drawer lists the ways back |
| `StepWire`, `WireLegend`, `ZoomBar` | the lines, their legend in a run, the zoom | `label` of a case or a branch, `run`; `insertLabel` with `onInsert` when `editable` |
| `StepPort` | the app's handle at a port | passed through `renderPort`; `onConnect` when `editable` |
| `StepCanvas` | the smallest host for these parts, when the app has no canvas | `nodes`, `wires` |

- **Lay it out** with `layoutSteps(nodes, links, { measure })`, `density: "steps"`, top down: it decides which roads go back; `splitJumps` and `placeJumps` place their jump nodes. The box and the ports of a part come from its own functions (`stepCardBox`, `stepCardPorts`, `stepShapeSize`, `stepShapePorts`, `loopNodeBox`, `loopNodePorts`), given the same words the part
  draws; `rise: stepChipRise(props)` ends a line on the chip. No position is fixed by hand after the layout.
- **Triggers.** `onTriggersPress` opens the app's drawer with each trigger's name, time and source; its rows take `TRIGGER_KIND_ICONS`.
- **`actions`** of a `StepCard` are the step's own commands, in its footer; a press never presses the card.

**`PlacedGraph`** owns the canvas and the camera when the app owns where each node stands, with no import of xyflow: `nodes` (`id`, `position`, `width`, `height`, `kind`, `render`), `edges` (their two ends, `render`, `renderLabel`), `onCamera`, `height`. Give it `reader`, the graph in the app's words for a screen reader, one item for each node and road, never one joined
string.

Stories `Graph/Step card (0.64.7)`, `Graph/Step shapes (0.64)`, `Graph/Step graph jumps and edit (0.64)`, `Graph/Step anatomy (rules 1-7)`.

## SchemaMap
The object types of an app with their fields and relations: `entities`, `relations` (the `source` holds the field that points at the `target`), `moreLabel(n)` for a long entity.

## ErdMap
The records of an app: `entities` (`{ id, label, count?, icon?, fields? }`), `relations` (`{ source, field?, target, label?, from?, to? }`; `from` and `to` are `{ many?, optional? }`, many at `from` and one at `to` by default), `onOpen(type)`.

- The type words ("text", "money"), the counts and the words on the lines are the app's.
- A field that holds files carries `file: { kind, many? }`; `onOpenField(entity, field)` opens them.
- `selectedId` and `selectedField` mark what the page beside it shows.

```tsx
const entities: ErdEntity[] = [
    { id: "book", label: "Books", count: "4,120 records", fields: [{ id: "title", label: "Title", type: "text" }, { id: "author", label: "Author" }] },
    { id: "author", label: "Authors", count: "860 records", fields: [{ id: "name", label: "Name", type: "text" }] },
]
const relations: ErdRelation[] = [{ source: "book", field: "author", target: "author", label: "one author, many books" }]

<ErdMap label="Records" entities={entities} relations={relations} onOpen={open} />
```

## KnowledgeMap
What an app knows: topic clusters with names, an item sized by its weight, a line to the item it came from (`sourceId`) and a line for each pair of `links`. The same map draws a learning roadmap: the clusters are a course's parts, the items its lessons, and a `directed` link a `requires` edge, read "`from` before `to`".

```tsx
<KnowledgeMap
    label="Topics"
    clusters={[{ id: "api", name: "API reference" }, { id: "guides", name: "Guides" }]}
    items={[
        { id: "auth", name: "Authentication", kind: "document", clusterId: "api", weight: 70 },
        { id: "keys", name: "Keys go in a header", kind: "fact", clusterId: "api", weight: 38, sourceId: "auth" },
    ]}
    zoomLabels={{ zoomIn: "Zoom in", zoomOut: "Zoom out", fit: "Fit to view" }}
    kindLabels={{ document: "Page", fact: "Detail" }}
    weightLabel={(n) => `${n} visits`}
    onOpen={open}
/>
```

- **Kinds** ([knowledge-map.mark](../../grammar/rule/ext/knowledge-map.mark.yaml)): a knowledge base names `document`, `fact` and `question`; a roadmap `concept` and `pattern`.
- **Names and lines**: a roadmap of many `requires` edges passes `showNames` and `linesOn="focus"`, which draws only the lines of the item in focus; a dense knowledge base keeps both defaults.
- **By meaning**: an item's `place` (its embedding projected by the app to two dimensions) lays the map out by meaning, each cluster a region. `onOpenCluster(id)` makes a region pressable.
- **Cluster tones**: left out, the group hues in turn. An app whose map can be filtered names each tone from its place in the whole list (`groupToneAt(index)`), so a topic keeps its colour. A state tone on a cluster says that state: `danger` is a topic asked about with no document.
- **A lesson not open yet** is `state: "stale"` with `disabled: true`; `stale` alone is an item out of date.
- **On a phone** give the panel a least height and no fixed one.

## Group colours
Which hues tell groups apart, and what happens past the fifth: [graph.group-hue](../../grammar/rule/ext/graph.group-hue.yaml). The charts and the maps share them.

## KnowledgeLanes
A roadmap of many concepts, too large for `KnowledgeMap` to read: one row per cluster, one column per learning step, every item a chip. The steps come from the links (`stepsOf`: one past the highest step of an item's prerequisites), whatever `directed` says.

- `number` marks an item that has a lesson; the others are muted, and `readyOnly` leaves them out. A `disabled` item selects, shows `soon` and never opens.
- A press selects an item and shows its card (`description`, what it requires, what it unlocks). `selectedId` with `onSelect` ties the selection to the page.
- Every word is the app's (`words`, `kindLabels`).

## KnowledgeGraph and GraphView
`KnowledgeGraph` is THE graph of a [vault](vault.md): the notes and their links, each box placed and sized by the server ([knowledge-graph.place](../../grammar/rule/ext/knowledge-graph.place.yaml)). `GraphView` draws the same at radii the app gives, for apps that still use it.

- `settings` with `onSettingsChange`: the graph applies the filters, groups, labels and arrows itself; the node size and the forces it only reports, and the app answers with a new layout.
- `compact` is the small local graph of a side panel. `onOpen(node)` on a click or Enter. Every word is the app's (`labels`).

## Proof
By reading ([proof](../proof.md)): the graph stories, and `npm run ext:demo` in packages/grammar, which serves every mode at `http://127.0.0.1:5294/?story=<id>`, looked at at 1440 and 390 wide in light and dark. `findOverlaps(sizes, links, layout)` lists every overlap of a laid-out drawing.
