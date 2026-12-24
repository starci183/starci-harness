import { TablerUser as IconUser } from '../../../core/leaf/Icon/tabler.js';
import { EmptyNotice, Page } from '../../../common/index.js';

const noop = (): void => undefined;

export const EmptyPage = () => (
  <Page header={{ title: 'Khách hàng' }}>
    <EmptyNotice
      scope="page"
      media={{ icon: IconUser }}
      message="Chưa có khách nào"
      description="Thêm người đầu tiên, hoặc đưa cả danh bạ đang có vào một lần."
      actionLabel="Thêm khách"
      onAction={noop}
      secondary={{ label: 'Nhập từ Excel', onPress: noop }}
    />
  </Page>
);
