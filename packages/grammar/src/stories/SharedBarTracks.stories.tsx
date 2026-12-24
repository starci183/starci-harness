import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/**
 * Shared measure track-and-fill internal part (`core/barTrack.tsx`, `common/components-bar-track.css`, A13-03):
 * Progress (continuous + steps), Meter (continuous + segmented, Decision 9 accent fill), ProportionBar,
 * SegmentBar, FunnelChart, and IntervalChart sharing `--grammar-bar-track`, `--_bar-fill`, size ramp,
 * forced-colors, and Offset Pop contexts/grammar/offset-pop/look/progress.measure.yaml parity.
 */
const meta: Meta = {
  title: 'Data Views/Shared Bar Tracks (A13-03)',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const AllSixMeasureBars: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.SurfaceCard label="Progress (continuous and stepped)">
        <G.Stack gap="row">
          <G.Progress label="Catalog sync progress" value={68} />
          <G.Progress label="Onboarding steps" steps={{ total: 5, completed: 3 }} tone="success" />
        </G.Stack>
      </G.SurfaceCard>

      <G.SurfaceCard label="Meter (Decision 9: brand accent fill; segmented)">
        <G.Stack gap="row">
          <G.Meter label="Monthly AI credits used" value={64} valueLabel="640 / 1,000 credits" />
          <G.Meter label="Active connectors" value={3} minValue={0} maxValue={5} segments={5} valueLabel="3 of 5" />
          <G.Meter label="Error budget remaining" value={18} tone="cautionary" valueLabel="18%" />
        </G.Stack>
      </G.SurfaceCard>

      <G.SurfaceCard label="ProportionBar (shared BarTrack + BarFill)">
        <G.ProportionBar
          label="Orders by status"
          empty={<G.Text>No orders</G.Text>}
          parts={[
            { id: 'done', label: 'Fulfilled', value: 142, valueLabel: '142', tone: 'success' },
            { id: 'pending', label: 'In transit', value: 38, valueLabel: '38', tone: 'accent' },
            { id: 'issue', label: 'Delayed', value: 9, valueLabel: '9', tone: 'warning' },
          ]}
        />
      </G.SurfaceCard>

      <G.SurfaceCard label="SegmentBar (shared BarTrack + BarFill)">
        <G.SegmentBar
          label="Leads by channel"
          empty={<G.Text>No leads</G.Text>}
          series={[
            { id: 'booked', label: 'Booked', tone: 'accent' },
            { id: 'open', label: 'Open', tone: 'neutral' },
          ]}
          rows={[
            { id: 'zalo', label: 'Zalo OA', values: { booked: 24, open: 16 }, valueLabel: '24 / 40' },
            { id: 'web', label: 'Website', values: { booked: 18, open: 12 }, valueLabel: '18 / 30' },
          ]}
        />
      </G.SurfaceCard>

      <G.SurfaceCard label="FunnelChart (shared BarTrack + BarFill)">
        <G.FunnelChart
          label="Checkout funnel"
          empty={<G.Text>No funnel data</G.Text>}
          stages={[
            { label: 'Visits', count: 1200, value: '100%' },
            { label: 'Cart started', count: 540, value: '45%' },
            { label: 'Paid', count: 312, value: '26%', tone: 'success' },
          ]}
        />
      </G.SurfaceCard>

      <G.SurfaceCard label="IntervalChart (shared range BarTrack + BarFill)">
        <G.IntervalChart
          label="Response latency by region (ms)"
          empty={<G.Text>No readings</G.Text>}
          format={(v) => `${v} ms`}
          rows={[
            { label: 'Control (SG)', low: 110, high: 190, point: 145, isReference: true },
            { label: 'Edge (VN)', low: 62, high: 128, point: 88, tone: 'success' },
          ]}
        />
      </G.SurfaceCard>
    </G.Stack>
  ),
};
