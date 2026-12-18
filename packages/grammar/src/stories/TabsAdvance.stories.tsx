import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State, familyScope } from './fixtures.js';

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
