import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/** A count of 0 is drawn on a section head and a card label as a muted "0", right after the label (0.37.8, owner: only PAGE tabs hide 0). A count is a trait, so it has no chip (chip.choose.repeat); only work waiting (`isAttention`) is one. */
const meta: Meta = { title: 'Surfaces/Section count zero' };
export default meta;
type Story = StoryObj;

export const ZeroCount: Story = {
  render: () => (
    <div style={{ width: 420, display: 'flex', flexDirection: 'column', gap: 24 }}>
      <G.Section kind="list" title="Needs attention" count={0} items={[]} empty={<G.EmptyNotice message="Nothing needs your attention" />} />
      <G.Section kind="list" title="Doctor results" fact="2 / 3 passed" items={[]} empty={<G.EmptyNotice message="No run yet" />} />
      <G.Section kind="list" title="Waiting for approval" count={2} isAttention items={[]} empty={<G.EmptyNotice message="Nothing to approve" />} />
      <G.Section kind="list" title="Orders" count={0} items={[]} empty={<G.EmptyNotice message="No orders yet" />} />
    </div>
  ),
};

const ROWS = Array.from({ length: 3 }, (_, i) => ({ id: `r${i}`, title: `Platform ${i + 1}`, description: '0/3 items proven', href: `#r${i}` }));

export const LabelWithCountAt390: Story = {
  name: 'Label with count or fact at 390',
  render: () => (
    <div data-host style={{ inlineSize: 390, display: 'flex', flexDirection: 'column', gap: 24 }}>
      <G.Section kind="list" title="Milestone" count={11} items={ROWS} empty={<G.EmptyNotice message="Empty" />} />
      <G.Section kind="list" title="Your projects" fact="2 running" items={ROWS} empty={<G.EmptyNotice message="Empty" />} />
      <G.Section kind="list" title="A very long group name to test truncating text at a narrow width" count={3} items={ROWS} empty={<G.EmptyNotice message="Empty" />} />
    </div>
  ),
};

LabelWithCountAt390.parameters = { ...{ grammar: { bleed: false } }, ...LabelWithCountAt390.parameters };
