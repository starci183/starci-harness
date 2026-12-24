import { Button, Heading, Journey } from '../../../offset-pop/index.js';
import { Job } from './job.js';

const noop = (): void => undefined;

export const BrokenPage = () => (
  <Job label="Nộp bài" foot={<Button variant="primary" size="lg" width="fill" onPress={noop}>Nộp lại</Button>}>
    <Heading level={1} scale="display">Bài chưa nộp được</Heading>
    <Journey
      label="Nộp bài"
      labels={{ complete: 'đã xong', error: 'mất mạng', upcoming: 'chưa tới' }}
      currentStepId="send"
      steps={[
        { id: 'answer', label: 'Làm 8 câu' },
        { id: 'send', label: 'Nộp bài', state: 'error', description: '8 câu vẫn nằm trên máy, 12 ngày liền chưa mất.' },
        { id: 'sticker', label: 'Nhận nhãn Phở' },
      ]}
    />
  </Job>
);
