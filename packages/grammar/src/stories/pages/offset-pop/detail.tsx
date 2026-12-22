import { Button, Page, Section, Stack, Text } from '../../../common/index.js';

const noop = (): void => undefined;

export const DetailPage = () => (
  <Page measure="reading" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'all', label: 'Bài học', href: '/lessons' }, { id: 'order', label: 'Gọi món' }] }, title: 'Gọi món' }}>
    <Stack gap="row">
      <Text>Còn 3 câu nữa là xong bài này.</Text>
      <Button variant="primary" size="lg" width="fill-narrow" onPress={noop}>Học tiếp</Button>
    </Stack>
    <Section
      kind="list"
      ariaLabel="Phần khác của bài"
      empty={null}
      items={[
        { id: 'words', title: 'Từ mới', description: '12 từ', href: '/lessons/order/words' },
        { id: 'review', title: 'Câu làm sai', description: '2 câu', href: '/lessons/order/review' },
      ]}
    />
  </Page>
);
