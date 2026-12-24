import { useState } from 'react';
import { Button, Form, Heading, Input, Journey, RadioGroup, Stack } from '../../../offset-pop/index.js';
import { Job } from './job.js';

const steps = [{ id: 'goal', label: 'Làm quen' }, { id: 'name', label: 'Làm quen' }];

export const FormPage = () => {
  const [stepId, setStepId] = useState('goal');
  const [goal, setGoal] = useState<string | null>(null);
  const [name, setName] = useState('');
  const isGoal = stepId === 'goal';
  return (
    <Job
      label="Làm quen"
      progress={<Journey kind="strip" label="Các câu làm quen" steps={steps} currentStepId={stepId} labels={{ position: 'Câu {current} trên {total}', current: 'đang hỏi', complete: 'xong', upcoming: 'chưa tới' }} />}
      foot={<Button type="submit" form="hello" variant="primary" size="lg" width="fill" isDisabled={isGoal ? goal === null : name === ''}>Tiếp tục</Button>}
    >
      <Heading level={1} scale="display">{isGoal ? 'Mỗi ngày học bao lâu?' : 'Mình gọi bạn là gì?'}</Heading>
      <Form id="hello" label="Làm quen" onSubmit={() => { setStepId('name'); }}>
        <Stack gap="row">
          {isGoal
            ? <RadioGroup label="Mỗi ngày học bao lâu?" isLabelHidden value={goal} onValueChange={setGoal} options={[{ value: '5', label: '5 phút' }, { value: '10', label: '10 phút' }, { value: '20', label: '20 phút' }]} />
            : <Input id="name" name="name" label="Tên của bạn" value={name} onValueChange={setName} autoComplete="given-name" isRequired />}
        </Stack>
      </Form>
    </Job>
  );
};
