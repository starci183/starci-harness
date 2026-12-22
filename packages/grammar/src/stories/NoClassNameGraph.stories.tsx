import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  ErdMap,
  FlowLegend,
  StepWire,
  type ErdMapProps,
  type FlowGraphProps,
  type FlowLegendProps,
  type FlowStepDrawerProps,
  type GraphCanvasProps,
  type GraphViewProps,
  type KnowledgeGraphProps,
  type KnowledgeLanesProps,
  type KnowledgeMapProps,
  type LoopNodeProps,
  type MermaidDiagramProps,
  type RoundStripProps,
  type SchemaMapProps,
  type StepBarProps,
  type StepCanvasProps,
  type StepCardProps,
  type StepJumpProps,
  type StepPortProps,
  type StepShapeProps,
  type StepWireProps,
  type WireLegendProps,
  type ZoomBarProps,
  shared,
} from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';

type AssertNoClassName<T> = 'className' extends keyof T ? never : true;

/**
 * Compile-time proof (Law 2 / A03-02): no exported Graph extension prop type
 * accepts a public `className` prop. If `className` is ever added back to any
 * of these types, `AssertNoClassName<T>` resolves to `never` and `tsc` fails.
 */
const GRAPH_NO_CLASS_NAME_PROOF: readonly [
  AssertNoClassName<GraphCanvasProps>,
  AssertNoClassName<FlowGraphProps>,
  AssertNoClassName<SchemaMapProps>,
  AssertNoClassName<ErdMapProps>,
  AssertNoClassName<KnowledgeMapProps>,
  AssertNoClassName<KnowledgeLanesProps>,
  AssertNoClassName<FlowLegendProps>,
  AssertNoClassName<StepWireProps>,
  AssertNoClassName<WireLegendProps>,
  AssertNoClassName<ZoomBarProps>,
  AssertNoClassName<FlowStepDrawerProps>,
  AssertNoClassName<StepCardProps>,
  AssertNoClassName<StepShapeProps>,
  AssertNoClassName<StepBarProps>,
  AssertNoClassName<LoopNodeProps>,
  AssertNoClassName<StepJumpProps>,
  AssertNoClassName<StepPortProps>,
  AssertNoClassName<StepCanvasProps>,
  AssertNoClassName<RoundStripProps>,
  AssertNoClassName<MermaidDiagramProps>,
  AssertNoClassName<GraphViewProps>,
  AssertNoClassName<KnowledgeGraphProps>,
  AssertNoClassName<shared.CanvasInput>,
] = [
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
];

const meta: Meta = {
  title: 'Contracts/Graph no className (A03-02)',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Proof: Story = {
  render: () => (
    <div>
      <p>
        Verified {GRAPH_NO_CLASS_NAME_PROOF.length} exported graph prop types omit public className.
      </p>
      <FlowLegend
        items={[
          { label: 'Event', kind: 'event' },
          { label: 'Action', kind: 'action' },
          { label: 'Done', status: 'done' },
        ]}
      />
      <svg width={200} height={48} viewBox="0 0 200 48" aria-label="Sample step wire">
        <StepWire
          points={[
            { x: 16, y: 24 },
            { x: 184, y: 24 },
          ]}
          tone="main"
          run="taken"
        />
      </svg>
    </div>
  ),
};

/** `ErdMap phoneHeight="content"`: on a phone the frame takes the height of the whole one-column drawing, so the page scrolls and no entity is cut. */
export const ErdPhoneContent: Story = {
  globals: { viewport: { value: 'phone375', isRotated: false } },
  render: () => (
    <ErdMap
      label="Data map"
      phoneHeight="content"
      entities={['Customer', 'Order', 'Product'].map((label) => ({ id: label, label, fields: [{ id: 'name', label: 'Name', type: 'Text' }, { id: 'ref', label: 'Customer', type: 'Text' }] }))}
      relations={[{ source: 'Order', field: 'ref', target: 'Customer' }]}
    />
  ),
};
