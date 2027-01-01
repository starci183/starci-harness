import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

const meta: Meta = { title: 'Navigation & Data/Tabs overflow' };
export default meta;
type Story = StoryObj;

const destinations: ReadonlyArray<G.TabItem> = [
  { id: 'overview', label: 'Overview' },
  { id: 'conversations', label: 'Conversations' },
  { id: 'members', label: 'Members and invitations' },
  { id: 'resources', label: 'Learning resources' },
  { id: 'automations', label: 'Automations' },
  { id: 'settings', label: 'Channel settings' },
];

const Strip = ({ variant, overflow = true }: { readonly variant: 'primary' | 'secondary'; readonly overflow?: boolean }) => {
  const [selectedKey, setSelectedKey] = useState('overview');
  const panel = `strip-${variant}-${overflow ? 'overflow' : 'fits'}-panel`;
  const items = overflow ? destinations : destinations.slice(0, 2);
  return (
    <div>
      <G.Tabs label={`${variant} destinations`} labelVisibility="always" scrollPreviousLabel="Scroll tabs left" scrollNextLabel="Scroll tabs right" selectedKey={selectedKey} onSelect={setSelectedKey} panelId={panel} items={items} />
      <div role="tabpanel" id={panel} aria-label={`${variant} destinations`} style={{ paddingTop: '0.5rem' }}>
        <G.Text>{items.find((item) => item.id === selectedKey)?.label ?? items[0]?.label} panel</G.Text>
      </div>
    </div>
  );
};

/** Shared scroll-frame regression: directional controls, shadows, focus and vendor tab geometry. */
export const DirectionalOverflow: Story = {
  render: () => (
    <Matrix maxWidth={320}>
      <State label="Primary: overflow to the last destination" direction="column"><Strip variant="primary" /></State>
      <State label="Secondary: hover and selected pills keep their insets" direction="column"><Strip variant="secondary" /></State>
      <div dir="rtl"><State label="Right-to-left directional controls" direction="column"><Strip variant="secondary" /></State></div>
      <State label="Fits: no scroll caret" direction="column"><Strip variant="secondary" overflow={false} /></State>
    </Matrix>
  ),
};

const lessonPages: ReadonlyArray<G.TabItem> = [
  { id: 'intro', label: 'Introduction' },
  { id: 'setup', label: 'Setup' },
  { id: 'happy', label: 'The happy path' },
  { id: 'unhappy', label: 'When things fail' },
  { id: 'pattern', label: 'Wrap-up' },
  { id: 'submit', label: 'Submit' },
];

const LessonHeader = () => {
  const [page, setPage] = useState('unhappy');
  return (
    <div style={{ width: 390, maxWidth: '100%', border: '1px dashed var(--border)' }}>
      <G.Page
        header={{
          breadcrumbs: {
            label: 'Location',
            items: [
              { id: 'essentials', label: 'Essentials', href: '#essentials' },
              { id: 'course', label: 'Your shoe shop', href: '#course' },
              { id: 'lesson', label: 'Ordering across four services without the customer losing money' },
            ],
          },
          title: 'Ordering across four services without the customer losing money',
          titleScale: 'standard',
          tabs: { label: 'Lesson pages', kind: 'views', selectedKey: page, items: lessonPages, onSelect: setPage },
        }}
      >
        <G.Text>{lessonPages.find((item) => item.id === page)?.label} panel</G.Text>
      </G.Page>
    </div>
  );
};

/**
 * A phone-width page header (StarCi Next audit rounds 5 and 6): the trail's long last crumb fades at its end (the strip follows its inline scroll), and the
 * selected page tab, fourth of six, opens fully in view, clear of the next control and of the strip's fading edge; at 390 the story shows both.
 */
export const PhoneHeaderSelectedMiddle: Story = { render: () => <LessonHeader /> };

const prompts = ['Summarize this document', 'Explain with examples', 'Test me', 'Suggest a plan', 'Review my answer', 'What should I read next?'];

