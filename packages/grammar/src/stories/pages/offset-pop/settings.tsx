import { useState } from 'react';
import { Page, PickRow, Section, Stack, Switch } from '../../../offset-pop/index.js';

const goals = [
  { id: '5', label: '5 phút', description: 'Một bài ngắn' },
  { id: '10', label: '10 phút', description: 'Một bài và ôn lại' },
  { id: '15', label: '15 phút', description: 'Hai bài' },
  { id: '20', label: '20 phút', description: 'Hai bài và ôn lại' },
];

const voices = [
  { id: 'slow', label: 'Chậm rãi, rõ từng từ' },
  { id: 'normal', label: 'Như người ta nói hằng ngày' },
];

export const SettingsPage = () => {
  const [goal, setGoal] = useState('10');
  const [voice, setVoice] = useState('slow');
  const [isReminding, setIsReminding] = useState(true);
  return (
    <Page measure="reading" header={{ title: 'Minh Trần' }}>
      <Stack gap="row">
        <PickRow label="Mỗi ngày học" options={goals} value={goal} onValueChange={setGoal} labels={{ question: 'Mỗi ngày học bao lâu?', done: 'Xong', close: 'Đóng' }} />
        <PickRow label="Mia đọc" options={voices} value={voice} onValueChange={setVoice} labels={{ question: 'Mia đọc thế nào?', done: 'Xong', close: 'Đóng' }} />
      </Stack>
      <Section
        kind="list"
        ariaLabel="Cài đặt khác"
        empty={null}
        items={[
          { id: 'remind', title: 'Nhắc học', description: '20:00 mỗi tối', actionPlacement: 'end', control: <Switch kind="compact" label="Nhắc học" isLabelHidden isSelected={isReminding} onSelectedChange={setIsReminding} /> },
          { id: 'account', title: 'Tài khoản', description: 'Email, mật khẩu, đăng xuất', href: '/toi/tai-khoan' },
        ]}
      />
    </Page>
  );
};
