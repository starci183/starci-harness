import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, waitFor } from 'storybook/test';
import * as G from '../common/index.js';

/** Page tabs in fold mode (`overflowLabel`): the strip folds what does not fit into a "More" menu instead of scrolling, the underline stays under its label. */
const meta: Meta = { title: 'Surfaces/Page tabs fold' };
export default meta;
type Story = StoryObj;

const WIDE = 'min(100%, 1440px)';
const PHONE = 358; // a 390px phone less its 16px page inset on each side

const views: ReadonlyArray<G.TabItem> = [
  { id: 'overview', label: 'Overview' },
  { id: 'conversations', label: 'Conversations' },
  { id: 'knowledge', label: 'Knowledge base' },
  { id: 'automations', label: 'Automations' },
  { id: 'channels', label: 'Channels' },
  { id: 'settings', label: 'Settings' },
];

const FoldPage = ({ initial }: { readonly initial: string }) => {
  const [tab, setTab] = useState(initial);
  return (
    <div data-story-fold="true">
      <G.Page
        header={{
          title: 'Support agent',
          tabs: { label: 'Agent views', selectedKey: tab, onSelect: setTab, items: views, overflowLabel: 'More', moreLabel: (count) => `${count} more views` },
        }}
      >
        <G.Text>{views.find((item) => item.id === tab)?.label} body</G.Text>
      </G.Page>
    </div>
  );
};

/** The underline's top is at or below the label's bottom, its bottom on the line; when the strip folds, the selected tab stays in the strip and the menu trigger is drawn. */
const foldStory = (width: string | number, initial: string): Story => ({
  render: () => <div style={{ width }}><FoldPage initial={initial} /></div>,
  play: async ({ canvasElement }) => {
    const chosen = () => canvasElement.querySelector<HTMLElement>("[role='tab'][aria-selected='true']");
    await waitFor(() => expect(chosen()?.querySelector('.tabs__indicator')).toBeTruthy());
    const mark = getComputedStyle(chosen()?.querySelector('.tabs__indicator') as Element);
    // An underline is one line: a shadow under it would draw a second. (Core's mark is a raised pill as high as the tab, which wears one.)
    if (Number.parseFloat(mark.height) <= 4) await expect(mark.boxShadow.replace(/(rgba\(0, 0, 0, 0\)|transparent) 0px 0px 0px 0px(, )?/g, '').replace('none', '')).toBe('');
  },
});

/** At 1440 the six views fit: no menu, the underline under "Overview". */
export const PageTabsFold1440: Story = foldStory(WIDE, 'overview');
/** At 390 the strip folds the tail into "More"; the selected tab stays shown with its underline under it. */
export const PageTabsFold390: Story = foldStory(PHONE, 'overview');
/** At 390 with the last view selected: it stays in the strip and the underline is under it. */
export const PageTabsFold390LastSelected: Story = foldStory(PHONE, 'settings');

/* ---------- the underline follows the selected key; the active tab is in view ---------- */

const reports: ReadonlyArray<G.TabItem> = [
  { id: 'orders', label: 'Orders' },
  { id: 'customers', label: 'Customers' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'shipping', label: 'Shipping and returns' },
  { id: 'finished', label: 'Finished reports' },
];

const SelectionDemo = ({ initial, scrolling }: { readonly initial: string; readonly scrolling: boolean }) => {
  const [tab, setTab] = useState(initial);
  return (
    <div data-story-select="true">
      <G.Tabs label="Reports" selectedKey={tab} onSelect={setTab} items={reports} {...(scrolling ? {} : { overflowLabel: 'More' })} />
      <G.Button variant="border" onPress={() => setTab('finished')}>Select the last</G.Button>
      <G.Button variant="border" onPress={() => setTab('orders')}>Select the first</G.Button>
    </div>
  );
};

const selectionStory = (width: string | number, initial: string, scrolling: boolean, change: boolean): Story => ({
  render: () => <div style={{ width }}><SelectionDemo initial={initial} scrolling={scrolling} /></div>,
  play: async ({ canvasElement }) => {
    if (!change) return;
    const target = initial === 'finished' ? 'Select the first' : 'Select the last';
    const button = Array.from(canvasElement.querySelectorAll<HTMLElement>('button')).find((item) => item.textContent === target);
    if (button === undefined) throw new Error('the selection button renders');
    button.click();
  },
});

