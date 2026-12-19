import type { Meta, StoryObj } from '@storybook/react-vite';
import { useRef, useState } from 'react';
import * as G from '../common/index.js';

/**
 * PUBLIC HANDLES FOR A PRODUCT DEMO (0.64.80). Where an app, a reel or a landing once reached into Grammar's own classes (`.starci-core-page`, `.starci-core-board-cards`, `.starci-core-dialog`,
 * `.starci-core-list-row-actions`, `.starci-core-footer-*`, `.starci-core-reveal`), each need has an option now, and the page never names a Grammar class:
 * `Page fill="container"`, `boardCardOf` and `BoardCardGhost`, `ListRowData.actionsInert`, `Dialog presentation="inline"`, `Footer columns | brandPlacement | linkTone` and `Reveal finishBy`.
 */
const meta: Meta = { title: 'Compositions/Demo handles (0.64.80)', parameters: { grammar: { bleed: true } } };
export default meta;
type Story = StoryObj;

const Frame = ({ children }: { readonly children: React.ReactNode }) => (
  <div style={{ position: 'relative', width: 'min(100%, 56rem)', height: '24rem', margin: '1rem auto', border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden' }}>{children}</div>
);

/** A panes page inside a bounded 24rem frame fills the frame, not the window: `fill="container"` takes the parent's height and the compact `1.5rem` page inset (`--grammar-inset-open`) on both the header band and outer panes, with no viewport measure and no 28rem floor. */
export const PageFillsItsFrame: Story = {
  render: () => (
    <Frame>
      <G.Page
        chrome="panes"
        fill="container"
        header={{
          title: 'Workspace inbox and approvals',
          breadcrumbs: { label: 'Breadcrumb', items: [{ id: 'shop', label: 'Hakuen Matcha House', href: '#shop' }, { id: 'chat', label: 'Team chat' }] },
        }}
      >
        <G.PaneGrid label="Chat" areas={['list main']} columns={['list', 'fill']}>
          <G.Pane area="list" label="Rooms">
            <G.PaneSection><G.Text>Operations &amp; supplier rooms</G.Text></G.PaneSection>
          </G.Pane>
          <G.Pane area="main" label="Thread">
            <G.PaneSection><G.Text>The header band and outer panes share the compact container inset inside the frame.</G.Text></G.PaneSection>
          </G.Pane>
        </G.PaneGrid>
      </G.Page>
    </Frame>
  ),
};

const lead: G.ListRowData = { id: 'chi-lan', title: 'Chi Lan', description: 'Wants a quote for 20 boxes', leading: { avatar: { name: 'Chi Lan' } }, action: { label: 'Call', press: () => undefined }, actionPlacement: 'foot' };

/** The Board card is found by `boardCardOf(root, id)` (the column and the row id are its documented attributes); a copy of it is drawn with `BoardCardGhost` (from data) or `boardCardGhostHtml` (from the node). */
export const BoardCardAndGhost: Story = {
  render: () => {
    const root = useRef<HTMLDivElement | null>(null);
    const [rect, setRect] = useState('press the button to read the card');
    return (
      <div ref={root} style={{ display: 'grid', gap: 16, padding: 16 }}>
        <G.Board label="Pipeline" columns={[{ id: 'new', title: 'New', count: 1, items: [lead], empty: 'None' }, { id: 'won', title: 'Won', items: [], empty: 'Nothing yet' }]} />
        <G.Button variant="border" onPress={() => { const card = root.current === null ? null : G.boardCardOf(root.current, 'chi-lan'); setRect(card === null ? 'no card' : `${String(Math.round(card.getBoundingClientRect().width))} px wide`); }}>Read the card</G.Button>
        <G.Text tone="muted">{rect}</G.Text>
        <div style={{ width: '18rem', transform: 'rotate(2deg)' }}><G.BoardCardGhost row={lead} /></div>
      </div>
    );
  },
};

/** `actionsInert`: the command is drawn, not pressed (a picture of a row). Over the pressable row it is a mark: a press goes to the row. The chevron-only end of a pressable row never takes a press. */
export const InertRowActions: Story = {
  render: () => (
    <G.Section
      kind="list"
      title="Menu"
      empty="None"
      items={[
        { id: 'a', title: 'Start with NIVO', href: '#start' },
        { id: 'b', title: 'Billing', description: 'Plan and invoices', href: '#billing', action: { label: 'Manage', press: () => undefined }, actionsInert: true },
      ]}
    />
  ),
};

/** `presentation="inline"`: the dialog's look in place, with no backdrop, portal or trap, for a demo frame. */
export const DialogInline: Story = {
  render: () => (
    <Frame>
      <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', background: 'color-mix(in srgb, var(--foreground) 40%, transparent)' }}>
        <G.Dialog presentation="inline" title="Create a shop" description="Name it, then pick the time zone." closeLabel="Close" footer={<G.Cluster gap="inline"><G.Button variant="border">Cancel</G.Button><G.Button variant="primary">Create</G.Button></G.Cluster>}>
          <G.Input id="shop-name" label="Shop name" name="name" value="Hakuen" onValueChange={() => undefined} />
        </G.Dialog>
      </div>
    </Frame>
  ),
};

const groups: ReadonlyArray<G.FooterLinkGroup> = [
  { id: 'platform', label: 'Platform', links: [{ id: 'platform-a', label: 'Overview', href: '#a' }, { id: 'platform-b', label: 'Pricing & plans', href: '#b' }] },
  { id: 'solutions', label: 'Solutions for operations', links: [{ id: 'solutions-a', label: 'Retail & commerce', href: '#c' }, { id: 'solutions-b', label: 'Finance & approvals', href: '#d' }] },
  { id: 'company', label: 'Company', links: [{ id: 'company-a', label: 'About NIVO', href: '#e' }, { id: 'company-b', label: 'Careers', href: '#f' }] },
  { id: 'resources', label: 'Resources', links: [{ id: 'resources-a', label: 'Documentation', href: '#g' }, { id: 'resources-b', label: 'Changelog', href: '#h' }] },
  { id: 'legal', label: 'Legal', links: [{ id: 'legal-a', label: 'Privacy policy', href: '#i' }, { id: 'legal-b', label: 'Terms of service', href: '#j' }] },
];

/** A five-column directory, the brand block last under a hairline, the links muted until hovered, and group labels carrying Footer's own default emphasis (foreground, section-title size, semibold weight). */
export const FooterDirectory: Story = {
  render: () => (
    <G.Footer label="Footer" columns={5} brandPlacement="last" linkTone="muted" brand={<G.Text tone="muted">NIVO runs the shop for you.</G.Text>} groups={groups} legal="© NIVO" />
  ),
};

/** `finishBy="10vh"`: the rise starts as the band enters and is done by 10vh into the viewport, a quick rise for a band already mostly on screen. */
export const RevealFinishBy: Story = {
  render: () => (
    <div>
      <div style={{ height: '80vh' }} />
      <G.Reveal finishBy="10vh"><G.Section title="Rises early"><G.Text>Scroll down: this band is in place by 10vh.</G.Text></G.Section></G.Reveal>
      <div style={{ height: '80vh' }} />
    </div>
  ),
};
