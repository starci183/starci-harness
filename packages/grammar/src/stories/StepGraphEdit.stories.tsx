import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  STEP_CARD,
  StepCanvas,
  StepCard,
  StepJump,
  StepPort,
  StepShape,
  StepWire,
  layoutLayered,
  type FlowLayout,
  type LayoutPort,
  type LinkEnds,
  type SizedNode,
  type StepCanvasNode,
  type StepCanvasWire,
  type StepCardModeLabels,
  type StepPortEnds,
} from '../core/ext/graph/index.js'
import { STEP_FLASH_MS, stepCardFrame } from "../core/ext/graph/stepCardLook.js"
import { STEP_JUMP, placeJumps, splitJumps } from "../core/ext/graph/steps/jumps.js"
import { STEP_SHAPE, stepShapePorts, stepShapeSize } from "../core/ext/graph/steps/stepShapeSize.js"
import '../core/ext/graph/styles.css';

/**
 * THE STEP GRAPH'S JUMPS AND ITS EDIT VIEW (final), on the Grammar's `StepCanvas` (the smallest xyflow host), as NIVO draws its top-down step graph: the
 * parts are the nodes, every road a `StepWire` on the route `layoutLayered(..., { direction: "TB", density: "steps" })` gave it, every port a `StepPort`.
 * - Every road is the one solid 2px line; its words ("quá hạn", "Có", "Không", "rồi", "chưa") sit ON it, small bordered pills centred on the line.
 * - A road back to an earlier step is no long wire up the graph: `splitJumps` takes it out of the layout and gives its source an aside, `placeJumps`
 *   puts a small jump node there, reached by a short connector out of the source's right side. Pressing it pans nowhere here: it selects the target and
 *   flashes it (`STEP_FLASH_MS`), and the jumps into the selected step are tinted. Nothing is drawn on the target.
 * - `editable` adds the "+" on each line (pressing prints `onInsert`) and shows the port dots a person drags a new road between (`onConnect`).
 * Every word is the story's (the app's). Proof is by reading (contexts/ui/judge/grammar-no-tests.yaml).
 */
const meta: Meta = { title: 'Graph/Step graph jumps and edit (0.64)', parameters: { layout: 'fullscreen' } };
export default meta;
type Story = StoryObj;

const MODES: StepCardModeLabels = { ask: 'Hỏi trước', studio: 'Studio', manual: 'Tự làm' };

/** A step card's ports in a top-down step graph: in at the top-mid, out at the bottom-mid. */
const cardPorts: readonly LayoutPort[] = [
  { id: 'in', side: 'NORTH', at: { x: STEP_CARD.width / 2, y: 0 } },
  { id: 'out', side: 'SOUTH', at: { x: STEP_CARD.width / 2, y: STEP_CARD.height } },
];

type RenderPort = (port: LayoutPort) => ReactNode;
/** How the canvas shows a step at the moment: selected, or flashing because a jump landed on it. */
type Marks = { readonly selected: boolean; readonly flashing: boolean };
/** One step of the story graph: its laid-out box and how it draws itself, given the canvas's port renderer and its marks. */
type Step = { readonly node: SizedNode; readonly title: string; readonly draw: (renderPort: RenderPort, marks: Marks) => ReactNode };

/** A plain step: the canvas's frame (its border is the canvas's) round a `StepCard`, its two ports placed by the story as a canvas places them. */
const card = (id: string, title: string, kindLabel: string, extra: { readonly mode?: 'studio' } = {}): Step => ({
  node: { id, width: STEP_CARD.width, height: STEP_CARD.height, ports: cardPorts },
  title,
  draw: (renderPort, marks) => (
    <div {...stepCardFrame(undefined, marks.flashing)} style={{ position: 'relative', display: 'flex', boxSizing: 'border-box', inlineSize: STEP_CARD.width, blockSize: STEP_CARD.height, borderRadius: 12, background: 'var(--surface)', ...(marks.selected ? { borderColor: 'var(--accent)' } : {}) }}>
      <StepCard kind="action" title={title} kindLabel={kindLabel} {...(extra.mode === undefined ? {} : { mode: extra.mode, modeLabels: MODES })} />
      {cardPorts.map((port) => (
        <span key={port.id} className="starci-step-shape-port" style={{ insetInlineStart: port.at?.x, insetBlockStart: port.at?.y }}>
          {renderPort(port)}
        </span>
      ))}
    </div>
  ),
});

const shape = (id: string, kind: keyof typeof STEP_SHAPE, title: string, subtitle?: string): Step => ({
  node: { id, ...stepShapeSize(kind, { title, ...(subtitle === undefined ? {} : { subtitle }) }), ports: stepShapePorts(kind, { title, ...(subtitle === undefined ? {} : { subtitle }) }) },
  title,
  draw: (renderPort, marks) => <StepShape shape={kind} title={title} {...(subtitle === undefined ? {} : { subtitle })} renderPort={renderPort} isSelected={marks.selected} isFlashing={marks.flashing} />,
});

