import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/** A list of pressable rows inside the detail of an open table row. */
const meta: Meta = { title: 'Navigation & Data/Data table detail list', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

type Lane = G.DataTableRow & { readonly name: string; readonly state: string };
const lanes: ReadonlyArray<Lane> = [
  { id: 'a', name: 'Đơn DH0123 không còn bị ghi hai lần', state: 'Đang chạy' },
  { id: 'b', name: 'Tính lại công nợ của anh Bảy', state: 'Đang chờ' },
];
const steps: readonly G.ListRowData[] = [
  { id: 's1', title: 'kiểm tra kiểu', description: 'Đạt, 1 phút 36 giây, giữ 1,8 GB RAM, cao nhất 1,5 GB, xong lúc 14:24', onPress: noop },
  { id: 's2', title: 'kiểm tra mã', description: 'price-list.tsx 14:7, biến total được gán nhưng chưa dùng; 1 phút 28 giây, xong lúc 14:24', badges: [{ label: 'Lỗi', tone: 'danger' }], onPress: noop },
  { id: 's3', title: 'kiểm thử', description: 'Chưa chạy' },
];

export const OpenRowWithList: Story = {
  render: () => (
    <G.DataTable
      label="Việc của trại Tấn Dũng"
      phone="list"
      emptyContent="Chưa có việc"
      columns={[{ id: 'name', label: 'Việc', isRowHeader: true }, { id: 'state', label: 'Trạng thái' }]}
      rows={lanes}
      renderCell={(row, columnId) => (columnId === 'state' ? row.state : row.name)}
      renderDetail={(row) => row.id === 'a' ? <G.Section kind="list" title="Các bước" items={steps} empty={null} /> : null}
    />
  ),
};

const WIDE = ['Người giao', 'Máy chạy', 'Bắt đầu', 'Xong lúc', 'Nhánh', 'Lần thử', 'Bộ nhớ', 'Ghi chú'];
/** A table wider than its region: the open row's detail keeps the width of the region and stays in view while the columns scroll. The chosen row takes the neutral fill. */
export const OpenRowInWideTable: Story = {
  render: () => (
    <div style={{ inlineSize: 720 }}>
      <G.DataTable
        label="Việc của trại Tấn Dũng"
        phone="list"
        emptyContent="Chưa có việc"
        selectionMode="single"
        selectedIds={["b"]}
        columns={[{ id: 'name', label: 'Việc', isRowHeader: true }, { id: 'state', label: 'Trạng thái' }, ...WIDE.map((label) => ({ id: label, label }))]}
        rows={lanes}
        renderCell={(row, columnId) => (columnId === 'name' ? row.name : columnId === 'state' ? row.state : `${columnId} 14:24`)}
        renderDetail={(row) => row.id === 'a' ? <G.Section kind="list" title="Các bước" items={steps} empty={null} /> : null}
      />
    </div>
  ),
};
