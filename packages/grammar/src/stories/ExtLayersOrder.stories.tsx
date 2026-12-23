import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import * as G from '../common/index.js';
import { FlowGraph, type FlowNode, type FlowStatusLabels, type GraphEdge } from '../core/ext/graph/index.js';
import '../core/ext/graph/styles.css';

/**
 * Extension cascade layer order (A04):
 * - All 9 graph stylesheets live in `@layer starci-grammar-ext`.
 * - The single `@layer` order statement in `common/styles.css` (mirrored in `core/theme.css` and `offset-pop/theme.css`)
 *   places `starci-ai-chat`, `starci-markdown`, and `starci-grammar-ext` before the family layers
 *   `starci-grammar-core` and `starci-grammar-offset-pop`, so family rules always beat extension rules regardless of specificity.
 * - The tone variables of `core/ext/graph/styles.css` are scoped to the graph's own classes, so they never leak to non-graph elements.
 */
const meta: Meta = {
  title: 'Graph/Extension layers order',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

const WORDS: FlowStatusLabels = {
  done: 'Done',
  running: 'Running',
  wait: 'Waiting',
  error: 'Error',
  skipped: 'Skipped',
  todo: 'Queued',
};

const NODES: readonly FlowNode[] = [
  { id: 'receive', label: 'Receive order', kind: 'event', status: 'done' },
  { id: 'verify', label: 'Verify stock', kind: 'action', status: 'running' },
  { id: 'dispatch', label: 'Dispatch parcel', kind: 'end' },
];

const EDGES: readonly GraphEdge[] = [
  { source: 'receive', target: 'verify' },
  { source: 'verify', target: 'dispatch' },
];

const LAYER_ORDER_PROBE_CSS = `
@layer starci-grammar-ext {
  [data-ext-layer-probe="true"][data-ext-layer-probe="true"] {
    --ext-layer-winner: ext;
  }
}
@layer starci-ai-chat {
  [data-ext-layer-probe="true"][data-ext-layer-probe="true"] {
    --chat-layer-winner: chat;
  }
}
@layer starci-markdown {
  [data-ext-layer-probe="true"][data-ext-layer-probe="true"] {
    --md-layer-winner: markdown;
  }
}
@layer starci-grammar-core {
  [data-ext-layer-probe="true"] {
    --ext-layer-winner: family;
    --chat-layer-winner: family;
    --md-layer-winner: family;
  }
}
@layer starci-grammar-offset-pop {
  [data-ext-layer-probe="true"] {
    --ext-layer-winner: family;
    --chat-layer-winner: family;
    --md-layer-winner: family;
  }
}
`;

/** Family-layer rules beat `starci-grammar-ext`, `starci-ai-chat`, and `starci-markdown` even at lower specificity, and the graph's tone variables stay inside `.starci-graph`. */
export const FamilyBeatsExtensionLayer: Story = {
  render: () => (
    <G.Stack gap="section">
      <style>{LAYER_ORDER_PROBE_CSS}</style>
      <div style={{ maxInlineSize: 960 }}>
        <FlowGraph
          label="Order fulfillment flow"
          nodes={NODES}
          edges={EDGES}
          statusLabels={WORDS}
          skippedLabel="Skipped"
          legend={[{ label: 'Next step', edge: 'ok' }, { label: 'Action', kind: 'action' }]}
          height="content"
        />
      </div>
      <G.SurfaceCard label="Cascade probe beside graph">
        <G.Stack gap="row">
          <G.Text>
            Family layers sit after extension layers in the single layer order declaration, so Core and Offset Pop rules win over extension styles.
          </G.Text>
          <div data-ext-layer-probe="true" data-outside-tile-probe="true" data-tile-tone="accent">
            <G.Cluster gap="inline">
              <G.Button variant="primary">Confirm order</G.Button>
              <G.Badge tone="info">Layered</G.Badge>
            </G.Cluster>
          </div>
        </G.Stack>
      </G.SurfaceCard>
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const probe = canvasElement.querySelector('[data-ext-layer-probe="true"]');
    expect(probe).not.toBeNull();
    if (probe !== null) {
      const style = getComputedStyle(probe);
      expect(style.getPropertyValue('--ext-layer-winner').trim()).toBe('family');
      expect(style.getPropertyValue('--chat-layer-winner').trim()).toBe('family');
      expect(style.getPropertyValue('--md-layer-winner').trim()).toBe('family');
      expect(style.getPropertyValue('--_graph-tone').trim()).toBe('');
    }
    // The nodes come once the graph is laid out.
    const graphNode = await waitFor(() => {
      const found = canvasElement.querySelector('.starci-graph .starci-graph-node');
      if (found === null) throw new Error('The graph has not drawn');
      return found;
    });
    expect(getComputedStyle(graphNode).getPropertyValue('--_graph-tone').trim()).not.toBe('');
    // A tile's tone is the IconTile's own (A14-01): the graph stamps none.
    expect(canvasElement.querySelectorAll('.starci-graph [data-tile-tone]').length).toBe(0);
  },
};