const ChipsRows = () => (
  <Matrix maxWidth={320}>
    <State label="Quick prompts: scroll to either edge" direction="column">
      <G.HorizontalScrollRegion aria-label="Quick prompts" overflow="needed" isFocusable={false}>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          {prompts.map((prompt) => <G.Button key={prompt} variant="border">{prompt}</G.Button>)}
        </div>
      </G.HorizontalScrollRegion>
    </State>
    <div dir="rtl">
      <State label="Right-to-left prompts" direction="column">
        <G.HorizontalScrollRegion aria-label="Right-to-left quick prompts" overflow="needed" isFocusable={false}>
          <div style={{ display: 'flex', gap: '0.5rem' }}>
            {prompts.map((prompt) => <G.Button key={prompt} variant="border">{prompt}</G.Button>)}
          </div>
        </G.HorizontalScrollRegion>
      </State>
    </div>
    <State label="Fits: no carets" direction="column">
      <G.HorizontalScrollRegion aria-label="Short prompts" overflow="needed"><span>Test me</span></G.HorizontalScrollRegion>
    </State>
    <State label="Fades only: explicit opt-out" direction="column">
      <G.HorizontalScrollRegion aria-label="Prompts without carets" overflow="needed" carets={false}>
        <div style={{ display: 'flex', gap: '0.5rem' }}>{prompts.map((prompt) => <span key={prompt}>{prompt}</span>)}</div>
      </G.HorizontalScrollRegion>
    </State>
  </Matrix>
);

export const ChipsLight: Story = { globals: { grammarTheme: 'light' }, render: () => <ChipsRows /> };
export const ChipsDark: Story = { globals: { grammarTheme: 'dark' }, render: () => <ChipsRows /> };
export const TabsDark: Story = { ...DirectionalOverflow, globals: { grammarTheme: 'dark' } };

const frames = (count: number) => new Promise<void>((resolve) => {
  const step = (left: number) => { if (left === 0) resolve(); else requestAnimationFrame(() => { step(left - 1); }); };
  step(count);
});

/**
 * The first tab selected, the strip nudged by its own inset: the strip goes back to 0, so no "previous" control stands with nothing before it. A strip the reader
 * scrolled on is left where they put it, the first tab still selected.
 */
export const FirstTabAtTheStart: Story = {
  render: () => <div style={{ inlineSize: 320 }}><Strip variant="primary" /></div>,
  play: async ({ canvasElement }) => {
    const find = () => {
      const scroller = canvasElement.querySelector<HTMLElement>('.tabs__list-container__scroller');
      const first = canvasElement.querySelector<HTMLElement>("[role='tab']");
      if (scroller === null || first === null) throw new Error('The strip has not drawn its tabs');
      return { scroller, first };
    };
    const { scroller, first } = await waitFor(find);
    await expect(first).toHaveAttribute('aria-selected', 'true');
    await frames(4);
    const inset = Math.round(first.getBoundingClientRect().left - scroller.getBoundingClientRect().left + scroller.scrollLeft);
    // Core's strip has an inset; Offset Pop's keys start at the strip's edge, so there is nothing to nudge it by.
    if (canvasElement.querySelector('[data-grammar-family="offset-pop"]') === null) await expect(inset).toBeGreaterThan(0);
    else await expect(inset).toBe(0);
    scroller.scrollLeft = inset;
    window.dispatchEvent(new Event('resize'));
    await waitFor(() => expect(scroller.scrollLeft).toBe(0));

    await userEvent.click(await within(canvasElement).findByRole('button', { name: 'Scroll tabs right' }));
    await waitFor(() => expect(scroller.scrollLeft).toBeGreaterThan(first.offsetWidth));
    await frames(60);
    await expect(first).toHaveAttribute('aria-selected', 'true');
    await expect(scroller.scrollLeft).toBeGreaterThan(first.offsetWidth);
  },
};

