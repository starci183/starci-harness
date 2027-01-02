import type { Meta, StoryObj } from '@storybook/react-vite';
import * as E from '../core/ext/recharts/index.js';
import { Matrix, State } from './fixtures.js';

/**
 * The charts extension (`@starci/grammar/core/ext/recharts`): BarChart, LineChart, AreaChart, DonutChart and Sparkline, in Grammar tokens. The rows are generic
 * (orders per week); nothing here is a product word. Each chart is one named image whose box keeps its height in every state, at 1440 and 390.
 */
const meta: Meta = { title: 'Navigation & Data/Recharts', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

type Week = { readonly week: string; readonly orders: number };
const weekly: readonly Week[] = [
  { week: '2026-10-05', orders: 42 },
  { week: '2026-10-12', orders: 58 },
  { week: '2026-10-19', orders: 51 },
  { week: '2026-10-26', orders: 73 },
  { week: '2026-11-02', orders: 66 },
  { week: '2026-11-09', orders: 88 },
  { week: '2026-11-16', orders: 94 },
];
const none: readonly Week[] = [];
const day = (value: string | number) => new Date(`${value}T00:00:00Z`).toLocaleDateString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const count = (value: number) => value.toLocaleString('en');

/** One series of bars with axis titles, formatted dates and counts; the tooltip is a shadowless Grammar surface. */
export const BarChart: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="Bars, accent" direction="column">
        <E.BarChart data={weekly} xKey="week" yKey="orders" ariaLabel="Orders per week" emptyLabel="No orders yet" xAxisLabel="Week of" yAxisLabel="Orders" seriesLabel="Orders" formatX={day} formatY={count} />
      </State>
      <State label="Bars, success, short" direction="column">
        <E.BarChart data={weekly} xKey="week" yKey="orders" tone="success" height={160} ariaLabel="Orders per week" emptyLabel="No orders yet" formatX={day} />
      </State>
    </Matrix>
  ),
};

/** highlightLast: the latest week in the ink, the weeks before it in the tone as ever; the chart's name ends with the latest value. */
export const BarChartHighlightLast: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="highlightLast, accent" direction="column">
        <E.BarChart data={weekly} xKey="week" yKey="orders" highlightLast ariaLabel="Orders per week" emptyLabel="No orders yet" formatX={day} formatY={count} />
      </State>
      <State label="highlightLast, success, short" direction="column">
        <E.BarChart data={weekly} xKey="week" yKey="orders" tone="success" height={160} highlightLast ariaLabel="Orders per week" emptyLabel="No orders yet" formatX={day} formatY={count} />
      </State>
    </Matrix>
  ),
};

/** One series as a line, each tone in turn. */
export const LineChart: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="Line, info" direction="column">
        <E.LineChart data={weekly} xKey="week" yKey="orders" tone="info" ariaLabel="Orders per week" emptyLabel="No orders yet" xAxisLabel="Week of" yAxisLabel="Orders" seriesLabel="Orders" formatX={day} />
      </State>
      <State label="Line, warning, no titles" direction="column">
        <E.LineChart data={weekly} xKey="week" yKey="orders" tone="warning" height={160} ariaLabel="Orders per week" emptyLabel="No orders yet" formatX={day} />
      </State>
    </Matrix>
  ),
};

/** The bare trend line: no axes, no tooltip, 32px high, always the neutral muted ink; no data or only zeros draws nothing. */
export const Sparkline: Story = {
  render: () => (
    <Matrix maxWidth={360}>
      <State label="Sparkline, a trend" direction="column">
        <E.Sparkline data={weekly} xKey="week" yKey="orders" ariaLabel="Orders, last 7 weeks" />
      </State>
      <State label="Sparkline, no data or all zeros: nothing is drawn" direction="column">
        <E.Sparkline data={none} xKey="week" yKey="orders" ariaLabel="Orders, last 7 weeks" />
        <E.Sparkline data={weekly.map((row) => ({ ...row, orders: 0 }))} xKey="week" yKey="orders" ariaLabel="Orders, last 7 weeks" />
      </State>
    </Matrix>
  ),
};

