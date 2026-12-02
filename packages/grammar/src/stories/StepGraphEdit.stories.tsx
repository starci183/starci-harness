import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  STEP_CARD,
  STEP_SHAPE,
  StepCanvas,
  StepCard,
  StepJump,
  StepPort,
  StepShape,
  StepWire,
  layoutLayered,
  splitJumps,
  stepShapePorts,
  stepShapeSize,
  type FlowLayout,
  type LayoutPort,
  type LinkEnds,
  type SizedNode,
  type StepCanvasNode,
  type StepCanvasWire,
  type StepCardModeLabels,
  type StepPortEnds,
} from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';

/**
 * THE STEP GRAPH'S JUMPS AND ITS EDIT VIEW (owner 2026-12-02, decisions 3, 4 and 5), on the Grammar's `StepCanvas` (the smallest xyflow host), as NIVO draws its top-down step graph: the
 * parts are the nodes, every road a `StepWire` on the route `layoutLayered(..., { direction: "TB", density: "steps" })` gave it, every port a `StepPort`.
 * - Words sit ON the line: "quá hạn", "Có", "Không" are small bordered pills centred on their wires, the line hidden behind them.
 * - A road back to an earlier step is no long wire up the graph: `splitJumps` turns it into a jump pill ("Quay lại: Soạn báo giá") under the wait, and
 *   the target says "1 lối quay về". Pressing the pill prints `onJump`.
 * - `editable` adds the "+" on each line (pressing prints `onInsert`) and shows the port dots a person drags a new road between (`onConnect`).
 * Every word is the story's (the app's). Proof is by reading (GRAMMAR-NO-TESTS).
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
/** One step of the story graph: its laid-out box and how it draws itself, given the canvas's port renderer and the marker words. */
type Step = { readonly node: SizedNode; readonly title: string; readonly draw: (renderPort: RenderPort, returns: string | undefined) => ReactNode };

