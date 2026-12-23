import { useState } from 'react';
import { CheckBar, Heading, Journey, RadioGroup, SpeakerTag, SpeechBubble, Stack, type CheckBarStatus } from '../../../offset-pop/index.js';
import { Job } from './job.js';

const noop = (): void => undefined;

const questions = Array.from({ length: 8 }, (_, index) => ({ id: `q${String(index + 1)}`, label: 'Đi ăn phở' }));

const answers = [
  { value: 'am', label: 'I am a bowl of pho.' },
  { value: 'like', label: "I'd like a bowl of pho, please." },
  { value: 'give', label: 'Give me pho now!' },
];

const verdicts: Record<string, string> = {
  like: 'Rõ ràng và lịch sự. Anna đi lấy phở đây.',
  am: 'Bạn vừa nói mình là bát phở! Gọi món thì dùng I’d like.',
  give: 'Anna hiểu, nhưng nghe như ra lệnh. Thử I’d like nhé.',
};

export const PracticePage = () => {
  const [choice, setChoice] = useState<string | null>(null);
  const [isChecked, setIsChecked] = useState(false);
  const isRight = choice === 'like';
  const status: CheckBarStatus = choice === null ? 'idle' : !isChecked ? 'ready' : isRight ? 'right' : 'wrong';
  return (
    <Job
      label="Câu 3 trên 8"
      progress={<Journey kind="strip" label="Các câu của bài" steps={questions} currentStepId="q3" labels={{ current: 'đang làm', complete: 'xong', upcoming: 'chưa tới', position: 'Câu {current} trên {total}' }} />}
      foot={(
        <CheckBar
          status={status}
          actionLabel={choice === null ? 'Chọn một câu' : isChecked ? 'Câu tiếp theo' : 'Kiểm tra'}
          title={isRight ? 'Chuẩn rồi!' : 'Gần được rồi'}
          message={verdicts[choice ?? ''] ?? ''}
          onAction={isChecked ? noop : () => { setIsChecked(true); }}
        />
      )}
    >
      <Heading level={1} scale="display">Gọi một bát phở</Heading>
      <Stack gap="inline">
        <SpeechBubble text="Hi there! What would you like?" />
        <SpeakerTag name="Anna" />
      </Stack>
      <RadioGroup
        label="Bạn trả lời Anna"
        options={answers}
        value={choice}
        onValueChange={setChoice}
        {...(isChecked ? { result: { answer: 'like', labels: { right: 'Đúng', wrong: 'Chưa đúng', answer: 'Nên nói' } } } : {})}
      />
    </Job>
  );
};
