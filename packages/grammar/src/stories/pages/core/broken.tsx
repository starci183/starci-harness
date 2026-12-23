import { Accordion, Alert, Page, Section, Text } from '../../../common/index.js';

const noop = (): void => undefined;

export const BrokenPage = () => (
  <Page measure="reading" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'settings', label: 'Cài đặt', href: '/settings' }, { id: 'zalo', label: 'Zalo' }] }, title: 'Zalo của phòng khám' }}>
    <Alert
      tone="negative"
      title="Zalo ngắt kết nối từ 09:40"
      description="3 tin của khách chưa tới bạn. 7 khách hẹn sáng mai sẽ không được nhắc nếu chưa nối lại trước 16:00."
      action={{ label: 'Nối lại Zalo', onAction: noop }}
    />
    <Section
      kind="list"
      layout="settings"
      title="Khi đã nối"
      headingLevel={2}
      empty={null}
      items={[
        { id: 'account', title: 'Tài khoản', description: 'Mộc An, 0900 000 100', action: { label: 'Đổi', press: noop } },
        { id: 'use', title: 'Dùng để', description: 'Nhận tin, nhắc giờ hẹn, gửi báo giá', action: { label: 'Đổi', press: noop } },
      ]}
    />
    <Accordion
      label="Chi tiết của kết nối"
      items={[
        { id: 'rights', title: 'Quyền đã cấp', summary: '4 quyền, đủ', content: <Text>Đọc tin, gửi tin, xem tên khách, gửi mẫu tin đã duyệt.</Text> },
        { id: 'log', title: 'Các lần kiểm tra', summary: '12 lần hôm nay, lỗi từ 09:40', content: <Text>09:40: Zalo báo mật khẩu tài khoản vừa đổi, nên phiên cũ hết hạn.</Text> },
        { id: 'who', title: 'Ai đã nối', summary: 'Khánh Linh, 12/11/2026', content: <Text>Khánh Linh nối lần đầu ngày 12/11/2026 trên máy ở quầy.</Text> },
      ]}
    />
  </Page>
);