/** At 390 a strip that scrolls opens on the last tab: the strip scrolls it into view and the underline is under it. */
export const ScrollingOpensOnLast390: Story = selectionStory(PHONE, 'finished', true, false);
const LESSON: ReadonlyArray<G.TabItem> = [{ id: 'setup', label: 'Cài đặt' }, { id: 'plan', label: 'Kiến trúc' }, { id: 'normal', label: 'Ca bình thường' }, { id: 'broken', label: 'Ca sự cố' }, { id: 'wrap', label: 'Tổng kết' }];
const LESSON_ROOMS = Array.from({ length: 16 }, (_, step) => PHONE - step * 10);
const LessonStrip = ({ room }: { readonly room: number }) => {
  const [tab, setTab] = useState('normal');
  return <div style={{ width: room }}><G.Tabs label={`Bài ${room}`} selectedKey={tab} onSelect={setTab} items={LESSON} scrollPreviousLabel="Cuộn sang trái" scrollNextLabel="Cuộn sang phải" /></div>;
};

/** The selected tab stands clear of the fading edges, not only inside the strip's box: none of its words fade beside a page control. The rooms step by 10, so whatever the font, some of them end on it. */
export const SelectedClearOfFades390: Story = {
  render: () => <div style={{ display: 'grid', gap: 8 }}>{LESSON_ROOMS.map((room) => <LessonStrip key={room} room={room} />)}</div>,
  play: async ({ canvasElement }) => {
    const faded = () => [...canvasElement.querySelectorAll<HTMLElement>('.tabs__list-container__scroller')].flatMap((scroller) => {
      const box = scroller.getBoundingClientRect();
      const tab = scroller.querySelector("[role='tab'][aria-selected='true']")?.getBoundingClientRect();
      if (tab === undefined) return ['no selected tab'];
      const fade = 16;
      // A room too narrow for the tab between two fades: the tab stands in the middle of it.
      if (tab.width > box.width - 2 * fade) return [];
      const isAtEnd = scroller.scrollLeft + scroller.clientWidth >= scroller.scrollWidth - 1;
      const under = Math.max(box.left + (scroller.scrollLeft <= 1 ? 0 : fade) - tab.left, tab.right - (box.right - (isAtEnd ? 0 : fade)));
      return under > 1 ? [`${scroller.querySelector('[role=tablist]')?.getAttribute('aria-label') ?? ''}: ${Math.round(under)} px`] : [];
    });
    await waitFor(() => expect(canvasElement.querySelectorAll("[role='tab'][aria-selected='true']")).toHaveLength(LESSON_ROOMS.length));
    await waitFor(() => expect(faded()).toEqual([]));
  },
};
/** A programmatic change of the selected key moves the underline under the new tab and brings it into view (390, scrolling). */
export const ScrollingSelectionChange390: Story = selectionStory(PHONE, 'orders', true, true);
/** The same change in a folding strip (1440 fits, 390 folds). */
export const FoldSelectionChange390: Story = selectionStory(PHONE, 'orders', false, true);
/** Fixed 1440px boxes: the DNA run measures right after a viewport change, so a measure that follows the viewport would read the layout before the strip reacted. */
export const SelectionChange1440: Story = selectionStory(1440, 'orders', true, true);

const linkReports: ReadonlyArray<G.TabItem> = reports.map((item) => ({ ...item, href: `/agent/${item.id}` }));

/** Link tabs with no `selectedKey` (a server page's page tabs): the strip draws only once it knows the path, so the underline is never first drawn under the first tab. */
const LinkStrip = () => {
  const [ready] = useState(() => {
    window.history.replaceState(null, '', '/agent/finished');
    return true;
  });
  return ready ? <div data-story-select="true"><G.Tabs label="Reports" items={linkReports} /></div> : null;
};

const linkStory = (width: string | number): Story => ({
  render: () => <div style={{ width }}><LinkStrip /></div>,
});

export const LinkTabsOpenOnRoute1440: Story = linkStory(1440);
export const LinkTabsOpenOnRoute390: Story = linkStory(PHONE);


/** Loading region parity: Tabs stays inert and hides unresolved counts while its hosting region loads. */
export const Loading: Story = {
  render: () => (
    <G.SurfaceCard isLoading>
      <G.Tabs label="Loading views" selectedKey="overview" onSelect={() => undefined} items={views.map((item, idx) => ({ ...item, count: idx + 2 }))} />
    </G.SurfaceCard>
  ),
};
