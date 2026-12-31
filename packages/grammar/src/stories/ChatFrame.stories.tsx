import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/**
 * THE CHAT FRAME. `ChatFrame` is the one chat on any host: the header zone (who the reader talks to), ONE 1px line, the thread (the only
 * scroller, on `--background`, opening at the newest message), ONE 1px line, the footer zone (the composer or the decision actions). Exactly two dividers; a message of
 * someone else is the flat `--surface`, the reader's own is `--accent`, and every bubble of both sides carries its avatar. Three hosts: a `Pane content="chat"` of a
 * PaneGrid, a `Drawer` body (its title row and the frame header are one zone), and a page section bounded by its host's height.
 */
const meta: Meta = { title: 'Navigation & Data/Chat frame', parameters: { layout: 'fullscreen' } };
export default meta;
type Story = StoryObj;

const lines = [
  'Is this still in stock?', 'Yes, it is', 'Can it ship today?', 'Yes, before 5 pm', 'How much is shipping?',
  'Local delivery is $2', 'Ok I will take 2', 'I will create the order for you', 'Where do I send payment?', 'I will send the QR code now',
  'Payment sent', 'Received, thank you',
];

const Contact = ({ name, context, status }: { readonly name: string; readonly context: string; readonly status?: string }) => (
  <G.PaneHeader title={name} mark={<G.Avatar name={name} size="md" />} {...(status === undefined ? {} : { status: <G.Badge tone="warning">{status}</G.Badge> })} description={context} />
);

/** The header of a customer chat: the contact, then the owner row in the same zone, with no divider between them. */
const CustomerHeader = () => (
  <>
    <Contact name="Sam Carter" status="Waiting for review" context="New lead · writing from the web chat since 09:03" />
    <G.Cluster gap="inline" justify="between">
      <G.Text tone="muted">The assistant is replying. Questions about price wait for the owner first.</G.Text>
      <G.Button onPress={noop}>Take over</G.Button>
    </G.Cluster>
  </>
);

/** A thread long enough to scroll in a 760px page: both sides carry an avatar, the last outgoing message is a draft marked by its meta line. */
const Thread = ({ count = lines.length }: { readonly count?: number }) => (
  <>
    <G.Divider label="Today" />
    {lines.slice(0, count).map((text, index) => {
      const time = `09:${String(10 + index)}`;
      const isLast = index === count - 1;
      return index % 2 === 0
        ? <G.MessageBubble key={text} author="Sam Carter" meta={time} avatar={<G.Avatar name="Sam Carter" size="md" />} body={text} />
        : <G.MessageBubble key={text} side="outgoing" meta={isLast ? 'Draft, not sent yet' : time} avatar={<G.Avatar name="Assistant" size="md" />} body={text} />;
    })}
  </>
);

const Composer = ({ placeholder }: { readonly placeholder: string }) => (
  <G.Textarea label="Message" isLabelHidden placeholder={placeholder} onSubmitShortcut={noop} startAction={{ glyph: 'attach', label: 'Attach a file', onPress: noop }} send={{ label: 'Send', onPress: noop }} />
);

const Decisions = () => (
  <G.Cluster gap="inline">
    <G.Button variant="primary" onPress={noop}>Approve and send</G.Button>
    <G.Button onPress={noop}>Edit, then send</G.Button>
    <G.Button onPress={noop}>Ask the agent to edit</G.Button>
    <G.Button onPress={noop}>Do not send</G.Button>
  </G.Cluster>
);

const crumbs = (label: string): G.PageHeaderBreadcrumbs => ({ label: 'Path', items: [{ id: 'home', label: 'Overview', href: '#' }, { id: 'here', label }] });

/** 1. In a PaneGrid: the list pane stays white, the chat pane holds one frame with the decision actions as its footer. */
export const InPane: Story = {
  render: () => (
    <div style={{ height: 760 }}>
      <G.Page chrome="panes" header={{ breadcrumbs: crumbs('Conversations') }}>
        <G.PaneGrid label="Conversations" areas={{ base: ['room'], medium: ['list room'] }} columns={{ base: ['fill'], medium: ['compact', 'fill'] }}>
          <G.Pane area="list" content="full" label="Conversations">
            <G.PaneSection align="center"><G.PaneHeader title="Conversations" /></G.PaneSection>
            <G.PaneSection><G.Text tone="muted">Sam Carter</G.Text></G.PaneSection>
          </G.Pane>
          <G.Pane area="room" content="chat" label="Sam Carter">
            <G.ChatFrame label="Conversation with Sam Carter" header={<CustomerHeader />} decision={<Decisions />}><Thread /></G.ChatFrame>
          </G.Pane>
        </G.PaneGrid>
      </G.Page>
    </div>
  ),
};

/** 2. In a Drawer: the sheet's title row and the frame header are one zone (no line, no gap between them), and only the thread scrolls. */
export const InDrawer: Story = {
  render: () => (
    <G.Drawer title="Reply to a message" description="Drafted by the assistant at 21:45" closeLabel="Close" isOpen onOpenChange={noop} placement="right" bodyInset="none">
      <G.ChatFrame label="Conversation with Sam Carter" header={<CustomerHeader />} decision={<Decisions />}><Thread /></G.ChatFrame>
    </G.Drawer>
  ),
};

