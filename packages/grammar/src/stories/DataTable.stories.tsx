import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State, noop } from './fixtures.js';
import { useState } from 'react';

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

/* ---------- a selected table row ---------- */

type Customer = G.DataTableRow & { readonly name: string; readonly plan: string; readonly seats: number; readonly city: string };

const CUSTOMERS: readonly Customer[] = [
  { id: 'c1', name: 'Sao Mai Studio', plan: 'Team', seats: 8, city: 'Ho Chi Minh City' },
  { id: 'c2', name: 'Hoa Sen Cafe', plan: 'Solo', seats: 1, city: 'Da Nang' },
  { id: 'c3', name: 'Tre Xanh Co-op', plan: 'Team', seats: 12, city: 'Hanoi' },
  { id: 'c4', name: 'Lac Hong Clinic', plan: 'Business', seats: 25, city: 'Can Tho' },
  { id: 'c5', name: 'Bien Dong Travel', plan: 'Team', seats: 6, city: 'Nha Trang' },
];

const customerColumns: readonly G.DataTableColumn<Customer>[] = [
  { id: 'name', label: 'Customer', isRowHeader: true, truncate: true },
  { id: 'plan', label: 'Plan', width: 'fit' },
  { id: 'seats', label: 'Seats', isNumeric: true, align: 'end', width: 'fit' },
  { id: 'city', label: 'City', hideBelow: 'tablet' },
];

const CONTACTS: readonly G.ListRowData[] = [
  { id: 'k1', title: 'Hoa Sen Cafe', description: 'Owner: Tran Thi Hoa', meta: { text: 'Today' } },
  { id: 'k2', title: 'Hoa Sen Cafe', description: 'Billing: accounts@hoasen.example', meta: { text: '3 days ago' } },
];

const CustomerTable = () => {
  const [selected, setSelected] = useState<ReadonlyArray<string> | 'all'>(['c2']);
  return (
    <G.Stack gap="region">
      <G.Section title="Customers" count={CUSTOMERS.length}>
        <G.DataTable<Customer>
          label="Customers"
          columns={customerColumns}
          rows={CUSTOMERS}
          renderCell={(row, columnId) => (columnId === 'name' ? row.name : columnId === 'plan' ? row.plan : columnId === 'seats' ? row.seats : row.city)}
          emptyContent={<G.EmptyNotice message="No customers yet." />}
          selectionMode="single"
          selectedIds={selected}
          onSelectionChange={setSelected}
        />
      </G.Section>
      <G.Section kind="list" title="Contacts of Hoa Sen Cafe" count={CONTACTS.length} items={CONTACTS} empty={<G.EmptyNotice message="No contacts yet." />} />
    </G.Stack>
  );
};

/** One row of the table is selected: the grey ground and the 2px accent bar at its start edge; a list of the selected customer's contacts stands below. */
export const SelectedRow: Story = {
  render: () => <CustomerTable />,
};

SelectedRow.parameters = { ...{ layout: 'padded' }, ...SelectedRow.parameters };

type Invoice = G.DataTableRow & { readonly customer: string; readonly status: string; readonly due: string; readonly amount: number; readonly paid: number };

const INVOICES: ReadonlyArray<Invoice> = [
  { id: 'i1', customer: 'Hoa Moc Spa', status: 'Paid', due: '02/11', amount: 4_900_000, paid: 4_900_000 },
  { id: 'i2', customer: 'Thu Trang Studio', status: 'Overdue', due: '03/11', amount: 8_640_000, paid: 0, groundTone: 'danger', edgeTone: 'danger' },
  { id: 'i3', customer: 'Minh Tran', status: 'Part paid', due: '04/11', amount: 3_200_000, paid: 1_000_000, groundTone: 'warning' },
  { id: 'i4', customer: 'Quoc Bao', status: 'Paid', due: '05/11', amount: 2_100_000, paid: 2_100_000, groundTone: 'success' },
  { id: 'i5', customer: 'Mai Phuong', status: 'Draft', due: '06/11', amount: 7_800_000, paid: 0, groundTone: 'accent' },
  { id: 'i6', customer: 'Lan Anh', status: 'Paid', due: '07/11', amount: 3_400_000, paid: 3_400_000 },
  { id: 'i7', customer: 'Hung Pham', status: 'Paid', due: '08/11', amount: 2_100_000, paid: 2_100_000 },
  { id: 'i8', customer: 'Chi Hanh', status: 'Paid', due: '09/11', amount: 1_500_000, paid: 1_500_000 },
];

