import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { RIBBON, RIBBON_BOTTOM } from './vaultFixtures.js';
import * as E from '../core/ext/recharts/index.js';
import { noop } from './fixtures.js';

/**
 * Ribbon: vertical vault action rail with top and bottom glyph groups, active state,
 * end-placed tooltips, and inert region loading (`withRegionInert`).
 */
const meta: Meta = {
  title: 'Vault/Ribbon',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

export const Interactive: Story = {
  render: () => {
    const [active, setActive] = useState('files');
    return (
      <div style={{ height: '24rem', width: '3.5rem', border: '1px solid var(--separator)', borderRadius: 'var(--grammar-radius-surface)', overflow: 'hidden' }}>
        <G.Ribbon
          label="Thanh công cụ"
          items={RIBBON}
          bottomItems={RIBBON_BOTTOM}
          activeId={active}
          onSelect={setActive}
        />
      </div>
    );
  },
};

export const Loading: Story = {
  render: () => (
    <G.Section title="Thanh công cụ đang tải" isLoading>
      <div style={{ height: '20rem', width: '3.5rem', border: '1px solid var(--separator)', borderRadius: 'var(--grammar-radius-surface)', overflow: 'hidden' }}>
        <G.Ribbon
          label="Thanh công cụ"
          items={RIBBON}
          bottomItems={RIBBON_BOTTOM}
          activeId="files"
          onSelect={() => undefined}
        />
      </div>
    </G.Section>
  ),
};

/**
 * The white ground: a card is one object (an agent, a provider, an approval) with a 1px edge and no shadow, and a collection (a table, a ribbon of figures, a list) stands flat
 * in a `Section` with no card around it. `ObjectCard` shows the cards, `SectionFilterTable` the head, the filter row, the table and its pager, `FiguresRibbon` the figures
 * above a list and `SelectedRow` a selected table row beside a list.
 */
/** A figure's trend chart: the ext Sparkline (core takes the drawn chart, never its numbers). */
const trend = (label: string, values: readonly number[]) => (
  <E.Sparkline ariaLabel={label} data={values.map((value, week) => ({ week, value }))} xKey="week" yKey="value" />
);

/* ---------- a figures ribbon above a list ---------- */

const MONTH_FIGURES: readonly G.Figure[] = [
  { id: 'revenue', term: 'Revenue', value: '48.2M', unit: 'VND', meta: '12% vs last month', trend: 'up', trendChart: trend('Revenue, last weeks', [12, 14, 13, 18, 17, 22, 21, 27, 25, 31]) },
  { id: 'orders', term: 'Orders', value: 310, meta: 'Same as last month', trend: 'flat' },
  { id: 'refunds', term: 'Refund rate', value: '4.6', unit: '%', meta: '1.2 pt vs last month', trend: 'up', trendSense: 'lower-is-better' },
  { id: 'overdue', term: 'Overdue invoices', value: 7, meta: 'Oldest 18 days' },
];

const ATTENTION: readonly G.SectionRow[] = [
  { id: 'a1', title: 'Refund for DH-1042', description: 'Waiting for your approval', meta: { text: '12 min' }, onPress: noop },
  { id: 'a2', title: 'Invoice HD-2044 is overdue', description: 'Pham Quoc Bao, 5,900,000 VND', meta: { text: 'Overdue 18 days', tone: 'danger' }, onPress: noop },
  { id: 'a3', title: 'Zalo OA needs to be reconnected', description: 'The token expires tomorrow', meta: { text: '1 day' }, onPress: noop },
];

/** The figures stand as a ribbon between two hairlines, one with a trend line, one whose rise is bad news (the danger tone), above a short list. */
export const FiguresRibbon: Story = {
  render: () => (
    <G.Stack gap="region">
      <G.Section kind="figures" title="This month" items={MONTH_FIGURES} />
      <G.Section
        kind="list"
        title="Needs attention"
        count={ATTENTION.length}
        isAttention
        action={<G.Link variant="head" href="#all">View all</G.Link>}
        items={ATTENTION}
        empty={<G.EmptyNotice message="Nothing needs your attention." />}
      />
    </G.Stack>
  ),
};

FiguresRibbon.parameters = { ...{ layout: 'padded' }, ...FiguresRibbon.parameters };