const caretsOf = (frame: Element) => (['prev', 'next'] as const).flatMap((side) => {
  const caret = frame.querySelector<HTMLElement>(`:scope > .starci-horizontal-scroll-${side} > button`);
  return caret === null || caret.offsetWidth === 0 ? [] : [{ side, caret }];
});

/**
 * The two carets of a strip and of a region, each paged on once to its middle: a bare glyph of 16 in a gutter of 28, pressed over the one control size, and no word of a tab
 * lies under that press.
 */
export const BareCarets: Story = {
  render: () => (
    <Matrix maxWidth={320}>
      <State label="Tabs" direction="column"><Strip variant="secondary" /></State>
      <State label="Region" direction="column">
        <G.HorizontalScrollRegion aria-label="Prompts" overflow="needed" isFocusable={false}>
          <div style={{ display: 'flex', gap: '0.5rem' }}>{prompts.map((prompt) => <G.Button key={prompt} variant="border">{prompt}</G.Button>)}</div>
        </G.HorizontalScrollRegion>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const all = await waitFor(() => {
      const found = [...canvasElement.querySelectorAll<HTMLElement>('.starci-horizontal-scroll-frame')];
      if (found.length !== 2 || found.some((frame) => caretsOf(frame).length !== 1)) throw new Error('Each strip opens at its start, with the next caret alone');
      return found;
    });
    for (const frame of all) {
      const scroller = frame.firstElementChild as HTMLElement;
      for (const { caret } of caretsOf(frame)) await userEvent.click(caret);
      await waitFor(() => expect(caretsOf(frame).map(({ side }) => side)).toEqual(['prev', 'next']));
      // The page scrolls smoothly: measured once it stands.
      let last = Number.NaN;
      await waitFor(async () => { const was = last; last = scroller.scrollLeft; await frames(12); await expect([was, scroller.scrollLeft]).toEqual([last, last]); });
      const box = frame.getBoundingClientRect();
      const strip = scroller.getBoundingClientRect();
      await expect([Math.round(strip.left - box.left), Math.round(box.right - strip.right)]).toEqual([28, 28]);
      for (const { side, caret } of caretsOf(frame)) {
        const look = getComputedStyle(caret);
        const at = caret.getBoundingClientRect();
        await expect([at.width, at.height, look.borderTopWidth, look.backgroundColor, look.boxShadow]).toEqual([16, 16, '0px', 'rgba(0, 0, 0, 0)', 'none']);
        const area = getComputedStyle(caret, '::after');
        await expect(Math.min(Number.parseFloat(area.width), Number.parseFloat(area.height))).toBeGreaterThanOrEqual(40);
        const far = side === 'prev' ? box.left + 38 : box.right - 38;
        await expect(caret.contains(document.elementFromPoint(far, at.top + 8))).toBe(true);
      }
      for (const words of frame.querySelectorAll<HTMLElement>("[role='tab']:not([data-grammar-tab-cut]) [data-grammar-tab-id]")) {
        const at = words.getBoundingClientRect();
        const middle = at.left + at.width / 2;
        // The edge fades over 16: a word whose middle stands clear of it is the tab's to press.
        if (middle > strip.left + 16 && middle < strip.right - 16) await expect(words.closest("[role='tab']")?.contains(document.elementFromPoint(middle, at.top + at.height / 2))).toBe(true);
      }
    }
  },
};

/** A right-to-left strip opens on its first tab at the very start too: no "previous" control stands with nothing before it. */
export const FirstTabAtTheStartRtl: Story = {
  render: () => <div dir="rtl" style={{ inlineSize: 320 }}><Strip variant="primary" /></div>,
  play: async ({ canvasElement }) => {
    await waitFor(() => expect(canvasElement.querySelector("[role='tab']")).toHaveAttribute('aria-selected', 'true'));
    await frames(10);
    await expect(canvasElement.querySelector('.tabs__list-container__scroller')?.scrollLeft).toBe(0);
  },
};

