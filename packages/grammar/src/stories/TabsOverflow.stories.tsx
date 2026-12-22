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
    await expect(inset).toBeGreaterThan(0);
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
