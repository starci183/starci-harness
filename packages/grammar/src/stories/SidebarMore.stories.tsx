import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { BellGlyph, BookGlyph, ChartGlyph, GroupGlyph, HomeGlyph, SettingsGlyph, UserGlyph } from './fixtures.js';

/**
 * THE "MORE" ITEM OF A SIDEBAR. A few main destinations stay in the rail; the rest stand behind one item after a separator. The item
 * carries the SUM of the counts inside it; while the current page is one of them, the item is current, its label is that page's name and its count is that
 * page's own (none when it has none), so the name and the count never speak of two things. Pressing it
 * opens a menu of the destinations in their groups, every row on the nav item box, each keeping its own count.
 */
const meta: Meta = { title: 'Navigation/Sidebar more (0.64.49)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const MAIN: ReadonlyArray<G.SidebarGroup> = [
  {
    id: 'main',
    items: [
      { id: 'office', label: 'Office', source: BellGlyph, badge: 4, badgeTone: 'danger' },
      { id: 'overview', label: 'Overview', source: HomeGlyph },
      { id: 'threads', label: 'Threads', source: ChartGlyph },
      { id: 'customers', label: 'Customers', source: GroupGlyph },
    ],
  },
];

const MORE: G.SidebarMore = {
  label: 'More',
  source: BookGlyph,
  groups: [
    { id: 'operate', label: 'Operate', items: [{ id: 'leads', label: 'Leads', source: UserGlyph }, { id: 'data', label: 'Data', source: ChartGlyph }] },
    { id: 'setup', label: 'Setup', items: [{ id: 'team', label: 'Team', source: GroupGlyph }, { id: 'providers', label: 'Connections', source: SettingsGlyph, badge: 3, badgeTone: 'danger' }] },
  ],
};

/** Two of the destinations behind "More" count something: 2 leads and 3 connections. */
const MORE_TWO: G.SidebarMore = { ...MORE, groups: MORE.groups.map((group) => ({ ...group, items: group.items.map((item) => (item.id === 'leads' ? { ...item, badge: 2 } : item)) })) };

const SidebarPreview = ({ isCollapsed, start, more = MORE }: { readonly isCollapsed: boolean; readonly start: string; readonly more?: G.SidebarMore }) => {
  const [selected, setSelected] = useState(start);
  return (
    <div style={{ width: isCollapsed ? undefined : '16rem', height: '30rem', display: 'flex' }}>
      <G.Sidebar label="Workspace" groups={MAIN} more={more} selectedKey={selected} isCollapsed={isCollapsed} onAction={setSelected} />
    </div>
  );
};

/** Expanded on a main page: "More" with the sum of the counts inside (3). */
export const Expanded: Story = { render: () => <SidebarPreview isCollapsed={false} start="overview" /> };

const moreOf = (root: HTMLElement) => {
  const trigger = root.querySelector('[data-grammar-sidebar-more-trigger="true"]');
  return { name: trigger?.getAttribute('aria-label'), count: trigger?.querySelector('[data-grammar-sidebar-badge="true"]')?.textContent };
};

/** The current page is inside the menu and has no count: the item reads "Data" alone, not the 3 of another page. */
export const CurrentInside: Story = {
  render: () => <SidebarPreview isCollapsed={false} start="data" />,
  play: async ({ canvasElement }) => { await expect(moreOf(canvasElement)).toEqual({ name: 'Data', count: undefined }); },
};

/** The current page is inside the menu and has a count of its own: the item reads "Leads" with its own 2, in its own tone, not the 5 of all. */
export const CurrentInsideWithCount: Story = {
  render: () => <SidebarPreview isCollapsed={false} start="leads" more={MORE_TWO} />,
  play: async ({ canvasElement }) => { await expect(moreOf(canvasElement)).toEqual({ name: 'Leads, 2', count: '2' }); },
};

/** The icon rail: the glyph with the sum as its count. */
export const IconRail: Story = { render: () => <SidebarPreview isCollapsed start="overview" /> };

/** The phone's header: the menu trigger leads the bar with the summed count and opens a left drawer of the same groups. */
export const PhoneHeaderDrawer: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
  render: () => {
    const [isOpen, setOpen] = useState(false);
    return (
      <>
        <G.TopBar
          brand={<span>Workspace</span>}
          menu={{ icon: <G.Icon source={BookGlyph} usage="control" />, openLabel: 'More', closeLabel: 'Close', isOpen, onOpenChange: setOpen, badge: 3, badgeTone: 'danger' }}
        />
        <G.Drawer title="More" closeLabel="Close" placement="left" bodyInset="none" isOpen={isOpen} onOpenChange={setOpen}>
          <G.Sidebar presentation="drawer" label="More" groups={MORE.groups} selectedKey="data" onAction={() => setOpen(false)} />
        </G.Drawer>
      </>
    );
  },
};

/** A destination behind "More" the person may not open: its lock ends the row and says why, as in the sidebar itself. */
const MORE_LONG: G.SidebarMore = {
  ...MORE,
  groups: ['operate', 'setup', 'admin'].map((group) => ({
    id: group,
    label: group,
    items: [1, 2, 3, 4].map((place) => ({
      id: `${group}-${String(place)}`,
      label: `Page ${String(place)}`,
      source: UserGlyph,
      ...(place === 2 ? { isDisabled: true, trailing: <G.Icon source={SettingsGlyph} usage="control" ariaLabel="You have no right to open this page" /> } : {}),
      ...(place === 3 ? { badge: 3 } : {}),
    })),
  })),
};

/** Twelve destinations behind "More": the menu stands beside the sidebar and covers none of it. */
export const LongMenuBeside: Story = { render: () => <SidebarPreview isCollapsed={false} start="overview" more={MORE_LONG} /> };
export const LongMenuBesideRail: Story = { render: () => <SidebarPreview isCollapsed start="overview" more={MORE_LONG} /> };
