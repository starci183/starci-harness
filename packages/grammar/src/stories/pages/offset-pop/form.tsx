import { useState } from 'react';
import { Button, Form, Input, Page, Stack, Text } from '../../../common/index.js';

const steps = [
  { id: 'name', title: 'Bạn tên gì?', hint: 'Tên này hiện trên bảng xếp hạng.' },
  { id: 'goal', title: 'Mỗi ngày học bao nhiêu phút?', hint: 'Đổi lại lúc nào cũng được.' },
];
export const FormPage = () => {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const step = steps[index] ?? { id: 'name', title: '', hint: '' };
  return (
    <Page measure="narrow" header={{ title: step.title }}>
      <Form label={step.title} onSubmit={() => { setIndex((now) => Math.min(now + 1, steps.length - 1)); }}>
        <Stack gap="row">
          <Input key={step.id} id={step.id} name={step.id} label={step.title} isLabelHidden description={step.hint} value={answers[step.id] ?? ''} onValueChange={(value) => { setAnswers({ ...answers, [step.id]: value }); }} isRequired />
          <Button type="submit" variant="primary" size="lg" width="fill-narrow">Tiếp tục</Button>
          <Text tone="muted">{`Bước ${String(index + 1)} trên ${String(steps.length)}`}</Text>
        </Stack>
      </Form>
    </Page>
  );
};
