import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Quote', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="section">
    <G.Quote
      source="Ghi chú khách hàng"
      byline="Lan Nguyễn, 09:41"
      text="Đội ngũ phản hồi rất nhanh và báo giá rõ ràng ngay trong buổi sáng."
    />
    <G.Quote
      variant="line"
      source="Trả lời Minh"
      text="Hẹn giao hàng vào 14:00 thứ Năm tại kho quận 7."
    />
    <G.Quote isLoading />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
