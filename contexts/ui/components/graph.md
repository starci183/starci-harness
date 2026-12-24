# Graph: the core's graph ext

`@starci/grammar/core/ext/graph` is part of Grammar core, used ONLY when the reader must see a structure of steps, relations or clusters.
Which component: [pick/measure/graph.map](../pick/measure/graph.map.yaml) `graph.choose.map`; a diagram or a list at all, `diagram.choose.renderer`. The ext imports the core and its tokens; the core entry never imports the ext, so an app that draws no graph installs none of its libraries (`@xyflow/react`, `elkjs`, `d3-force` are optional peers of `@starci/grammar`). An app never imports those libraries itself.

The node graphs of a StarCi front end, over xyflow and in the look of the Grammar: `FlowGraph` draws one workflow run (cards, decision diamonds, loops and groups, with a status on each node and the way the run went on each edge) and `SchemaMap` draws the object types of an app with their fields and the relations between them. A flow is laid out on its spine (the spine layout, below) and a schema map by ELK (layered, left to right or top to bottom), so nobody places a node by hand unless the app turns on `editable`; they pan and zoom, open fitted (the whole graph, centred, at 100% or less), lay out top-down on a phone, select a node on click, Enter or Space, can show an overview map, and are a skeleton while loading.

They draw only from the tokens of the Grammar theme in the page (`--surface`, `--foreground` (the dot grid of the panel is `--foreground` mixed 22% into `--surface`, quiet but seen in light and dark), `--border`, `--muted`, `--accent*`, `--info`, `--success*`, `--warning*`, `--danger*`, `--default*`, `--grammar-radius-*`, `--grammar-type-*`), so they follow the app's brand and its dark mode. They carry no icon and no text of their own: the icons, the words of the states, the labels of the controls and the legend are the app's.

## Minimal usage (any app)

An order-approval flow in a plain app; every word and icon is the app's:

```tsx
// globals.css, after the Grammar stylesheet: @import "@starci/grammar/core/ext/graph.css";
import { FlowGraph, type FlowNode, type GraphEdge } from "@starci/grammar/core/ext/graph"

const nodes: FlowNode[] = [
    { id: "placed", label: "Order placed", status: "done", icon: <BoltIcon /> },
    { id: "limit", label: "Over the limit?", shape: "diamond", status: "done", outputs: [{ id: "yes", label: "Yes" }, { id: "no", label: "No" }] },
    { id: "approve", label: "Manager approval", status: "wait", wait: { kind: "person", label: "Needs approval", detail: "waiting for the sales manager" } },
    { id: "ship", label: "Ship the order", icon: <TruckIcon /> },
]
const edges: GraphEdge[] = [
    { source: "placed", target: "limit" },
    { source: "limit", target: "approve", sourcePort: "yes" },
    { source: "approve", target: "ship" },
]

<div style={{ blockSize: "28rem" }}>
    <FlowGraph
        label="Order approval"
        nodes={nodes}
        edges={edges}
        direction="TB"
        statusLabels={{ done: "Done", running: "Running", wait: "Waiting", error: "Failed", skipped: "Skipped", todo: "Not run" }}
        skippedLabel="Skipped"
    />
</div>
```

The package has no words, icons or routes of its own and no default language; the demo (`npm run ext:demo` in packages/grammar) has one neutral example (`order-approval`) and the rest in another language.

## Use it

A graph is a Grammar component, so it needs no `Fragment` (the ext draws in the Grammar's tokens and primitives, and `starci-grammar/fragment-only-library` keeps naming only the raw toolkits). Import the ext's stylesheet once, after the core's (in an app, in `globals.css` right after the Grammar stylesheet, [FE-CSS-2](../../code/fe/ui.md#fe-css-2-globalscss-imports-in-the-cascade-order); R93 accepts an exported `core/ext/<name>.css` there, and the ext's code entry `@starci/grammar/core/ext/graph` in product source); it carries xyflow's base sheet, so an app imports nothing from xyflow. Like every Grammar component, a graph stands inside the app's `GrammarRoot`, whose ramps it reads:

```tsx
// globals.css, after the Grammar stylesheet: @import "@starci/grammar/core/ext/graph.css";
import { FlowGraph, type FlowNode, type GraphEdge } from "@starci/grammar/core/ext/graph"

const nodes: FlowNode[] = [
    { id: "start", label: t("start"), status: "done", kind: "event", icon: <PlayIcon /> },
    { id: "paid", label: t("paid"), shape: "diamond", status: "done", outputs: [{ id: "yes", label: t("yes") }, { id: "no", label: t("no") }] },
    { id: "ship", label: t("ship"), status: "running", kind: "action", icon: <TruckIcon /> },
    { id: "remind", label: t("remind"), status: "skipped" },
]
const edges: GraphEdge[] = [
    { source: "start", target: "paid" },
    { source: "paid", target: "ship", sourcePort: "yes", variant: "taken" },
    { source: "paid", target: "remind", sourcePort: "no" }, // an untaken branch: faded, dotted, with skippedLabel
]

<div style={{ blockSize: "28rem" }}>
        <FlowGraph
            label={t("runGraph")}
            nodes={nodes}
            edges={edges}
            isLoading={isLoading}
            statusLabels={{ done: t("done"), running: t("running"), wait: t("wait"), error: t("error"), skipped: t("skipped"), todo: t("todo") }}
            skippedLabel={t("skipped")}
            onNodePress={openStep}
        />
</div>
```

The graph fills its parent, so the parent has a height (`height="frame"`, the default). A top-down flow in a wide column takes `height="content"` instead and its parent gives it no height: the graph is as tall as its drawing at 100% plus the fit insets, at least 20rem and at most `--_graph-max-block-size` (80vh), so it opens at full size rather than shrinking into a fixed height.

## Built from core

The ext composes core parts wherever they fit: a node's mark is the core's `IconTile` (its state and the node's own icon), its status the core's `InlineStatus` on the card's top edge, its words core `Text` roles (the name `label.item` 14px, the line under it `label.field` 13px), its chips, tag, ports and the words of an edge core `Badge`s (at the label.field size, 13px: no word of a graph is under 13px), the zoom the core's 40px `IconButton`s (shared by every mode), loading the core's `Skeleton`, a legend's state rows `InlineStatus`, an ERD field's link the core's `Link` after the link icon. The status glyphs are the core's map, never the ext's own. A node's `icon` is an element of an icon component that forwards its props (`<TruckIcon />`, like Heroicons): the core draws that component on the state's plate; any other node is kept as artwork on a neutral plate. What remains the ext's: the canvas, the lines and their markers, the layout, the panel and the boxes that place the core's parts — plus, until converged onto core components, its own diagram logo chip (`.starci-graph-diagram-chip`), lanes chip (`.starci-knowledge-lanes-chip`), edge and wire pills (`.starci-graph-edge-pill`, `.starci-graph-wire-pill`), tile tone palette (`[data-tile-tone]`), status pill wrapper, and cropped avatar sizing.

## The six states

A node is in exactly one of six states (`status`, `todo` when left out). Every node has a border in its state's tone (diamonds and frames too), and the status is a chip on the card's top edge: a small glyph and the word. The tile is round, 40px, holds the node's own `icon` (a neutral default glyph when it has none, never a state's) on a plate in the state's tone. The words are the app's (`statusLabels`, all six, required): a node is named for assistive technology by `"<label>, <status word>"`.

| state | example word | look |
|---|---|---|
| `done` | Done | success border |
| `running` | Running | info border, the tile still on the info plate and the status chip's glyph the one that turns (identity-mark "One motion per running thing"; `success` is done alone); **the edge into it flows** (moving dots on a solid line, not for a reader who asked for reduced motion) |
| `wait` | Waiting | warning border; the edge into it is solid in that tone and **still** (paused, no animation) |
| `error` | Failed | danger border |
| `skipped` | Skipped | muted solid border, faded |
| `todo` | Not run | muted dashed border, the whole card faded |

The older words are still read: `waiting` is `wait`, `failed` is `error`, `idle` is `todo`.

**One active node on a path.** A run has one node running on a path. The app supplies valid states, and the graph draws exactly what it is given; it does not repair them. In development (`NODE_ENV` not `production`) the graph logs one `console.warn` for each pair of running nodes where one lies downstream of the other (`findConcurrentRunning` is the pure check). Two branches may each run.

## FlowGraph

```ts
interface FlowGraphProps extends GraphCanvasProps {
    nodes: readonly FlowNode[]
    edges: readonly GraphEdge[]
    statusLabels: Record<FlowStatus, string>      // done, running, wait, error, skipped, todo
    skippedLabel?: string                         // the words on an untaken branch ("Bỏ qua")
    kindTones?: Partial<Record<FlowKind, GraphTone>>
    legend?: readonly FlowLegendItem[]
    linkComponent?: GraphLinkComponent            // the app's router link for a node with an href
    layout?: "spine" | "layered"                  // default spine (see "The spine layout"); layered is ELK's, LR or TB
    onNodeOpen?: (id: string) => void             // a step was opened (click, Enter, Space): the app opens its FlowStepDrawer
    collapse?: { label: (count: number) => string; above?: number }   // fold untaken side roads of a long flow behind "+N steps" pills
}
```

`GraphCanvasProps` (shared with `SchemaMap`): `label`, `direction` (`LR` default, `TB`), `isLoading`, `emptyLabel`, `selectedId` and `onSelect(id | null)`, `onNodePress(id)`, `focusId` (the node the first view is centred on when even the least fitted zoom cannot show the whole graph), `interactive` (default on; `false` is a still picture, fitted, with no zoom group), `floorZoom` (0.64.79, a still picture only: a graph whose whole fit would be under this zoom is held AT it, opens with its first step at the top and follows `focusId`, the step centred at the floor and never past the graph's top; `FlowGraph`'s `focusId` falls back to the running step, so a run reel follows its active step; a graph that fits at or above the floor is fitted whole), `showControls`, `minimap` and `minimapLabel`, `ariaLabelConfig`, `editable`, `positions`, `onPositionsChange`, `resetLabel`, `islands`, `islandsWidth`, `className`.

### Nodes

