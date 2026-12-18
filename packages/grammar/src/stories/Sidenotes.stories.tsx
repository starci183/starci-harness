import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Sidenotes', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Sidenotes
    title="Terms in this guide"
    foldLabel={(count) => `Terms (${count})`}
    notes={[
      { id: 'workspace', term: 'Workspace', note: 'Không gian làm việc chung chứa dự án và thành viên của một đội.' },
      { id: 'webhook', term: 'Webhook', note: 'Địa chỉ nhận thông báo tự động khi trạng thái đơn hàng thay đổi.' },
    ]}
  >
    <G.Stack gap="row">
      <G.Text>
        Mỗi doanh nghiệp bắt đầu với một <G.SidenoteTerm id="workspace">Workspace</G.SidenoteTerm> riêng để quản lý đơn hàng và khách hàng.
      </G.Text>
      <G.Text>
        Khi cần đồng bộ sang hệ thống kế toán, hãy cấu hình <G.SidenoteTerm id="webhook">Webhook</G.SidenoteTerm> trong phần cài đặt tích hợp.
      </G.Text>
    </G.Stack>
  </G.Sidenotes>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
