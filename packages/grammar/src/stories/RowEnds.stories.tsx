import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { BellGlyph, noop } from './fixtures.js';

/**
 * THE END OF A ROW. Under 30rem of list width the title and the description keep the row's width: a badge with words, and a `meta` longer than a time or a date, stand
 * under the words; a short `meta` and a count badge stay at the end. In a wide list every row's last visible command ends where the head's does: the "..." that shows
 * on hover stands before it.
 */
const meta: Meta = { title: 'Surfaces/Row ends', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const NARROW: readonly G.ListRowData[] = [
  { id: 'a', title: 'Review the quarterly report', description: 'Two figures differ from the ledger', leading: { icon: BellGlyph }, meta: { text: 'Updated 08:10 yesterday' }, badges: [{ label: '2 need review', tone: 'warning' }], onPress: noop },
  { id: 'b', title: 'Publish the release notes', description: 'On every tag, or 08:00 every day', leading: { icon: BellGlyph }, meta: { text: 'Updated 10:36 yesterday' }, onPress: noop },
  { id: 'c', title: 'Maria Garcia', description: 'Weekly summary, waiting for the second reviewer', leading: { avatar: { name: 'Maria Garcia' } }, meta: { text: '08:57' }, badges: [{ label: 'Waiting for a reviewer', tone: 'neutral' }], onPress: noop },
  { id: 'd', title: 'Alex Chen', description: 'Can we move the call to the afternoon?', leading: { avatar: { name: 'Alex Chen' } }, meta: { text: '09:00' }, badges: [{ label: '1', tone: 'danger' }], onPress: noop },
  { id: 'e', title: 'Three comments', description: 'Read before merging', leading: { icon: BellGlyph }, meta: { text: 'Updated 10:21 yesterday' }, badges: [{ label: '3', tone: 'danger' }], onPress: noop },
];

/** A phone's width: long facts and worded chips under the words, a time and a count at the end. */
export const NarrowFacts: Story = {
  render: () => (
    <div style={{ maxWidth: '22rem' }}>
      <G.SurfaceCard>
        <G.Section kind="list" ariaLabel="Open work" items={NARROW} empty={<G.EmptyNotice message="Nothing here." />} />
      </G.SurfaceCard>
    </div>
  ),
};

const MENU = { label: 'More', entries: [{ id: 'remove', label: 'Remove', onAction: noop }] };

const MIXED: readonly G.ListRowData[] = [
  { id: 'a', title: 'Calendar', description: 'Used by one report', action: { label: 'Remove', press: noop }, menu: MENU, actionPlacement: 'end' },
  { id: 'b', title: 'Mailbox', description: 'Used by one report', badges: [{ label: 'Reconnect', tone: 'warning' }], action: { label: 'Reconnect', press: noop }, menu: MENU, actionPlacement: 'end' },
  { id: 'c', title: 'Drive, not connected', description: 'The assistant needs it', action: { label: 'Connect', press: noop }, actionPlacement: 'end' },
];

/** One right edge with rows that carry a "..." and one that does not. Hover a row for its "...". */
export const MixedMenus: Story = {
  render: () => (
    <G.SurfaceCard>
      <G.Section kind="list" title="Connections" action={<G.Button variant="border">Add connection</G.Button>} items={MIXED} empty={<G.EmptyNotice message="Nothing here." />} />
    </G.SurfaceCard>
  ),
};

/** The same when every row carries a "...", under a head without a button. */
export const EveryRowMenu: Story = {
  render: () => (
    <G.SurfaceCard>
      <G.Section kind="list" title="Connections" items={MIXED.filter((row) => row.menu !== undefined)} empty={<G.EmptyNotice message="Nothing here." />} />
    </G.SurfaceCard>
  ),
};

/** A file button at the end of a row: its refusal stands under it and ends at the same edge; on a narrow list both stand at the start. */
export const FileRefused: Story = {
  render: () => (
    <G.SurfaceCard>
      <G.Section
        kind="list"
        layout="settings"
        title="Profile"
        items={[
          { id: 'name', title: 'Name', description: 'Support', action: { label: 'Change', press: noop } },
          { id: 'picture', title: 'Picture', description: 'PNG, JPG or WebP, up to 2 MB', control: <G.FileButton text="Add a picture" label="Add a picture" errorMessage="The file is larger than 2 MB. Choose a smaller picture and try again." onFilesChange={noop} /> },
        ]}
        empty={<G.EmptyNotice message="Nothing here." />}
      />
    </G.SurfaceCard>
  ),
};

/** A picker that reads as words keeps its own width on a narrow list: under the text, the chevron beside its words. */
export const PickerInRow: Story = {
  render: () => (
    <G.SurfaceCard>
      <G.Section
        kind="list"
        title="Flows"
        items={[
          { id: 'remind', title: 'Remind guests', description: 'Runs when a booking arrives', control: <G.Select label="Who runs it" isLabelHidden appearance="compact" options={[{ id: 'alone', label: 'Assistant alone' }, { id: 'ask', label: 'Ask first' }]} value="ask" onValueChange={noop} /> },
        ]}
        empty={<G.EmptyNotice message="Nothing here." />}
      />
    </G.SurfaceCard>
  ),
};

/** One long `meta` sends every `meta` of a narrow list under the words; a count stays at the end. */
export const OneListOnePlace: Story = {
  render: () => (
    <G.SurfaceCard>
      <G.Section
        kind="list"
        title="Runs"
        items={[
          { id: 'mail', title: 'Send the newsletter', description: 'Every Friday', meta: { text: 'Ran 20/12' } },
          { id: 'booking', title: 'Remind guests', description: 'Runs when a booking arrives', meta: { text: 'Ran 10:36 yesterday' }, badges: [{ label: 'Stopped', tone: 'danger' }] },
          { id: 'report', title: 'Write the report', description: 'Every Monday', meta: { text: '09:00' }, badges: [{ label: '3' }] },
        ]}
        empty={<G.EmptyNotice message="Nothing here." />}
      />
    </G.SurfaceCard>
  ),
};

/** Aligned lists that stand together share their end columns: the times of a list without commands stand where those of the list above do. */
export const AlignedListsOneColumn: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Section
        kind="list"
        title="Waiting"
        trail="aligned"
        items={[
          { id: 'quote', title: 'Send the quote', description: 'The guest asked for a price', meta: { text: '08:40' }, badges: [{ label: 'Due 17:00', tone: 'warning' }], action: { label: 'Review', press: noop } },
          { id: 'reply', title: 'Answer the guest', description: 'Which hours on Sunday', meta: { text: '08:10' }, action: { label: 'Reply', press: noop } },
        ]}
        empty={<G.EmptyNotice message="Nothing here." />}
      />
      <G.Section
        kind="list"
        title="Running"
        trail="aligned"
        items={[{ id: 'daily', title: 'Daily report', description: 'Collecting the figures', meta: { text: '10:00' } }]}
        empty={<G.EmptyNotice message="Nothing here." />}
      />
    </G.Stack>
  ),
};

const MANY_ENDS: readonly G.ListRowData[] = [
  { id: 'report', title: 'Morning report', description: 'Every morning at seven', leading: { avatar: { name: 'Alex Morgan' } }, value: 'Waits for an answer since yesterday', meta: { text: '3 tasks' } },
  { id: 'prices', title: 'Price list of the week', description: 'Kim Lee, the shop', leading: { avatar: { name: 'Kim Lee' } }, badges: [{ label: 'Needs you', tone: 'warning' }], action: { label: 'Review', press: noop } },
  { id: 'answers', title: 'Answers to the customers', description: 'Reads and answers the mail', leading: { avatar: { name: 'Sam Carter' } }, meta: { text: '09:41' } },
];

/** An aligned list keeps columns only where it is wider than 40rem; in a narrower one a row leaves no room empty for an end it does not carry, and the words keep 12rem. */
export const AlignedListNarrow: Story = {
  render: () => (
    <G.Stack gap="section">
      {[500, 620, 720].map((width) => (
        <div key={width} style={{ inlineSize: width, maxInlineSize: '100%' }}>
          <G.Section kind="list" trail="aligned" title={`${String(width)} wide`} items={MANY_ENDS} empty={null} />
        </div>
      ))}
    </G.Stack>
  ),
};
