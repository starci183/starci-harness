import { Accordion, Alert, Badge, DescriptionList, Page, Section, Text } from '../../../common/index.js';

const noop = (): void => undefined;

export const BrokenPage = () => (
  <Page measure="reading" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'all', label: 'Kết nối', href: '/providers' }, { id: 'one', label: 'Zalo Hoa Mộc Spa' }] }, title: 'Zalo Hoa Mộc Spa', status: <Badge isDot tone="danger">Mất kết nối</Badge> }}>
    <Alert
      tone="negative"
      title="Zalo ngắt kết nối từ 09:40"
      description="3 tin nhắn của khách chưa được trả lời. Nhắc lịch hẹn 08:00 mai có thể trễ, 7 khách."
      action={{ label: 'Kết nối lại', onAction: noop }}
    />
    <DescriptionList
      items={[
        { id: 'owner', term: 'Người kết nối', description: 'Khánh Linh' },
        { id: 'since', term: 'Kết nối từ', description: '12/11/2026' },
      ]}
    />
    <Section
      kind="list"
      layout="settings"
      title="Kết nối"
      headingLevel={2}
      empty={null}
      items={[
        { id: 'use', title: 'Đang dùng cho', description: 'Trả lời khách, Nhắc lịch hẹn', action: { label: 'Đổi', press: noop } },
      ]}
    />
    <Accordion
      label="Chi tiết của kết nối"
      items={[
        { id: 'rights', title: 'Quyền đã cấp', summary: '4 quyền, đủ', content: <Text>Đọc tin, gửi tin, đọc hồ sơ, gửi mẫu tin.</Text> },
        { id: 'log', title: 'Lần kiểm tra', summary: '12 lần, lần cuối lỗi 09:40', content: <Text>09:40 Zalo từ chối phiên đăng nhập.</Text> },
      ]}
    />
  </Page>
);
