import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { TREE } from './vaultFixtures.js';

/**
 * ONE ROW SIZE (0.64.48): every `ListRow` of a `Section kind="list"`, the `FileTree` row and the `Sidebar` entry read the same
 * `--grammar-nav-item-*` tokens: at least the one control size tall (40 on a desk, 44 on a phone), 4 block and 8 inline padding (0.64.52), 8 gaps, the title 14 on a
 * 20 line, the menu "..." the `RowMore` of the same size shown on hover or focus. A one-line row is exactly that size with or without its "..." (the row's actions take the 4
 * back); a row of two or more lines grows and keeps 4 against its dividers (the three-line row below).
 */
const meta: Meta = { title: 'Surfaces/One row size (0.64.48)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const menu = (name: string) => ({ label: `Thêm thao tác: ${name}`, entries: [{ id: 'edit', label: 'Sửa' }, { id: 'remove', label: 'Gỡ' }] });

export const ListRowsBesideTheTree: Story = {
  render: () => (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 16rem) minmax(0, 1fr)', gap: '1.5rem', alignItems: 'start' }}>
      <G.FileTree label="Tệp" nodes={TREE} defaultExpandedIds={['f-services']} selectedId="n-price" menuFor={() => [{ id: 'rename', label: 'Đổi tên' }]} />
      <G.Section
        kind="list"
        title="Nhà cung cấp"
        empty={null}
        items={[
          { id: 'zalo', title: 'Zalo OA', menu: menu('Zalo OA') },
          { id: 'mail', title: 'Email giao dịch', menu: menu('Email giao dịch'), onPress: () => undefined },
          { id: 'pay', title: 'Cổng thanh toán', description: 'Đã kết nối từ 01/12/2026', badges: [{ label: 'Đang chạy', tone: 'success' }], menu: menu('Cổng thanh toán') },
          { id: 'sms', title: 'SMS Brandname' },
          {
            id: 'hook',
            title: 'Webhook đơn hàng',
            description: 'Gửi mỗi đơn mới tới hệ thống kho; thử lại ba lần khi kho không trả lời, rồi báo cho người phụ trách ca.',
            badges: [{ label: 'Lỗi', tone: 'danger' }],
            menu: menu('Webhook đơn hàng'),
          },
        ]}
      />
    </div>
  ),
};
