import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { TokenBank, type Token } from '../offset-pop/index.js';

const meta: Meta = { title: 'Offset Pop/TokenBank', parameters: { grammar: { bleed: false } } };
export default meta;
type Story = StoryObj;

const noop = () => undefined;
const TOKENS: Token[] = ['while', 'range(5):', 'print(i)', 'for', 'i', 'in'].map((label) => ({ id: label, label }));
// Order the blocks to print 0 to 4.
const WORDS = { empty: 'Chạm khối theo thứ tự', right: 'Chuẩn rồi', wrong: 'Gần được rồi', answer: 'Dòng lệnh của bạn', bank: 'Các khối', remove: (label: string) => `Bỏ khối ${label}` };

const Panel = () => {
  const [value, setValue] = useState<string[]>([]);
  return (
    <G.Stack gap="section">
      <TokenBank label="Xếp khối để in các số từ 0 đến 4" tokens={TOKENS} value={value} onValueChange={setValue} labels={WORDS} />
      <TokenBank label="Đúng" tokens={TOKENS} value={['for', 'i', 'in', 'range(5):', 'print(i)']} onValueChange={noop} result="right" labels={WORDS} />
      <TokenBank label="Chưa đúng" tokens={TOKENS} value={['while', 'i']} onValueChange={noop} result="wrong" labels={WORDS} />
      <TokenBank label="Đang tải" tokens={TOKENS} value={[]} onValueChange={noop} isLoading labels={WORDS} />
    </G.Stack>
  );
};

export const States: Story = { name: 'States', globals: { grammarFamily: 'offset-pop', grammarPalette: 'family' }, render: () => <Panel /> };
export const StatesDark: Story = { name: 'States · dark', globals: { grammarFamily: 'offset-pop', grammarPalette: 'family', grammarTheme: 'dark' }, render: () => <Panel /> };
