import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Kbd', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="row">
    <G.Cluster gap="inline">
      <G.Text>Open command palette:</G.Text>
      <G.Kbd keys={['command', 'k']} />
    </G.Cluster>
    <G.Cluster gap="inline">
      <G.Text>Lưu thay đổi nhanh:</G.Text>
      <G.Kbd keys={['ctrl', 's']} />
    </G.Cluster>
    <G.Cluster gap="inline">
      <G.Text>Dismiss dialog:</G.Text>
      <G.Kbd keys={['escape']} />
    </G.Cluster>
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
