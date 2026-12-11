import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import * as E from '../core/ext/recharts/index.js';
import { Matrix, State } from './fixtures.js';

/** A figure's trend chart: the ext Sparkline (core takes the drawn chart, never its numbers). */
const trend = (label: string, values: readonly number[]) => (
  <E.Sparkline ariaLabel={label} data={values.map((value, week) => ({ week, value }))} xKey="week" yKey="value" />
);

const meta: Meta = { title: 'Surfaces/Section figures' };
export default meta;
type Story = StoryObj;
const figures: readonly G.Figure[] = [
  { id: 'waiting', term: 'Awaiting review', value: 3, meta: 'Open the current requests', href: '#requests' },
  { id: 'completed', term: 'Completed', value: 24, meta: 'This month' },
  { id: 'coverage', term: 'Coverage', value: 97, unit: '%' },
];

export const HeadlessInPane: Story = {
  render: () => (
    <Matrix maxWidth={960}>
      <State label="The pane keeps its heading; the figures add no surface or second heading" direction="column">
        <G.PaneGrid label="Connection details" areas={['main']} columns={['fill']}>
          <G.Pane area="main" content="full">
            <G.PaneSection>
              <G.Heading level={2}>Connection overview</G.Heading>
              <G.Section kind="figures" ariaLabel="Connection activity" items={figures} />
            </G.PaneSection>
          </G.Pane>
        </G.PaneGrid>
      </State>
    </Matrix>
  ),
};

export const States: Story = {
  render: () => (
    <Matrix maxWidth={960}>
      <State label="Known rows retain their geometry while loading" direction="column"><G.Section kind="figures" title="Activity" items={figures} isLoading /></State>
      <State label="Unknown loading shape uses the shared three-cell owner" direction="column"><G.Section kind="figures" ariaLabel="Activity loading" items={[]} isLoading /></State>
      <State label="Failure keeps the visible heading" direction="column"><G.Section kind="figures" title="Activity" items={figures} error={{ message: 'The activity could not be loaded.' }} /></State>
    </Matrix>
  ),
};

const trendFigures: readonly G.Figure[] = [
  { id: 'revenue', term: 'Revenue', value: '48.2M', meta: '12% vs last month', trend: 'up', trendChart: trend('Revenue, last weeks', [12, 14, 13, 18, 17, 22, 21, 27, 25, 31]) },
  { id: 'churn', term: 'Churn', value: '3.1', unit: '%', meta: '0.4 pt vs last month', trend: 'up', trendSense: 'lower-is-better', trendChart: trend('Churn, last weeks', [2, 2.4, 2.2, 2.9, 3.1]) },
  { id: 'cost', term: 'Cost per lead', value: '92k', meta: '8% vs last month', trend: 'down', trendSense: 'lower-is-better' },
  { id: 'orders', term: 'Orders', value: 310, meta: 'Same as last month', trend: 'flat', trendChart: trend('Orders, last weeks', [0, 0, 0, 0, 0]) },
];

/** `Figure.trend` marks the meta line (decorative triangle and the words in the tone, direction also in words); `trendChart` takes the ext Sparkline under the cell, always the neutral muted line; a series of zeros or no data draws no line, the cell is words only. */
export const TrendAndSparkline: Story = {
  render: () => (
    <Matrix maxWidth={960}>
      <State label="Up (success), up but lower is better (danger), down but lower is better (success), flat with a series of zeros (no line, words only); two cells carry a neutral trend line" direction="column"><G.Section kind="figures" title="Overview" items={trendFigures} /></State>
      <State label="Loading keeps the cells, the meta and the line's box" direction="column"><G.Section kind="figures" title="Overview" items={trendFigures} isLoading /></State>
    </Matrix>
  ),
};

/**
 * THE FLAT FIGURES (0.64.71, owner 2026-12-11 "A đi"). No tile, no ground, no border, no shadow and no line: a muted label over a foreground value,
 * the figures parted by whitespace only. A toned figure keeps its digits in the foreground and draws one small dot in the tone's colour before its label.
 */
export const ToneDotNeverInk: Story = {
  name: 'Flat: tone is a dot, never the digits (0.64.71)',
  render: () => (
    <Matrix maxWidth={960}>
      <State label="Live, waiting, behind (warning), silent (danger)" direction="column">
        <G.Section
          kind="figures"
          ariaLabel="Deployments"
          items={[
            { id: 'live', term: 'Running', value: 2 },
            { id: 'waiting', term: 'Waiting to install', value: 1 },
            { id: 'behind', term: 'Behind 1.4.0', value: 1, tone: 'warning' },
            { id: 'silent', term: 'License silent over 24 hours', value: 1, tone: 'danger' },
          ]}
        />
      </State>
    </Matrix>
  ),
};

const deltaFigures: readonly G.Figure[] = [
  { id: 'revenue', term: 'Revenue', value: '₫48.2M', delta: { text: '+12%', tone: 'success' } },
  { id: 'orders', term: 'New orders', value: 312, delta: { text: '−4%', tone: 'danger' } },
  { id: 'returning', term: 'Returning customers', value: 41, unit: '%', delta: { text: '0%', tone: 'neutral' } },
  { id: 'refunds', term: 'Refunds', value: 3 },
];

/** `Figure.delta` (0.64.71): the signed change in a soft chip right after the value (the Badge, the soft success, danger or neutral pair); the digits stay the foreground. */
export const DeltaChip: Story = {
  name: 'Flat with delta chips (0.64.71)',
  render: () => (
    <Matrix maxWidth={960}>
      <State label="Up (success), down (danger), no change (neutral), no delta" direction="column"><G.Section kind="figures" title="This month" items={deltaFigures} /></State>
      <State label="Loading: the chips are not drawn, the figures keep their place" direction="column"><G.Section kind="figures" title="This month" items={deltaFigures} isLoading /></State>
    </Matrix>
  ),
};

/** On a phone (375): 2 x 2 with a row gap, no cards; three figures keep two columns and the last odd one keeps its column. */
export const DeltaChipPhone: Story = {
  name: 'Flat on a phone, 2 x 2 (0.64.71)',
  render: () => (
    <Matrix maxWidth={343}>
      <State label="Four figures, 2 x 2" direction="column"><G.Section kind="figures" ariaLabel="This month" items={deltaFigures} /></State>
      <State label="Three figures, the last keeps its column" direction="column"><G.Section kind="figures" ariaLabel="This month" items={deltaFigures.slice(0, 3)} /></State>
    </Matrix>
  ),
};
