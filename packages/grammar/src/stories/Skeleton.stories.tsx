import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Skeleton', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="row">
    <G.Skeleton shape="text" lines={2} />
    <G.Cluster gap="inline">
      <G.Skeleton shape="circle" size="sm" />
      <G.Skeleton shape="circle" size="md" />
    </G.Cluster>
    <G.Skeleton shape="rect" ratio="landscape" />
    <G.Skeleton shape="field" />
    <G.Skeleton shape="button" />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
