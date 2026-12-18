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
  type GraphCamera,
  type GraphHeight,
  type PlacedGraphEdge,
  type PlacedGraphNode,
} from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';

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
        <StepCard kind="action" kindLabel="Action" title="Receive order" subtitle="Webhook · Shop API" status={{ state: 'done', label: 'Done · 120ms' }} />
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
        <StepCard kind="ai" kindLabel="AI" title="Route shipment" subtitle="Carrier scoring" status={{ state: 'running', label: 'Running' }} />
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
          { x: 140, y: 128 },
          { x: 140, y: 192 },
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
