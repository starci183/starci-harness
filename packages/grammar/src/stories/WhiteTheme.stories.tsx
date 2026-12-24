import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type CSSProperties } from 'react';
import * as G from '../common/index.js';

/**
 * THE WHITE-THEME FIXES (0.41.0). One page that shows every part the white-theme reshoot named: the page head sharing the body's start edge
 * (contexts/ui/structure/width/start-edge.yaml), an inline link (HeroUI's own: the foreground, no underline at rest), a list section (flat with its rows on the title's edge, the one look of 0.43.0, no
 * hook), the catalog toolbar as a flat `Section filter` row, the measures' empty track (`--starci-core-track`) and a
 * disabled commit with its reason. `Defaults` sets no hook; `White` sets the hooks on the root, as an app's brand.css sets them on `:root`.
 */
const meta: Meta = {
  title: 'Surfaces/White theme (0.41.0)',
  parameters: { grammar: { bleed: true } },
};
export default meta;
type Story = StoryObj;

const noop = () => undefined;

const ROWS: readonly G.SectionRow[] = [
  { id: 'a', title: 'Request lifecycle', description: 'Source: System Design module 1', onPress: noop },
  { id: 'b', title: 'Caching layers', description: 'Source: System Design module 2', onPress: noop },
  { id: 'c', title: 'Message queues', description: 'Source: System Design module 3', onPress: noop },
];

const LEVELS = [
  { id: 'all', label: 'All' },
  { id: 'basic', label: 'Basic' },
  { id: 'middle', label: 'Intermediate' },
  { id: 'advanced', label: 'Advanced' },
];

const Toolbar = () => {
  const [level, setLevel] = useState('all');
  return (
    <>
      <G.Tabs label="Level" kind="filter" selectedKey={level} onSelect={setLevel} items={LEVELS} />
      <G.SearchField label="Search topics" isLabelHidden placeholder="Search topics" clearLabel="Clear search" />
    </>
  );
};

const Body = () => (
  <G.Stack gap="section">
    <G.Text>
      No account yet? <G.Link href="#sign-up">Sign up</G.Link>, or <G.Link href="#forgot">reset a forgotten password</G.Link>. A link in a sentence is HeroUI's own: no underline until hovered.
    </G.Text>
    <G.Section title="Catalog" filter={<Toolbar />}>
      <G.Stack gap="section">
        <G.Section kind="list" title="Backend foundations" count={3} items={ROWS} empty={null} />
        <G.Section kind="list" title="Data stores" count={3} items={ROWS} empty={null} />
      </G.Stack>
    </G.Section>
    <G.Section title="Measures">
      <G.Stack gap="row">
        <G.Progress label="Course" value={0} valueText="0 of 12 lessons" />
        <G.Progress label="Course" value={35} valueText="4 of 12 lessons" />
        <G.Progress label="Setup" steps={{ total: 5, completed: 2 }} valueText="Step 2 of 5" />
        <G.Meter label="Storage" value={18} valueLabel="1.8 of 10 GB" />
        <G.Meter label="Checks" value={1} maxValue={4} segments={4} valueLabel="1 of 4" />
        <G.ProportionBar label="Time spent" parts={[{ id: 'read', label: 'Reading', value: 30 }]} empty={null} />
        <G.Progress label="Uploading" isIndeterminate />
      </G.Stack>
    </G.Section>
    <G.SurfaceCard label="Plan" kind="body">
      <G.Stack gap="row">
        <G.Text>A card: its corner is the surface role.</G.Text>
        <div data-story-disabled="true"><G.Button variant="primary" isDisabled disabledReason="Pick a plan first." onPress={noop}>Continue</G.Button></div>
      </G.Stack>
    </G.SurfaceCard>
  </G.Stack>
);

const PageView = () => (
  <G.Page header={{ title: 'Essentials', description: 'Every topic, by group.' }}>
    <Body />
  </G.Page>
);

/** No hook set: the default look. The page head's content takes the body's measure, so both start on one edge at every width. */
export const Defaults: Story = {
  render: () => <PageView />,
};

const WHITE_HOOKS = {
  '--surface-shadow': 'none',
  '--starci-core-tabs-indicator': 'var(--foreground)',
} as CSSProperties;

