import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

/* Rows, table heads, page heads and tab strips on a phone (0.64.119). Read at 390. */
const meta: Meta = { title: 'Surfaces/Phone rows, heads and tabs (0.64.119)' };
export default meta;
type Story = StoryObj;

const noop = () => undefined;
const mark = { avatar: { name: 'Hoa Mộc Spa' } } as const;

/** A short command stays beside a long description; a long one drops, and then every command of that list drops with it. */
export const RowCommands: Story = {
  render: () => (
    <Matrix maxWidth={390}>
      <State label="Short command beside three lines of words" direction="column">
        <G.Section kind="list" layout="settings" title="Thương hiệu" empty={null} items={[
          { id: 'logo', title: 'Logo', description: 'Chưa có logo: workspace hiện chữ viết tắt trên màu chính.', leading: mark, action: { label: 'Đổi', press: noop } },
          { id: 'accent', title: 'Màu chính', description: 'Hồng', action: { label: 'Đổi', press: noop } },
        ]} />
      </State>
      <State label="One command must drop, so both drop" direction="column">
        <G.Section kind="list" ariaLabel="Thành viên" empty={null} items={[
          { id: 'a', title: 'Minh An', description: 'Chủ sở hữu', leading: mark, action: { label: 'Sửa quyền', press: noop } },
          { id: 'b', title: 'Lan Nguyễn', description: 'Quản lý · nguoi1@vidu.vn · Hoạt động 21 giờ trước', leading: mark, action: { label: 'Sửa quyền', press: noop }, menu: { label: 'Thêm', entries: [{ id: 'x', label: 'Gỡ', onAction: noop }] } },
        ]} />
      </State>
      <State label="Settings row with a mark and a state: the state stands under the words" direction="column">
        <G.Section kind="list" layout="settings" ariaLabel="Tài khoản" empty={null} items={[
          { id: 'k', title: 'Khoá riêng', description: 'Nhập tay · Không trừ credit · dùng bởi 1 agent', leading: mark, badges: [{ label: 'Cần xử lý', state: 'error' }], onPress: noop },
        ]} />
      </State>
    </Matrix>
  ),
};

/** A stacked table row's button keeps a step from the card's edge. */
export const TableRowButton: Story = {
  render: () => (
    <div style={{ width: 390 }}>
      <G.DataTable
        label="Dữ liệu nhận"
        emptyContent="Chưa có lần nhận nào."
        columns={[{ id: 'at', label: 'Lúc' }, { id: 'why', label: 'Lý do' }, { id: 'act', label: 'Chạy lại', isLabelHidden: true }]}
        rows={[{ id: '1' }, { id: '2' }]}
        renderCell={(row, column) => column === 'at' ? '19:15, 20/11' : column === 'why' ? 'Chưa rõ lý do' : row.id === '1' ? <G.Button variant="border" onPress={noop}>Chạy lại</G.Button> : null}
      />
    </div>
  ),
};

/** A lone command shares the title's line; the description takes the width under both. */
export const LoneCommandHead: Story = {
  render: () => (
    <div style={{ width: 390 }}>
      <G.Page header={{ title: 'Bản triển khai', description: 'Phiên bản và lần cuối license báo về của từng khách.', actions: <G.Button onPress={noop}>Triển khai mới</G.Button> }}><G.Text>4 bản triển khai</G.Text></G.Page>
    </div>
  ),
};

/** The last tab selected: the tab the strip's edge cuts is hidden whole. */
export const CutTab: Story = {
  render: () => (
    <div style={{ width: 360 }}>
      <G.Tabs kind="views" label="Người quyết" selectedKey="ask" onSelect={noop} items={[
        { id: 'all', label: 'Tất cả', count: 0 },
        { id: 'team', label: 'Đội ngũ quyết', count: 0 },
        { id: 'auto', label: 'NIVO tự làm', count: 0 },
        { id: 'ask', label: 'Hỏi bạn', count: 0 },
      ]} />
    </div>
  ),
};
