import type { Meta, StoryObj } from '@storybook/react';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Meter' };
export default meta;

type Story = StoryObj;

/** The quiet reading: label and value muted, 12 regular; the default keeps the foreground label at 14 medium. */
export const QuietMeter: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Meter label="Storage" valueLabel="3.2 of 5 GB" value={64} />
      <G.Meter label="Credit this month" valueLabel="7,200 / 10,000" value={72} labelTone="muted" tone="foreground" size="sm" />
    </G.Stack>
  ),
};

QuietMeter.parameters = { ...{ layout: 'padded' }, ...QuietMeter.parameters };

const render = () => (
  <div style={{ display: 'grid', gap: 'var(--grammar-section-gap)', maxInlineSize: 420 }}>
    <G.Meter label="Documents" value={40} valueLabel="20 of 50 MB" tone="foreground" />
    <G.Meter label="Documents" value={92} valueLabel="46 of 50 MB" tone="foreground" />
    <G.Meter label="Documents" value={100} valueLabel="50 of 50 MB" tone="foreground" />
    <G.Meter label="Capabilities" value={2} maxValue={3} segments={3} valueLabel="2 of 3" tone="foreground" />
    <G.Progress label="Upload" value={40} tone="foreground" />
    <G.Meter label="Documents (neutral keeps the accent)" value={40} tone="neutral" />
  </div>
);

export const Light: Story = {
  name: 'Foreground fill at 40, 92 and 100 %',
  render,
};

export const Dark: Story = {
  name: 'Foreground fill at 40, 92 and 100 % (dark)',
  globals: { grammarTheme: 'dark' },
  render,
};

Light.parameters = { ...{ grammar: { bleed: false } }, ...Light.parameters };

Dark.parameters = { ...{ grammar: { bleed: false } }, ...Dark.parameters };
