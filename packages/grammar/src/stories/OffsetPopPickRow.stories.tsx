import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { PickRow, type PickRowOption } from '../offset-pop/index.js';

const meta: Meta = { title: 'Offset Pop/PickRow', parameters: { grammar: { bleed: false } } };
export default meta;
type Story = StoryObj;

const noop = () => undefined;
// Which language to learn: Python, JavaScript, C++ (opens in a later course).
const OPTIONS: PickRowOption[] = [
  { id: 'py', label: 'Python' },
  { id: 'js', label: 'JavaScript' },
  { id: 'cpp', label: 'C++', isDisabled: true, reason: 'Mở ở khoá sau' },
];
const WORDS = { question: 'Bạn muốn học ngôn ngữ nào?', empty: 'Chưa chọn', done: 'Xong', close: 'Đóng' };

const Panel = () => {
  const [value, setValue] = useState<string | null>('py');
  return (
    <G.Stack gap="section">
      <PickRow label="Ngôn ngữ" options={OPTIONS} value={value} onValueChange={setValue} labels={WORDS} />
      <PickRow label="Chưa chọn" options={OPTIONS} value={null} onValueChange={noop} labels={WORDS} />
      <PickRow label="Đã khoá" options={OPTIONS} value="js" onValueChange={noop} isDisabled labels={WORDS} />
      <PickRow label="Đang tải" options={OPTIONS} value={null} onValueChange={noop} isLoading labels={WORDS} />
    </G.Stack>
  );
};

export const States: Story = { name: 'States', globals: { grammarFamily: 'offset-pop', grammarPalette: 'family' }, render: () => <Panel /> };
export const StatesDark: Story = { name: 'States · dark', globals: { grammarFamily: 'offset-pop', grammarPalette: 'family', grammarTheme: 'dark' }, render: () => <Panel /> };
