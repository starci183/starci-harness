import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { BellGlyph, noop } from './fixtures.js';

/**
 * THE ROW EDGE TONE (0.45.1). A `ListRow` (a `Section kind="list"` item, a `Board` item) and a `DataTable` row take `edgeTone` (`accent`, `success`, `warning`, `danger`): the
 * 2px bar a selected table row draws, on the row's start edge, in the theme token of the tone. It marks a row that waits for the reader or leads the list; the words stay in
 * the badge and the meta. A selected table row draws the accent bar over it.
 */
const meta: Meta = { title: 'Surfaces/Row edge tone (0.45.1)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const ROWS: readonly G.SectionRow[] = [
  { id: 'a', title: 'Send a quote of 8,640,000 VND to Thu Trang', description: 'Sales assistant, waits for you', leading: { icon: BellGlyph }, badges: [{ label: 'To approve', tone: 'warning' }], meta: { text: '2 h 58 min left' }, edgeTone: 'warning', onPress: noop },
  { id: 'b', title: 'Hoa Moc Spa', description: 'Opened most recently', leading: { icon: BellGlyph }, meta: { text: '5 min ago' }, edgeTone: 'accent', onPress: noop },
  { id: 'c', title: 'Zalo OA lost its connection', description: 'Five retries failed', leading: { icon: BellGlyph }, edgeTone: 'danger', onPress: noop },
  { id: 'd', title: 'Booking synced', description: 'Calendar, 09:12', leading: { icon: BellGlyph }, edgeTone: 'success', onPress: noop },
  { id: 'e', title: 'Rate limiting', description: 'No edge' },
];

type Job = G.DataTableRow & { readonly title: string; readonly owner: string; readonly due: string };

const JOBS: readonly Job[] = [
  { id: 'j1', title: 'Send a quote to Thu Trang', owner: 'Sales assistant', due: '2 h 58 min', edgeTone: 'warning' },
  { id: 'j2', title: 'Refund a deposit to Quoc Bao', owner: 'Chatbot', due: '5 h', edgeTone: 'warning' },
  { id: 'j3', title: 'Read the November statement', owner: 'Accounting assistant', due: 'Stopped 08:30', edgeTone: 'danger' },
  { id: 'j4', title: 'Remind six customers', owner: 'Sales assistant', due: '7 h' },
];

const COLUMNS: readonly G.DataTableColumn<Job>[] = [
  { id: 'title', label: 'Job', isRowHeader: true, truncate: true },
  { id: 'owner', label: 'Owner', width: 'fit' },
  { id: 'due', label: 'Due', width: 'fit', align: 'end' },
];

const Page = () => (
  <G.Stack gap="region">
    <G.Section kind="list" title="Rows" count={ROWS.length} items={ROWS} empty={<G.EmptyNotice message="Nothing here." />} />
    <G.Section title="Jobs" count={JOBS.length}>
      <G.DataTable<Job>
        label="Jobs"
        columns={COLUMNS}
        rows={JOBS}
        renderCell={(row, columnId) => (columnId === 'title' ? row.title : columnId === 'owner' ? row.owner : row.due)}
        emptyContent={<G.EmptyNotice message="No jobs." />}
      />
    </G.Section>
  </G.Stack>
);

/** Four tones on list rows and two on table rows (at 390 the table is a list and its rows draw the same bar). */
export const Rows: Story = {
  render: () => <Page />,
};

const TONES = ['accent', 'success', 'info', 'warning', 'danger'] as const;
const CARDS: readonly Job[] = [
  ...TONES.map((tone): Job => ({ id: tone, title: `A job with the ${tone} edge`, owner: 'Sales assistant', due: '5 h', edgeTone: tone })),
  { id: 'both', title: 'A job on a toned ground', owner: 'Accounting assistant', due: 'Stopped 08:30', edgeTone: 'danger', groundTone: 'danger' },
  { id: 'none', title: 'A job with no edge', owner: 'Chatbot', due: '7 h' },
];

/** The rows of a phone table drawn as cards (`phone="cards"`) carry the same bar, on the page and in a card. */
export const Cards: Story = {
  render: () => {
    const table = (rows: readonly Job[]) => (
      <G.DataTable<Job> label="Jobs" phone="cards" columns={COLUMNS} rows={rows} renderCell={(row, columnId) => (columnId === 'title' ? row.title : columnId === 'owner' ? row.owner : row.due)} emptyContent={<G.EmptyNotice message="No jobs." />} />
    );
    return (
      <div style={{ maxInlineSize: '23rem' }}>
        <G.Stack gap="region">
          {table(CARDS)}
          <G.SurfaceCard kind="body" label="In a card">{table(CARDS.slice(0, 1))}</G.SurfaceCard>
        </G.Stack>
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const cards = [...canvasElement.querySelectorAll<HTMLElement>('.starci-core-data-table-card')];
    await expect(cards).toHaveLength(CARDS.length + 1);
    // the card's box stands on the content edge, so its bar is never pushed past it
    const edge = canvasElement.querySelector('.starci-core-stack')?.getBoundingClientRect().left;
    await expect(cards[0]?.getBoundingClientRect().left).toBe(edge);
    for (const card of cards) {
      const tone = card.dataset.edgeTone;
      const bars = getComputedStyle(card).boxShadow.split(/,(?![^(]*\))/u).filter((shadow) => shadow.includes('inset'));
      if (tone === undefined) { await expect(bars).toHaveLength(0); continue; }
      const probe = card.appendChild(document.createElement('i'));
      probe.style.setProperty('color', `var(--${tone})`, 'important');
      const color = getComputedStyle(probe).color;
      probe.remove();
      await expect(bars.map((bar) => bar.trim())).toEqual([`${color} 2px 0px 0px 0px inset`]);
    }
  },
};
