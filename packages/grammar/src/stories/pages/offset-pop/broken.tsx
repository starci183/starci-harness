import { Button, Page, Stack, Text } from '../../../common/index.js';

const noop = (): void => undefined;

export const BrokenPage = () => (
  <Page measure="reading" header={{ title: 'Chưa lưu được bài' }}>
    <Stack gap="row">
      <Text>Mạng bị ngắt lúc nộp. 8 câu của bạn vẫn còn trên máy, chuỗi 12 ngày chưa mất.</Text>
      <Button variant="primary" size="lg" width="fill-narrow" onPress={noop}>Nộp lại</Button>
    </Stack>
  </Page>
);
