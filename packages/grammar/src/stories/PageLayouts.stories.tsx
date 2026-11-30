import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/**
 * THE LAYOUT AND RESPONSIVE LAW. A page declares one frame type with `Page layout`. Every breakpoint belongs to Grammar (desktop from
 * 1280, tablet 768 to 1279, phone below 768); an app writes no media query. Resize the canvas (or use the viewport toolbar) to see each tier:
 * the page inset steps 32, 24, 12 (16 once the spacing scale has the step), a report keeps its cards in one column, a workspace grid shows one pane at a time on a phone.
 */
const meta: Meta = {
  title: 'Compositions/Page layouts',
  parameters: { grammar: { bleed: true } },
};
export default meta;
type Story = StoryObj;

const Card = ({ label }: { readonly label: string }) => (
  <G.SurfaceCard label={label}><G.Text>Cards of a report stack in one vertical column.</G.Text></G.SurfaceCard>
);

/** A: the report page. One white ground (0.64.18), one column of cards 24 apart (12 on a phone), page inset 32 / 24 / 12, content width at most 1280. */
export const ReportPage: Story = {
  render: () => (
    <G.Page layout="report" header={{ title: 'Overview' }}>
      <G.Stack gap="section">
        <Card label="Key figures" />
        <Card label="Recent runs" />
        <Card label="Connections" />
      </G.Stack>
    </G.Page>
  ),
};

/** B: the workspace page. A selection pane, the main pane and an aside split by dividers; a phone shows one pane at a time. */
export const WorkspacePage: Story = {
  render: () => (
    <G.Page chrome="panes" layout="workspace" header={{ title: 'Runs' }}>
      <G.PaneGrid label="Runs workspace" areas={['list main aside']}>
        <G.Pane area="list" label="Workflows" content="full"><G.PaneSection><G.Text>Selection pane</G.Text></G.PaneSection></G.Pane>
        <G.Pane area="main" label="Run" content="full"><G.PaneSection><G.Text>Main pane</G.Text></G.PaneSection></G.Pane>
        <G.Pane area="aside" label="Details" content="full"><G.PaneSection><G.Text>Aside</G.Text></G.PaneSection></G.Pane>
      </G.PaneGrid>
    </G.Page>
  ),
};

const stages: ReadonlyArray<G.BoardColumn> = [
  { id: 'new', title: 'New', count: 2, empty: 'No runs', items: [{ id: 'a', title: 'Import orders', description: 'Queued' }, { id: 'b', title: 'Sync stock', description: 'Queued' }] },
  { id: 'running', title: 'Running', count: 1, empty: 'No runs', items: [{ id: 'c', title: 'Send invoices', description: 'Step 2 of 4' }] },
  { id: 'done', title: 'Done', count: 0, empty: 'No runs', items: [] },
];

/**
 * Full white (0.64.18): every region stands on ONE white ground, in light and in dark. The rail, the main pane and its cards, the board's
 * columns and the aside are told apart by the dividers and the spacing only; no pane states `surface`, no column is tinted. Cards keep their
 * 1px edge; the neutral fill appears only as a hover or pressed state and on small marks (the count chips).
 */
export const FullWhite: Story = {
  render: () => (
    <G.Page chrome="panes" layout="workspace" header={{ title: 'Runs' }}>
      <G.PaneGrid label="Runs workspace" areas={['rail main aside']} columns={['standard', 'fill', 'standard']}>
        <G.Pane area="rail" label="Workflows" content="full">
          <G.PaneSection>
            <G.ListBox label="Workflows" items={[{ id: 'orders', label: 'Orders' }, { id: 'stock', label: 'Stock' }, { id: 'billing', label: 'Billing' }]} selectionMode="single" defaultSelectedIds={['orders']} />
          </G.PaneSection>
        </G.Pane>
        <G.Pane area="main" label="Runs">
          <G.PaneSection gap="section">
            <G.SurfaceCard label="Today"><G.Text>Three runs, one waiting for you.</G.Text></G.SurfaceCard>
            <G.Board label="Runs by stage" columns={stages} />
          </G.PaneSection>
        </G.Pane>
        <G.Pane area="aside" label="Details" content="full">
          <G.PaneSection><G.Text isStrong>Send invoices</G.Text><G.Text tone="muted">Step 2 of 4</G.Text></G.PaneSection>
        </G.Pane>
      </G.PaneGrid>
    </G.Page>
  ),
};

/**
 * A panes page reads like a report page (0.64.23, owner 2026-11-30 "sao chào buổi tối bị hẹp vậy"): the band (breadcrumb, title, tabs) keeps the page
 * inset (32 / 24 / 12), the first pane's content starts on the title's edge and the last pane's content ends at the page inset; between the panes the
 * pane inset (12) stays and the divider runs full height. A flush pane (a canvas) stays edge to edge. Compare with `ReportPage` at the same width.
 */
export const PanesLikeAPage: Story = {
  render: () => (
    <G.Page
      chrome="panes"
      layout="workspace"
      header={{ title: 'Chào buổi tối, Lan', tabs: { label: 'Tổng quan', selectedKey: 'today', items: [{ id: 'today', label: 'Hôm nay' }, { id: 'week', label: 'Tuần này' }] } }}
    >
      <G.PaneGrid label="Tổng quan" areas={['main aside']} columns={['fill', 'standard']}>
        <G.Pane area="main" label="Việc đang mở" scroll>
          <G.PaneSection gap="section">
            <Card label="Việc đang mở" />
            <Card label="Workflow hôm nay" />
          </G.PaneSection>
        </G.Pane>
        <G.Pane area="aside" label="Agent" content="full" scroll>
          <G.PaneSection><G.Text>Sales AI · Mở Agent →</G.Text></G.PaneSection>
        </G.Pane>
      </G.PaneGrid>
    </G.Page>
  ),
};
