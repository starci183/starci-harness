import { HeroArrowPath as ArrowPathIcon } from '../../../core/leaf/Icon/heroicons.js';
import { EmptyNotice, Page } from '../../../common/index.js';

const noop = (): void => undefined;

export const EmptyPage = () => (
  <Page header={{ title: 'Ôn tập' }}>
    <EmptyNotice
      scope="page"
      media={{ icon: ArrowPathIcon }}
      message="Chưa có gì để ôn"
      description="Câu nào làm sai sẽ về đây chờ bạn."
      actionLabel="Học bài đầu tiên"
      onAction={noop}
    />
  </Page>
);
