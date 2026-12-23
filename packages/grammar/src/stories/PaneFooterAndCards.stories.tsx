import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/**
 * A SurfaceCard is white with a 1px edge and no shadow on every ground, a Pane has a `footer` slot that holds the pane's bottom while the body scrolls, a nested grid with `rows` keeps the height chain,
 * and `measure="narrow"` caps an order card at 30rem.
 */
const meta: Meta = { title: 'Surfaces/Pane footer and white-ground cards', parameters: { layout: 'fullscreen' } };
export default meta;
type Story = StoryObj;

const ROWS = [
  { id: 'a', title: 'Email', description: 'Receives customer messages' },
  { id: 'b', title: 'Chat', description: 'Receives customer messages' },
];
const card = (label: string) => <G.SurfaceCard label={label}><G.Text>{ROWS.map((row) => row.title).join(', ')}</G.Text></G.SurfaceCard>;

/** A `SurfaceCard` in the main pane, in the aside and in an open drawer, all on the one white ground: white, 1px border, no shadow on all three. */
export const CardOnWhiteGround: Story = {
  render: () => (
    <div style={{ height: 420 }}>
      <G.PaneGrid label="Grounds" areas={['well aside']} columns={['fill', 'standard']}>
        <G.Pane area="well" label="Well"><G.PaneSection>{card('On pink')}</G.PaneSection></G.Pane>
        <G.Pane area="aside" content="full" label="Aside"><G.PaneSection>{card('On white')}</G.PaneSection></G.Pane>
      </G.PaneGrid>
      <G.Drawer title="Drawer" closeLabel="Close" isOpen onOpenChange={noop}>{card('In the drawer')}</G.Drawer>
    </div>
  ),
};

const longBody = Array.from({ length: 50 }, (_, index) => <G.Text key={index}>{`Line ${index + 1}`}</G.Text>);

/** `Pane footer`: the body scrolls, the footer holds the pane's bottom edge. */
export const PaneFooter: Story = {
  render: () => (
    <div style={{ height: 420 }}>
      <G.PaneGrid label="Footer" areas={['main']}>
        <G.Pane area="main" content="full" label="Main" footer={<G.PaneSection as="footer"><G.Input id="composer" name="composer" label="Message" kind="text" /></G.PaneSection>}>
          <G.PaneSection gap="section">{longBody}</G.PaneSection>
        </G.Pane>
      </G.PaneGrid>
    </div>
  ),
};

const thread = Array.from({ length: 60 }, (_, index) => <G.MessageBubble key={index} side={index % 3 === 0 ? 'outgoing' : 'incoming'} avatar={<G.Avatar name={index % 3 === 0 ? 'You' : 'Chatbot'} size="md" />} body={`Message ${index + 1}`} />);

/** The height chain through nested grids with `rows`, `inset="flush"` and `content` variants: only the thread scrolls, the outer pane does not. */
export const NestedRowsHeightChain: Story = {
  render: () => (
    <div style={{ height: 480 }}>
      <G.Page chrome="panes" layout="workspace" header={{ title: 'Chat' }}>
        <G.PaneGrid label="Tab" areas={['tab']} rows={{ base: ['fill'] }}>
          <G.Pane area="tab" inset="flush" content="cards">
            <G.PaneGrid label="Chat" areas={['room']} rows={{ base: ['fill'] }}>
              <G.Pane area="room" content="chat" label="Room">
                <G.ChatFrame label="Thread" header={<G.PaneHeader title="Chatbot" mark={<G.Avatar name="Chatbot" size="md" />} />} footer={<G.Input id="c2" name="c2" label="Message" kind="text" />}>{thread}</G.ChatFrame>
              </G.Pane>
            </G.PaneGrid>
          </G.Pane>
        </G.PaneGrid>
      </G.Page>
    </div>
  ),
};

/** `measure="narrow"`: an order card in a chat bubble is capped at 30rem and stays at the start edge. */
export const NarrowMeasure: Story = {
  render: () => (
    <div style={{ width: 900, padding: 24 }}>
      <G.SurfaceCard label="Order OR-1001" measure="narrow">
        <G.Stack gap="row">
          <G.Badge tone="success">Paid</G.Badge>
          <G.DescriptionList items={[{ id: 't', term: 'Total', description: '120,000' }]} />
        </G.Stack>
      </G.SurfaceCard>
    </div>
  ),
};

const LONG = Array.from({ length: 60 }, (_, index) => `Dòng ${index + 1}: một ghi chú dài phải cuộn trong vùng của nó, giữa hàng tab và chân pane.`);

/**
 * 0.64.49: a pane with a fixed tab row, a `grow` section that scrolls and a footer. The long text scrolls INSIDE the growing section (its scroll height is over its
 * height and the wheel moves it); the tab row and the footer stay, and the page does not scroll.
 */
export const GrowScrollLong: Story = {
  render: () => (
    <div style={{ height: 420 }}>
      <G.PaneGrid label="Grow scroll" areas={['main']} columns={['fill']}>
        <G.Pane area="main" content="full" label="Note" footer={<G.PaneSection as="footer"><G.Text role="caption">Chân pane · 60 dòng</G.Text></G.PaneSection>}>
          <G.PaneSection bleed="inline"><G.Text role="label.group">Hàng tab cố định</G.Text></G.PaneSection>
          <G.PaneSection grow scroll={{ label: 'Nội dung ghi chú' }}>
            <div data-testid="long-note">{LONG.map((line) => <p key={line}>{line}</p>)}</div>
          </G.PaneSection>
        </G.Pane>
      </G.PaneGrid>
    </div>
  ),
};

/** A pane page under a page head: from 48rem the grid stands on the head's inline edges, so the raised pane starts where the title does. */
export const HeadedPaneGrid: Story = {
  render: () => (
    <G.Page chrome="panes" layout="workspace" header={{ title: 'Set up', description: 'A few questions about the business' }}>
      <G.PaneGrid label="Set up" areas={{ base: ['thread'], medium: ['thread side'] }} columns={{ base: ['fill'], medium: ['fill', 'compact'] }}>
        <G.Pane area="thread" content="chat" label="Conversation">
          <G.ChatFrame label="Thread" header={<G.PaneHeader title="Assistant" mark={<G.Avatar name="Assistant" size="md" />} />} footer={<G.Input id="headed-reply" name="reply" label="Message" kind="text" />}>{thread}</G.ChatFrame>
        </G.Pane>
        <G.Pane area="side" label="What is known">
          <G.PaneSection><G.Text role="label.item">What is known</G.Text></G.PaneSection>
        </G.Pane>
      </G.PaneGrid>
    </G.Page>
  ),
};
