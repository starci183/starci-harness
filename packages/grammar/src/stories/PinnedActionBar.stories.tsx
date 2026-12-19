import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/PinnedActionBar', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="section">
    <G.PinnedActionBar label="Save draft" visibility="always">
      <G.Button variant="primary" width="fill">Lưu thay đổi</G.Button>
    </G.PinnedActionBar>
    <G.PinnedActionBar
      label="Unsaved changes"
      visibility="always"
      summary={<G.Text>3 thay đổi chưa lưu</G.Text>}
      dismiss={<G.Button variant="border">Huỷ</G.Button>}
      commit={<G.Button variant="primary">Áp dụng</G.Button>}
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