/** Loading is a Skeleton of the chart's box; empty is the app's words in that same box. */
export const LoadingAndEmpty: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="Loading" direction="column">
        <E.BarChart data={weekly} xKey="week" yKey="orders" isLoading ariaLabel="Orders per week" emptyLabel="No orders yet" />
        <E.Sparkline data={weekly} xKey="week" yKey="orders" isLoading ariaLabel="Orders, last 7 weeks" />
      </State>
      <State label="Empty" direction="column">
        <E.LineChart data={none} xKey="week" yKey="orders" ariaLabel="Orders per week" emptyLabel="No orders yet" />
      </State>
    </Matrix>
  ),
};

type Day = { readonly day: string; readonly lessons: number; readonly quizzes: number };
const activity: readonly Day[] = [
  { day: '2026-11-10', lessons: 3, quizzes: 1 },
  { day: '2026-11-11', lessons: 5, quizzes: 2 },
  { day: '2026-11-12', lessons: 4, quizzes: 3 },
  { day: '2026-11-13', lessons: 7, quizzes: 2 },
  { day: '2026-11-14', lessons: 6, quizzes: 4 },
  { day: '2026-11-15', lessons: 2, quizzes: 1 },
  { day: '2026-11-16', lessons: 8, quizzes: 5 },
];
const noActivity: readonly Day[] = [];

/** Activity over time: one series with a soft fill of its token, two series stacked with a legend, then loading and empty. */
export const AreaChart: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="Area, one series" direction="column">
        <E.AreaChart data={activity} xKey="day" yKey="lessons" ariaLabel="Lessons per day" emptyLabel="No activity yet" yAxisLabel="Lessons" seriesLabel="Lessons" formatX={day} />
      </State>
      <State label="Area, two series stacked" direction="column">
        <E.AreaChart
          data={activity}
          xKey="day"
          yKey="lessons"
          seriesLabel="Lessons"
          series={[{ key: 'quizzes', label: 'Quizzes' }]}
          stacked
          height={200}
          ariaLabel="Lessons and quizzes per day"
          emptyLabel="No activity yet"
          formatX={day}
        />
      </State>
      <State label="Loading and empty" direction="column">
        <E.AreaChart data={activity} xKey="day" yKey="lessons" isLoading height={160} ariaLabel="Lessons per day" emptyLabel="No activity yet" />
        <E.AreaChart data={noActivity} xKey="day" yKey="lessons" height={160} ariaLabel="Lessons per day" emptyLabel="No activity yet" />
      </State>
    </Matrix>
  ),
};

const topics: readonly E.DonutSegment[] = [
  { label: 'Algebra', value: 30 },
  { label: 'Geometry', value: 20 },
  { label: 'Calculus', value: 25 },
  { label: 'Statistics', value: 10 },
  { label: 'Logic', value: 5 },
  { label: 'Sets', value: 6 },
  { label: 'Proofs', value: 4 },
];

/** Parts of a whole: topics folded past six into Other, progress with a centre figure, then loading and empty. */
export const DonutChart: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="Topics, folded into Other" direction="column">
        <E.DonutChart data={topics} ariaLabel="Lessons by topic" emptyLabel="No lessons yet" centerFigure="100" centerCaption="lessons" otherLabel="Other" />
      </State>
      <State label="Progress" direction="column">
        <E.DonutChart
          data={[
            { label: 'Done', value: 68, tone: 'success' },
            { label: 'Left', value: 32, tone: 'default' },
          ]}
          ariaLabel="Course progress"
          emptyLabel="Not started"
          centerFigure="68%"
          centerCaption="done"
          size={128}
        />
      </State>
      <State label="Loading and empty" direction="column">
        <E.DonutChart data={topics} isLoading ariaLabel="Lessons by topic" emptyLabel="No lessons yet" />
        <E.DonutChart data={[]} size={96} ariaLabel="Lessons by topic" emptyLabel="No lessons yet" />
      </State>
    </Matrix>
  ),
};

type Booked = { readonly day: string; readonly booked: number };
const bookings: readonly Booked[] = [
  { day: 'Thu', booked: 7 },
  { day: 'Fri', booked: 8 },
  { day: 'Sat', booked: 9 },
  { day: 'Sun', booked: 9 },
  { day: 'Mon', booked: 4 },
  { day: 'Tue', booked: 2 },
  { day: 'Wed', booked: 2 },
];

