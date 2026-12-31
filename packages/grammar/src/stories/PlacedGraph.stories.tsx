import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import {
  PlacedGraph,
  STEP_CARD,
  StepCard,
  StepPort,
  StepWire,
  WireLegend,
  stepCardHeight,
  type GraphCamera,
  type GraphHeight,
  type PlacedGraphEdge,
  type PlacedGraphNode,
} from '../core/ext/graph/index.js'
import { stepCardFrame } from "../core/ext/graph/stepCardLook.js"
import '../core/ext/graph/styles.css';
import { HeroPencil, HeroTrash } from '../core/leaf/Icon/heroicons.js';

/**
 * `PlacedGraph` (A19-19):
 * Caller-placed graph canvas with semantic `height` facts (`frame | content | inline | panel | stage | pane`),
 * built-in camera bridge (`onCamera`, `followId`), typed node/edge/edge-label slots, and optional router navigation (`onNavigate`),
 * with zero `className` and zero `style` props.
 */
const meta: Meta = {
  title: 'Graph/Placed graph',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

const SAMPLE_NODES: readonly PlacedGraphNode[] = [
  {
    id: 'receive',
    kind: 'step',
    position: { x: 140, y: 80 },
    width: STEP_CARD.width,
    height: STEP_CARD.height,
    render: () => (
      <div>
        <StepPort port={{ id: 'in', side: 'NORTH' }} />
        <div {...stepCardFrame({ state: 'done', label: 'Done · 120ms' })}><StepCard kind="action" title="Receive order" subtitle="Webhook · Shop API" status={{ state: 'done', label: 'Done · 120ms' }} /></div>
        <StepPort port={{ id: 'out', side: 'SOUTH' }} />
      </div>
    ),
  },
  {
    id: 'dispatch',
    kind: 'step',
    position: { x: 140, y: 240 },
    width: STEP_CARD.width,
    height: STEP_CARD.height,
    render: () => (
      <div>
        <StepPort port={{ id: 'in', side: 'NORTH' }} />
        <div {...stepCardFrame({ state: 'running', label: 'Running' })}><StepCard kind="ai" title="Route shipment" subtitle="Carrier scoring" status={{ state: 'running', label: 'Running' }} /></div>
        <StepPort port={{ id: 'out', side: 'SOUTH' }} />
      </div>
    ),
  },
];

const SAMPLE_EDGES: readonly PlacedGraphEdge[] = [
  {
    id: 'receive-dispatch',
    source: 'receive',
    target: 'dispatch',
    sourcePort: 'out',
    targetPort: 'in',
    render: () => (
      <StepWire
        points={[
          { x: 140, y: 110 },
          { x: 140, y: 210 },
        ]}
        run="taken"
      />
    ),
    renderLabel: () => (
      <div data-placed-edge-label="true" style={{ position: 'absolute', transform: 'translate(140px, 160px) translate(-50%, -50%)', pointerEvents: 'all' }}>
        <G.Badge tone="success">Next</G.Badge>
      </div>
    ),
  },
];

const PlacedDemo = ({ height }: { readonly height: GraphHeight }) => {
  const [cameraReady, setCameraReady] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>('dispatch');
  const handleCamera = (_camera: GraphCamera): void => {
    setCameraReady(true);
  };
  return (
    <G.Stack gap="inline">
      <div data-placed-camera-ready={cameraReady ? 'true' : 'false'}>
        <G.Text role="caption" tone="muted">
          Height fact: {height}
        </G.Text>
      </div>
      <PlacedGraph
        label={`Placed order flow (${height})`}
        nodes={SAMPLE_NODES}
        edges={SAMPLE_EDGES}
        height={height}
        selectedId={selectedId}
        followId={selectedId}
        onSelect={setSelectedId}
        onCamera={handleCamera}
        footer={<WireLegend label="Legend" items={[{ label: 'Taken', run: 'taken' }, { label: 'Next', run: 'untaken' }]} />}
      />
    </G.Stack>
  );
};

/** Standard `panel` height fact (24rem) with camera bridge, followId, and edge-label slot. */
export const PanelWithSlots: Story = {
  render: () => <PlacedDemo height="panel" />,
  play: async ({ canvasElement }) => {
    const graph = canvasElement.querySelector('.starci-graph[data-height="panel"]');
    expect(graph).not.toBeNull();
    if (graph !== null) {
      expect(getComputedStyle(graph).blockSize).toBe('384px');
    }
    const label = canvasElement.querySelector('[data-placed-edge-label="true"]');
    expect(label).not.toBeNull();
  },
};

/** Compact `inline` height fact (16rem) and tall `stage` height fact (32rem) side by side. */
export const HeightFacts: Story = {
  parameters: { grammar: { catalog: true } },
  render: () => (
    <G.Stack gap="section">
      <PlacedDemo height="inline" />
      <PlacedDemo height="stage" />
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const inlineGraph = canvasElement.querySelector('.starci-graph[data-height="inline"]');
    const stageGraph = canvasElement.querySelector('.starci-graph[data-height="stage"]');
    expect(inlineGraph).not.toBeNull();
    expect(stageGraph).not.toBeNull();
    if (inlineGraph !== null) {
      expect(getComputedStyle(inlineGraph).blockSize).toBe('256px');
    }
    if (stageGraph !== null) {
      expect(getComputedStyle(stageGraph).blockSize).toBe('512px');
    }
  },
};

/** Full viewport-remainder `pane` height fact (`max(22.5rem, calc(100dvh - 18rem))`). */
export const PaneFill: Story = {
  render: () => <PlacedDemo height="pane" />,
  play: async ({ canvasElement }) => {
    const paneGraph = canvasElement.querySelector('.starci-graph[data-height="pane"]');
    expect(paneGraph).not.toBeNull();
    if (paneGraph !== null) {
      expect(Number.parseFloat(getComputedStyle(paneGraph).blockSize)).toBeGreaterThanOrEqual(360);
    }
  },
};

/** The frame of each node from `stepCardFrame(status, flash, facts)` (A21): the selected step, a dimmed step, a placeholder step and one with actions. */
const factNode = (
  id: string,
  y: number,
  facts: { readonly isSelected?: boolean; readonly isDimmed?: boolean; readonly isPlaceholder?: boolean },
  card: { readonly title: string; readonly subtitle: string; readonly withActions?: boolean },
): PlacedGraphNode => {
  const text = {
    title: card.title,
    subtitle: card.subtitle,
    ...(card.withActions === true ? { actions: STEP_ACTIONS } : {}),
  };
  const height = stepCardHeight(0, text);
  return {
    id,
    kind: 'step',
    position: { x: 140, y },
    width: STEP_CARD.width,
    height,
    render: () => (
      <div {...stepCardFrame(undefined, false, facts)} style={{ display: 'flex', boxSizing: 'border-box', inlineSize: STEP_CARD.width, blockSize: height }}>
        <StepPort port={{ id: 'in', side: 'NORTH' }} />
        <StepCard kind="action" {...text} />
        <StepPort port={{ id: 'out', side: 'SOUTH' }} />
      </div>
    ),
  };
};

const STEP_ACTIONS = [
  { id: 'edit', label: 'Sửa bước', source: HeroPencil, onPress: () => undefined },
  { id: 'remove', label: 'Xoá bước', source: HeroTrash, onPress: () => undefined },
] as const;

const FACT_NODES: readonly PlacedGraphNode[] = [
  factNode('receive', 70, { isSelected: true }, { title: 'Nhận đơn hàng', subtitle: 'Webhook · Shop API' }),
  factNode('check', 210, { isDimmed: true }, { title: 'Kiểm tra tồn kho', subtitle: 'Kho Quận 7' }),
  factNode('pick', 350, { isPlaceholder: true }, { title: 'Chọn bước tiếp theo', subtitle: 'Chưa thiết lập' }),
  factNode('notify', 510, {}, { title: 'Gửi tin xác nhận cho khách', subtitle: 'Zalo OA · khách', withActions: true }),
];

const FACT_EDGES: readonly PlacedGraphEdge[] = [
  { id: 'receive-check', source: 'receive', target: 'check', sourcePort: 'out', targetPort: 'in', render: () => <StepWire points={[{ x: 140, y: 100 }, { x: 140, y: 180 }]} run="taken" /> },
  { id: 'check-pick', source: 'check', target: 'pick', sourcePort: 'out', targetPort: 'in', render: () => <StepWire points={[{ x: 140, y: 240 }, { x: 140, y: 320 }]} /> },
];

/** Look at: the selected step has the accent line and ring; the dimmed one fades; the placeholder is dashed; the last carries two ghost action buttons before its footer edge. The reader list (visually hidden) names every step, keyed, the selected one current. */
export const StepFactsAndReader: Story = {
  render: () => (
    <PlacedGraph
      label="Luồng xử lý đơn hàng"
      nodes={FACT_NODES}
      edges={FACT_EDGES}
      height="stage"
      reader={{
        nodesLabel: 'Các bước',
        nodes: [
          { id: 'receive', text: 'Nhận đơn hàng, đang chọn', isCurrent: true },
          { id: 'check', text: 'Kiểm tra tồn kho' },
          { id: 'pick', text: 'Chọn bước tiếp theo, chưa thiết lập' },
          { id: 'notify', text: 'Gửi tin xác nhận cho khách' },
        ],
        edgesLabel: 'Các đường nối',
        edges: [
          { id: 'receive-check', text: 'Nhận đơn hàng tới Kiểm tra tồn kho' },
          { id: 'check-pick', text: 'Kiểm tra tồn kho tới Chọn bước tiếp theo' },
        ],
      }}
    />
  ),
  play: async ({ canvasElement }) => {
    const items = canvasElement.querySelectorAll('[data-component="PlacedGraphReader"] ol > li');
    expect(items.length).toBe(4);
    expect(canvasElement.querySelectorAll('[data-component="PlacedGraphReader"] [aria-current="step"]').length).toBe(1);
  },
};

/** A run that follows a step: the first view is the whole graph, fitted above the legend's own row; the camera moves only when the step changes. */
export const RunLegendFitted: Story = {
  render: () => (
    <PlacedGraph
      label="Run"
      nodes={SAMPLE_NODES}
      edges={SAMPLE_EDGES}
      height="panel"
      followId="receive"
      footer={<WireLegend label="Legend" items={[{ label: 'Taken', run: 'taken' }, { label: 'Not taken', run: 'untaken' }]} />}
    />
  ),
};

/** A pane graph a person works in: it takes the height left under its own top, and opens never under the readable zoom, on the selected step or the start. */
export const PaneUnderATallHead: Story = {
  render: () => (
    <G.Stack gap="section">
      <div style={{ blockSize: '24rem' }}><G.Text role="body">A tall page head stands here.</G.Text></div>
      <PlacedDemo height="pane" />
    </G.Stack>
  ),
};

/** A flow of `count` steps in one column, as an app places it. */
const flowOf = (count: number) => {
  const nodes: PlacedGraphNode[] = Array.from({ length: count }, (_, index) => ({
    id: `step-${index}`,
    kind: 'step',
    position: { x: 140, y: 80 + index * 160 },
    width: STEP_CARD.width,
    height: STEP_CARD.height,
    render: () => (
      <div>
        <StepPort port={{ id: 'in', side: 'NORTH' }} />
        <div {...stepCardFrame()}><StepCard kind="action" title={`Step ${index + 1}`} subtitle="Webhook · Shop API" /></div>
        <StepPort port={{ id: 'out', side: 'SOUTH' }} />
      </div>
    ),
  }));
  const edges: PlacedGraphEdge[] = Array.from({ length: count - 1 }, (_, index) => ({
    id: `wire-${index}`,
    source: `step-${index}`,
    target: `step-${index + 1}`,
    sourcePort: 'out',
    targetPort: 'in',
    render: () => <StepWire points={[{ x: 140, y: 80 + index * 160 + STEP_CARD.height / 2 }, { x: 140, y: 240 + index * 160 - STEP_CARD.height / 2 }]} run="untaken" />,
  }));
  return { nodes, edges };
};

/** A flow of five steps opens whole: the frame holds it at no less than the zoom a flow is read at. */
export const FlowOfFive: Story = {
  render: () => <PlacedGraph label="A flow of five steps" {...flowOf(5)} height="stage" />,
};

/** A flow of twenty steps opens at the zoom a flow is read at, on its start, and is panned: never shrunk until its words are lost. */
export const FlowOfTwenty: Story = {
  render: () => <PlacedGraph label="A flow of twenty steps" {...flowOf(20)} height="stage" />,
};

/** A frame that fills the room left in a scrolling pane: its last lines and zoom buttons stand clear of the pane's foot, and the pane does not scroll. */
export const RoomInAScrollingPane: Story = {
  render: () => (
    <div style={{ blockSize: 560, overflowY: 'auto', paddingBlockEnd: 24 }}>
      <PlacedGraph label="A flow that fills its pane" {...flowOf(5)} height="pane" />
    </div>
  ),
};

/** A tall flow opens at its frame's width, not shrunk towards its height: it starts at the top and is panned down. */
export const TallFlowAtItsWidth: Story = {
  render: () => (
    <PlacedGraph
      label="Order flow"
      height="panel"
      fitWidth
      nodes={SAMPLE_NODES.flatMap((node, index) => [0, 2, 4].map((turn) => ({ ...node, id: `${node.id}-${String(turn)}`, position: { x: 140, y: 80 + 160 * (turn + index) } })))}
      edges={[]}
    />
  ),
};
