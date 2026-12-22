import { DescriptionList, Page, Section } from '../../../common/index.js';

const noop = (): void => undefined;

interface Limits { readonly runs: string; readonly owner: string; readonly since: string }
/** The same shape as the data. Its words are never read: they only give each line a length. */
const placeholder: Limits = { runs: '200 bước, 40 lần gọi AI', owner: 'Khánh Linh', since: '12/11/2026' };

/** One tree for both moments: the caller passes the data, or the placeholder and `isLoading`. Titles and button words stay real, values become bones. */
const LimitsPage = ({ limits, isLoading }: { readonly limits: Limits; readonly isLoading: boolean }) => (
  <Page measure="reading" header={{ title: 'Cài đặt luồng việc' }}>
    <Section ariaLabel="Thông tin" isLoading={isLoading}>
      <DescriptionList items={[{ id: 'since', term: 'Tạo ngày', description: limits.since }]} />
    </Section>
    <Section
      kind="list"
      layout="settings"
      title="Đổi được ở đây"
      headingLevel={2}
      isLoading={isLoading}
      empty={null}
      items={[
        { id: 'runs', title: 'Giới hạn mỗi lượt', description: limits.runs, action: { label: 'Đổi', press: noop } },
        { id: 'owner', title: 'Người phụ trách', description: limits.owner, action: { label: 'Đổi', press: noop } },
      ]}
    />
  </Page>
);
export const LoadingPage = () => <LimitsPage limits={placeholder} isLoading />;
export const LoadedPage = () => <LimitsPage limits={placeholder} isLoading={false} />;