/**
 * Chosen bars, a capacity line and the quiet colour mode. `highlight` sets the chosen bars apart (the days that need attention) in `highlightTone` or the ink, the rest as they always look;
 * `capacity` draws a dashed line at a level the bars are read against, labelled, and the scale always reaches it; `showValues` writes each bar's value above it; `quiet` keeps the
 * bars to one grey and the ink so a screen of several charts spends its accent once.
 */
export const BarChartChosenBarsAndCapacity: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="Chosen bars in danger, capacity line, quiet" direction="column">
        <E.BarChart data={bookings} xKey="day" yKey="booked" quiet highlight={['Tue', 'Wed']} highlightTone="danger" capacity={{ value: 9, label: 'Capacity 9' }} showValues height={200} ariaLabel="Bookings per day" emptyLabel="No bookings yet" />
      </State>
      <State label="Chosen bars by test, tone accent" direction="column">
        <E.BarChart data={bookings} xKey="day" yKey="booked" highlight={(row) => row.booked <= 2} capacity={{ value: 12, label: 'Capacity 12' }} height={200} ariaLabel="Bookings per day" emptyLabel="No bookings yet" />
      </State>
      <State label="Quiet only: every bar the ink" direction="column">
        <E.BarChart data={bookings} xKey="day" yKey="booked" quiet height={160} ariaLabel="Bookings per day" emptyLabel="No bookings yet" />
      </State>
    </Matrix>
  ),
};

/** A bar has one look: marking one changes that one, and the others look as they do in a chart that marks none. */
export const BarChartOneLook: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      {(['quiet', 'accent'] as const).map((look) => (
        <State key={look} label={look === 'quiet' ? 'Quiet: no mark, none chosen, one chosen' : 'In a tone: no mark, none chosen, one chosen'} direction="column">
          {[undefined, [], ['Wed']].map((highlight, index) => (
            <E.BarChart key={index} data={bookings} xKey="day" yKey="booked" quiet={look === 'quiet'} {...(highlight === undefined ? {} : { highlight })} height={120} ariaLabel="Bookings per day" emptyLabel="No bookings yet" />
          ))}
        </State>
      ))}
    </Matrix>
  ),
};

const nearLimit = [0.93, 1.02, 0.97, 1.4, 0.99, 0.6, 1.08].map((value, index) => ({ day: `D${index + 1}`, value }));
const millions = (value: number) => `${value.toLocaleString('vi-VN')} tr`;

/** Values just under, on and over the limit: the line never runs through a number, and a number keeps its unit on its line, on a phone too. */
export const BarChartValuesNearTheLimit: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="The line beside the values" direction="column">
        <E.BarChart data={nearLimit} xKey="day" yKey="value" quiet showValues capacity={{ value: 1, label: 'Limit 1 tr' }} height={200} ariaLabel="Spent per day" emptyLabel="Nothing yet" formatY={millions} />
      </State>
    </Matrix>
  ),
};

/** The name of a limit stands over the drawing, never on a bar, also when every bar is taller than the line, and clear of the values over the bars. */
export const BarChartLimitUnderTheBars: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="A limit every day passes" direction="column">
        <E.BarChart data={weekly} xKey="week" yKey="orders" quiet capacity={{ value: 30, label: 'Planned 30 orders a week' }} height={200} ariaLabel="Orders per week" emptyLabel="No orders yet" formatX={day} />
      </State>
      <State label="The same with its values" direction="column">
        <E.BarChart data={weekly} xKey="week" yKey="orders" quiet showValues capacity={{ value: 30, label: 'Planned 30 orders a week' }} height={200} ariaLabel="Orders per week" emptyLabel="No orders yet" formatX={day} />
      </State>
      <State label="A limit on an area" direction="column">
        <E.AreaChart data={weekly} xKey="week" yKey="orders" capacity={{ value: 30, label: 'Planned 30 orders a week' }} height={200} ariaLabel="Orders per week" emptyLabel="No orders yet" formatX={day} />
      </State>
    </Matrix>
  ),
};
