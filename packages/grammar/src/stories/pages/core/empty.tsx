import { TablerUser as IconUser } from '../../../core/leaf/Icon/tabler.js';
import { EmptyNotice, Page } from '../../../common/index.js';

const noop = (): void => undefined;

export const EmptyPage = () => (
  <Page header={{ title: 'Lead' }}>
    <EmptyNotice
      scope="page"
      media={{ icon: IconUser }}
      message="Chưa có lead nào"
      description="Khách nhắn tin hoặc gửi form thì NIVO ghi thành một lead ở đây."
      actionLabel="Kết nối Zalo"
      onAction={noop}
    />
  </Page>
);
