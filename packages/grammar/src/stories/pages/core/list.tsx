import { useState } from 'react';
import { Avatar, Button, Cluster, DataTable, EmptyNotice, Page, PageToolbar, Pagination, SearchField, Section, Stack, Text } from '../../../common/index.js';

const noop = (): void => undefined;

const customers = [
  { id: 'ha', name: 'Trần Thu Hà', phone: '0900 000 128', care: 'Trị nám, buổi 3 trên 8', next: 'Hôm nay, 14:00', spent: '12.400.000 đ', doctor: 'minh' },
  { id: 'phuc', name: 'Lê Hoàng Phúc', phone: '0900 000 214', care: 'Mụn viêm, tái khám', next: 'Hôm nay, 15:30', spent: '3.250.000 đ', doctor: 'minh' },
  { id: 'ngoc', name: 'Nguyễn Bảo Ngọc', phone: '0900 000 305', care: 'Soi da lần đầu', next: 'Hôm nay, 16:15', spent: '0 đ', doctor: 'vy' },
  { id: 'dung', name: 'Phạm Quốc Dũng', phone: '0900 000 417', care: 'Sẹo rỗ, buổi 5 trên 6', next: 'Thứ Năm, 09:00', spent: '18.900.000 đ', doctor: 'minh' },
  { id: 'mai', name: 'Đỗ Phương Mai', phone: '0900 000 533', care: 'Viêm da cơ địa', next: 'Thứ Năm, 10:30', spent: '5.680.000 đ', doctor: 'vy' },
  { id: 'khoa', name: 'Võ Đăng Khoa', phone: '0900 000 641', care: 'Mụn lưng, buổi 1 trên 4', next: 'Thứ Sáu, 17:00', spent: '1.900.000 đ', doctor: 'vy' },
  { id: 'yen', name: 'Bùi Hải Yến', phone: '0900 000 752', care: 'Trị nám, buổi 8 trên 8', next: 'Thứ Bảy, 08:30', spent: '11.200.000 đ', doctor: 'minh' },
  { id: 'nhan', name: 'Hoàng Trọng Nhân', phone: '0900 000 866', care: 'Rụng tóc', next: null, spent: '4.350.000 đ', doctor: 'vy' },
  { id: 'trang', name: 'Đặng Quỳnh Trang', phone: '0900 000 909', care: 'Mụn viêm, buổi 2 trên 6', next: null, spent: '2.700.000 đ', doctor: 'minh' },
  { id: 'loan', name: 'Huỳnh Kim Loan', phone: '0900 000 973', care: 'Đồi mồi, đã xong', next: null, spent: '7.150.000 đ', doctor: 'vy' },
];
type Customer = (typeof customers)[number];

const cell = (row: Customer, column: string) => {
  if (column === 'care') return row.care;
  if (column === 'spent') return row.spent;
  if (column === 'next') return row.next ?? 'Chưa hẹn';
  return (
    <Cluster gap="row" wrap={false}>
      <Avatar name={row.name} isDecorative />
      <Stack gap="identity">
        <Text role="label.item">{row.name}</Text>
        <Text role="caption" tone="muted" tabular>{row.phone}</Text>
      </Stack>
    </Cluster>
  );
};

export const ListPage = () => {
  const [query, setQuery] = useState('');
  const [doctor, setDoctor] = useState('all');
  const [page, setPage] = useState(1);
  const rows = customers.filter((row) => (doctor === 'all' || row.doctor === doctor) && `${row.name} ${row.phone}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <Page header={{ title: 'Khách hàng', actions: <Button variant="primary" onPress={noop}>Thêm khách</Button> }}>
      <Section ariaLabel="Danh sách khách hàng">
        <PageToolbar
          label="Tìm và lọc khách hàng"
          tabs={{
            kind: 'filter',
            label: 'Bác sĩ',
            selectedKey: doctor,
            onSelect: setDoctor,
            items: [{ id: 'all', label: 'Tất cả', count: 128 }, { id: 'minh', label: 'BS. Minh', count: 71 }, { id: 'vy', label: 'BS. Vy', count: 57 }],
          }}
          search={<SearchField label="Tìm khách hàng" isLabelHidden placeholder="Tìm khách" value={query} onValueChange={setQuery} />}
        />
        <DataTable
          label="Khách hàng"
          columns={[
            { id: 'name', label: 'Khách', isRowHeader: true, width: 'fit' },
            { id: 'care', label: 'Đang điều trị', width: 'fill' },
            { id: 'next', label: 'Lần hẹn tới' },
            { id: 'spent', label: 'Đã chi', isNumeric: true, hideBelow: 'tablet' },
          ]}
          rows={rows.map((row) => ({ ...row, href: `/customers/${row.id}` }))}
          renderCell={cell}
          emptyContent={<EmptyNotice mark="none" message="Không có khách nào khớp." actionLabel="Xoá bộ lọc" actionVariant="border" onAction={() => { setQuery(''); setDoctor('all'); }} />}
          footer={<Pagination label="Các trang khách hàng" page={page} pageCount={13} onPageChange={setPage} previousLabel="Trước" nextLabel="Sau" pageLabel={(n) => `Trang ${String(n)}`} summary="1 đến 10 trong 128 khách" />}
        />
      </Section>
    </Page>
  );
};
