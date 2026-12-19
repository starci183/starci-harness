import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/ReplyStrip', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="row">
    <G.ReplyStrip
      author="Lan Nguyễn"
      text="Đã xác nhận lịch giao hàng lúc 14:00 thứ Năm."
      label="Trả lời tin của Lan Nguyễn: Đã xác nhận lịch giao hàng lúc 14:00 thứ Năm."
    />
    <G.ReplyStrip
      author="Trợ lý đơn hàng"
      text="Đơn #1042 đã chuyển sang trạng thái chờ duyệt."
      label="Trả lời tin của Trợ lý đơn hàng"
      onPress={() => undefined}
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
