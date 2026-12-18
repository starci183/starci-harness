import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/NavLandmark', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="section">
    <G.NavLandmark label="Primary navigation" layout="bar">
      <G.Link href="#overview">Tổng quan</G.Link>
      <G.Link href="#orders">Đơn hàng</G.Link>
      <G.Link href="#customers">Khách hàng</G.Link>
      <G.Link href="#reports">Báo cáo</G.Link>
    </G.NavLandmark>
    <G.NavLandmark label="Section links" layout="scrolling">
      <G.Link href="#general">General</G.Link>
      <G.Link href="#billing">Billing</G.Link>
      <G.Link href="#security">Security</G.Link>
      <G.Link href="#integrations">Integrations</G.Link>
    </G.NavLandmark>
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
