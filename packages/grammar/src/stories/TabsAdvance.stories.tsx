import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State, familyScope } from './fixtures.js';
import { useEffect } from 'react';

type AssertTrue<T extends true> = T;
type AssertNoIndicatorLookProp<T> = 'indicator' extends keyof T ? false : true;
type AssertPrimaryRejectsAdvance = G.PrimaryTabsProps['advance'] extends undefined ? true : false;
type AssertSecondaryAcceptsAdvance = G.TabsAdvance extends NonNullable<G.SecondaryTabsProps['advance']> ? true : false;

/**
 * Compile-time proof (checked by `tsc -p tsconfig.stories.json`):
 * - `Tabs` takes the behaviour fact `advance={{ every }}` on secondary tabs (never a look prop like `indicator`).
 * - Primary pill switches reject `advance`.
 */
export type TabsAdvanceContractProof = readonly [
  AssertTrue<AssertNoIndicatorLookProp<G.SecondaryTabsProps>>,
  AssertTrue<AssertNoIndicatorLookProp<G.PrimaryTabsProps>>,
  AssertTrue<AssertPrimaryRejectsAdvance>,
  AssertTrue<AssertSecondaryAcceptsAdvance>,
];

const meta: Meta = {
  title: 'Navigation/Tabs advance',
};
export default meta;
type Story = StoryObj;

const showcaseItems: ReadonlyArray<G.TabItem> = [
  { id: 'inbox', label: 'Unified inbox', count: 12, isAttention: true },
  { id: 'orders', label: 'Order desk', count: 4 },
  { id: 'workflows', label: 'Automated runs', count: 9 },
  { id: 'knowledge', label: 'Knowledge vault' },
];

const panelCopy: Readonly<Record<string, { readonly heading: string; readonly summary: string }>> = {
  inbox: {
    heading: 'Every customer thread in one queue',
    summary: 'Messages from chat, email, and social channels land in one triage stream with clear owners.',
  },
  orders: {
    heading: 'Confirm orders without leaving the thread',
    summary: 'Stock checks, payment status, and courier labels update right beside the conversation.',
  },
  workflows: {
    heading: 'Human-approved automation on every step',
    summary: 'Agents draft replies and routine updates while sensitive actions wait for a single approval.',
  },
  knowledge: {
    heading: 'Shared answers kept current by the team',
    summary: 'Policies, pricing tables, and return rules stay structured so every reply cites the same source.',
  },
};

const ControlledShowcase = () => {
  const [selected, setSelected] = useState('inbox');
  const [paused, setPaused] = useState(false);
  const current = panelCopy[selected] ?? panelCopy['inbox']!;

  return (
    <G.Stack gap="row">
      <G.Tabs
        label="Product showcase"
        selectedKey={selected}
        onSelect={setSelected}
        panelId="tabs-advance-showcase-panel"
        advance={{ every: 4500, isPaused: paused }}
        end={
          <G.Button variant="border" onPress={() => setPaused((value) => !value)}>
            {paused ? 'Resume' : 'Pause'}
          </G.Button>
        }
        items={showcaseItems}
      />
      <div id="tabs-advance-showcase-panel" role="tabpanel">
        <G.SurfaceCard label={current.heading}>
          <G.Text>{current.summary}</G.Text>
        </G.SurfaceCard>
      </div>
    </G.Stack>
  );
};

export const AutoAdvancingStrip: Story = {
  render: (_args, { globals }) => (
    <Matrix maxWidth={760}>
      {(['light', 'dark'] as const).map((theme) => (
        <div key={theme} className={theme} data-theme={theme}>
          <G.GrammarRoot {...familyScope(globals)}>
            <div style={{ padding: '1.5rem', background: 'var(--background, Canvas)' }}>
              <State label={`${theme}: controlled advance={{ every: 4500 }} (pauses on hover, focus, or Pause)`} direction="column">
                <ControlledShowcase />
              </State>
            </div>
          </G.GrammarRoot>
        </div>
      ))}
    </Matrix>
  ),
};

