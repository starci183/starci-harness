import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { GRAPH_VIEW_DEFAULT_SETTINGS, KnowledgeGraph, type GraphViewSettings } from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';
import { SAMPLE_BOUNDS, SAMPLE_EDGES, SAMPLE_NODES } from './knowledgeGraphSample.js';
import { GRAPH_LABELS, KNOWLEDGE_BOUNDS, KNOWLEDGE_EDGES, KNOWLEDGE_NODES, LOCAL_BOUNDS, LOCAL_EDGES, LOCAL_NODES } from './vaultFixtures.js';

/**
 * KNOWLEDGE GRAPH (0.64.46), the core's graph ext on the step graphs' xyflow canvas. The server lays the graph out and sizes every box by the box
 * rule (`KNOWLEDGE_GRAPH_BOX`: note card 32 tall, chips 28); the canvas draws each node exactly at its box: a note a card (round 20 file IconTile,
 * the title on one line or two, cut past that, whole in a tooltip), a record a soft success chip, a file a neutral soft chip; the open note the accent ring,
 * a failed note the danger pair. Links are floating lines ending on the borders. Hover dims all but the neighbours; nodes never drag. The
 * settings open in a popover from the top end button; `compact` is the side panel's local graph.
 */
const meta: Meta = { title: 'Vault/Knowledge graph (0.64.46)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

export const Full: Story = {
  render: () => {
    const [settings, setSettings] = useState<GraphViewSettings>({ ...GRAPH_VIEW_DEFAULT_SETTINGS, groups: [{ query: 'path:Nhân sự', colour: 'info' }, { query: 'tag:khach-hang', colour: 'warning' }] });
    const [opened, setOpened] = useState('none');
    return (
      <>
        <div style={{ height: '36rem' }}>
          <KnowledgeGraph nodes={KNOWLEDGE_NODES} edges={KNOWLEDGE_EDGES} bounds={KNOWLEDGE_BOUNDS} labels={{ ...GRAPH_LABELS, minimap: 'Bản đồ thu nhỏ' }} settings={settings} onSettingsChange={setSettings} onOpen={(node) => setOpened(node.label)} />
        </div>
        <p role="status">Mở: {opened} · cỡ nút {settings.nodeSize} · lực đẩy {settings.repel} · khoảng cách {settings.linkDistance} · hướng tâm {settings.centre}</p>
      </>
    );
  },
};

export const Arrows: Story = {
  render: () => (
    <div style={{ height: '36rem' }}>
      <KnowledgeGraph nodes={KNOWLEDGE_NODES} edges={KNOWLEDGE_EDGES} bounds={KNOWLEDGE_BOUNDS} labels={GRAPH_LABELS} settings={{ ...GRAPH_VIEW_DEFAULT_SETTINGS, showArrows: true }} />
    </div>
  ),
};

export const Compact: Story = {
  render: () => (
    <div style={{ width: '20rem' }}>
      <KnowledgeGraph compact nodes={LOCAL_NODES} edges={LOCAL_EDGES} bounds={LOCAL_BOUNDS} labels={GRAPH_LABELS} />
    </div>
  ),
};

/**
 * 0.64.53: the Hiền Mai Spa brain at real size. The fit never goes under 90%: on a pane narrower than the graph (a phone) the open note stands in the middle and the rest
 * is panned to; titles stay 13 to 14px.
 */
export const HienMaiSpa: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div style={{ height: '100vh' }}>
      <KnowledgeGraph nodes={SAMPLE_NODES} edges={SAMPLE_EDGES} bounds={SAMPLE_BOUNDS} labels={{ ...GRAPH_LABELS, minimap: 'Bản đồ thu nhỏ' }} />
    </div>
  ),
};

/** A phone: the whole graph is in view with every name; the boxes keep their size and are drawn closer, never shrunk under reading size. */
export const Phone: Story = {
  globals: { viewport: { value: 'phone375', isRotated: false } },
  render: () => (
    <div style={{ height: '28rem' }}>
      <KnowledgeGraph nodes={LOCAL_NODES} edges={LOCAL_EDGES} bounds={LOCAL_BOUNDS} labels={GRAPH_LABELS} />
    </div>
  ),
};

/** Boxes too narrow for their titles: each title takes two lines, its box grows with it and no two boxes meet. Look at it on a phone and wide. */
export const LongTitles: Story = {
  render: () => (
    <div style={{ height: '32rem' }}>
      <KnowledgeGraph
        labels={GRAPH_LABELS}
        bounds={{ left: 0, top: 0, width: 420, height: 160 }}
        nodes={[
          { id: 'price', kind: 'note', label: 'Bảng giá dịch vụ chăm sóc da 2026', x: 210, y: 80, width: 128, height: 32, isCurrent: true },
          { id: 'policy', kind: 'note', label: 'Chính sách đổi lịch và hoàn cọc', x: 70, y: 24, width: 128, height: 32 },
          { id: 'faq', kind: 'record', label: 'Hỏi đáp sau liệu trình', x: 350, y: 24, width: 112, height: 28 },
          { id: 'hours', kind: 'file', label: 'Lịch làm việc tháng 12.xlsx', x: 210, y: 122, width: 112, height: 28 },
        ]}
        edges={[{ source: 'price', target: 'policy' }, { source: 'price', target: 'faq' }, { source: 'price', target: 'hours' }]}
      />
    </div>
  ),
};

/** The node size at its ends: every card is scaled as one piece, with its press area, and no two cards meet. Look at it on a phone and wide. */
export const NodeSize: StoryObj<{ nodeSize: number }> = {
  args: { nodeSize: 2 },
  argTypes: { nodeSize: { control: { type: 'range', min: 0.5, max: 2, step: 0.1 } } },
  render: ({ nodeSize }) => (
    <div style={{ height: '36rem' }}>
      <KnowledgeGraph nodes={KNOWLEDGE_NODES} edges={KNOWLEDGE_EDGES} bounds={KNOWLEDGE_BOUNDS} labels={GRAPH_LABELS} settings={{ ...GRAPH_VIEW_DEFAULT_SETTINGS, nodeSize }} />
    </div>
  ),
};
