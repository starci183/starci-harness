import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { BellGlyph, BookGlyph, ChartGlyph, GroupGlyph, HomeGlyph, SettingsGlyph, UserGlyph } from './fixtures.js';

/**
 * THE "MORE" ITEM OF A SIDEBAR (0.64.49). A few main destinations stay in the rail; the rest stand behind one item after a separator. The item
 * carries the SUM of the counts inside it; while the current page is one of them, the item is current and its label is that page's name. Pressing it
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

const SidebarPreview = ({ isCollapsed, start }: { readonly isCollapsed: boolean; readonly start: string }) => {
  const [selected, setSelected] = useState(start);
  return (
    <div style={{ width: isCollapsed ? undefined : '16rem', height: '30rem', display: 'flex' }}>
      <G.Sidebar label="Workspace" groups={MAIN} more={MORE} selectedKey={selected} isCollapsed={isCollapsed} onAction={setSelected} />
    </div>
  );
};

/** Expanded on a main page: "More" with the sum of the counts inside (3). */
export const Expanded: Story = { render: () => <SidebarPreview isCollapsed={false} start="overview" /> };

/** The current page is inside the menu: the item is current and reads "Data". */
export const CurrentInside: Story = { render: () => <SidebarPreview isCollapsed={false} start="data" /> };

/** The icon rail: the glyph with the sum as its count. */
export const IconRail: Story = { render: () => <SidebarPreview isCollapsed start="overview" /> };

/** The phone's header (0.64.52): the menu trigger leads the bar with the summed count and opens a left drawer of the same groups. */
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