const pair: ReadonlyArray<G.TabItem> = [
  { id: 'lessons', label: 'Bài học' },
  { id: 'map', label: 'Bản đồ' },
];
const counted: ReadonlyArray<G.TabItem> = [
  { id: 'all', label: 'Tất cả', count: 4 },
  { id: 'verified', label: 'Đã xác minh', count: 1 },
  { id: 'waiting', label: 'Chờ duyệt', count: 1 },
];
const ROOMS = [120, 168, 184, 200, 216, 240, 320, 360, 400, 440, 480, 720];

/** The room the strip has with no page control: what its host gives it. The tabs and the list's own padding are what must fit there. */
const facts = (strip: Element) => {
  const frame = strip.querySelector<HTMLElement>('.starci-horizontal-scroll-frame');
  const list = strip.querySelector<HTMLElement>("[role='tablist']");
  const scroller = frame?.firstElementChild;
  const host = frame?.parentElement;
  if (frame == null || list === null || !(scroller instanceof HTMLElement) || host == null) throw new Error('The strip has not drawn its tabs');
  const controls = ['prev', 'next'].filter((side) => getComputedStyle(frame.querySelector(`:scope > .starci-horizontal-scroll-${side}`) ?? frame).display !== 'none');
  return { controls: controls.length, overflows: scroller.scrollWidth > host.clientWidth + 1, wide: scroller.scrollWidth, host: host.clientWidth, left: scroller.scrollLeft };
};

/** A page control stands only when the tabs pass the room they have without its gutter: two short tabs draw none at any width, whichever is selected, and none is left after the labels change. */
const Rooms = ({ grown = false }: { readonly grown?: boolean }) => (
  <div style={{ display: 'grid', gap: 12 }}>
    {ROOMS.flatMap((room) => [pair, counted].flatMap((items) => items.map((item) => (
      <div key={`${room}-${item.id}`} data-room={room} style={{ inlineSize: room }}>
        <G.Tabs label={`${item.label} ${room}`} labelVisibility="always" selectedKey={item.id} onSelect={() => undefined} items={items.map((tab) => (grown ? { ...tab, label: `${tab.label} mở rộng` } : tab))} />
      </div>
    ))))}
  </div>
);
const Settling = () => {
  const [grown, setGrown] = useState(false);
  return <div><G.Button variant="border" onPress={() => { setGrown((was) => !was); }}>Change labels</G.Button><Rooms grown={grown} /></div>;
};

export const ControlsOnlyWhenTabsOverflow: Story = {
  render: () => <Settling />,
  play: async ({ canvasElement }) => {
    const wrong = () => [...canvasElement.querySelectorAll<HTMLElement>('[data-room]')].flatMap((room) => {
      const now = facts(room);
      return (now.controls > 0) === now.overflows ? [] : [`${room.querySelector('[role=tablist]')?.getAttribute('aria-label') ?? ''}: ${JSON.stringify(now)}`];
    });
    const settled = async () => { await waitFor(() => expect(wrong()).toEqual([])); await frames(30); await expect(wrong()).toEqual([]); };
    await settled();
    const change = within(canvasElement).getByRole('button', { name: 'Change labels' });
    await userEvent.click(change);
    await settled();
    await userEvent.click(change);
    await settled();
  },
};

const chapters: ReadonlyArray<G.TabItem> = [
  { id: 'tools', label: 'Too many tools' },
  { id: 'story', label: 'The story of one business' },
  { id: 'card', label: 'One approval card' },
  { id: 'cost', label: 'Cost' },
];

/** Look at, at 390px and in RTL: no word lies under a page control; a tab the control would cut is hidden whole, and the selected tab stands clear of it. */
export const PageControlsCoverNothing: Story = {
  render: () => (
    <div style={{ width: '20rem' }}>
      <G.Tabs label="Chapters" labelVisibility="always" scrollPreviousLabel="Scroll tabs left" scrollNextLabel="Scroll tabs right" selectedKey="story" onSelect={() => undefined} panelId="chapters-panel" items={chapters} />
      <div role="tabpanel" id="chapters-panel" aria-label="Chapters"><G.Text>Chapter</G.Text></div>
    </div>
  ),
};
