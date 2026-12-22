import { Accordion, Badge, Page, Section, Text } from '../../../common/index.js';

const noop = (): void => undefined;

export const DetailPage = () => (
  <Page measure="reading" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'leads', label: 'Lead', href: '/leads' }, { id: 'lan', label: 'Lan Nguyễn' }] }, title: 'Lan Nguyễn', status: <Badge tone="neutral">Đang tư vấn</Badge> }}>
    <Section
      kind="list"
      layout="settings"
      title="Chờ bạn"
      headingLevel={2}
      items={[{ id: 'quote', title: 'Báo giá gói chăm sóc da, 4.200.000 đ', description: 'Agent Tư vấn soạn lúc 10:12, sẽ gửi cho Lan qua Zalo', action: { label: 'Duyệt và gửi', variant: 'primary', press: noop } }]}
      empty={null}
    />
    <Section
      kind="list"
      layout="settings"
      title="Lead"
      headingLevel={2}
      empty={null}
      items={[
        { id: 'next', title: 'Việc tiếp theo', description: 'Gọi lại, hạn 17:00 hôm nay', action: { label: 'Đổi', press: noop } },
        { id: 'owner', title: 'Phụ trách', description: 'Khánh Linh', action: { label: 'Đổi', press: noop } },
        { id: 'customer', title: 'Khách hàng', description: '3 lần mua, 12.400.000 đ', action: { label: 'Mở hồ sơ', href: '/customers/lan' } },
      ]}
    />
    <Accordion
      label="Chi tiết của lead"
      items={[
        { id: 'interest', title: 'Quan tâm', summary: 'Gói da, sau sinh', content: <Text>Hỏi giá gói 10 buổi, lo về da nhạy cảm sau sinh.</Text> },
        { id: 'history', title: 'Lịch sử', summary: '5 mốc, mới nhất 10:12', content: <Text>10:12 Agent soạn báo giá.</Text> },
      ]}
    />
  </Page>
);
