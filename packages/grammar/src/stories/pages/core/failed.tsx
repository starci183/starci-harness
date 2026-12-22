import { Button, EmptyNotice, Page, Section } from '../../../common/index.js';

const noop = (): void => undefined;
const crumbs = { label: 'Đường dẫn', items: [{ id: 'all', label: 'Luồng việc', href: '/workflows' }, { id: 'one', label: 'Nhắc lịch hẹn' }] };

/** The whole page could not be read: the title stays, the middle says it once. */
export const FailedPage = () => (
  <Page measure="reading" header={{ breadcrumbs: crumbs, title: 'Nhắc lịch hẹn' }}>
    <EmptyNotice scope="page" isError message="Chưa tải được luồng việc" description="Kiểm tra mạng rồi thử lại." actionLabel="Thử lại" onAction={noop} />
  </Page>
);

/** One value and one region could not be read: each fails in its own place, the rest works. */
export const FailedPartPage = () => (
  <Page measure="reading" header={{ breadcrumbs: crumbs, title: 'Nhắc lịch hẹn' }}>
    <Section
      kind="list"
      layout="settings"
      title="Đổi được ở đây"
      headingLevel={2}
      empty={null}
      items={[
        { id: 'runs', title: 'Giới hạn mỗi lượt', description: 'Chưa tải được', control: <Button onPress={noop}>Thử lại</Button> },
        { id: 'owner', title: 'Người phụ trách', description: 'Khánh Linh', action: { label: 'Đổi', press: noop } },
      ]}
    />
    <Section title="Lịch sử" headingLevel={2}>
      <EmptyNotice isError message="Chưa tải được lịch sử" actionLabel="Thử lại" onAction={noop} />
    </Section>
  </Page>
);