const money = (value: number): string => `${value.toLocaleString('en-US')} VND`;

const INVOICE_COLUMNS: ReadonlyArray<G.DataTableColumn<Invoice>> = [
  { id: 'customer', label: 'Customer', isRowHeader: true },
  { id: 'status', label: 'Status' },
  { id: 'due', label: 'Due' },
  { id: 'amount', label: 'Amount', isNumeric: true },
  { id: 'paid', label: 'Paid', isNumeric: true },
];

const cell = (row: Invoice, columnId: string): string => {
  switch (columnId) {
    case 'customer': return row.customer;
    case 'status': return row.status;
    case 'due': return row.due;
    case 'amount': return money(row.amount);
    default: return money(row.paid);
  }
};

const TOTALS: G.DataTableTotals = {
  label: 'Total',
  values: { amount: money(INVOICES.reduce((sum, row) => sum + row.amount, 0)), paid: money(INVOICES.reduce((sum, row) => sum + row.paid, 0)) },
};

const Footer = () => (
  <G.Pagination label="Invoice pages" page={1} pageCount={3} onPageChange={() => undefined} previousLabel="Previous" nextLabel="Next" pageLabel={(n) => `Page ${n}`} summary="1-8 of 21 invoices" />
);

/**
 * A bounded table: the rows scroll in a 15rem body, the totals row stays at the foot of that body over the pager, and each figure stands under its own column (the right edges
 * match the rows'). At 390 the table is the phone list and the totals are its last item, each figure named by its column.
 */
export const Totals: Story = {
  render: () => (
    <div style={{ maxInlineSize: '64rem' }}>
      <G.Section title="Invoices" count={21}>
        <G.DataTable<Invoice> label="Invoices" columns={INVOICE_COLUMNS} rows={INVOICES} renderCell={cell} totals={TOTALS} maxBlockSize="15rem" stickyHeader footer={<Footer />} emptyContent="No invoices." />
      </G.Section>
    </div>
  ),
};

/** Totals in a table as tall as its rows, and the states that draw none: loading, an error and an empty table keep the totals out. */
export const TotalsStates: Story = {
  render: () => (
    <div style={{ maxInlineSize: '64rem', display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      <G.DataTable<Invoice> label="Ready" columns={INVOICE_COLUMNS} rows={INVOICES.slice(0, 3)} renderCell={cell} totals={TOTALS} emptyContent="No invoices." />
      <G.DataTable<Invoice> label="Loading" columns={INVOICE_COLUMNS} rows={INVOICES.slice(0, 3)} renderCell={cell} totals={TOTALS} isLoading emptyContent="No invoices." />
      <G.DataTable<Invoice> label="Empty" columns={INVOICE_COLUMNS} rows={[]} renderCell={cell} totals={TOTALS} emptyContent="No invoices." />
    </div>
  ),
};

/**
 * A row `groundTone` is the whole row in its tone's soft pair, beside the `edgeTone` bar (the overdue row draws both). The status stays a word in its cell. A plain row stays
 * unpainted. At 390 the phone list rows draw the same ground.
 */
export const RowGround: Story = {
  render: () => (
    <div style={{ maxInlineSize: '64rem' }}>
      <G.DataTable<Invoice> label="Invoices by status" columns={INVOICE_COLUMNS} rows={INVOICES.slice(0, 6)} renderCell={cell} emptyContent="No invoices." />
    </div>
  ),
};

Totals.parameters = { ...{ layout: 'padded' }, ...Totals.parameters };

TotalsStates.parameters = { ...{ layout: 'padded' }, ...TotalsStates.parameters };

RowGround.parameters = { ...{ layout: 'padded' }, ...RowGround.parameters };
