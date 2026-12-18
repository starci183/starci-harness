import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Accordion', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Accordion
    label="Câu hỏi thường gặp"
    defaultExpandedIds={['billing']}
    items={[
      {
        id: 'billing',
        title: 'Thanh toán theo tháng hay theo năm?',
        content: <G.Text>Bạn có thể chọn chu kỳ tháng hoặc năm và đổi bất cứ lúc nào trong phần cài đặt.</G.Text>,
      },
      {
        id: 'seats',
        title: 'Có giới hạn số thành viên không?',
        content: <G.Text>Gói Business bao gồm 10 thành viên và có thể mở rộng thêm theo nhu cầu.</G.Text>,
      },
      {
        id: 'security',
        title: 'Dữ liệu khách hàng được lưu ở đâu?',
        content: <G.Text>Toàn bộ dữ liệu được mã hoá khi lưu trữ và sao lưu tự động mỗi ngày.</G.Text>,
      },
    ]}
  />
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