```ts
interface FlowNode {
    id: string; label: string; description?: string
    icon?: ReactNode                 // the tile at the left; a hand-off node shows the icon of the flow it hands over to
    status?: FlowStatusInput
    kind?: "event" | "action" | "condition" | "switch" | "ask" | "wait" | "parallel" | "call" | "end"   // sets the tile's tone and, on the spine, the shape; trigger, execute, output are read as event, action, end
    tone?: GraphTone                 // the tile's tone, over the kind's
    shape?: "card" | "diamond" | "hexagon" | "pill" | "end" | "rect" | "call"   // left out on the spine, read from the kind (below); an end step is always "end"
    tag?: string                     // shown in the node's ONE top slot, centred on its top border, when the node has no status of its own (rule 7)
    outputs?: FlowPort[]             // named output ports { id, label, tone?: "danger", isDefault?: boolean }
    chips?: FlowChip[]               // pills under the title, three at most, the rest "+N"
    agent?: ReactNode; agentName?: string   // a 16px avatar slot and a name
    count?: number | string
    href?: string
    container?: FlowContainer        // makes the node a region that holds childIds
    wait?: { kind: "person" | "time" | "external"; label: string; detail?: string }   // with status wait: the chip word and the line under the title, the app's words
    errorReason?: string             // with status error: a business reason, never a code
    dimmed?: boolean; placeholder?: boolean
}
```

A branch (`kind: "condition"` or a diamond) with no `outputs` takes its ports from the labels of its outgoing edges, in order; the label then stands on the port, not on the line. An edge leaves a port by `sourcePort` (the port id, or a port with the same label).

