import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Toast', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="row">
    <G.Toast
      dismissLabel="Đóng thông báo"
      onDismiss={() => undefined}
      isPaused
      toast={{ id: 't1', version: 1, tone: 'affirmative', title: 'Đã lưu thay đổi', description: 'Cấu hình mới đã áp dụng cho toàn bộ nhóm.' }}
    />
    <G.Toast
      dismissLabel="Đóng thông báo"
      onDismiss={() => undefined}
      isPaused
      toast={{ id: 't2', version: 1, tone: 'informative', title: 'Đang đồng bộ danh bạ', description: 'Bạn có thể tiếp tục làm việc trong lúc chờ.' }}
    />
    <G.Toast
      dismissLabel="Đóng thông báo"
      onDismiss={() => undefined}
      isPaused
      toast={{ id: 't3', version: 1, tone: 'cautionary', title: 'Sắp đạt giới hạn tháng', action: { label: 'Xem gói', onAction: () => undefined } }}
    />
    <G.Toast
      dismissLabel="Đóng thông báo"
      onDismiss={() => undefined}
      isPaused
      toast={{ id: 't4', version: 1, tone: 'negative', title: 'Không thể gửi hoá đơn', description: 'Kiểm tra lại kết nối và thử lại.' }}
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
