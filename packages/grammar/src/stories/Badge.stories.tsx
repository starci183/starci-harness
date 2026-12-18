import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, StarGlyph, State } from './fixtures.js';

const meta: Meta = {
  title: 'Self/Badge',
};
export default meta;

type Story = StoryObj;

export const TonesAndDots: Story = {
  render: () => (
    <Matrix>
      <State label="Tones">
        <G.Badge>Neutral</G.Badge>
        <G.Badge tone="accent">Featured</G.Badge>
        <G.Badge tone="info">Syncing</G.Badge>
        <G.Badge tone="success">Delivered</G.Badge>
        <G.Badge tone="warning">Pending</G.Badge>
        <G.Badge tone="danger">Failed</G.Badge>
        <G.Badge tone="muted">Archived</G.Badge>
        <G.Badge tone="pink">Hỏi bạn</G.Badge>
      </State>
      <State label="Leading icon and status dots (isDot / isLive)">
        <G.Badge tone="accent" startContent={<G.Icon source={StarGlyph} usage="control" />}>Recommended</G.Badge>
        <G.Badge tone="success" isDot>Online</G.Badge>
        <G.Badge tone="info" isDot isLive>Live feed</G.Badge>
        <G.Badge tone="warning" isDot>Degraded</G.Badge>
        <G.Badge tone="danger" isDot>Disconnected</G.Badge>
      </State>
    </Matrix>
  ),
};

export const Loading: Story = {
  render: () => (
    <Matrix>
      <State label="Loading (skeleton parity)">
        <G.Badge isLoading>Delivered</G.Badge>
        <G.Badge tone="success" isDot isLoading>Online</G.Badge>
      </State>
    </Matrix>
  ),
};
