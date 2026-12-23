import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, within } from 'storybook/test';
import * as G from '../common/index.js';

/**
 * AN EXPANDABLE TABLE ROW (owner 2026-12-02; HeroUI's accordion): `DataTable` has no expansion state, so the app keeps which rows are open and puts a
 * `RowExpander` in the LAST cell, the caret at the row's END: one chevron, down when closed, turned up when open. It is a real button (`aria-expanded`), and
 * its press never presses the row. The detail is `renderDetail`: a row of its own under the record, across every column.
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

/** Look at: three rows, each with a muted chevron at the END of the row; pressing one turns it up with a short motion (the same glyph) and opens the detail across the whole table under that row, with no line between them; pressing it again closes it. */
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
          return row.name;
        }}
        renderDetail={(row) => open.has(row.id) ? <G.Text tone="muted">{row.detail}</G.Text> : null}
      />
    );
  },
};

type Line = G.DataTableRow & { readonly code: string; readonly customer: string; readonly state: string; readonly total: string };

const lines: ReadonlyArray<Line> = [
  { id: 'l1', code: 'DH-1001', customer: 'Chị Lan', state: 'Đơn mới', total: '450.000 đ' },
  { id: 'l2', code: 'DH-1002', customer: 'Anh Minh', state: 'Đang giao', total: '720.000 đ' },
];

/** Look at: a pressable, selectable table of five columns with one open row. The detail (fields, a list, a button) stands across the whole table; the record row keeps its own height; pressing inside the detail does nothing to the row; under 768 the detail stands under the row's values. */
export const OpenRowWithRecord: Story = {
  render: () => {
    const [open, setOpen] = useState<string | null>('l1');
    const [pressed, setPressed] = useState('');
    return (
      <G.Stack gap="row">
        <G.DataTable
          label="Đơn hoa"
          columns={[
            { id: 'code', label: 'Mã đơn', isRowHeader: true },
            { id: 'customer', label: 'Khách' },
            { id: 'state', label: 'Trạng thái' },
            { id: 'total', label: 'Tổng tiền', isNumeric: true },
            { id: 'expand', label: 'Chi tiết', isLabelHidden: true, align: 'end', width: 'fit' },
          ]}
          rows={lines}
          selectionMode="multiple"
          selectAllLabel="Chọn hết"
          selectRowLabel={(row) => `Chọn ${row.code}`}
          onRowAction={setPressed}
          emptyContent="Chưa có đơn"
          renderCell={(row, columnId) => columnId === 'expand'
            ? <G.RowExpander isExpanded={open === row.id} label={`Chi tiết ${row.code}`} onExpandedChange={(next) => setOpen(next ? row.id : null)} />
            : row[columnId as 'code' | 'customer' | 'state' | 'total']}
          renderDetail={(row) => open === row.id ? (
            <G.Stack gap="row">
              <G.Text>Bó hồng 20 bông, giao trước 9 giờ sáng ở Quận 3. Lời nhắn: chúc mừng sinh nhật chị Hoa, cả nhà mình luôn yêu chị.</G.Text>
              <G.Button variant="border" onPress={() => setPressed('detail')}>Mở hồ sơ</G.Button>
            </G.Stack>
          ) : null}
        />
        <output data-testid="pressed">{pressed}</output>
      </G.Stack>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const pressed = canvas.getByTestId('pressed');
    const detail = canvasElement.querySelector('.starci-core-data-table-detail');
    if (!(detail instanceof HTMLElement)) throw new Error('the open row draws no detail');
    const table = canvasElement.querySelector('[data-component="DataTable"]');
    await expect(detail.getBoundingClientRect().width).toBeGreaterThan((table?.getBoundingClientRect().width ?? 0) * 0.8);
    await userEvent.click(within(detail).getByText(/Bó hồng/));
    await expect(pressed.textContent).toBe('');
    await userEvent.click(within(detail).getByRole('button', { name: 'Mở hồ sơ' }));
    await expect(pressed.textContent).toBe('detail');
    await userEvent.click(canvas.getByText('DH-1002'));
    await expect(pressed.textContent).toBe('l2');
  },
};
