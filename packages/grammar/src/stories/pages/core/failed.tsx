import { Button, EmptyNotice, Page, Section } from '../../../common/index.js';

const noop = (): void => undefined;
const crumbs = { label: 'Đường dẫn', items: [{ id: 'settings', label: 'Cài đặt', href: '/settings' }, { id: 'remind', label: 'Nhắc giờ hẹn' }] };

/** The whole page could not be read: the title stays, the middle says it once. */
export const FailedPage = () => (
  <Page measure="reading" header={{ breadcrumbs: crumbs, title: 'Nhắc giờ hẹn' }}>
    <EmptyNotice scope="page" isError message="Chưa tải được phần nhắc hẹn" description="Các tin nhắc vẫn gửi đúng giờ. Kiểm tra mạng rồi thử lại." actionLabel="Thử lại" onAction={noop} />
  </Page>
);

/** One value and one region could not be read: each fails in its own place, the rest works. */
export const FailedPartPage = () => (
  <Page measure="reading" header={{ breadcrumbs: crumbs, title: 'Nhắc giờ hẹn' }}>
    <Section
      kind="list"
      layout="settings"
      title="Cách nhắc"
      headingLevel={2}
      empty={null}
      items={[
        { id: 'when', title: 'Gửi lúc', description: 'Một ngày trước, lúc 16:00', action: { label: 'Đổi', press: noop } },
        { id: 'channel', title: 'Qua', description: 'Chưa tải được', control: <Button onPress={noop}>Thử lại</Button> },
        { id: 'words', title: 'Lời nhắn', description: 'Mộc An nhắc bạn có hẹn ngày mai', action: { label: 'Sửa', press: noop } },
      ]}
    />
    <Section title="Tháng này" headingLevel={2}>
      <EmptyNotice isError message="Chưa tải được số tin đã gửi" actionLabel="Thử lại" onAction={noop} />
    </Section>
  </Page>
);
