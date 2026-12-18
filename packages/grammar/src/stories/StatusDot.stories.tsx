import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

const TONES: ReadonlyArray<G.StatusDotTone> = ['neutral', 'accent', 'info', 'success', 'warning', 'danger', 'pink'];

const meta: Meta = {
  title: 'Self/StatusDot',
};
export default meta;

type Story = StoryObj;

export const StaticAndEcho: Story = {
  render: () => (
    <Matrix>
      <State label="Static dots (all built-in tones)">
        {TONES.map((tone) => (
          <G.StatusDot key={tone} tone={tone} aria-label={`Status: ${tone}`} />
        ))}
      </State>
      <State label="Live echo dots (expanding ring, static under reduced motion)">
        {TONES.map((tone) => (
          <G.StatusDot key={`echo-${tone}`} tone={tone} echo aria-label={`Live: ${tone}`} />
        ))}
      </State>
      <State label="Sizes (sm, md, lg)">
        <G.StatusDot tone="success" size="sm" aria-label="Small online" />
        <G.StatusDot tone="success" size="md" aria-label="Medium online" />
        <G.StatusDot tone="success" size="lg" aria-label="Large online" />
      </State>
    </Matrix>
  ),
};

export const Loading: Story = {
  render: () => (
    <Matrix>
      <State label="Loading (skeleton parity)">
        <G.StatusDot tone="success" aria-label="Online" isLoading />
        <G.StatusDot tone="warning" size="lg" aria-label="Degraded" isLoading />
      </State>
    </Matrix>
  ),
};
