import { useState } from 'react';
import { Button, DataTable, EmptyNotice, Page, PageToolbar, SearchField, Section, Select } from '../../../common/index.js';

const noop = (): void => undefined;

const customers = [
  { id: 'lan', name: 'Lan Nguyễn', status: 'Chờ trả lời', last: 'Hỏi giá gói da, 10:12' },
  { id: 'minh', name: 'Minh Trần', status: 'Đã hẹn', last: 'Hẹn 14:00 mai' },
];
export const ListPage = () => {
  const [query, setQuery] = useState('');
  const [owner, setOwner] = useState('all');
  const rows = customers.filter((row) => row.name.toLowerCase().includes(query.toLowerCase()));
  return (
    <Page header={{ title: 'Khách hàng', actions: <Button variant="primary" onPress={noop}>Thêm khách hàng</Button> }}>
      <Section ariaLabel="Danh sách khách hàng">
        <PageToolbar
          label="Tìm và lọc khách hàng"
          search={<SearchField label="Tìm khách hàng" isLabelHidden placeholder="Tên, số điện thoại" value={query} onValueChange={setQuery} />}
          filters={<Select label="Phụ trách" isLabelHidden prefix="Phụ trách:" appearance="compact" value={owner} onValueChange={(next) => { setOwner(next ?? 'all'); }} options={[{ id: 'all', label: 'Mọi người' }, { id: 'me', label: 'Tôi' }]} />}
        />
        <DataTable
          label="Khách hàng"
          columns={[{ id: 'name', label: 'Khách', isRowHeader: true }, { id: 'status', label: 'Trạng thái' }, { id: 'last', label: 'Gần nhất', priority: 'low' }]}
          rows={rows.map((row) => ({ ...row, href: `/customers/${row.id}` }))}
          renderCell={(row, column) => (column === 'name' ? row.name : column === 'status' ? row.status : row.last)}
          emptyContent={<EmptyNotice mark="none" message="Không có khách nào khớp." actionLabel="Xoá bộ lọc" actionVariant="border" onAction={() => { setQuery(''); }} />}
        />
      </Section>
    </Page>
  );
};