/** 3. Inline: a frame in a page, bounded by the height its host gives it, with the composer as its footer. */
export const Inline: Story = {
  play: async ({ canvasElement }) => {
    const frame = canvasElement.querySelector('.starci-core-chat-frame');
    if (frame === null) throw new Error('no chat frame');
    // Core raises the frame as a card: round while it stands off the edges, on a phone too. Offset Pop draws no card.
    await expect(frame.getBoundingClientRect().left).toBeGreaterThan(0);
    const isCore = frame.closest('[data-grammar-family]')?.getAttribute('data-grammar-family') === 'core';
    const radius = Number.parseFloat(getComputedStyle(frame).borderTopLeftRadius);
    if (isCore) await expect(radius).toBeGreaterThan(0);
    else await expect(radius).toBe(0);
  },
  render: () => (
    <G.Page header={{ breadcrumbs: crumbs('Assistant'), title: 'Assistant' }}>
      <div style={{ height: 520 }}>
        <G.ChatFrame label="Conversation with the assistant" header={<Contact name="Assistant" context="Answers questions about orders" />} footer={<Composer placeholder="Ask the assistant..." />}>
          <Thread />
        </G.ChatFrame>
      </div>
    </G.Page>
  ),
};

/** 4. Without a footer: the frame draws no footer and no line above it, so it has one divider. */
export const WithoutFooter: Story = {
  render: () => (
    <div style={{ height: 420 }}>
      <G.ChatFrame label="Conversation with Sam Carter" header={<Contact name="Sam Carter" context="Closed conversation"/>}><Thread count={4} /></G.ChatFrame>
    </div>
  ),
};

/** 5. Loading and failing: the thread draws its loading structure, then the failure in the place of the messages. */
export const LoadingAndError: Story = {
  render: () => (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', height: 420 }}>
      <G.ChatFrame label="Conversation" header={<Contact name="Sam Carter" context="Loading" />} footer={<Composer placeholder="Type a message..." />} isLoading><G.MessageBubble isLoading hasAvatar /></G.ChatFrame>
      <G.ChatFrame label="Conversation" header={<Contact name="Sam Carter" context="Failed" />} footer={<Composer placeholder="Type a message..." />} error={{ message: 'The conversation did not load', description: 'Try again in a moment.' }}>{null}</G.ChatFrame>
    </div>
  ),
};

/**
 * A chat grid in a report page, which gives no height: the grid is bounded to the room between its top and the foot of the screen, so the thread scrolls and
 * the head and the composer stay whole. Look at it on a phone.
 */
export const InReportPage: Story = {
  render: () => (
    <G.Page header={{ breadcrumbs: crumbs('Customer care'), title: 'Customer care', description: 'Answering one customer' }}>
      <G.PaneGrid label="Inbox" areas={['room']} columns={['fill']}>
        <G.Pane area="room" content="chat" label="Room">
          <G.ChatFrame label="Thread" header={<CustomerHeader />} footer={<Composer placeholder="Write a reply" />}><Thread /></G.ChatFrame>
        </G.Pane>
      </G.PaneGrid>
    </G.Page>
  ),
};

const ReadingFrame = ({ count }: { readonly count: number }) => (
  <div style={{ height: 760 }}>
    <G.ChatFrame column="reading" label="Conversation with Sam Carter" header={<Contact name="Sam Carter" context="Writing from the web chat" />} footer={<Composer placeholder="Write a reply" />}>
      <Thread count={count} />
    </G.ChatFrame>
  </div>
);

/** A reading column on a wide surface: head, thread and composer share one centred column, and a short talk begins under the head. */
export const ReadingColumn: Story = { render: () => <ReadingFrame count={2} /> };

/** The same column with a talk longer than the frame: it opens at the newest message and follows new ones. */
export const ReadingColumnLong: Story = { render: () => <ReadingFrame count={lines.length} /> };

const starters = ['Add an agent', 'Change a rule', 'Remove a workflow'];

/** Sending adds the first message: from then on the thread opens at its newest message and follows again. */
const FirstVisit = () => {
  const [sent, setSent] = useState<ReadonlyArray<string>>([]);
  return (
    <div style={{ height: 560 }}>
      <G.ChatFrame
        column="reading"
        label="Setting up"
        header={<Contact name="Assistant" context="Nothing has changed yet" />}
        footer={<G.Textarea label="Message" isLabelHidden placeholder="Say what to change" send={{ label: 'Send', onPress: () => setSent((before) => [...before, `Change number ${String(before.length + 1)}`]) }} />}
        empty={<>
          <G.Heading level={2}>What should change?</G.Heading>
          {Array.from({ length: 30 }, (_, index) => <G.Text key={index}>{`${starters[index % starters.length] ?? ''}: example ${String(index + 1)}`}</G.Text>)}
        </>}
      >
        {sent.map((text) => <G.MessageBubble key={text} side="outgoing" meta="Now" body={text} />)}
      </G.ChatFrame>
    </div>
  );
};

/** The first visit, taller than the frame: it is the `empty` slot, so it opens at its beginning and stands at the width of the column. */
export const ReadingColumnFirstVisit: Story = { render: () => <FirstVisit /> };

/** On a phone, words over one line take the composer's width and its commands stand on a row under them; an empty or short one stays one row. */
export const LongDraft: Story = {
  render: () => (
    <G.Stack gap="row">
      <Composer placeholder="Write a message" />
      <G.Textarea label="Message" isLabelHidden defaultValue="Could you add the figures for the second quarter to the summary before the meeting?" onSubmitShortcut={noop} startAction={{ glyph: 'attach', label: 'Attach a file', onPress: noop }} send={{ label: 'Send', onPress: noop }} />
    </G.Stack>
  ),
};
