import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import * as E from '../core/ext/recharts/index.js';
import { Matrix, State } from './fixtures.js';
import type { SVGProps } from 'react';
import { noop } from './fixtures.js';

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
 * THE FLAT FIGURES WITH INNER HAIRLINES (0.64.72, owner 2026-12-11, "kiểu có divider mỏng giữa các ribbon"). No tile, no ground and no outer border: a muted
 * label over a foreground value, a 1px hairline between the figures (inner lines only). A figure that needs the reader carries a soft `flag` chip under its value
 * (no tone dot any more); the label and the digits stay neutral.
 */
export const FlagChipUnderValue: Story = {
  name: 'Flat: a flag is a chip under the value, never a dot (0.64.72)',
  render: () => (
    <Matrix maxWidth={960}>
      <State label="Live, waiting, behind (warning), silent (danger)" direction="column">
        <G.Section
          kind="figures"
          ariaLabel="Deployments"
          items={[
            { id: 'live', term: 'Running', value: 2 },
            { id: 'waiting', term: 'Waiting to install', value: 1 },
            { id: 'behind', term: 'Behind 1.4.0', value: 1, flag: { text: 'Update needed', tone: 'warning' } },
            { id: 'silent', term: 'License silent over 24 hours', value: 1, flag: { text: 'Check now', tone: 'danger' } },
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

/** A long label next to a short one, and a flag on one of them (0.64.72): the values must share one line. */
const longLabelFigures: readonly G.Figure[] = [
  { id: 'running', term: 'Running', value: 2 },
  { id: 'waiting', term: 'Waiting to install', value: 1 },
  { id: 'behind', term: 'Behind 1.4.0', value: 1, flag: { text: 'Update needed', tone: 'warning' } },
  { id: 'silent', term: 'License connection lost for over 24 hours', value: 1, flag: { text: 'Check now', tone: 'danger' } },
];

/** On a phone (375): 2 x 2 split by one vertical and one horizontal hairline (a plus sign), no cards; three figures stand in one row when their values fit, else in one column. */
export const DeltaChipPhone: Story = {
  name: 'Flat on a phone, 2 x 2 (0.64.72)',
  render: () => (
    <Matrix maxWidth={343}>
      <State label="Four figures, 2 x 2" direction="column"><G.Section kind="figures" ariaLabel="This month" items={deltaFigures} /></State>
      <State label="A long label beside a short one: both values stand on one line (subgrid), the flags on one foot line" direction="column"><G.Section kind="figures" ariaLabel="Deployments" items={longLabelFigures} /></State>
      <State label="Five figures, 2 + 2 + 1: the last keeps column 1, the line above it runs the full width" direction="column"><G.Section kind="figures" ariaLabel="Deployments" items={[...longLabelFigures, { id: 'five', term: 'Paused', value: 0 }]} /></State>
      <State label="Three figures, the last keeps its column" direction="column"><G.Section kind="figures" ariaLabel="This month" items={deltaFigures.slice(0, 3)} /></State>
    </Matrix>
  ),
};

/** A play triangle drawn on its optical centre, as a run's resume command is. */
const PlayGlyph = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <path d="M7 4.5v15l12.5-7.5z" />
  </svg>
);

const PauseGlyph = (props: SVGProps<SVGSVGElement>) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <path d="M8 5v14M16 5v14" />
  </svg>
);

/** (2) + (3) The state strip of a workflow: "Trạng thái" is "Đang bật" in the success ink with its round pause at the end of the value line. */
export const FigureActionAndTone: Story = {
  render: () => (
    <div style={{ maxInlineSize: 880 }}>
      <G.Section
        kind="figures"
        ariaLabel="Trạng thái luồng"
        items={[
          { id: 'running', term: 'Trạng thái', value: 'Đang bật', meta: 'Nhận sự kiện mới', action: { label: 'Tạm dừng', source: PauseGlyph, onPress: noop } },
          { id: 'live', term: 'Đang chạy', value: 3, meta: 'Chạy 2 · Chờ bạn 1' },
          { id: 'queued', term: 'Đang chờ', value: 0 },
          { id: 'oldest', term: 'Chờ lâu nhất', value: '—' },
        ]}
      />
    </div>
  ),
};

/** (2) The same strip paused: "Tắt" in the default ink, the round play to resume, and the pending press. */
export const FigureActionPaused: Story = {
  render: () => (
    <div style={{ maxInlineSize: 880 }}>
      <G.Section
        kind="figures"
        ariaLabel="Trạng thái luồng"
        items={[
          { id: 'running', term: 'Trạng thái', value: 'Tắt', meta: 'Không nhận sự kiện mới · 2 lượt đang giữ', action: { label: 'Chạy lại', source: PlayGlyph, onPress: noop } },
          { id: 'live', term: 'Đang chạy', value: 2 },
          { id: 'queued', term: 'Đang chờ', value: 1 },
        ]}
      />
      <div style={{ blockSize: 24 }} />
      <G.Section
        kind="figures"
        ariaLabel="Đang tạm dừng"
        items={[
          { id: 'running', term: 'Trạng thái', value: 'Đang bật', action: { label: 'Tạm dừng', source: PauseGlyph, onPress: noop, isPending: true } },
          { id: 'live', term: 'Đang chạy', value: 1 },
        ]}
      />
    </div>
  ),
};

FigureActionAndTone.parameters = { ...{ layout: 'padded' }, ...FigureActionAndTone.parameters };

FigureActionPaused.parameters = { ...{ layout: 'padded' }, ...FigureActionPaused.parameters };
