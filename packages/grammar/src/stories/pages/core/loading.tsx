import { DescriptionList, Page, Section } from '../../../common/index.js';

const noop = (): void => undefined;

interface Reminder { readonly when: string; readonly channel: string; readonly words: string; readonly sent: string; readonly missed: string }
/** The same shape as the data. Its words are never read: they only give each line a length. */
const placeholder: Reminder = { when: 'Một ngày trước, lúc 16:00', channel: 'Zalo, không có thì tin nhắn SMS', words: 'Mộc An nhắc bạn có hẹn ngày mai', sent: '312 tin', missed: '9 tin, sai số điện thoại' };

/** One tree for both moments: the caller passes the data, or the placeholder and `isLoading`. Page and section titles stay, rows and values become bones. */
const ReminderPage = ({ reminder, isLoading }: { readonly reminder: Reminder; readonly isLoading: boolean }) => (
  <Page measure="reading" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'settings', label: 'Cài đặt', href: '/settings' }, { id: 'remind', label: 'Nhắc giờ hẹn' }] }, title: 'Nhắc giờ hẹn' }}>
    <Section
      kind="list"
      layout="settings"
      title="Cách nhắc"
      headingLevel={2}
      isLoading={isLoading}
      empty={null}
      items={[
        { id: 'when', title: 'Gửi lúc', description: reminder.when, action: { label: 'Đổi', press: noop } },
        { id: 'channel', title: 'Qua', description: reminder.channel, action: { label: 'Đổi', press: noop } },
        { id: 'words', title: 'Lời nhắn', description: reminder.words, action: { label: 'Sửa', press: noop } },
      ]}
    />
    <Section title="Tháng này" headingLevel={2} isLoading={isLoading}>
      <DescriptionList items={[{ id: 'sent', term: 'Đã gửi', description: reminder.sent }, { id: 'missed', term: 'Không tới', description: reminder.missed }]} />
    </Section>
  </Page>
);
export const LoadingPage = () => <ReminderPage reminder={placeholder} isLoading />;
export const LoadedPage = () => <ReminderPage reminder={placeholder} isLoading={false} />;