const STEPS: readonly Step[] = [
  card('intake', 'Nhận yêu cầu báo giá', 'Hành động'),
  card('draft', 'Soạn báo giá', 'Studio', { mode: 'studio' }),
  shape('approve', 'wait', 'Chờ khách duyệt', 'tối đa 24 giờ'),
  shape('agree', 'if', 'Khách đồng ý?'),
  card('contract', 'Gửi hợp đồng', 'Hành động'),
  shape('signed', 'if', 'Đã ký?'),
  shape('done', 'end', 'Xong'),
  shape('refused', 'end', 'Bị từ chối'),
];

type Road = LinkEnds & { readonly id: string; readonly words?: string; readonly road?: 'timeout'; readonly taken?: boolean; readonly times?: string };
const ROADS: readonly Road[] = [
  { id: 'r1', source: 'intake', sourcePort: 'out', target: 'draft', targetPort: 'in' },
  { id: 'r2', source: 'draft', sourcePort: 'out', target: 'approve', targetPort: 'in' },
  { id: 'r3', source: 'approve', sourcePort: 'out', target: 'agree', targetPort: 'in' },
  // The wait's timeout goes back to the Studio step: a back link, drawn as a jump.
  { id: 'r4', source: 'approve', sourcePort: 'side', target: 'draft', targetPort: 'in', back: true, words: 'quá hạn', road: 'timeout', taken: true, times: '2 lần' },
  { id: 'r5', source: 'agree', sourcePort: 'out', target: 'contract', targetPort: 'in', words: 'Có', taken: true },
  { id: 'r6', source: 'agree', sourcePort: 'side', target: 'refused', targetPort: 'in', words: 'Không' },
  { id: 'r7', source: 'contract', sourcePort: 'out', target: 'signed', targetPort: 'in', taken: true },
  // A branch with "rồi" down the main column and "chưa" back to the step before it: the if keeps its column, the jump stands on its right.
  { id: 'r8', source: 'signed', sourcePort: 'out', target: 'done', targetPort: 'in', words: 'rồi', taken: true },
  { id: 'r9', source: 'signed', sourcePort: 'side', target: 'contract', targetPort: 'in', back: true, words: 'chưa' },
];

type Canvas = { readonly editable: boolean; readonly run?: boolean; readonly onInsert: (edgeId: string) => void; readonly onConnect: (source: string, target: string, ports: StepPortEnds) => void };

/**
 * The story's step graph on the Grammar's `StepCanvas`: `splitJumps` first, then `layoutLayered` top-down in the step density, every node a part at its
 * laid-out place and every road a `StepWire` on its route. Nothing is dragged (auto-layout only).
 */
