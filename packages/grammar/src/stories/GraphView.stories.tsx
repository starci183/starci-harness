import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { GRAPH_VIEW_DEFAULT_SETTINGS, GraphView, type GraphViewSettings } from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';
import { GRAPH_BOUNDS, GRAPH_EDGES, GRAPH_LABELS, GRAPH_NODES } from './vaultFixtures.js';

/**
 * GRAPH VIEW (0.64.43), the core's graph ext. The graph of a vault's notes at the places the server gave: a note a neutral circle (the open
 * one accent), a record a success square, a file a small square, a failed note danger; labels under the nodes; solid links stopping at the
 * edges. Wheel or pinch zooms, a drag on the ground pans, the fit button fits; pointing at a node dims the rest; dragging a node pins it (a
 * double click puts it back); a press opens it. The settings panel (top end) filters, colours groups (`path:Dịch vụ`, `tag:gia`), shows labels
 * and arrows, and reports size and forces for the server to lay out again. `compact` is the local graph of a side panel.
 */
const meta: Meta = { title: 'Vault/Graph view (0.64.43)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

export const Full: Story = {
  render: () => {
    const [settings, setSettings] = useState<GraphViewSettings>({ ...GRAPH_VIEW_DEFAULT_SETTINGS, groups: [{ query: 'path:Dịch vụ', colour: 'info' }, { query: 'tag:khach-hang', colour: 'warning' }] });
    const [opened, setOpened] = useState('none');
    return (
      <>
        <div style={{ height: '30rem', border: '1px solid var(--separator)' }}>
          <GraphView nodes={GRAPH_NODES} edges={GRAPH_EDGES} bounds={GRAPH_BOUNDS} labels={GRAPH_LABELS} settings={settings} onSettingsChange={setSettings} onOpen={(node) => setOpened(node.label)} />
        </div>
        <p role="status">Mở: {opened} · cỡ nút {settings.nodeSize} · lực đẩy {settings.repel} · khoảng cách {settings.linkDistance} · hướng tâm {settings.centre}</p>
      </>
    );
  },
};

export const Compact: Story = {
  render: () => (
    <div style={{ width: '18rem' }}>
      <GraphView compact nodes={GRAPH_NODES.slice(0, 6)} edges={GRAPH_EDGES} bounds={GRAPH_BOUNDS} labels={GRAPH_LABELS} />
    </div>
  ),
};

/** The node size at its ends: each mark is scaled, with its press area, and its label stays under its rim. Look at it on a phone and wide. */
export const NodeSize: StoryObj<{ nodeSize: number }> = {
  args: { nodeSize: 2 },
  argTypes: { nodeSize: { control: { type: 'range', min: 0.5, max: 2, step: 0.1 } } },
  render: ({ nodeSize }) => (
    <div style={{ height: '30rem' }}>
      <GraphView nodes={GRAPH_NODES} edges={GRAPH_EDGES} bounds={GRAPH_BOUNDS} labels={GRAPH_LABELS} settings={{ ...GRAPH_VIEW_DEFAULT_SETTINGS, nodeSize }} />
    </div>
  ),
};
