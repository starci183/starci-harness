import { Badge, Button, Journey, Page } from '../../../offset-pop/index.js';

const noop = (): void => undefined;

const words = { complete: 'đã xong', current: 'đang ở đây', upcoming: 'chưa tới', locked: 'chưa mở' };

export const HomePage = () => (
  <Page measure="reading" header={{ title: 'Đi ăn phở', status: <Badge tone="warning">12 ngày liền</Badge> }}>
    <Journey
      label="Các bài của Đi ăn phở"
      labels={words}
      currentStepId="order"
      onStepSelect={noop}
      steps={[
        { id: 'hello', label: 'Chào cô bán phở' },
        { id: 'seat', label: 'Xin một bàn hai người' },
        { id: 'order', label: 'Gọi một bát phở', description: 'Đói chưa? Còn 6 câu nữa là có phở!', action: <Button variant="primary" size="lg" width="fill" onPress={noop}>Học tiếp</Button> },
        { id: 'ask', label: 'Xin thêm rau, thêm chanh', isDisabled: true },
        { id: 'pay', label: 'Tính tiền', isDisabled: true },
        { id: 'thank', label: 'Khen ngon và chào về', isDisabled: true },
      ]}
    />
  </Page>
);
