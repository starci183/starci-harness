import { TablerStar as IconStar } from '../../../core/leaf/Icon/tabler.js';
import { EmptyNotice, Page } from '../../../common/index.js';

const noop = (): void => undefined;

export const EmptyPage = () => (
  <Page header={{ title: 'Từ đã lưu' }}>
    <EmptyNotice
      scope="page"
      media={{ icon: IconStar }}
      message="Chưa lưu từ nào"
      description="Bấm vào một từ khi đang học để giữ lại đây."
      actionLabel="Học bài đầu tiên"
      onAction={noop}
    />
  </Page>
);
