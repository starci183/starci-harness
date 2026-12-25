import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Toast', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const TOASTS: ReadonlyArray<G.ToastRecord> = [
  { id: 'info', version: 1, tone: 'informative', title: 'Đã chép mã đơn DH0123' },
  { id: 'warning', version: 1, tone: 'cautionary', title: 'Sắp hết lượt gửi', description: 'Đã dùng 90% trong tháng.' },
  { id: 'success', version: 1, tone: 'affirmative', title: 'Đã lưu thông tin khách' },
  { id: 'error', version: 1, tone: 'negative', title: 'Chưa gửi được tin', description: 'Mạng đang chập chờn.', action: { label: 'Gửi lại', onAction: () => undefined } },
  { id: 'pending', version: 1, tone: 'pending', title: 'Đang đồng bộ danh bạ', description: 'Bạn có thể tiếp tục làm việc trong lúc chờ.' },
];

/** The longest a toast gets: a title over two lines, a reason over two, one cut after two, a long action, an action without a description. */
const LONG: ReadonlyArray<G.ToastRecord> = [
  { id: 'reason', version: 1, tone: 'negative', title: 'Nhà cung cấp từ chối thao tác này', description: 'Kiểm tra lại quyền truy cập của tài khoản rồi thử lại sau ít phút.' },
  { id: 'title', version: 1, tone: 'affirmative', title: 'Đã chuyển 128 khách hàng sang nhóm Khách quen của chi nhánh Quận 7', description: 'Danh sách đã được cập nhật.' },
  { id: 'action', version: 1, tone: 'cautionary', title: 'Kết nối Zalo sắp hết hạn', description: 'Còn 2 ngày.', action: { label: 'Mở cài đặt kết nối nhà cung cấp', onAction: () => undefined } },
  { id: 'cut', version: 1, tone: 'informative', title: 'Báo cáo tháng 11 đã sẵn sàng', description: 'Báo cáo gồm doanh thu, đơn huỷ, khách mới và khách quay lại của cả ba chi nhánh, so với cùng kỳ năm trước.', meta: '2 phút' },
  { id: 'undo', version: 1, tone: 'affirmative', title: 'Đã xoá ghi chú', action: { label: 'Hoàn tác', onAction: () => undefined } },
];

const Scene = ({ toasts = TOASTS }: { readonly toasts?: ReadonlyArray<G.ToastRecord> }) => (
  <div style={{ maxWidth: '24rem' }}>
    <G.Stack gap="row">
      {toasts.map((toast) => <G.Toast key={toast.id} toast={toast} dismissLabel="Đóng thông báo" onDismiss={() => undefined} isPaused />)}
    </G.Stack>
  </div>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
export const LongWords: Story = { render: () => <Scene toasts={LONG} /> };

/** The marks of an `Alert` and of a toast are one set at one size, and each stands level with the first line of its words. */
export const BesideAlerts: Story = {
  render: () => (
    <div style={{ maxWidth: '24rem' }}>
      <G.Stack gap="row">
        <G.Alert tone="affirmative" title="Đã nhận đủ tiền đơn DH0123" />
        <G.Alert tone="negative" title="Chưa kết nối được Zalo" description="Đăng nhập lại để nhận tin mới." />
        <G.Alert tone="cautionary" title="Sắp hết lượt gửi" description="Đã dùng 90% trong tháng." action={{ label: 'Xem gói', onAction: () => undefined }} />
        <G.Alert tone="informative" title="Bản mới có lịch hẹn" />
        <G.Alert tone="pending" title="Đang đồng bộ danh bạ" />
        {TOASTS.map((toast) => <G.Toast key={toast.id} toast={toast} dismissLabel="Đóng thông báo" onDismiss={() => undefined} isPaused />)}
      </G.Stack>
    </div>
  ),
};
