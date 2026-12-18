import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/MarkdownArticle', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.MarkdownArticle ariaLabel="Release notes" measure="reading">
    <h2>Cập nhật vận hành tháng 12</h2>
    <p>Hệ thống tự động đối chiếu đơn hàng và thông báo khi có chênh lệch tồn kho theo thời gian thực.</p>
    <ul>
      <li>Tự động gom đơn theo khung giờ giao hàng.</li>
      <li>Cảnh báo sớm các mặt hàng dưới ngưỡng an toàn.</li>
    </ul>
  </G.MarkdownArticle>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