const StepGraph = ({ editable, run, onInsert, onConnect, onJump }: Canvas & { readonly onJump: (targetId: string) => void }) => {
  const split = useMemo(() => splitJumps(STEPS.map((step) => step.node), ROADS), []);
  const [layout, setLayout] = useState<FlowLayout | undefined>(undefined);
  const [selected, setSelected] = useState<string | undefined>(undefined);
  const [flashing, setFlashing] = useState<string | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void layoutLayered(split.nodes, split.links, { direction: 'TB', density: 'steps' }).then((laid) => {
      if (live) setLayout(laid);
    });
    return () => {
      live = false;
    };
  }, [split]);
  useEffect(() => {
    if (flashing === undefined) return undefined;
    const timer = setTimeout(() => setFlashing(undefined), STEP_FLASH_MS);
    return () => clearTimeout(timer);
  }, [flashing]);
  if (layout === undefined) return <p>…</p>;
  const port = (renderPort: LayoutPort): ReactNode => <StepPort port={renderPort} editable={editable} onConnect={onConnect} />;
  const titleOf = (id: string): string => STEPS.find((step) => step.node.id === id)?.title ?? id;
  // A jump lands: the app selects the target and flashes it (a real canvas pans to it first).
  const jump = (targetId: string): void => {
    setSelected(targetId);
    setFlashing(targetId);
    onJump(targetId);
  };
  const runOf = (road: Road): 'taken' | 'untaken' | undefined => (run !== true ? undefined : road.taken === true ? 'taken' : 'untaken');
  const placed = placeJumps(split, layout);
  const nodes: readonly StepCanvasNode[] = [
    ...STEPS.map((step): StepCanvasNode => ({
      id: step.node.id,
      position: layout.positions[step.node.id] ?? { x: 0, y: 0 },
      width: step.node.width,
      height: step.node.height,
      draw: () => step.draw(port, { selected: selected === step.node.id, flashing: flashing === step.node.id }),
    })),
    ...placed.map((place): StepCanvasNode => {
      const road = place.link;
      const state = runOf(road);
      return {
        id: place.id,
        position: place.position,
        width: STEP_JUMP.width,
        height: STEP_JUMP.height,
        draw: () => (
          <StepJump
            targetId={place.targetId}
            title={titleOf(place.targetId)}
            backLabel="Quay lại"
            {...(state === undefined ? {} : { run: state })}
            {...(state === 'taken' && road.times !== undefined ? { times: road.times } : {})}
            isHighlighted={selected === place.targetId}
            onJump={jump}
            renderPort={port}
          />
        ),
      };
    }),
  ];
  const wire = (id: string, road: Road, points: readonly { readonly x: number; readonly y: number }[]): ReactNode => {
    const state = runOf(road);
    return (
      <StepWire
        id={id}
        points={points}
        {...(road.words === undefined ? {} : { label: road.words })}
        {...(road.road === undefined ? {} : { road: road.road })}
        {...(state === undefined ? {} : { run: state })}
        editable={editable}
        onInsert={onInsert}
        insertLabel="Thêm bước vào đây"
      />
    );
  };
  const wires: readonly StepCanvasWire[] = [
    ...split.links.flatMap((link): StepCanvasWire[] => {
      const route = layout.routes[link.id];
      if (route === undefined) return [];
      const points = route.points.map(([x, y]) => ({ x, y }));
      return [
        {
          id: link.id,
          source: link.source,
          target: link.target,
          ...(link.sourcePort === undefined ? {} : { sourcePort: link.sourcePort }),
          ...(link.targetPort === undefined ? {} : { targetPort: link.targetPort }),
          draw: () => wire(link.id, link, points),
        },
      ];
    }),
    // Each jump's connector: out of its source's right side, straight across into the jump, its words on it.
    ...placed.map((place): StepCanvasWire => ({ id: place.link.id, source: place.link.source, target: place.id, ...(place.link.sourcePort === undefined ? {} : { sourcePort: place.link.sourcePort }), targetPort: 'in', draw: () => wire(place.link.id, place.link, place.points) })),
  ];
  return (
    <div style={{ blockSize: 900, inlineSize: '100%' }}>
      <StepCanvas nodes={nodes} wires={wires} editable={editable} />
    </div>
  );
};

/** The log line under a story: the last event the canvas gave the app. */
const Logged = ({ children }: { readonly children: ReactNode }) => <p style={{ margin: 12, color: 'var(--muted)', fontSize: 13 }}>{children}</p>;

/**
 * Look at: every road one solid 2px line in the secondary text colour, its words a pill ON it. The wait's "quá hạn" leaves its right-mid straight across
 * into a small jump node beside it (the target's tile, "Soạn báo giá" muted, a bordered "Quay lại" button): no wire runs back up the graph, and the wait
 * keeps its place in the main column. "Đã ký?" sends "rồi" straight down the column and "chưa" across into its jump to "Gửi hợp đồng". Nothing is drawn
 * on a target. Pressing a jump selects and flashes its target (1.2s), and tints every jump into it. No port dots and no "+": the view is read-only.
 */
export const JumpBack: Story = {
  render: () => {
    const [logged, setLogged] = useState('');
    return (
      <>
        <StepGraph editable={false} onInsert={() => undefined} onConnect={() => undefined} onJump={(targetId) => setLogged(`onJump("${targetId}")`)} />
        <Logged>{logged}</Logged>
      </>
    );
  },
};

/**
 * Look at: the same graph in a run. The roads the run took are solid success green ("quá hạn" went back twice: its jump says "Soạn báo giá · 2 lần" in a
 * green frame); the roads it did not take are dashed and faded, the "chưa" jump's connector and frame too.
 */
export const RunJumps: Story = {
  render: () => {
    const [logged, setLogged] = useState('');
    return (
      <>
        <StepGraph editable={false} run onInsert={() => undefined} onConnect={() => undefined} onJump={(targetId) => setLogged(`onJump("${targetId}")`)} />
        <Logged>{logged}</Logged>
      </>
    );
  },
};

/**
 * Look at: the same graph with `editable`: a round bordered "+" at the middle of every line (beside the words' pill where a line has one), each a
 * button the keyboard reaches (Tab, then Enter or Space); a small ring dot at every port. Pressing a "+" prints `onInsert("<wire id>")`; dragging from
 * an out dot onto an in dot prints `onConnect(source, target, ports)`.
 */
export const EditableGraph: Story = {
  render: () => {
    const [logged, setLogged] = useState('');
    return (
      <>
        <StepGraph
          editable
          onInsert={(edgeId) => setLogged(`onInsert("${edgeId}")`)}
          onConnect={(source, target, ports) => setLogged(`onConnect("${source}", "${target}", ${JSON.stringify(ports)})`)}
          onJump={(targetId) => setLogged(`onJump("${targetId}")`)}
        />
        <Logged>{logged}</Logged>
      </>
    );
  },
};
