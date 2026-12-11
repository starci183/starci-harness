import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Compositions/Page sub tabs' };
export default meta;
type Story = StoryObj;

const pageTabs: ReadonlyArray<G.TabItem> = [
  { id: 'overview', label: 'Overview' },
  { id: 'channels', label: 'Channels' },
  { id: 'billing', label: 'Billing' },
];
const regions: ReadonlyArray<G.TabItem> = [
  { id: 'all', label: 'All regions' },
  { id: 'hanoi', label: 'Hanoi', count: 5 },
  { id: 'saigon', label: 'Ho Chi Minh City', count: 6 },
];

/** The header's tab tuple (owner 2026-12-02): `[views]` or `[views, filter]`; row 2 is drawn compact on the toolbar tier, its `end` pushed right. */
const Demo = ({ rows }: { readonly rows: 1 | 2 }) => {
  const [tab, setTab] = useState('channels');
  const [region, setRegion] = useState('all');
  const views: G.ViewTabsRow = { label: 'Workspace views', items: pageTabs, selectedKey: tab, onSelect: setTab };
  const filter: G.FilterTabsRow = { kind: 'filter', label: 'Regions', items: regions, selectedKey: region, onSelect: setRegion, end: <G.Button variant="border">Add region</G.Button> };
  return (
    <G.Page
      header={{
        title: 'Workspace',
        description: 'Channels by region.',
        actions: <G.Button variant="primary">Add channel</G.Button>,
        tabs: rows === 1 ? [views] : [views, filter],
      }}
    >
      <G.Text>{`${pageTabs.find((item) => item.id === tab)?.label} / ${regions.find((item) => item.id === region)?.label}`}</G.Text>
    </G.Page>
  );
};

/** One row: the views flush on the band's one line. */
export const OneRow: Story = { render: () => <Demo rows={1} /> };
/** Two rows: the views on their line, the region filter compact on the toolbar tier with its command at the end, one closing hairline. */
export const TwoRows: Story = { render: () => <Demo rows={2} /> };
export const TwoRowsDark: Story = { globals: { grammarTheme: 'dark' }, render: () => <Demo rows={2} /> };

/**
 * A page outside the tab set (0.64.67): `selectedKey: null` on row 1. The page (a profile) shares the section's header and shows its tabs, but is none
 * of them: no tab is selected (no underline, none `aria-selected`), the strip still works, and choosing a tab selects it.
 */
const OutsideDemo = () => {
  const [tab, setTab] = useState<string | null>(null);
  const views: G.ViewTabsRow = { label: 'Workspace views', items: pageTabs, selectedKey: tab, onSelect: setTab };
  return (
    <G.Page header={{ title: tab === null ? 'Your profile' : 'Workspace', description: tab === null ? 'A page outside the tabs.' : 'Channels by region.', tabs: [views] }}>
      <G.Text>{tab === null ? 'No tab is selected.' : `${pageTabs.find((item) => item.id === tab)?.label} is selected.`}</G.Text>
    </G.Page>
  );
};

export const NoTabSelected: Story = { render: () => <OutsideDemo /> };
export const NoTabSelectedDark: Story = { globals: { grammarTheme: 'dark' }, render: () => <OutsideDemo /> };
