import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Disclosure', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="section">
    <G.Disclosure
      title="Chi tiết giao hàng"
      summary="2 kiện hàng"
      defaultExpanded
      body={<G.Text>Dự kiến giao trong 24 giờ tại nội thành TP.HCM.</G.Text>}
    />
    <G.Disclosure
      kind="quiet"
      title="Bằng chứng đối soát (2)"
      body={<G.Text tone="muted">Đã khớp biên lai chuyển khoản và phiếu xuất kho.</G.Text>}
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
