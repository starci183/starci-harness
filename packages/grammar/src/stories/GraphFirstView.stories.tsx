import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { FlowGraph, PlacedGraph, STEP_CARD, StepCard, stepCardFrame, StepPort, StepWire, type FlowNode, type FlowStatusLabels, type GraphEdge, type PlacedGraphNode } from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';

/**
 * THE FIRST VIEW OF A FLOW WITH BRANCHES ON BOTH SIDES. What to look at: the left branch is never cut. A flow that fits the frame stands whole in it, the zoom buttons over a step only
 * when there is no other room; one still wider opens at its first branch while its opening step is in view there, else on that step, and is panned.
 */
const meta: Meta = { title: 'Graph/First view', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const WORDS: FlowStatusLabels = { done: 'Xong', running: 'Đang chạy', wait: 'Đang chờ', error: 'Lỗi', skipped: 'Bỏ qua', todo: 'Chưa chạy' };

/** An opening step, `width` branches of `depth` steps each side by side, and a closing step. */
const branches = (width: number, depth: number): { readonly nodes: readonly FlowNode[]; readonly edges: readonly GraphEdge[] } => {
  const lanes = Array.from({ length: width }, (_, lane) => Array.from({ length: depth }, (_unused, step) => `b${String(lane)}-${String(step)}`));
  return {
    nodes: [
      { id: 'open', label: 'Mở phiếu mượn', kind: 'event' },
      ...lanes.flatMap((lane, index) => lane.map((id, step): FlowNode => ({ id, label: `Nhánh ${String(index + 1)}, bước ${String(step + 1)}`, kind: 'action' }))),
      { id: 'close', label: 'Đóng phiếu', kind: 'end' },
    ],
    edges: lanes.flatMap((lane) => [...lane, 'close'].map((id, step): GraphEdge => ({ source: step === 0 ? 'open' : lane[step - 1] ?? 'open', target: id }))),
  };
};

const Frame = ({ children }: { readonly children: ReactNode }) => <div style={{ blockSize: 560, maxInlineSize: 1080 }}>{children}</div>;

const Flow = ({ width, depth }: { readonly width: number; readonly depth: number }) => (
  <Frame><FlowGraph label={`${String(width)} nhánh`} {...branches(width, depth)} statusLabels={WORDS} skippedLabel="Bỏ qua" height="frame" /></Frame>
);

export const TwoBranches: Story = { render: () => <Flow width={2} depth={5} /> };
export const ThreeBranches: Story = { render: () => <Flow width={3} depth={5} /> };
export const FourBranches: Story = { render: () => <Flow width={4} depth={5} /> };
export const FiveBranches: Story = { render: () => <Flow width={5} depth={5} /> };

const placed = (id: string, x: number, y: number): PlacedGraphNode => ({
  id, kind: 'step', position: { x, y }, width: STEP_CARD.width, height: STEP_CARD.height,
  render: () => <div><StepPort port={{ id: 'in', side: 'NORTH' }} /><div {...stepCardFrame()}><StepCard kind="action" title={id} subtitle="Phiếu mượn" /></div><StepPort port={{ id: 'out', side: 'SOUTH' }} /></div>,
});

/** The same flow placed by its caller, its spine off the middle: one branch on the left, `right` on the right. */
const Placed = ({ right }: { readonly right: number }) => {
  const step = STEP_CARD.width + 48;
  const nodes = [placed('Mở phiếu', 0, 0), ...Array.from({ length: right + 2 }, (_, lane) => Array.from({ length: 5 }, (_unused, row) => placed(`Nhánh ${String(lane + 1)}, bước ${String(row + 1)}`, (lane - 1) * step, (row + 1) * 140))).flat()];
  return <Frame><PlacedGraph label="Luồng đặt sẵn" height="frame" nodes={nodes} edges={[{ id: 'open', source: 'Mở phiếu', target: 'Nhánh 2, bước 1', sourcePort: 'out', targetPort: 'in', render: () => <StepWire points={[{ x: 0, y: STEP_CARD.height / 2 }, { x: 0, y: 140 - STEP_CARD.height / 2 }]} run="taken" /> }]} /></Frame>;
};

export const PlacedLeftBranch: Story = { render: () => <Placed right={1} /> };
export const PlacedWide: Story = { render: () => <Placed right={3} /> };
