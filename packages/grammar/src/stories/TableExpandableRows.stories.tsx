import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';

/**
 * AN EXPANDABLE TABLE ROW (owner 2026-12-02; HeroUI's accordion): `DataTable` has no expansion state, so the app keeps which rows are open and puts a
 * `RowExpander` in the LAST cell, the caret at the row's END: one chevron, down when closed, turned up when open. It is a real button (`aria-expanded`), and
 * its press never presses the row. The detail is the app's: here it stands under the row's words in the first cell.
 */
const meta: Meta = { title: 'Surfaces/Table expandable rows' };
export default meta;

type Story = StoryObj;
type Order = G.DataTableRow & { readonly name: string; readonly status: string; readonly detail: string };

const rows: ReadonlyArray<Order> = [
  { id: 'a', name: 'Đơn 1042 · Acme', status: 'Đã thanh toán', detail: '3 dịch vụ: cắt, nhuộm, hấp dầu. Thanh toán qua chuyển khoản lúc 09:12.' },
  { id: 'b', name: 'Đơn 1043 · Globex', status: 'Chờ cọc', detail: 'Chờ khách cọc tối đa 24 giờ, sau đó nhả chỗ cho khách khác.' },
  { id: 'c', name: 'Đơn 1044 · Initech', status: 'Quá hạn', detail: 'Nhắc lần 5 chưa được trả lời; chuyển cho nhân viên phụ trách ca.' },
];

const columns: ReadonlyArray<G.DataTableColumn<Order>> = [
  { id: 'name', label: 'Đơn hàng', isRowHeader: true },
  { id: 'status', label: 'Trạng thái' },
  { id: 'expand', label: 'Chi tiết', isLabelHidden: true, align: 'end', width: 'fit' },
];

/** Look at: three rows, each with a muted chevron at the END of the row; pressing one turns it up with a short motion (the same glyph) and opens the detail under that row's name; pressing it again closes it. */
export const ExpandableRows: Story = {
  render: () => {
    const [open, setOpen] = useState<ReadonlySet<string>>(new Set(['b']));
    const toggle = (id: string, next: boolean) => setOpen((now) => { const copy = new Set(now); if (next) copy.add(id); else copy.delete(id); return copy; });
    return (
      <G.DataTable
        label="Đơn hàng"
        columns={columns}
        rows={rows}
        emptyContent="Chưa có đơn"
        renderCell={(row, columnId) => {
          if (columnId === 'expand') return <G.RowExpander isExpanded={open.has(row.id)} label={`${open.has(row.id) ? 'Đóng' : 'Xem'} chi tiết ${row.name}`} onExpandedChange={(next) => toggle(row.id, next)} />;
          if (columnId === 'status') return row.status;
          return open.has(row.id) ? <div><div>{row.name}</div><div style={{ color: 'var(--muted)', fontSize: 12, lineHeight: '17px' }}>{row.detail}</div></div> : row.name;
        }}
      />
    );
  },
};