/** The white-theme hooks on the root: no card shadow and the foreground tab indicator; lists are flat with no hook. */
export const White: Story = {
  parameters: { grammar: { bleed: true, rootStyle: WHITE_HOOKS } },
  render: () => <PageView />,
};

const MEMBERS = [
  { id: 'a', name: 'Lan Nguyen', role: 'Owner' },
  { id: 'b', name: 'Minh Tran', role: 'Agent' },
  { id: 'c', name: 'Hoa Le', role: 'Agent' },
] as const;

type Member = G.DataTableRow & { readonly name: string; readonly role: string };

const columns: ReadonlyArray<G.DataTableColumn<Member>> = [
  { id: 'name', label: 'Member', isRowHeader: true, width: 'fill' },
  { id: 'role', label: 'Role', width: 'fit' },
  { id: 'actions', label: 'Actions', width: 'fit' },
];

const renderCell = (row: Member, columnId: string) => {
  if (columnId === 'name') return row.name;
  if (columnId === 'role') return row.role;
  return (
    <G.Cluster gap="inline" justify="end">
      <G.Button variant="border" isDisabled={row.role === 'Owner'} disabledReason="The owner cannot be disabled." onPress={noop}>Disable access</G.Button>
      <G.Button variant="danger" onPress={noop}>Remove</G.Button>
    </G.Cluster>
  );
};

const Portion = ({ title, children }: { readonly title: string; readonly children: string }) => (
  <G.Section title={title}><G.Text>{children}</G.Text></G.Section>
);

const FixesBody = () => (
  <G.Stack gap="section">
    <G.Section title="Pill select in a cluster">
      <G.Cluster gap="inline" align="center">
        <G.Select label="Channel" isLabelHidden appearance="pill" prefix="Channel:" options={[{ id: 'zalo', label: 'Zalo OA' }, { id: 'mail', label: 'Email' }]} defaultValue="zalo" />
        <G.Select label="Period" isLabelHidden appearance="pill" options={[{ id: '7', label: 'Last 7 days' }, { id: '30', label: 'Last 30 days' }]} defaultValue="7" />
        <G.Select label="Agent" isLabelHidden appearance="compact" options={[{ id: 'all', label: 'Every agent' }]} defaultValue="all" />
      </G.Cluster>
    </G.Section>
    <G.Grid kind="sections">
      <Portion title="People">The people who can act in this workspace.</Portion>
      <Portion title="Recent work">The latest decisions and their outcomes.</Portion>
      <Portion title="Connections">The services supplying current information.</Portion>
      <Portion title="Requests">Work waiting for an authorised person.</Portion>
    </G.Grid>
    <G.Section title="Disabled buttons">
      <G.Cluster gap="inline" align="center">
        <G.Button variant="primary" isDisabled disabledReason="Pick a plan first." onPress={noop}>Continue</G.Button>
        <G.Button variant="border" isDisabled onPress={noop}>Save draft</G.Button>
        <G.Button variant="border" isDisabled onPress={noop}>Export</G.Button>
        <G.Button variant="border" isDisabled onPress={noop}>Cancel</G.Button>
        <G.Button variant="danger" isDisabled onPress={noop}>Delete</G.Button>
        <G.Button variant="danger" isDisabled onPress={noop}>Delete permanently</G.Button>
      </G.Cluster>
    </G.Section>
    <G.Section title="Pending button">
      <G.Button variant="primary" isPending onPress={noop}>Saving</G.Button>
    </G.Section>
    <G.Section title="Members">
      <G.DataTable label="Members" columns={columns} rows={MEMBERS} renderCell={renderCell} emptyContent="No members yet." />
    </G.Section>
  </G.Stack>
);

const play: Story['play'] = async () => {
};

/** No hook set: the default look, the section columns without a divider. */
export const FixesDefaults: Story = { render: () => <FixesBody />, play };

const FIXES_HOOKS = {
  '--starci-core-grid-section-divider': '1px solid var(--border)',
} as CSSProperties;

/** The section divider hook on the root: a hairline between the two section columns at 80rem and up, none at 390. */
export const FixesWhite: Story = {
  parameters: { grammar: { bleed: false, rootStyle: FIXES_HOOKS } },
  render: () => <FixesBody />,
  play,
};

FixesDefaults.parameters = { ...{ grammar: { bleed: false } }, ...FixesDefaults.parameters };

FixesWhite.parameters = { ...{ grammar: { bleed: false } }, ...FixesWhite.parameters };