export const DisabledAndNarrowStates: Story = {
  render: (_args, { globals }) => (
    <G.GrammarRoot {...familyScope(globals)}>
      <Matrix maxWidth={760}>
        <State label="Uncontrolled advance={{ every: 3500 }} skipping a disabled tab" direction="column">
          <G.Tabs
            label="Setup methods"
            advance={{ every: 3500 }}
            items={[
              { id: 'nivo', label: 'Start in NIVO' },
              { id: 'claude', label: 'Connect Claude', isDisabled: true },
              { id: 'chatgpt', label: 'Connect ChatGPT' },
              { id: 'api', label: 'Connect custom webhook' },
            ]}
          />
        </State>
        <State label="Paused advance={{ every: 6000, isPaused: true }}" direction="column">
          <G.Tabs
            label="Paused reel"
            selectedKey="orders"
            advance={{ every: 6000, isPaused: true }}
            items={showcaseItems}
          />
        </State>
        <State label="Narrow mobile container (360px) with scrolling carets" direction="column">
          <div style={{ width: 360, maxWidth: '100%' }}>
            <G.Tabs
              label="Mobile reel"
              advance={{ every: 5000 }}
              items={showcaseItems}
            />
          </div>
        </State>
        <State label="External clock parity (per-item progress 0..1)" direction="column">
          <G.Tabs
            label="Player-driven reel"
            selectedKey="orders"
            items={[
              { id: 'inbox', label: 'Unified inbox', progress: 0 },
              { id: 'orders', label: 'Order desk', progress: 0.48 },
              { id: 'workflows', label: 'Automated runs', progress: 0 },
            ]}
          />
        </State>
      </Matrix>
    </G.GrammarRoot>
  ),
};

const VIEWPORTS = {
  phone360: { name: 'Phone 360 x 740', styles: { width: '360px', height: '740px' }, type: 'mobile' },
  phone375: { name: 'Phone 375 x 812', styles: { width: '375px', height: '812px' }, type: 'mobile' },
  phone390: { name: 'Phone 390 x 844', styles: { width: '390px', height: '844px' }, type: 'mobile' },
} as const;

const at = (value: keyof typeof VIEWPORTS) => ({
  parameters: { viewport: { options: VIEWPORTS }, grammar: { bleed: true } },
  globals: { viewport: { value, isRotated: false } },
});

const noop = (): void => undefined;

/* ---------------------------------------------------------------- 8. Tabs with progress */

const REELS = [
  { id: 'sales', label: 'Bán hàng' },
  { id: 'care', label: 'Chăm sóc khách' },
  { id: 'operations', label: 'Vận hành' },
  { id: 'books', label: 'Tiền và sổ sách' },
] as const;

/** A still frame of a reel: the second tab playing at 40%, the first played, the rest waiting. For a shot. */
export const TabsProgressStill375: Story = {
  name: 'Tabs: progress lines, still (375)',
  ...at('phone375'),
  render: () => (
    <div style={{ padding: 16 }}>
      <G.Tabs
        label="Các đoạn phim"
        labelVisibility="always"
        scrollPreviousLabel="Cuộn sang trái"
        scrollNextLabel="Cuộn sang phải"
        selectedKey="care"
        onSelect={noop}
        items={REELS.map((reel, index) => ({ ...reel, progress: index === 0 ? 1 : index === 1 ? 0.4 : 0 }))}
      />
    </div>
  ),
};

/** How long one reel plays in this story; the app's own player owns this clock in a real page. */
const REEL_MS = 6000;

/**
 * The reel playing: the story owns the clock (as a player would), passes the share of the playing tab and hands over to the next tab at the
 * end. A press on a tab jumps there. Under reduced motion the story does not auto-advance (a reader who asked for less motion picks a tab),
 * and the Grammar steps the fill instead of easing it.
 */
const PlayingReel = () => {
  const [active, setActive] = useState(0);
  const [share, setShare] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const next = Math.min(1, (now - started) / REEL_MS);
      setShare(next);
      if (next >= 1) {
        setShare(0);
        setActive((index) => (index + 1) % REELS.length);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return (
    <div style={{ padding: 16 }}>
      <G.Tabs
        label="Các đoạn phim"
        labelVisibility="always"
        scrollPreviousLabel="Cuộn sang trái"
        scrollNextLabel="Cuộn sang phải"
        selectedKey={REELS[active]?.id ?? 'sales'}
        onSelect={(key) => { setShare(0); setActive(Math.max(0, REELS.findIndex((reel) => reel.id === key))); }}
        items={REELS.map((reel, index) => ({ ...reel, progress: index === active ? share : 0 }))}
      />
      <div style={{ paddingTop: 16 }}><G.Text tone="muted">Đang phát: {REELS[active]?.label}</G.Text></div>
    </div>
  );
};

export const TabsProgressPlaying375: Story = { name: 'Tabs: an auto-advancing reel (375)', ...at('phone375'), render: () => <PlayingReel /> };

/** The same strip in a HorizontalScrollRegion's place: the strip itself is the scroll region (fading edges, page controls) at 360, the playing tab kept in view. */
export const TabsProgressInScrollRegion360: Story = { name: 'Tabs: progress in a scrolling strip (360)', ...at('phone360'), render: () => <PlayingReel /> };
