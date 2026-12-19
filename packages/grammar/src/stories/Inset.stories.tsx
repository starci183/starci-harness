import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Inset', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="section">
    <G.Inset label="Waiting for approval">
      <G.Stack gap="inline">
        <G.Text isStrong>Quarterly budget renewal</G.Text>
        <G.Text tone="muted">Chờ quản lý xác nhận trước 17:00 hôm nay.</G.Text>
      </G.Stack>
    </G.Inset>
    <G.Inset label="Loading region" isLoading>
      <G.Stack gap="inline">
        <G.Text isStrong>Quarterly budget renewal</G.Text>
        <G.Text tone="muted">Loading details</G.Text>
      </G.Stack>
    </G.Inset>
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
