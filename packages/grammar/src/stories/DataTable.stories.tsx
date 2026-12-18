import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State, noop } from './fixtures.js';

type OrderRow = G.DataTableRow & {
  readonly code: string;
  readonly customer: string;
  readonly status: G.InlineStatusState;
  readonly statusLabel: string;
  readonly total: string;
};

const COLUMNS: ReadonlyArray<G.DataTableColumn<OrderRow>> = [
  { id: 'code', label: 'Order', isRowHeader: true, width: 'fit' },
  { id: 'customer', label: 'Customer', width: 'fill', truncate: true },
  { id: 'status', label: 'Status', priority: 'high', width: 'fit' },
  { id: 'total', label: 'Total', isNumeric: true, align: 'end', priority: 'low', width: 'fit' },
];

const ROWS: ReadonlyArray<OrderRow> = [
  { id: 'ord-1', code: 'ORD-1042', customer: 'Công ty TNHH Minh Phát', status: 'done', statusLabel: 'Delivered', total: '12,450,000 VND', href: '#ord-1042' },
  { id: 'ord-2', code: 'ORD-1043', customer: 'Nguyễn Thị Lan Anh', status: 'running', statusLabel: 'Shipping', total: '3,200,000 VND', edgeTone: 'info' },
  { id: 'ord-3', code: 'ORD-1044', customer: 'Cửa hàng Hòa Bình', status: 'waiting', statusLabel: 'Awaiting approval', total: '8,900,000 VND', edgeTone: 'warning' },
  { id: 'ord-4', code: 'ORD-1045', customer: 'Trần Quốc Bảo', status: 'error', statusLabel: 'Payment failed', total: '1,850,000 VND', groundTone: 'danger' },
];

const renderCell = (row: OrderRow, columnId: string) => {
  switch (columnId) {
    case 'code':
      return row.code;
    case 'customer':
      return row.customer;
    case 'status':
      return <G.InlineStatus state={row.status} label={row.statusLabel} />;
    case 'total':
      return row.total;
    default:
      return null;
  }
};

const meta: Meta = {
  title: 'Self/DataTable',
};
export default meta;

type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.DataTable
      label="Recent orders"
      columns={COLUMNS}
      rows={ROWS}
      renderCell={renderCell}
      onRowAction={noop}
      totals={{ label: 'Total', values: { total: '26,400,000 VND' } }}
      emptyContent={<G.EmptyNotice message="No orders yet" description="New orders appear here once confirmed." />}
    />
  ),
};

export const States: Story = {
  render: () => (
    <Matrix>
      <State label="Loading (skeleton rows)" direction="column">
        <G.DataTable
          label="Loading orders"
          columns={COLUMNS}
          rows={ROWS}
          renderCell={renderCell}
          isLoading
          emptyContent={<G.EmptyNotice message="No orders yet" />}
        />
      </State>
      <State label="Empty" direction="column">
        <G.DataTable
          label="Empty orders"
          columns={COLUMNS}
          rows={[]}
          renderCell={renderCell}
          emptyContent={<G.EmptyNotice message="No matching orders" description="Try clearing the active filter." />}
        />
      </State>
      <State label="Error" direction="column">
        <G.DataTable
          label="Failed orders"
          columns={COLUMNS}
          rows={[]}
          renderCell={renderCell}
          error={{ message: 'Could not load orders', description: 'Check your connection and retry.', actionLabel: 'Retry', onAction: noop }}
          emptyContent={<G.EmptyNotice message="No orders" />}
        />
      </State>
    </Matrix>
  ),
};