/** A plain step: the canvas's frame (its border is the canvas's) round a `StepCard`, its two ports placed by the story as a canvas places them. */
const card = (id: string, title: string, kindLabel: string, extra: { readonly mode?: 'studio' } = {}): Step => ({
  node: { id, width: STEP_CARD.width, height: STEP_CARD.height, ports: cardPorts },
  title,
  draw: (renderPort, returns) => (
    <div style={{ position: 'relative', display: 'flex', boxSizing: 'border-box', inlineSize: STEP_CARD.width, blockSize: STEP_CARD.height, border: '1px solid var(--border)', borderRadius: 12, background: 'var(--surface)' }}>
      <StepCard kind="action" title={title} kindLabel={kindLabel} {...(extra.mode === undefined ? {} : { mode: extra.mode, modeLabels: MODES })} {...(returns === undefined ? {} : { returns })} />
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
  draw: (renderPort, returns) => <StepShape shape={kind} title={title} {...(subtitle === undefined ? {} : { subtitle })} renderPort={renderPort} {...(returns === undefined ? {} : { returns })} />,
});

const STEPS: readonly Step[] = [
  card('intake', 'Nhận yêu cầu báo giá', 'Hành động'),
  card('draft', 'Soạn báo giá', 'Studio', { mode: 'studio' }),
  shape('approve', 'wait', 'Chờ khách duyệt', 'tối đa 24 giờ'),
  shape('agree', 'if', 'Khách đồng ý?'),
  card('contract', 'Gửi hợp đồng', 'Hành động'),
  shape('done', 'end', 'Xong'),
  shape('refused', 'end', 'Bị từ chối'),
];

type Road = LinkEnds & { readonly id: string; readonly words?: string; readonly road?: 'timeout'; readonly dashed?: boolean };
const ROADS: readonly Road[] = [
  { id: 'r1', source: 'intake', sourcePort: 'out', target: 'draft', targetPort: 'in' },
  { id: 'r2', source: 'draft', sourcePort: 'out', target: 'approve', targetPort: 'in' },
  { id: 'r3', source: 'approve', sourcePort: 'out', target: 'agree', targetPort: 'in' },
  // The wait's timeout goes back to the Studio step: a back link, drawn as a jump.
  { id: 'r4', source: 'approve', sourcePort: 'side', target: 'draft', targetPort: 'in', back: true, words: 'quá hạn', road: 'timeout' },
  { id: 'r5', source: 'agree', sourcePort: 'out', target: 'contract', targetPort: 'in', words: 'Có' },
  { id: 'r6', source: 'agree', sourcePort: 'side', target: 'refused', targetPort: 'in', words: 'Không', dashed: true },
  { id: 'r7', source: 'contract', sourcePort: 'out', target: 'done', targetPort: 'in' },
];

type Canvas = { readonly editable: boolean; readonly onInsert: (edgeId: string) => void; readonly onConnect: (source: string, target: string, ports: StepPortEnds) => void };

/**
 * The story's step graph on the Grammar's `StepCanvas`: `splitJumps` first, then `layoutLayered` top-down in the step density, every node a part at its
 * laid-out place and every road a `StepWire` on its route. Nothing is dragged (auto-layout only).
 */
const StepGraph = ({ editable, onInsert, onConnect, onJump }: Canvas & { readonly onJump: (targetId: string) => void }) => {
  const split = useMemo(() => splitJumps(STEPS.map((step) => step.node), ROADS), []);
  const [layout, setLayout] = useState<FlowLayout | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void layoutLayered(split.nodes, split.links, { direction: 'TB', density: 'steps' }).then((laid) => {
      if (live) setLayout(laid);
    });
    return () => {
      live = false;
    };
  }, [split]);
  if (layout === undefined) return <p>…</p>;
  const port = (renderPort: LayoutPort): ReactNode => <StepPort port={renderPort} editable={editable} onConnect={onConnect} />;
  // The target's marker words, the app's, from the count of jumps back to it.
  const returnsOf = (id: string): string | undefined => {
    const count = split.returns[id];
    return count === undefined ? undefined : `${String(count)} lối quay về`;
  };
  const titleOf = (id: string): string => STEPS.find((step) => step.node.id === id)?.title ?? id;
  const nodes: readonly StepCanvasNode[] = [
    ...STEPS.map((step): StepCanvasNode => ({ id: step.node.id, position: layout.positions[step.node.id] ?? { x: 0, y: 0 }, width: step.node.width, height: step.node.height, draw: () => step.draw(port, returnsOf(step.node.id)) })),
    ...split.jumps.map((jump): StepCanvasNode => ({ id: jump.id, position: layout.positions[jump.id] ?? { x: 0, y: 0 }, draw: () => <StepJump targetId={jump.targetId} label={`Quay lại: ${titleOf(jump.targetId)}`} onJump={onJump} renderPort={port} /> })),
  ];
  const wires: readonly StepCanvasWire[] = split.links.flatMap((link): StepCanvasWire[] => {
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
        draw: () => (
          <StepWire
            id={link.id}
            points={points}
            {...(link.words === undefined ? {} : { label: link.words })}
            {...(link.road === undefined ? {} : { road: link.road })}
            {...(link.dashed === true ? { tone: 'else' as const } : {})}
            editable={editable}
            onInsert={onInsert}
            insertLabel="Thêm bước vào đây"
          />
        ),
      },
    ];
  });
  return (
    <div style={{ blockSize: 820, inlineSize: '100%' }}>
      <StepCanvas nodes={nodes} wires={wires} editable={editable} />
    </div>
  );
};

/** The log line under a story: the last event the canvas gave the app. */
const Logged = ({ children }: { readonly children: ReactNode }) => <p style={{ margin: 12, color: 'var(--muted)', fontSize: 13 }}>{children}</p>;

/**
 * Look at: the wait's timeout "quá hạn" leaves its right-mid dashed amber, its words a pill ON the line, and ends in a dashed jump pill with the return
 * glyph, "Quay lại: Soạn báo giá", right under the wait: no wire runs back up the graph. "Soạn báo giá" shows "1 lối quay về" on its top edge. The if's
 * "Có" and "Không" are pills centred on their wires. Pressing the jump pill prints `onJump("draft")`. No port dots and no "+": the view is read-only.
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