**An end is the end dot** (owner 2026-12-02, one end design for every graph): an end step (`kind: "end"`, its card's `kind: "end"`, or `shape:
"end"`) is a state machine's final state, a filled dot inside a ring, both in the foreground, never a stadium pill and never a card with "Kết
thúc: …" words. Its reason is its label ("Xong", "Bị từ chối"), one muted caption line under the dot top-down and after it across, cut with an
ellipsis. Its box is `FLOW_END` (160 by 52 top-down, the ring at the top-mid; 160 by 32 across, the ring at the start), entered at the ring; it
draws no status chip, no border and no ground. A step graph's end is `StepShape shape="end"` (below), the same mark.

### Branches draw every branch

A decision draws all of its branches. The branch the run took (`variant: "taken"`) is solid, in the success tone; once one branch is taken, every other branch that has no variant of its own is **skipped**: faded, dotted, with the words `skippedLabel` on it (the words are never fixed in the package). Say `variant: "skipped"` to mark a branch yourself.

### Containers: groups and loops

```ts
interface FlowContainer {
    childIds: string[]
    kind?: "group" | "loop"          // group: a solid box with a header; loop: a dashed frame
    chips?: FlowChip[]
    description?: string             // loop: a muted line after the label
    exits?: FlowPort[]               // loop: the ways out, a pill each on the frame's end edge
    note?: string                    // loop: a muted line inside the bottom
}
```

The children are laid out as a graph of their own inside the box (a container may hold containers). An edge to or from the container's id meets the box; from a loop it may leave by an exit (`sourcePort`). A child stays inside its container when it is dragged.

### Edges

```ts
interface GraphEdge {
    id?: string; source: string; target: string; label?: string
    sourcePort?: string
    variant?: "taken" | "fallback" | "skipped" | "back"
    kind?: "ok" | "yes" | "no" | "loop" | "timeout" | "refused" | "declined" | "parallel"   // GraphEdgeKind, GRAPH_EDGE_KINDS
    placeholder?: boolean
}
```

An edge carries two things. Its **run** says how far the run went: left to the run, an edge is drawn from the step it leads into (see the line styles below), and a variant sets it: `taken` the run went this way; `fallback` the road when the awaited thing does not happen; `skipped` not taken; `back` returns to an earlier step. Its **kind** says which road it is, and sets its look and, on the spine, the sides it attaches to (`GraphEdgeKind`):

| kind | the road | look | leaves by | enters by |
|---|---|---|---|---|
| `ok` | the plain next step | solid, neutral | bottom-mid | top-mid |
| `yes` | the main answer of a decision | solid success, stronger | bottom-mid | top-mid |
| `no` | the other answer of a decision | muted dots | right-mid | top-mid |
| `loop` | back to an earlier step | accent dashes, its words after the loop mark (`EdgeMark` `loop`: the Heroicons arrow-path icon), the mark alone when it has none | left-mid | left-mid |
| `timeout` | a wait ran out | round warning dots | right-mid | top-mid |
| `refused`, `declined` | a person or a service said no | thin danger dashes | right-mid | top-mid |
| `parallel` | one of the branches that run at once | solid, neutral, from a fork bar | bottom-mid | top-mid |
| `case` | one case of a switch | solid, neutral, from the switch's hollow split bar; the case the run took bold, its words after a check (`EdgeMark` `check`: the Heroicons check icon) | bottom-mid | top-mid |
| `default` | the switch's case when none matches (its port's `isDefault`) | muted dots, the rightmost column | bottom-mid | top-mid |

Left out, the kind is read from the edge (`edgeKindOf`): `variant: "back"` is `loop`, `variant: "fallback"` is `timeout`, a decision's first port `yes` and its others `no`, out of a switch `case` (its `isDefault` port `default`), two or more plain edges out of a step that is not a decision `parallel`, anything else `ok`; so a graph written before kinds keeps working and gains the looks. The run still shows over the kind: an edge into the running step flows in the info tone, one into a waiting step is still in the warning tone, one the run has not reached or did not take fades in its own kind's look. The words of an edge are a pill in the tone of its kind (`yes` success, `loop` accent, `timeout` warning, `refused` and `declined` danger), quiet while the run has not reached it. On the spine a port's label stands on its edge, never as a pill inside the card.

### The first view, on every screen

A flow on its spine opens at its readable size, never smaller: it fits the frame's **width** (a tall flow runs on below, panned from its focus step) and never goes under `FLOW_READABLE_ZOOM` (0.75, a card at least 210 wide), on the first view and on the fit button alike (`leastZoom`, `fitWidth` of the canvas, `OpenFit` of `openView`); a longer or wider flow is panned, never shrunk until its words cannot be read. The rest of this section is the other graphs' and the `layered` layout's.

### Folding a long flow

`collapse` folds a flow with more steps than `above` (default 20, `DEFAULT_FOLD_ABOVE`): the spine (the longest run of main edges from a start), every step the run reached (done, running, waiting, failed), every container and every start stay drawn, and each other road off a kept step hangs behind one pill on the edge into it, its words `label(n)` ("+N steps", the app's), its steps and their edges out of the drawing (`foldFlow`, pill ids `FOLD_PREFIX`). Pressing a pill unfolds that road and keeps it open. A run view that passes the workflow's own edges (the branches and loops the run did not take, with their kinds) draws them as edges and folds what is long; it never folds a branch into a card's text.

The first view and the phone are the routing law's rule 4 (below): every graph opens fitted, the whole of it in view and centred inside the insets (the zoom buttons' room on the left, 16px elsewhere), at 100% or less, never enlarged; a phone (under 480px) is the exception: a `FlowGraph`, `PlacedGraph` or `SchemaMap` never opens under 0.85 there, opens on its focus step and is panned, its zoom buttons in a row along the top; only a graph that would need less than `LEAST_FIT` (0.1) opens at that zoom, centred on its focus step (`focusId` when the app names one, else the running step, a failed one, a waiting one, the first not done, the first; `focusStep`). Under 480px a `FlowGraph` or `SchemaMap` is laid out top-down (`TB`) whatever `direction` says, so it fits the width. The view is set once per layout: a status change or a pan never moves it. One finger pans, two fingers pinch, a double tap zooms in. The zoom buttons are 40px (zoom in, zoom out, fit); their words are the app's (`ariaLabelConfig`). Give the graph a fixed height (about 70vh on a phone) so the page still scrolls past it. A graph that is not editable with `height="pane"` takes only its drawing's height, between 22.5rem and the pane; an editable one takes the height its pane has left and never opens under 0.85. A canvas under 400px tall draws no overview map.

### Line styles

| line | meaning |
|---|---|
| solid, in the state tone | a path the run took (`taken`) |
| solid info with moving dots | flowing into the running step (not for a reader who asked for reduced motion) |
| solid warning, still | the edge into a waiting step |
| dashed and muted | not reached yet |
| dotted, faint | a branch not taken (`skipped`) |
| dashed | `fallback`, `back` |

Over these, each edge kind keeps its own line (the table under Edges): the run sets the tone of `running` and `wait` and fades what was not reached or taken; the kind sets the line of everything else.

A container frame is thin, solid and lightly tinted in the tone of its state, never dashed; its state is what its children are (error, running, wait, done, skipped, not run). Each edge starts with a hollow 8px circle centred on the border of its source and ends with a hollow open triangle whose tip touches the border of its target.

### The spine layout

The default (`layout: "spine"`, `layoutSpine` in `spine.ts`, its numbers `SPINE`), always top to bottom (`direction` is not read):

1. **The spine is one straight column.** The longest path from the start to an end along `ok`, `yes` and `parallel` edges stands in one column, every node on it centred on one x (of equal paths, the middle one). Side roads stand in columns to its right, at `x = spine + lane * (NODE_WIDTH + columnGap)` (`COLUMN_PITCH`, 360); a road keeps its column down to where it meets the spine again, and the next free column to the right is taken when one is held. The branches of a parallel fork split evenly round their fork, `lane = i - (n - 1) / 2`, and so do several starts that all lead into one step. One layer is one row: its nodes share one centre y, `rowGap` (72) apart, more when a gap carries several runs.
2. **Edges attach only at the middles of the sides, with the fewest bends.** A node has four ports: IN at the top-mid (a forward edge) and the left-mid (a loop); OUT at the bottom-mid (the main road), the right-mid (a side road) and the left-mid (a loop). A main road in one column is straight (0 bends). A side road (`no`, `timeout`, `refused`, `declined`) leaves the right-mid, runs across its own row to the target's column and drops into its top-mid (1 bend); where a node or a frame stands in that way it steps out, drops to the gap above the target and runs across there. A road that meets the spine again drops from its bottom-mid to the gap above its target and runs across (1 bend). A loop leaves the left-mid, runs out to a lane on the left of every node it passes, up, and into its target's left-mid (a U, 2 bends); loops that cross one span take lanes `edgeSpacing` (14) apart, the shorter inside. A fork's branches leave a bar under the fork and drop straight into their targets (0 bends each). Every horizontal run lies in the gap between two rows or on its source's own row, never across a node; runs that share a gap stand `edgeSpacing` apart.
3. **One drawn segment per port.** Two forward edges into one node meet at a merge point, a dot in the gap right above its centre: the edge already in its column runs straight through and carries the one arrow into the top-mid, the other ends at the dot. Three or more (and the branches of a parallel join) drop straight down their own columns, whatever their layer, into a merge bar in the gap right above the target, spanning its leftmost to its rightmost source column and the target's own (centred on the target when the sources stand round it; never a stub out to where no edge drops); each keeps its kind's look on its own drop, and the bar and its one arrow from the middle into the top-mid are neutral (`Bar`, a node of type `bar`, never pressed). A source whose column is blocked below (a spine step with a side road into the bar) steps out of its right-mid to the first free column and drops there. Loops into one node gather in its left lane into one stroke into its left-mid: the longest carries the arrow, the others join it at a dot.
4. **Shapes from kinds.** A step with no `shape` takes its kind's (`shapeOf`): an action a rounded card; an if (a `condition` with two outputs) a diamond, yes out of its bottom vertex and no out of its right one; a switch (`switch`, or a `condition` with three or more outputs) a flat hexagon with its `count` as a badge (the app's words, "3 ways"), one exit at its bottom-mid into a thin hollow split bar, each case dropping straight down its own column in the order given with its words on its drop, the default rightmost; a wait a pill with a clock when it has no icon of its own; an end the end dot (below); a `parallel` step a square-cornered rectangle with solid fork and join bars; a `call` (a step that runs another workflow) a hexagon with a dashed outline; a loop the dashed frame. Every shape keeps its ports at the middles of its box's sides. The `layered` layout draws a card unless the shape is named.
5. **Frames.** A loop or a group is a frame round its children's box, its loops' lanes and their words, with its header (`description`, "up to 3 rounds") above its first row and its foot below its last; a step that follows the frame stands below it, and a node outside it never stands in its columns. An edge into the frame enters its top over its first step's column; an edge out of it leaves its bottom over its last step's column.
6. **Words beside the first segment, never on a bend.** Right of a line that leaves downwards, above one that leaves sideways (after the drop of a sibling that shares the run); a first segment too short for them hands them to the next. A fork's branch and a switch's case carry theirs on their own drop from the bar. A loop's words stand left of its lane.

The spine layout is plain code over the layers, the lanes and the gaps, not ELK: ELK's layered placement holds no column grid and its router puts ports anywhere along a side and bends past the budget, so the coordinates are computed (the same graph, the same whole pixels). Known gap: a frame's columns are kept free of outside nodes after the lanes are chosen (an outside node moves past the frame's last column), so a crowded graph beside a wide frame can stand one column further out than it needs; and a side road that must step out of a blocked row takes 3 bends.

### Layout (`layout: "layered"`)

One ELK `layered` run places every node and routes every edge (`layoutLayered`, `layered.ts`; owner 2026-11-27: "nothing overlaps"); nothing is moved or re-routed by hand afterwards, so ELK's guarantees hold on the drawing. The other graphs (the lesson `MermaidDiagram`) keep `layoutFlow` and its routing law below.

0. **Edge ends (owner 2026-11-27).** An edge leaves and enters a node only at the middle of one of its four sides: out at the end side, in at the start side, a back edge out of and into the side under the row; a step shape's ports are its box's side middles too (a diamond's vertices, `stepShapePorts`), and a bar's drops stand over their columns along its long side (`stepBarPorts`). A row card (`FlowStepCard.rows`, the `layered` card graph) is the one exception: each row has its own port on the end side at the row's middle. When two or more edges share one end (three ways converging on one step, a start leading two places), that end is split into one port per edge along the same side (owner 2026-12-01, "no two edges share a segment"): the edge most level with the middle keeps it, the others stand `edgeEdge` apart in the order their other ends lie (closer on a short side, never under 8px, 12px off each corner), so each edge runs on its own track to the border. The start is a hollow dot (surface fill, the line's colour and width) centred on the border; the end is an open V (`M1 1 L11 6 L1 11`, no fill, round joins, the line's colour and width) whose drawn point touches the target's border, never inside it, never short.
1. **Ports in row order.** Each output port of a card (a branch row of an if, a switch, a loop or a parallel step; the handle `port:<id>` the card renders) is its own ELK port on the end side, in row order (`FIXED_POS`, else `FIXED_ORDER`); a card is entered by one entry port. **Measured, not guessed:** once the cards are drawn the canvas reads every handle's centre back (xyflow's handle bounds) and, when a port stands more than 1px off where the layout put it, lays the graph out once more with the measured ports (`GraphCanvas` `portOf`), so an edge leaves exactly from its row's dot.
2. **Orthogonal, spaced, every edge on its own track, never through a node** (`LAYERED_SPACING`, owner 2026-12-01 "every edge visible"): 56 within a layer, 96 between layers (a floor: ELK widens a gap until its tracks fit), 28 between an edge and a node, 16 between parallel edges, 72 between separate parts, 12 between ports; `mergeEdges` and `mergeHierarchyEdges` off, and the shared ends split (rule 0), so no two edges ride one segment; a step graph is the one exception (rule 7: its in-edges merge into one trunk). Each step's first way forward carries ELK's straightness priority, so a long edge or a side road never bends the main road.
3. **Words placed by the layout, on their own edge.** An edge that leaves a card's row carries no words (the row names the branch, and the card dims the row the run did not take). Any other edge's words, in either density, are an ELK centre label: a real box (`measure`) of its own in the layer gap beside its edge, which the router keeps every line and node off. The room reserved is the structure's words (the loop mark, a case's check, the skipped words a branch may get), never the run's, so a run update never moves the graph. **In a step graph the words sit ON their line** (owner 2026-12-02, decision 3): a small bordered pill (the surface fill, a 1px border) centred on the edge, the line passing behind it so the pill hides it, never floating beside it; a step graph's words are INLINE ELK labels (`elk.edgeLabels.inline`, placement CENTER), so ELK reserves their room on the line itself and keeps every other line, node and label off it; `StepWire` centres its pill on that box (`labelAt`, from `Route.label`), and only a wire with no laid-out box (a jump's connector, whose room is its aside) centres it on the middle of its first segment long enough to hold it. `StepEdge` centres it on the route point nearest the box ELK reserved (`data.onLine`; `nearestOnRoute`). The taken way says its words bold after the check icon inside the pill. Other graphs keep the box beside the edge.
4. **Notes off the lines.** Words longer than `NOTE_CHARS` (24, a branch's name) are a note (a refusal's reason, "Bị từ chối: ..."): the step's status or its drawer says it, never a pill on a line.
5. **Parallel edges are one line** (`mergeParallel`): the edges that leave one port for one target (an action's "xong", "không duyệt" and "bị từ chối" that all go on to the same step) are drawn once, in the strongest state of the group (a taken one wins), with the first edge's id and their words when they are at most two short names ("có sự kiện · quá hạn"), else none.
6. **Back edges round the outside, dashed; a step graph jumps instead.** A loop's body returning to its head or a wait's retry is given to ELK last, flagged back; ELK breaks the cycle there and routes it round the nodes in a lane of its own (`feedbackEdges`). This holds for every graph but a step graph (rule 7). **A step graph draws no back edge, and the LAYOUT decides what goes back** (owner 2026-12-02, final: "fix the algorithm at its root"): `layoutSteps(nodes, links, { measure })` runs ELK once over every link with `cycles: "MODEL_ORDER"` (the cycles broken by the declared order of the steps, the nodes in the order given, `considerModelOrder` NODES_AND_EDGES), and a link is a go-back when its target then stands above its source (its middle higher) AND it closes a cycle (its target leads on to its source); a link MODEL_ORDER turned that closes no cycle (a road into an end declared early) stays a forward road. `splitJumps(nodes, links, { isBack })` is only the helper fed by that result: the go-backs leave the links and each source gets an `aside` (`SizedNode.aside`, an ELK outside node label centred on its height, so ELK reserves the room in the source's margin: the source keeps its column and its ports and no node, edge or label enters it) on its RIGHT, or on its LEFT when a forward side road (a wait's timeout, an if's no) leaves its right side (`JumpSide`). A second run (`cycles: "DEPTH_FIRST"`, on a graph with no cycle left, so nothing is turned) lays out the rest, and `placeJumps(split, layout)` reads each jump from its aside where ELK put it (`FlowLayout.asides`): no jump and no word is ever placed by hand on top of the layout. The connector runs straight from the source's side (the link's own port on that side, else the mid-height) into the jump's facing port (`stepJumpPorts(side)`), at least `STEP_JUMP.connector` (48) and long enough for its words' pill. The jump is a small node (`StepJump`); pressing it pans to the target, selects it and flashes its frame (`STEP_FLASH_MS`). Nothing is drawn on the target: the app lists the ways back in the target's drawer, and selecting the target highlights its jumps. A loop stays ONE compact node, never a jump.
7. **A step graph is roomy, straight and top-down, its control steps drawn as shapes** (`density: "steps"`, `direction: "TB"`; an app's step canvas passes both, owner 2026-12-02 on the drawn mockups, over the row cards across of 2026-12-01): `LAYERED_STEP_SPACING`, 64 between two cards of one layer, 80 between layers (ELK widens a gap until its edge tracks fit), 28 between an edge and a node, 20 between parallel edges, 80 between separate parts; Brandes-Koepf placement aligned LEFTDOWN, so the main road is ONE straight column (every wire of it a straight run from a bottom-mid to the next top-mid) and a branch's other ways stand to its right. **One entry per step** (owner 2026-12-02, final): every edge into a step meets its ONE in-port at the top-mid (FIXED_POS, never split per edge) and ELK merges them into one trunk (`elk.layered.mergeEdges` on in this density); the first of them in the model's order carries the one arrow and the others join it (`Route.end` `join`, drawn by `StepWire arrow={false}`). Out-ports: SOUTH for the main way, EAST for a side road (a timeout, a no), WEST kept for a jump. A plain step is a `StepCard`; a control step is its own shape with its ports at its side middles ("Step shapes and the loop node" below): an if a diamond, yes out of the bottom vertex and no out of the right one; a switch a flat hexagon with its count, one exit into a hollow split bar, each case dropping from the bar on its own (the default rightmost); a parallel a square-cornered rectangle with solid fork and join bars; a wait a pill with a clock, its timeout out of its right-mid; an end the end dot; no trigger is a node (every step is a door; the automatic triggers pointing at a step are its triggers pill, `StepCard` "Triggers pill"); a loop ONE compact node, never a back edge, its body drawn only in the subgraph the app opens; a road back to an earlier step a jump node beside its source (rule 6), never a wire up the graph. Every wire is ONE look (owner 2026-12-02, final): a solid 2px line in the secondary text colour (`--muted`) with a clear open V; a wire's kind (a timeout, yes, no, a branch's name) is never a dash or a colour but its words. A case's or branch's wire carries its words in a small bordered pill centred ON its line (rule 3: on the inline label box ELK reserved), the taken one bold after the check inside the pill; the main road and a plain step's wire carry none. Every description wraps to two lines and stays inside its card or shape. The run view adds the status pill on the top edge (a bordered pill in the state's colour) and paints the step's border or outline in that same colour (done success, error danger, not reached dashed and neutral), the road the run took solid in its tone, the roads it did not take dashed and faded (the ONE meaning of a dash, with the dashed frame of a step not reached); the setup view keeps neutral outlines.
8. **Deterministic.** A fixed seed and the model order: the same nodes, sizes, ports and edges give the same layout (two ELK runs when an end is shared, the first ordering the split ports), and the canvas runs it again only when that structure changes. Disconnected parts are laid out apart (`separateConnectedComponents`, 72 apart, 80 in a step graph).

`findOverlaps(sizes, links, layout)` lists every overlap of a laid-out drawing (node on node, edge through a node, label on a node, a line or a label, two edges along one line unless they share a port); the demo stories `nivo-deposit`, `nivo-deposit-run` and `nivo-multi-post` (two real NIVO workflows) put it on `window.graphOverlaps`, empty.

### Opening a step

`onNodeOpen(id)` fires when a step is opened (click, Enter or Space; with `onNodePress`, never for a bar): the app opens `FlowStepDrawer`, never a rail of its own beside the graph. It is the core's `Drawer`, on the right, `wide`: the step's name, its version badge (`version`, "v2.1") and state (`status`), then its parts in one fixed order (`FLOW_STEP_PARTS`): `in` (Data in), `code` (the code that ran), `mutation` (what it wrote into the run's state), `out` (Data out), `state` (the state the whole run shares). Each part is a titled `Section` with the app's title and the app's blocks (a `CodeBlock`, a key-value list); a part the app does not have is left out. The Grammar lays the parts out; the app fills them.

```tsx
const [open, setOpen] = useState<string | null>(null)
<FlowGraph {...graph} onNodeOpen={setOpen} />
<FlowStepDrawer isOpen={open !== null} onOpenChange={(isOpen) => { if (!isOpen) setOpen(null) }} title={step.label} version={step.version}
    status={{ state: step.status, label: words[step.status] }} closeLabel={t("close")}
    sections={[{ part: "in", title: t("dataIn"), children: <CodeBlock code={json(step.input)} language="json" /> }, /* code, mutation, out, state */]} />
```

### Editing

**A step graph's edit view** (owner 2026-12-02, decision 5): the top-down shapes graph an app shows is the same graph it edits (NIVO's "Sửa luồng"); the edit affordances appear ONLY when the app passes `editable`. Each connecting line (`StepWire` with its `id`) draws a round small bordered "+" button (the Heroicons plus) at its middle (the middle of its longest segment the words' pill leaves free); it is a button the keyboard reaches (Enter or Space), `nodrag nopan` with the pointer on, its words the app's `insertLabel`, and its press fires `onInsert(edgeId)` (the app inserts a step there). Each port is a `StepPort` (an xyflow `Handle` in the Grammar look, given through the parts' `renderPort`): read-only it is hidden and not connectable; `editable`, a small ring dot, `isConnectable`, a `target` for a port whose id starts with `in` and a `source` for every other, on its `LayoutPort` side; a person drags a new road between two dots and `onConnect(source, target, { sourcePort, targetPort })` fires (node ids, then the two port ids). Nothing is dragged: the layout stays the algorithm's.

`FlowGraph` and the other graphs: read-only by default. `editable` lets a person drag the nodes; ELK gives the first positions and `positions` (the arrangement the app saved, `{ [id]: { x, y } }`, a child's inside its container) overrides them. `onPositionsChange(positions)` fires when a drag ends with the whole arrangement, and with `{}` when the reset button (in the zoom group, named by `resetLabel`; no label, no button) returns to the automatic layout. Left out, `positions` is kept by the graph itself. A position of an id that is not in the graph is ignored.

### Legend

`legend` draws a row under the canvas; `<FlowLegend items kindTones />` is the same row for a place of your own (under a card). An item is `{ label, kind }` (a step kind, or `loop`; `shape: "diamond"` for a condition), `{ label, status }` or `{ label, edge }` (a run style: `taken`, `fallback`, `skipped`, `back`, `running`, `wait`; or an edge kind: `ok`, `yes`, `no`, `loop`, `timeout`, `refused`, `declined`, `parallel`).

### Loading

`isLoading` is a skeleton graph of node-shaped bones and the lines between them, with no text, and `aria-busy`. It is also shown for the moment ELK takes to place a new graph.

## The workflow node anatomy (owner-locked 2026-12-08; rule 7 2026-12-18)

Every node of a step graph (`StepCard`, every `StepShape`, `LoopNode`; and `FlowGraph`'s own cards and diamonds) follows these rules, in the Grammar, never
in an app's CSS. Stories `Graph/Step anatomy (rules 1-7)` draw each rule on every shape and MEASURE it in their `play` (chip centre x equals the node's
centre x, the chip straddles its border, the wire in ends on the chip's top, the out port at the triggers chip's bottom; the numbers in
`window.__stepAnatomy`).

1. **One badge slot, centred on the top border** (rule 7), straddling it (a diamond's top vertex). The run view shows the run status chip (`status`,
   `InlineStatus` unchanged: done check-circle success, running arrow-path info turning, waiting clock warning, error x-circle danger; not reached the idle
   minus-circle, neutral and dashed). The editor shows the edit tag in the SAME slot (`tags: StepEditTag[]`, `tagLabels`): one of them, by priority `problem`
   ("Có lỗi"), `changed` ("Đã đổi"), `new` ("Mới") (`stepEditTag`, `STEP_EDIT_TAGS`), the slot's bordered pill, neutral, the app's word, as the app's neutral
   tag badge drew it (no glyph and no tone of its own). With both, the status wins (`stepSlotOf`). `hasTopChip(props)` says whether the slot draws a chip.
   The wire in always ends on the top of the chip shown: give the node `rise: stepChipRise(props)` (`STEP_CHIP_RISE`, 9, when a chip is shown; 0 without);
   `FlowGraph` cuts its own wires there. A chip moves the node's content down 6 (`STEP_PILL.statusDrop`).
2. **Triggers chip centred on the bottom border**, straddling it (a diamond's bottom vertex), the bolt then "N trigger"; the way out starts at the chip's
   bottom (`stepCardPorts`, `stepShapePorts`, `loopNodePorts`: `out` / `next` at the box's bottom-mid, the box `STEP_PILL.below` taller than the frame). No
   trigger: the way out is at the middle of the bottom border, where `StepWire` draws its hollow start dot.
3. **Mode chip in the body's footer row** ("Hỏi trước", "Studio", "Tự làm"; words only, as before), never on a border or in a corner: a card's under its
   description (a control card's under its rows), right-aligned; a shape's centred under its words inside the outline (its frame grows 24, `stepShapeFrame`);
   a loop's footer row under its head (`LOOP_NODE_FOOT`, 24; `loopNodeFrame`, `loopNodeBox(props)` take `mode` and `modeLabels`).
4. **An execution node has one in port and one out port** (`stepCardPorts`). Only an if has several: yes `out` down from the bottom vertex, no `side`
   right, one wire per port.
5. A card's frame and a loop node draw their border inside their box: their chips sit on the border line's outer edge, so the measures above hold to the
   pixel.
6. **A wire's words**: a pill centred on its line, the words inside it (`StepWire label`).
7. **No badge in a corner.** The old corner tag of `FlowGraph` (`.starci-graph-node-tag` at the top-right) and a control card's corner mode badge are gone.

Known gap kept: `StepCard rows` still draws a control step as a card with one out port per row; an app draws an if as `StepShape shape="if"`.

## StepCard: the inside of a workflow step card

`StepCard` (0.64.2, the owner's node design 2026-11-27) is the card of one plain step of a workflow graph (an action, an AI step, an approval, a wait, code), for a canvas that draws its own nodes (an app's
`steps` graph): the canvas keeps the frame (drawn with `stepCardFrame(status)`, so its border says the run's state), the selection and the handles; the card
draws everything inside and seats its status pill and triggers pill on the frame's edges. **A trigger is NO step** (owner 2026-12-02, final): there is no
trigger card, start card, trigger shape or door mark; **every step is a door** a run may enter with its input, and the automatic triggers that point at
a step are its `triggers` pill. A control step of a step graph is no card: it is a step shape or the loop node (the next section).

- **Size from its words** (owner 2026-12-02). Every card is `STEP_CARD.width` (196) wide and never under `STEP_CARD.height` (96); it is as tall as
  the lines its words really take, so the layout never overlaps a card, no empty space stands under a one-line name and no word leaves the card. The
  canvas sizes the frame with `stepCardHeight(rows, props)` (the card's own `title`, `subtitle`, `kindLabel`, `mode`, `modeLabels`, `status`, `triggers`, `triggerLabel`;
  `stepCardLines` measures them in the page's font) and lays the node out at `stepCardBox(rows, props)` with `stepCardPorts(rows, props)`: a plain card
  is 8px (14 under a status pill, `STEP_PILL.statusDrop`), the taller of the 40 tile and its column (the kind line, the name's one or two lines and,
  after 4px, the description's one or two 17px lines), the mode badge's footer row (8px under, 16 tall) when it has one, then 8px (20 over a triggers pill,
  `STEP_PILL.triggersRoom`); a control step is its 56px head (`STEP_CARD.head`) plus one 32px row per way out (a switch of three is 152). `FlowGraph` sizes
  its cards the same way (`cardHeight`).
- **Content** (owner 2026-12-02, final). The head is the kind's tile, at the top, beside one column: a small muted kind line (`kindLabel`, the app's
  words) over the name in the medium weight (`label.item`, up to TWO lines), and under the name, IN THE SAME COLUMN (never under the tile), the
  description (`subtitle`, what the step does): secondary text, 12/17, muted, wrapping to TWO lines, then an ellipsis, never out of the card (the whole
  words in the tooltip). A footer chip (the mode badge) stands on a footer row of its own 8px under the description, right-aligned. A control step's
  head is its name over its subtitle ("Rẽ nhánh · 3 đường"), one line each, with no kind line. An end is no card: it is the end dot (`StepShape
  shape="end"`, FlowGraph's end).
- **Status pill** (owner 2026-12-02, final; `status`, `StepRunStatus`): the run's state as a bordered pill in the ONE top slot, centred on the top edge (rule 7; the editor's `tags` take the same slot) (the state's glyph
  and the app's words, "Xong · <1s"), the surface fill and a 1px border, the look of the edge-label pills (rule 3); the head moves down so the tile keeps
  4px clear of it. **One state, one colour**: the pill's border and words and the frame's border (`stepCardFrame(status)`) take the state's colour, the
  tone's `--<tone>-border` and `--<tone>-soft-foreground`: done success, error danger, running info, waiting warning; a step the run has not
  reached (`notRun`) a dashed neutral frame (`--border`).
- **Triggers pill** (owner 2026-12-02, final; `triggers?: number`, `triggerLabel(n)`, `onTriggersPress`). Every step is a door a run may enter with
  its input, so nothing marks a door. `triggers` counts the automatic triggers that point at the step (events, schedules, webhooks, room commands,
  declared agent tags; the manual run is never counted). Above 0, a short bordered pill CENTRED on the BOTTOM edge (rule 2), mirroring the status
  pill: the bolt and the app's words (`triggerLabel(n)`, "3 trigger"), rendered as a core `Badge` inside `EdgeSlotContext` when read-only (`onTriggersPress` omitted) or as a `<button>` when pressable (`onTriggersPress`: the app opens its drawer with each trigger's name,
  time and source); 0 or left out, nothing. Only the pill reserves room (`stepCardHeight`), and the card's way out starts at its bottom (`stepCardBox`,
  `stepCardPorts`). The same in a run. `FlowStepCard.triggers` and `triggerLabel` pass it through `FlowGraph`. The drawer's rows take
  `TRIGGER_KIND_ICONS` (`TriggerKind`: `event` bolt, `schedule` calendar-time, `webhook` webhook, `roomCommand` terminal-2, `agentTag` at, `manual`
  hand-finger; Tabler outline).
- **Kind.** `kind` is `action`, `ai`, `wait`, `branch`, `approval`, `code`, `end`, `loop`, `parallel` or `join`: its glyph
  (`STEP_CARD_GLYPHS`, or the app's `icon`) on the neutral tile (`STEP_CARD_KIND_TONE`: `neutral` for every kind, owner 2026-12-01 "chốt 1 màu
  thôi"; a kind is its glyph and kind line, never a colour).
- **Run state** (`activity`, `StepCardActivity` = `TileActivity`). Colour on a step graph is the run's STATE only: given, the tile takes the state's
  soft pair (`IconTile activity`: `running` info, still, `needsYou` warning, `ask` the `pink` tone, `pending`, `expired`, `stopped` and `idle` neutral, `done`
  success, `error` danger); left out (a definition graph, a step the run has not reached), the tile is neutral. A running card's one motion is the
  status pill's glyph; the tile never turns (identity-mark "One motion per running thing").
  `FlowStepCard.activity` passes it through `FlowGraph`.
- **Mode badge**, on its footer row, right-aligned (in the head's corner on a control step): `auto` none, `ask` warning, `studio` its own tone (the graph's own
  `--starci-graph-studio*` pair: HeroUI has no such tone), `manual` neutral; the words are the app's `modeLabels`.
- **Rows** (the row card of `FlowGraph`'s card graph, `FlowStepCard.rows`; a step canvas draws shapes instead). A `branch` (an if: exactly two rows; a switch: three or more, the last the "else"), a `loop` (three: the body, its stop
  condition, its limit; the subtitle says "vòng k/N" in a run) and a `parallel` (one row per branch) list their ways out. Each row is 8px by 12px
  (the spacing scale has no 14), a 0.5px seam above it, the first row too, its words, and its own port on the right edge at the row's middle: a 10px
  hollow dot in the line colour, its centre on the border (the dot the row's wire starts from), holding the app's handle passed by
  `renderPort(row, index)`. Every tone draws the ONE solid line (`STEP_CARD_EDGE`, `STEP_CARD_LINE`, the secondary text colour `--muted`); a dash
  (`STEP_CARD_DASH`) only ever says a road a run did not take.
- **Replay.** `row.state`: `taken` lights the row (its dot and ground) in success, the run's state, `dimmed` fades it; `done`, `running` and `error` show a parallel branch's own
  `InlineStatus` with the app's `stateLabel`.

- **Wire** (`StepWire`, 0.64.7, "Bổ sung 3"): the one look of a step graph's wire for a canvas that draws its own edges: the rounded orthogonal line from
  `points` (side midpoint to side midpoint), a hollow start dot (`WIRE.dot`) centred on the source's border, an open V (`WIRE.arrow`, stroke only, the
  wire's colour and width) whose point touches the target's border; ONE solid 2px line in `--muted` whatever its `tone` or `road` (kept as data
  attributes for the app's hooks); the colour is the run's alone: `run` `taken` solid success, `untaken` dashed and faded.
  `label` is a case's or a branch's words in a small bordered pill centred ON the line (`WIRE.pill`: the surface fill and a 1px border in the wire's colour hide the line under
  it; the middle of the first segment long enough to hold it, else of the longest), bold after the Heroicons check inside the pill when taken; a row's
  wire and the main road take none. `editable` with `id` adds the "+" insert button at the line's middle (`onInsert(edgeId)`, `insertLabel`; "Editing"). `WireLegend` (`items`: a `run` look and the app's word) is the
  small legend at the bottom right inside the frame, drawn only in a run: the road taken (`run: "taken"`, solid success) and the roads not taken
  (`run: "untaken"`, dashed); a setup graph has one look and no legend.
- **Zoom bar** (`ZoomBar`, 0.64.7): one row at the bottom left inside the frame, "+", "−" and the fit button that names the zoom ("Vừa khung · 76%"),
  every part whole; it reads xyflow's store, so it stands inside the `ReactFlow`.

In `FlowGraph`, a node's `card` (`FlowStepCard`: `kind`, `activity`, `kindLabel`, `subtitle`, `triggers`, `triggerLabel`, `mode`, `modeLabels`, `rows`) draws its inside
as the same `StepCard`; a graph whose every node is a card is laid out as a step graph (`density: "steps"`).

Stories `Graph/Step card (0.64.7)`: `Kinds`, `TextLines` (the two-line name and description, each frame sized by `stepCardHeight`), `StateColours`
(done, running, waiting, error and not reached: the pill and the frame in one colour, long descriptions), `Triggers` (none, 0 showing nothing, 3 and 1
automatic triggers; pressing prints `onTriggersPress`), `TriggersInRun` (3 under a done status pill with a long name, 0, a step not reached), `Branches`, `LoopAndParallel`, `Replay`, `InFlowGraph`, `CanvasCards`, `Wires`, `CanvasGraph`, `RunStates`,
`ConvergingGraph` (three ways converging on one step, a long edge, a back edge), `LayeredRoutes` (the raw `layoutLayered` run and its `findOverlaps`).

## Step shapes and the loop node

The control steps of a step graph (rule 7 of the layered layout), for a canvas that draws its own nodes, owner 2026-12-02 on the drawn mockups. Each part
draws its own outline (an SVG in the node's box), so the canvas lays the node out at the part's box and draws it borderless; the selection, the handles and
the layout stay the canvas's. Every word is the app's. Owner: `@starci/grammar src/core/ext/graph/steps/`.

- **`StepShape`** (`shape`: `if`, `switch`, `parallel`, `wait`, `end`; its box `STEP_SHAPE[shape]`): an if a diamond (196 by 112) with its name and its
  condition inside; a switch a flat hexagon (196 by 80) with its count as a neutral badge (`count`, "3 ways"); a parallel a square-cornered rectangle
  (196 by 72); a wait a pill (196 by 64) with a clock (or `icon`); an end the end dot (160 by 52, `STEP_END`: a filled dark dot of 10 inside a 32
  ring of 2 in the foreground at the top-mid, its reason, `title` ("Xong", "Bị từ chối"), one muted caption line under it; no chip, no mode badge,
  never a pill with words in it; selected, the ring is the accent). A shape's name (`title`) wraps to two lines and never leaves the outline. A shape's description (`subtitle`) is secondary text, 12/17, muted, wrapping to two
  lines then an ellipsis, never out of its shape: the shape grows to hold its words (`stepShapeSize(shape, props)`, never under `STEP_SHAPE[shape]`; a
  diamond tall enough that its column fits its middle 40%; an end never grows), and the canvas lays it out at that box. `stepShapePorts(shape, props)` gives
  the ports at the side middles with their points (`in` top-mid, an end's at the top of its ring; `out` bottom-mid, every shape but an end; `side` right-mid, an if's no and a wait's
  timeout), the `LayoutPort`s `layoutLayered` takes (FIXED_POS); `renderPort(port)` puts the app's handle there.
- **Triggers pill and run state on every shape and the loop** (owner 2026-12-02, final: a workflow that starts with a wait must still show its trigger). `StepShape`
  (every shape but an end: an end is entered by a run, never by a trigger) and `LoopNode` take the card's props, `triggers`, `triggerLabel(n)` and `onTriggersPress`, and
  draw the card's own pill ("3 trigger", the bolt, `triggersPill`) CENTRED on the frame's BOTTOM edge (0.64.79, rule 2; a diamond's on its bottom vertex).
  The words stay clear of it (a shape other than the diamond is 12px taller, `STEP_PILL.triggersRoom`; the diamond already keeps its column in its middle
  40%). The pill's lower half stands below the frame (`STEP_PILL.below`, 9), so the layout box is taller: `stepShapeFrame(shape, props)` is the outline's height,
  `stepShapeSize(shape, props)` the box (frame plus 9, the diamond's too) and `loopNodeBox(props)` the loop's;
  `stepShapePorts` and `loopNodePorts(variant, props)` put `out` and `next` at the BOX's bottom-mid, the pill's bottom, so the wire starts there; `side` and
  `exhausted` stay at the frame's right-mid. A loop's own `next` exit label stands just under the triggers pill, on the wire. 0 or left out draws nothing and changes no size. The status
  pill and the frame colour were already on every shape and the loop (`status`: done success, error danger, running info, waiting warning; `notRun` the outline dashed and neutral),
  and are the same in setup and run. Stories `Graph/Step shapes (0.64)`: `ShapeTriggers` (every shape with 0, 1 and 3 triggers in setup, done, error and not reached; a dot at the box's `out` port), `LoopTriggers`.
- **`StepBar`** (`look`: `split`, `fork`, `join`; `count`; its box `stepBarSize(look, count)`): a switch's split bar thin and hollow in the line colour, a
  parallel's fork and join bars solid; one drop per column, `STEP_BAR.pitch` (a card and the room between two columns) apart (`stepBarPorts`: `in` and
  `out:<i>`, a join `in:<i>` and `out`); a join's words (`label`, "join: wait for all") under its end.
- **`LoopNode`**: a loop is ONE compact node (196 by 96, `LOOP_NODE`), never a block with its body and never a back edge (the owner: no step-by-step inside the node): the round 40 tile, still even while it runs, with the loop's glyph (`LOOP_GLYPHS`: a list with checks for `forEach`, the repeat arrows for `until`, or `icon`) on the
  state's plate (`activity`), the name, one condition line (`line`: "For each service asked · 5 services", "Until the deposit is paid · every day") and a chevron
  that opens it. Its ways out are pills on its edges (`exits`): `next` at the bottom-mid down the main road, `exhausted` (an `until` only) at the right-mid
  in the warning tone; the taken one bold after the Heroicons check icon. Pressing it fires `onLoopOpen(stepId, round)`: the app opens the loop's body as a subgraph in place
  on the canvas, drawn with the same shapes (a loop inside it is again one compact node); the Grammar draws no popup.
- **`RoundStrip`**: the rounds of a loop, the strip the app puts above the body's subgraph: one round 20 status tile per round (identity-mark (B), item
  size) numbered under it, the current round's number bold, the selected round outlined; a press selects a round (`onSelect`). Past `ROUND_STRIP_MAX` (9)
  rounds it draws the first three, "…", the current and the selected, "…", the last (`roundStripItems`). After the rounds a muted `tail` ("up to 2 more
  tries"); under them the counts by state as inline statuses and, when a round failed, the jump to the next failed one (`words.jumpToError`); last the
  selected round's name and word ("Round 3 · Haircut", "Try 2 · not paid yet").
- **`StepJump`** (its box `STEP_JUMP`, about two thirds of a card's width by 72): the small node a road back to an earlier step ends in (the layered
  layout's rule 6), beside its source: the card's border and radius on the surface, the target's small round tile (`icon`, `IconTile size="item"`) and
  its `title` (muted, one line, an ellipsis), then a small bordered back button with the return glyph (Tabler `corner-up-left`, `CornerUpLeft`) and the
  app's words (`backLabel`, "Quay lại"). The node or its button fires `onJump(targetId)`: the app pans to the target, selects it and flashes it. `run`
  `taken` a success frame, with the app's `times` after the title ("Soạn báo giá · 2 lần"); `untaken` a dashed faded frame (its connector dashed too);
  `isHighlighted` (the target is selected) an accent tint. One port, `stepJumpPorts()`: `in` at the left-mid. `splitJumps(nodes, links, { isBack,
  measure })` returns the nodes (each source with its `aside`), the links without the back links, and the `jumps` (`{ id: "jump:<link id>", targetId,
  link, index }`); `placeJumps(split, layout)` the place of each (`position`) and its connector's `points`, out of the source's right-side port (the link's
  own on the right side, else the mid-height) into the jump. The app draws the connector with `StepWire` (the link's words as its `label`).
- **Frame facts** (A21; `stepCardFrame(status, flash, { isSelected, isDimmed, isPlaceholder })`, `StepCardFrameFacts`): runtime facts of the step, never a
  look the app picks. `isSelected` (the step the reader or the camera picked) turns the frame's line the accent and doubles it with a hairline ring outside
  (`DNA-COMMON-STEP-FRAME-SELECTED-ACCENT`); `isDimmed` (a step outside what the reader is looking at) fades the frame to `--grammar-opacity-faded`
  (`DNA-COMMON-STEP-FRAME-DIMMED-FADED`); `isPlaceholder` (a step dropped in and not set up yet) dashes the frame's neutral line
  (`DNA-COMMON-STEP-FRAME-PLACEHOLDER-DASHED`). `StepShape` and `LoopNode` keep their own `isSelected` and `dimmed`.
- **Actions** (A21; `StepCard actions`, `StepCardAction`: `id`, `label`, `source`, `onPress`, `isDisabled`): the step's own commands as ghost icon buttons
  (`IconButton variant="link" size="sm"`) at the start of the footer row, the mode badge at its end; the row is 32 tall and `stepCardHeight` counts it
  (pass `actions` in the card's text). A press never presses the card or drags the canvas. Never on the border: the edges keep their two chips.
- **Reader list** (A21; `PlacedGraph reader`, `PlacedGraphReader`: `nodesLabel`, `nodes` of `id`, `text`, `isCurrent`, `edgesLabel`, `edges` of `id`, `text`):
  the graph in the app's words for a screen reader, a visually hidden ordered list of the steps, one item keyed by its node id, the current step
  `aria-current="step"`, then a list of the roads (`DNA-COMMON-PLACED-GRAPH-READER-KEYED`, `DNA-COMMON-PLACED-GRAPH-READER-ONE-CURRENT`). Never one
  joined string in a `VisuallyHidden`: the list keeps its order, its count and the current step.
- **Flash** (`isFlashing` on `StepShape` and `LoopNode`; `stepCardFrame(status, flash)` for a card's frame; `STEP_FLASH_MS`, 1200): the outline of a
  step a jump landed on pulses once in the accent and fades; the app sets it with its pan and clears it after `STEP_FLASH_MS`. Under reduced motion the
  accent outline stays still for that time. Nothing else is ever drawn on a target.
- **`StepPort`** (`port`, `editable`, `onConnect`): the app's handle at a part's port in the Grammar look ("Editing" above); pass it through `renderPort`.
- **`StepCanvas`** (`nodes`: `{ id, position, width?, height?, draw }`, `wires`: `{ id, source, target, sourcePort?, targetPort?, draw }`, `editable`): the
  smallest xyflow host for the step parts, each part drawn inside its node (so a `StepPort` knows its node) at the layout's place, each road the app's
  `StepWire`; fitted, never dragged, nothing selected. An app with its own canvas draws the parts the same way.
- **Run and setup.** One look in both views: `status` (`StepRunStatus`, the state and the app's words: "3/5 · Waiting", "Try 3 · up to 5", "Done 4/5 ·
  1 round failed", "0 rounds") adds the status pill on the top edge (identity-mark (A); a bordered pill, `StepCard`'s "Status pill") and paints the
  outline in the same state colour (`stepStateTone`, the tone's border token): done success, error danger; a step not reached (`notRun`) a dashed neutral
  outline; left out, the outline is the neutral border. A step the run did not reach or take is `dimmed`. The setup slots are `StepCard`'s: the mode badge (`mode`,
  `modeLabels`) and one muted waiting line (`waiting`, "3 waiting").

Stories `Graph/Step shapes (0.64)`: `SetupView`, `RunView`, `LoopStates` (the compact loop node running, waiting, stopped by a failed step, done with a refused round, done, no
rounds gone on by `next`, an until waiting and run out, 48 rounds, the setup view; pressing one prints its `onLoopOpen`), `RoundStripForEach`, `RoundStripUntil`,
`RoundStripMany`, `TopDownGraph` (a top-down `layoutLayered` run of the shapes, a bar and a loop node, with its `findOverlaps`), `ParallelBars`.
Stories `Graph/Step graph jumps and edit (0.64)` (on a real xyflow canvas): `JumpBack` (a wait's "quá hạn" and an if's "chưa" each go straight across
into a jump node on their source's right, the if's "rồi" straight down the main column; pressing a jump selects and flashes its target and tints the jumps
into it), `RunJumps` (the run: taken roads solid success, a taken jump "· 2 lần", untaken roads and their jump dashed and faded), `EditableGraph` (the same
graph `editable`: a "+" on every line printing `onInsert`, the port dots printing `onConnect`).

Known gap: `FlowGraph`'s own card graph (every node a `FlowStepCard`) still draws a control step as a row card and is laid out in the direction it is
given; an app that needs the shapes draws its step canvas with these parts, and a bar's drops stand `STEP_BAR.pitch` apart while ELK may place a case's
target off that column, so its drop takes one bend.

## The step frame

`stepCardFrame` spreads the frame of a step on the element the canvas gives the node. The frame fills that node's box, the box the layout measured and routed the wires to, so every wire ends on the drawn border; it carries its own surface ground and corner, and a caller sets no size, ground or corner on it.

## PlacedGraph

`PlacedGraph` owns the canvas and the camera; the app owns where each node stands and what is drawn in it, with no import of xyflow. `nodes` take `id`, `position`, `width`, `height`,
`kind` (`step`, `shape`, `jump`, `custom`) and `render`; `edges` take their two ends, `render` and `renderLabel`; `onCamera` hands over `center(id)` and `fit()`; `height` is a
`GraphHeight` fact. A step card's frame takes `stepCardFrame` and its commands `StepCard actions`; the hidden list is `reader` ("Reader list" above).

## SchemaMap

`SchemaMap` takes `entities` (`{ id, label, description?, count?, icon?, fields?: { id, label, type? }[] }`), `relations` (`{ id?, source, target, label? }`, the `source` entity holds the field that points at the `target`), `moreLabel(n)` for the "+N" row of an entity with more than six fields, and the `GraphCanvasProps`. Its edges never flow.

## ErdMap

The map of the records of an app, for any app: entities, fields and relations, with no word of its own. `ErdMap` takes `entities` (`{ id, label, count?, icon?, fields?: { id, label, type? }[] }`; `icon` is an SVG component of the app's own set, Grammar's `IconSource`, left out the tile shows the first letter), `relations` (`{ id?, source, field?, target, label?, from?, to? }`: the field `field` of `source` points at `target`; `from` and `to` are `{ many?, optional? }`, many at `from` and one at `to` by default), `label`, `onOpen(type)`, `maxFields` (8; the fields a relation starts at always stay), `moreLabel(n)`, `isLoading`, `emptyLabel` and `ariaLabelConfig`. A field a relation starts at shows a link icon and the other entity's name in place of its type. The type words ("text", "number", "money"), the record counts and the words on the lines are all the app's.

**Files and selection.** A field that holds files carries `file: { kind, many? }` (`image`, `video`, `audio`, `document`, `file`): its row draws the kind's glyph (`FILE_GLYPHS`, the same the `MediaGrid` draws) before its type words and stays drawn past `maxFields`. With `onOpenField(entity, field)` the name of a file field is a button that opens the field's files (the box still opens the entity). `selectedId` and `selectedField` draw the entity and row the page shows in the selection tone, the map's one accent.

```tsx
// globals.css, after the Grammar stylesheet: @import "@starci/grammar/core/ext/graph.css";
import { ErdMap, type ErdEntity, type ErdRelation } from "@starci/grammar/core/ext/graph"

const entities: ErdEntity[] = [
    { id: "book", label: "Books", count: "4,120 records", fields: [{ id: "title", label: "Title", type: "text" }, { id: "author", label: "Author" }] },
    { id: "author", label: "Authors", count: "860 records", fields: [{ id: "name", label: "Name", type: "text" }] },
]
const relations: ErdRelation[] = [{ source: "book", field: "author", target: "author", label: "one author, many books" }]

export const Library = () => (
    <ErdMap label="Records" entities={entities} relations={relations} onOpen={(type) => open(type)} />
)
```

The line runs from the field's own port to the head of the other entity, with a crow's foot where many stand and two bars where one stands (a ring beyond either when the end may be empty). Hovering a relation or an entity lights both ends. A link is drawn with an icon, never a typed arrow. The map opens at 100%, so its smallest words are drawn at 12px: whole and in the middle of its frame when it fits, moved aside only when a box, a line or a word would stand under the zoom controls; a map larger than its frame opens on its start (or on `focusId`), past the controls, and is panned, never shrunk. The fit button shows the whole map. On a phone the entities stand in ONE column, what is pointed at first, the relations in lanes at its right (relations to one entity share a lane, the words stand on the relation's own line); the column fits the width, never under 0.85, and opens from its top, or on `focusId` or the selected entity, clear of the controls along the top. A finger drags it, two fingers zoom it, and the 40px controls fit it (the words of the controls are `ariaLabelConfig`); on a phone give the panel about 70vh.
## KnowledgeMap

A map of what an app knows, for any app: topic clusters with names, a bubble for each item sized by its weight, a line from an item to the item it came from, and a line for each `links` pair of related items (`{ from, to, directed? }`; every pair drawn once, whichever way or however often it is given). It is not tied to one product: the data is neutral (clusters, items with a weight, links) and every word is the app's. The same map draws a learning roadmap: the clusters are a course's parts, the items its lessons, and a `directed` link a `requires` edge.

```tsx
import { KnowledgeMap } from "@starci/grammar/core/ext/graph"

<KnowledgeMap
    label="Topics"
    clusters={[{ id: "api", name: "API reference" }, { id: "guides", name: "Guides" }]}
    items={[
        { id: "auth", name: "Authentication", kind: "document", clusterId: "api", weight: 70 },
        { id: "keys", name: "Keys go in a header", kind: "fact", clusterId: "api", weight: 38, sourceId: "auth" },
        { id: "hooks", name: "Webhooks", kind: "document", clusterId: "guides", weight: 55 },
    ]}
    zoomLabels={{ zoomIn: "Zoom in", zoomOut: "Zoom out", fit: "Fit to view" }}
    kindLabels={{ document: "Page", fact: "Detail" }}
    weightLabel={(n) => `${n} visits`}
    onOpen={(id) => open(id)}
/>
```

- Layout: a seeded d3-force run (the same input always gives the same positions) on a wide grid of clusters (each column as wide as its widest cluster or cluster name; on a phone, under 480px, at most two clusters across, laid out top-down); an item's line to its source and an undirected link pull their two ends together, a `directed` link never pulls (`pullPairs`: it is a reading of order, not of belonging, so a `requires` edge between two clusters never drags a bubble out of its own and each cluster name stands over its bubbles); no two bubbles touch, no two cluster names overlap, and a name keeps 8px from every bubble.
- Names (`showNames`, opt-in): each bubble's name is drawn under it, one caption line centred on it and cut with an ellipsis at `ITEM_NAME_WIDTH` (112), the room the layout gives each bubble: with names on, a bubble's collision grows by its name (its footprint is the bubble plus the name under it) and the final pass keeps every two footprints 6px apart, so a name never meets a bubble or another name, and cluster names keep clear of them too. Left out, a name shows in the name card only, as on a dense knowledge base.
- Lines (`linesOn`): `"always"` (the default) draws every line at rest and raises the hovered bubble's. `"focus"` draws none at rest; pointing at, focusing (Tab) or tapping a bubble draws only the lines that touch it (its prerequisites in, its dependents out, heads kept) and dims (`--grammar-opacity-faded`) every bubble and name off them. On touch in focus mode the first tap focuses a bubble (its lines and its name card), a second tap on it opens it (`onOpen`), a tap on the empty canvas lets it go; a mouse and the keyboard open at once; a disabled bubble focuses and never opens. A roadmap of many `requires` edges passes `showNames` and `linesOn="focus"`.
- Look: the shared bordered dot-grid panel, a toolbar of three 40px zoom buttons (in, out, fit), the name card of a bubble on hover or focus (the Grammar Tooltip), `onOpen(id)` on click or Enter, a legend.
- Cluster tones: left out, the group tones in turn, `group-1` to `group-10`, then muted ([Group colours](#group-colours)). An app whose map can be filtered names each cluster's tone from its place in the whole list (`groupToneAt(index)`), so a topic keeps its colour. A state tone on a cluster says that state: `danger` is a topic asked about with no document.
- Kinds: a closed set, `KnowledgeKind`. A knowledge base names `document` (a rounded square filled in its cluster's wash), `fact` (a solid dot in its cluster's tone) and `question` (something asked that the knowledge does not answer yet: a ring in the danger tone, whatever its cluster); a roadmap names `concept` (an idea to learn, a round bubble filled in a deeper wash) and `pattern` (a way of putting concepts to work, a double ring). Each kind's legend swatch is its mark in small. `kindLabels` names the kinds the map uses.
- Placed layout (`layoutPlaced`): when any item carries `place` (its embedding projected by the app to two dimensions, any scale), the map is laid out by meaning instead of on a grid: the places are scaled into a plane about `max(520, sqrt(n) * 80)` wide, each mark is pulled to its place (and gently to its cluster), no two touch, and each cluster is a REGION, the rounded box round its marks tinted in its tone with its name (and its `note`, one caption line) inside at the top; regions are moved apart whole until every two keep `REGION_GAP` (12). An item with no place stands by its cluster's placed items; a cluster with none stands in a column beside the plane. A `danger` cluster's region is outlined 2px in the danger tone and its note is in the danger tone (a topic asked about with no document). `showNames` is the force layout's only.
- Clusters that open: `onOpenCluster(id)` makes a cluster's name a button (keyboard reachable, its accessible name the cluster's name and note) and, in the placed layout, its region's ground pressable too.
- Directed links: `directed: true` ends the line in the graphs' open arrowhead (rule 5 of the routing law, the `arrowPath` V of `StepEdge`) at `to`, its point on the target bubble's rim and never at its centre; read "`from` before `to`". A pair given both ways draws one line with a head at each end a directed link points at, so it shows two heads only when both are directed. Undirected links and an item's line to its source have no head. The legend's `directed: true` entry draws the line with its head.
- Not open yet: a lesson that is coming soon is `state: "stale"` (the core's not-run mark) and `disabled: true`, which draws the bubble in the muted colour, keeps it out of `onOpen` and the Tab order (`aria-disabled`) and keeps its name card on hover. `stale` alone keeps the cluster's colour, as a knowledge base's out-of-date item always has.
- Every screen: the map is the same graph on a phone as on a desktop, fitted when it opens (the routing law, rule 4): the whole map, centred, at 100% or less (no list), never under the readable zoom (`READABLE_ZOOM`, 0.85): a map that needs less opens at 0.85 from its top, centred across when it fits the width, and the reader pans on. A finger drags it, two fingers pinch it, a double tap zooms in; give the panel a least height and no fixed one on a phone: the canvas takes the height the whole map needs, and the page scrolls past it.
- Words: `kindLabels`, `stateLabels`, `weightLabel`, `sourceLabel`, `zoomLabels`, `emptyLabel` and the `legend` are all passed in; the package has none of its own.

## Group colours

One categorical set for groups that are only different, never good or bad: `--group-1` to `--group-5` (named in `common/tones-group.css`, a step of their own in light and in dark, the same in every family). The charts and the maps share it (`core/groupTones.ts`), and none is a state colour, so a topic never reads as failed, waiting or done.

- Every pair may lie side by side: at least 15 apart (OKLab x100) in normal vision and 8 under protanopia and deuteranopia, 3:1 on the surface, at least 14 from every danger, warning, success and info. A new or changed hue is measured again over all pairs in both themes.
- A search over both themes found no seven hues that hold this, and six only with two of one hue family, so the set stops at five. A map's groups 6 to 10 are the five again with a second mark: striped marks and a dashed region (`group-6` to `group-10`). A chart folds the rest into Other instead.
- Past the set a group is muted, under the app's word for the rest ("Khác"). The set is never cycled, and every group is also named in words beside its marks.

Enforcer: story `Navigation & Data/Group colours`.

## KnowledgeLanes

A learning roadmap of many concepts as a grid, for a course too large for `KnowledgeMap` to read: one ROW per cluster (in the order given), one COLUMN per learning step, every item a chip in its cell. Owner: `@starci/grammar src/core/ext/graph/knowledge/KnowledgeLanes.ts` (the model in `lanes.ts`, the look in `lanes.css`).

```tsx
import { KnowledgeLanes } from "@starci/grammar/core/ext/graph"

<KnowledgeLanes
    label="Roadmap"
    clusters={[{ id: "api", name: "Frontend calls backend" }, { id: "data", name: "Order data" }]}
    items={[
        { id: "request", name: "Request and response", kind: "concept", clusterId: "api", weight: 1, number: 1, description: "What travels between the two." },
        { id: "tx", name: "Transactions", kind: "concept", clusterId: "data", weight: 1, disabled: true },
    ]}
    links={[{ from: "request", to: "tx" }]}
    words={{ cluster: "Group", step: (s) => `Step ${s}`, count: (r, t) => `${r} / ${t}`, requires: "Learn first", unlocks: "Unlocks", none: "None", open: "Open", soon: "Soon", hint: "Point at a concept", readyOnly: "Lessons only", all: "All" }}
    onOpen={(id) => open(id)}
/>
```

- Steps: `stepsOf(items, links)` (exported, pure): 0 with no prerequisite, else one past the highest step of its prerequisites; every link is read `from` before `to` whatever `directed` says, a link to an unknown id is ignored and a link that closes a cycle adds no step. The columns share the width above their least one; the grid scrolls sideways under it. Names wrap, never an ellipsis.
- Chips: an item with a `number` is ready: a soft success chip (hue-50 ground, hue-800 words, regular weight) led by its number in the round 20 `IconTile`, first in its cell; any other item is muted, led by its kind's glyph (concept and document a filled dot, pattern and fact a ring). A `disabled` item selects and shows `soon`, and never reaches `onOpen`.
- Focus: pointing at, focusing or tapping a chip dims the rest (`--grammar-opacity-faded`), edges its prerequisites (info) and the items it unlocks (warning) and draws a curved wire to and from it in that tone, ending in the graphs' open V (`arrowPath("open")`, rule 5), measured from the DOM and again on resize. A click or Enter selects (pins) it; Escape or a click on an empty spot clears. A sticky card under the grid shows the active item (name, number or `soon`, cluster and step, `description`, the `requires` and `unlocks` chips, each selecting its item, and `open` for an item that opens) or the `hint`.
- Toggle: the core's primary `Tabs` above the grid, `all` or `readyOnly` (only the items with a `number`).
- App selection: `selectedId` selects the item and scrolls its chip into view whenever it changes (a jump from another tab); `onSelect` reports the reader's picks and clears.
- Phone (under the graphs' 480px): no grid and no wires; each cluster is a section listing its items by step (the step a caption under each name); the card still works.
- Loading is the core's Skeleton in the grid's shape; no items is `emptyLabel`. Every word is the app's (`words`, `kindLabels`).

## The routing law

Owner decisions (rules 1 to 6), for every graph of the ext (`FlowGraph`, `SchemaMap`, `ErdMap`, `KnowledgeMap` and the lesson `MermaidDiagram`): an edge reads at a glance. A `FlowGraph` on its spine (the default) holds rules 1, 2, 3 and 6 in their spine form, "The spine layout" items 2 and 3: four midpoint ports, the bend budget, merge dots and bars in place of junctions; the ELK wording below is the `layered` layout's and the other graphs'.

1. **No handle dots, one entry.** A read-only graph shows no dot where an edge leaves (only an `editable` graph does). Edges without a named port touch a node at one
   point per side (ELK `mergeEdges`); every edge enters its target by the side facing the flow, and leaves its source by the side facing its target, never from two
   stacked handles.
2. **Straight or one bend.** Nodes on one rank line (their boxes overlap across the flow, or their centres stand within `STRAIGHT_SNAP`, 8) are joined by one straight
   run; offset nodes by exactly one orthogonal bend: out of the source's side facing the target, round one corner, into the target's flow-facing side. No micro-jog.
   ELK lays out with `NETWORK_SIMPLEX` node placement, which keeps the spine on one line. The one-bend route is taken only where it crosses no node; otherwise
   ELK's orthogonal route (round the nodes) is kept. Owner: `simplifyRoutes` in `layout.ts`.
3. **A decision's main branch runs straight on.** The first branch of a decision leaves by the vertex on the flow's side (`SOUTH` top-down, `EAST` across) and its target
   stands on the decision's line (`alignDecisions` in `arrange.ts`); the other branches leave by the side vertices and turn to the side. Every branch carries its words
   right at the split, at its own vertex: on the first run it does not share with a sibling, clear of the sibling's words, never two answers side by side on one stub.
   A branch on a side vertex runs straight only when its vertex stands inside its target's span; otherwise it turns round to its target, never dropping past it.
   A decision with three or more answers (a lesson `MermaidDiagram` switch) fans its exits left to right in the order written instead (`switchAt` in
   `diagram/graph.ts`): the first and last out of the side vertices, the ones between along the slanted sides, a middle exit straight on, each with its words at its
   own port; the step the branches meet stands under the decision and each branch enters it by its own point with its own arrowhead. A parallel's bar spans its branches and
   every line meets it straight; a loop's back edge returns by one bend to the decision's side vertex; a foreach is a dashed frame (dashes mean "repeats"), see
   [diagram](diagram.md) "Four shapes beyond an if/else".
   A lesson `MermaidDiagram` gives every `{…}` decision with two or more edges out these vertex ports (`decisionBranches` in `diagram/graph.ts`), in the order the
   source writes its edges, and enters it by its entry vertex.
4. **Fitted, nothing clipped.** The first view is the whole graph, centred, with padding (`openView`), except an `ErdMap` larger than its frame, which opens on its start at 100% ([ErdMap](#erdmap)); under 480px a directional graph is laid out top-down. A lesson
   `MermaidDiagram` opens whole, contain-fitted and clear of its controls row, its canvas grown first; on a phone it opens at 0.85 or more and is panned, in a wide frame under 0.85 the reader zooms in (`diagram/open.ts`, [diagram](diagram.md) "Variants").
5. **Dashed means something; one arrowhead.** A dashed line is a reply, an untaken or fallback branch, a back edge or an author's dotted link, never decoration. Every
   edge ends in one open arrowhead (10 by 10) at its target, nowhere else. An untaken branch is dotted in the muted tone, never faded out of sight. In a lesson
   `MermaidDiagram` flowchart the dash says what an edge carries: a call is solid in the accent, data (`-.->`) dashed in the muted neutral, with a legend chip in the
   canvas corner when both are drawn ([diagram](diagram.md) "An architecture flowchart"). Pointing at or focusing a node there dims what is not one edge from it.
6. **Every stretch is drawn once.** One edge is one drawn line: the running state restyles that line (the info tone, its dashes moving), never a second path over or
   beside it. Where two edges would share a stretch (a corridor into one target, a run out of one source), the stronger state keeps it with the one arrowhead
   (running over waiting over taken over plain over pending and skipped) and the other ends or starts where it meets that line, at a small junction dot
   (`dedupeRuns` in `shared/overlap.ts`, run by the canvas once the states are known); a middle run that would lie in another edge's corridor moves
   `PARALLEL_GAP` (12) aside. A branch's words stand on its own edge at the split, and that edge visibly reaches its target. A lesson `MermaidDiagram` has no
   junction: every edge is its own line with its own arrowhead, since its edges may each take a tone and two tones on one line would read as one flow. Two
   edges never leave or enter a node at one point: the ends on one side are spread `END_SPREAD` (16) apart in the order of their other ends, a first run that
   would lie along another edge's run slides clear (`separateEnds` in `diagram/graph.ts`), a step three or more edges enter is wide enough for them, and the
   canvas cuts no route short (`dedupeRuns` with `join: false`), so no junction dot is drawn.

Proof: by reading (GRAMMAR-NO-TESTS, [proof](../proof.md)): the graph stories and the `npm run ext:demo` routes draw, in light and
dark, no edge with a bend between ends on one rank line, at most one bend otherwise, no jog, every stretch drawn once, each edge its own line, a
branch as an if/else with its words at the split, and a decision's main branch under it. Known gap: the one-bend route is refused where it would cross a
node, and an edge into or out of a container or on a named side port keeps ELK's route, so a crowded graph can still show an edge with two bends.

## Look

A card is 280 wide (a card with a column of ports down its end side, 376), radius `--grammar-radius-surface`, a 1.5px border in its state tone. The `icon` is the round 40px tile at its left, on a plate in the soft pair of the state's tone. The label is the Grammar item label role (14 / 500), the description the caption role (12, muted). A selected node has one 2px border in its tone and a soft tint, never a second ring. Every drawn pixel is a hit area: the edges have no wider invisible path, the handles are neither seen nor hit.

## Layout and helpers

`layoutSpine(sizedNodes, links, { islands, width, measure })` is the pure spine layout (with its `bars` and each route's `end`: an arrow, a merge dot or a bar); `layoutFlow(sizedNodes, links, { direction, islands, width })` is the pure ELK layout with the routing law (the lesson diagrams), `layoutLayered` the `layered` flow layout (one ELK run, nothing re-routed after); each returns the top-left corner and the box of each node, rounded to whole pixels, and the same graph always gets the same layout. `layoutGraph` is its positions only. `resolveFlow`, `buildFlowNodes`, `buildFlowEdges`, `buildEntityNodes`, `isEdgeAnimated`, `normalizeStatus`, `statusTone`, `findConcurrentRunning` and the rest are exported for a custom canvas.

`@xyflow/react` and `elkjs` are dependencies; `react` and `react-dom` are peers.

## The demo

`npm run ext:demo` in packages/grammar serves every story (the six states, a decision, a loop, containers, islands, the legend, edge variants, a vertical graph, editing, loading, the schema map) at `http://127.0.0.1:5294/?story=<id> (one server, one port of its own; every mode is a route)`, looked at in a browser at 1440 and 390 wide. The demo is not published.

## GraphView

`GraphView` (0.64.43) draws a vault's notes and their links at the places the APP gives (`x`, `y`, `radius` per node, `bounds` of the whole):
the server lays the graph out with labels kept apart, so the view never moves a node itself, except the one the person drags, which stays
pinned where dropped until a double click puts it back. A note is a circle (muted; the open note `isCurrent` in the accent), a record a
rounded square in the success colour, a file a small neutral square, a failed node (`tone: "danger"`) in the danger colour; the label under
the node at the caption size, its 16 line box starting 4 under the node (`GRAPH_VIEW_LABEL`), as given (the server cuts it). Links are
solid hairlines that stop at the node's edge (`edgeLine`: a circle's rim, a square's side), with an arrowhead when `showArrows`.

Wheel or pinch zoom, a drag on the ground pans, the view fits `bounds` on load (and on new bounds) and by its fit button. Pointing at a node
dims every node and link that is not it or its neighbour. The settings panel (top end, folding; `settings` and `onSettingsChange`, or kept
by the view) has four sections: filters (search, records, files, orphans, a tag), colour groups (`path:`, `tag:` or words, accents ignored;
a colour of `GRAPH_VIEW_COLOURS`), display (labels, arrows, node size, a label zoom threshold) and forces (repel, link distance, centre).
The view applies the filters, groups, labels and arrows; node size and the forces (`GRAPH_VIEW_LAYOUT_KEYS`) it only reports, and the app
answers with a new layout. `compact` is the small local graph of a side panel: a fixed height, no settings, the fit button alone. Every word
is the app's (`labels`). Rules and parts: [vault](vault.md).

## KnowledgeGraph

`KnowledgeGraph` (0.64.46) replaces `GraphView` as a vault's graph, on the xyflow canvas the step graphs use (`.starci-graph`: frame, dot grid,
zoom buttons, overview map). The SERVER lays it out and keeps boxes apart; each node is a custom node drawn exactly at its box (`nodes` of
`id`, `kind`, `label`, `x`, `y` (centre), `width`, `height`, `isCurrent`, `tags`, `path`, `tone`), by the box rule of [vault](vault.md). A note
is a card (surface, hairline border, the surface corner; a round 20 file IconTile, the title at text-sm on one line cut with an ellipsis, whole in a
Tooltip), a record a soft success chip, a file a neutral soft chip; the open note the accent ring, a failed one the danger soft pair, a colour
group its soft pair. Edges are floating 1.5px lines in `--separator-tertiary` from border to border (`knowledgeEdgeLine`), no label, an arrow
only with `showArrows`; hovering a node dims every node and edge that is not it or a direct neighbour. Pan and zoom, the zoom buttons
(bottom start), the overview map (bottom end, hidden below 48rem), the graph fitted and centred in its pane, by its nodes' own boxes, on load, on a new layout and
while the pane changes size, until the reader pans or zooms (never above 100%; below 90% it is panned instead, centred on the open note along the side it does not fit); nodes
are never draggable. On a phone the zoom buttons are a row along the top and the fit keeps their room, so they cover no node. The settings (GraphView's panel: filters, colour groups, display, forces) open in a Popover from the settings button
at the top end; node size and forces are only reported through `onSettingsChange`. `onOpen(node)` on a click or Enter. `compact`: the side
panel's local graph, 14rem tall, no settings and no map, a row of small zoom buttons. Words: `labels` (`GraphViewLabels` plus `minimap`).
