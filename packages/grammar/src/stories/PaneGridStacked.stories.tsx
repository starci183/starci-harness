import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, waitFor } from 'storybook/test';
import * as G from '../common/index.js';

/**
 * PANE-GRID-STACKED (0.37.14): below the stacking breakpoint (48rem of the grid's own width) the panes stop owning their scroll and grow with their content, so the page scrolls
 * once; the aside is the first block of the well (before: each pane clipped its content and the well overlapped the aside's last lines).
 */
const meta: Meta = { title: 'Surfaces/Pane grid stacked' };
export default meta;
type Story = StoryObj;

const ASIDE_ROWS = Array.from({ length: 5 }, (_, i) => ({ id: `a${i}`, title: `Item ${i + 1}`, description: 'Description of the item sits on the second line' }));
const WELL_ROWS = Array.from({ length: 6 }, (_, i) => ({ id: `w${i}`, title: `Milestone ${i + 1}`, description: '0/3 tasks done', href: `#m${i}` }));

const Detail = () => (
  <G.PaneGrid label="Details" areas={{ base: ['aside', 'main'], wide: ['main aside'] }} columns={{ base: ['fill'], wide: ['fill', 'standard'] }}>
    <G.Pane area="aside" content="full" label="Info">
      <G.PaneSection>
        <G.Section kind="list" title="Repository" items={ASIDE_ROWS} empty={<G.EmptyNotice message="Empty" />} />
      </G.PaneSection>
    </G.Pane>
    <G.Pane area="main" label="Content">
      <G.PaneSection>
        <G.Section kind="list" title="Milestone" items={WELL_ROWS} empty={<G.EmptyNotice message="Empty" />} />
      </G.PaneSection>
    </G.Pane>
  </G.PaneGrid>
);

/** A head alone in its row beside a pane with none: Core draws no line between its panes, so none under this head; Offset Pop keeps its rule. */
export const LoneHead: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div style={{ blockSize: 480 }}>
      <G.Page chrome="panes" header={{ breadcrumbs: 'root', title: 'Notes' }}>
        <G.PaneGrid label="Notes" areas={{ base: ['list'], medium: ['list main'] }} columns={{ base: ['fill'], medium: ['standard', 'fill'] }}>
          <G.Pane area="list" content="full" label="List"><G.PaneSection align="center"><G.PaneHeader title="Notes" /></G.PaneSection><G.PaneSection><G.Text>One note</G.Text></G.PaneSection></G.Pane>
          <G.Pane area="main" content="full" label="Note"><G.PaneSection grow><G.EmptyNotice message="Pick a note to open" /></G.PaneSection></G.Pane>
        </G.PaneGrid>
      </G.Page>
    </div>
  ),
  play: async ({ canvasElement }) => {
    await waitFor(() => {
      const head = canvasElement.querySelector('.starci-core-pane-section[data-grammar-pane-head="lone"]:has(> .starci-core-pane-header)');
      if (head === null) throw new Error('no lone head');
      const line = getComputedStyle(head).borderBlockEndColor;
      const isCore = head.closest('[data-grammar-family]')?.getAttribute('data-grammar-family') === 'core';
      if (isCore) void expect(line).toBe('rgba(0, 0, 0, 0)');
      else void expect(line).not.toBe('rgba(0, 0, 0, 0)');
    });
  },
};

/** In a host of a fixed height, a grid narrower than 48rem (390 and 600 here; 768 and up lays the panes side by side) shows the aside first, whole, and the well below it: no pane clips, no overlap, and the host scrolls once. */
export const AsideThenWell: Story = {
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div data-width="390" style={{ inlineSize: 390, blockSize: 480, overflowY: 'auto' }}><Detail /></div>
      <div data-width="600" style={{ inlineSize: 600, blockSize: 480, overflowY: 'auto' }}><Detail /></div>
    </div>
  ),
};
