import { useState } from 'react';
import { CheckBar, Heading, Journey, SpeakerTag, SpeechBubble, Stack, TokenBank, type CheckBarStatus } from '../../../offset-pop/index.js';
import { Job } from './job.js';

const noop = (): void => undefined;

const questions = Array.from({ length: 8 }, (_, index) => ({ id: `q${String(index + 1)}`, label: 'Đi ăn phở' }));

const answer = ['like', 'bowl', 'no', 'onions', 'please'];

const tokens = [
  { id: 'no', label: 'no' },
  { id: 'bowl', label: 'a bowl of pho,' },
  { id: 'please', label: 'please.' },
  { id: 'like', label: "I'd like" },
  { id: 'onions', label: 'onions,' },
];

export const OrderPage = () => {
  const [placed, setPlaced] = useState<string[]>([]);
  const [isChecked, setIsChecked] = useState(false);
  const isRight = placed.join(' ') === answer.join(' ');
  const isFull = placed.length === tokens.length;
  const status: CheckBarStatus = !isFull ? 'idle' : !isChecked ? 'ready' : isRight ? 'right' : 'wrong';
  return (
    <Job
      label="Câu 5 trên 8"
      progress={<Journey kind="strip" label="Các câu của bài" steps={questions} currentStepId="q5" labels={{ current: 'đang làm', complete: 'xong', upcoming: 'chưa tới', position: 'Câu {current} trên {total}' }} />}
      foot={(
        <CheckBar
          status={status}
          actionLabel={!isFull ? 'Xếp hết các từ' : isChecked ? 'Câu tiếp theo' : 'Kiểm tra'}
          title={isRight ? 'Chuẩn rồi!' : 'Gần được rồi'}
          message={isRight ? 'Một bát không hành, có ngay.' : 'Bắt đầu bằng I’d like, kết thúc bằng please.'}
          onAction={isChecked ? noop : () => { setIsChecked(true); }}
        />
      )}
    >
      <Heading level={1} scale="display">Nói giúp bạn Nam</Heading>
      <Stack gap="inline">
        <SpeechBubble text="Cho mình một bát phở, không hành nhé." />
        <SpeakerTag name="Nam" />
      </Stack>
      <TokenBank
        label="Xếp thành câu tiếng Anh"
        tokens={tokens}
        value={placed}
        onValueChange={setPlaced}
        {...(isChecked ? { result: isRight ? 'right' as const : 'wrong' as const } : {})}
        labels={{ answer: 'Câu của bạn', bank: 'Các từ', empty: 'Chạm từng từ để xếp câu', right: 'Đúng', wrong: 'Chưa đúng', remove: (word) => `Bỏ ${word}`, added: (word, position) => `${word} ở chỗ ${String(position)}`, removed: (word) => `Đã bỏ ${word}` }}
      />
    </Job>
  );
};
