import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../offset-pop/index.js';

/** Something the reader can enter. Every state; the words are Vietnamese, as an app would give them. */
const meta: Meta = { title: 'Offset Pop/Ticket', globals: { grammarFamily: 'offset-pop' }, parameters: { grammar: { bleed: false } } };
export default meta;
type Story = StoryObj;

const noop = () => undefined;

export const Ready: Story = {
  render: () => <G.Ticket kicker="Đang học" title="Vòng lặp for" meta="Còn 4 câu, khoảng 5 phút" number={3} action={{ label: 'Học tiếp', onAction: noop }} />,
};

export const Used: Story = {
  render: () => <G.Ticket kicker="Đã học" title="Câu lệnh if" meta="Đúng 7 trên 8 câu" isUsed labels={{ used: 'Xong' }} action={{ label: 'Xem lại', href: '#review' }} />,
};

export const Loading: Story = {
  render: () => <G.Ticket title="Vòng lặp for" meta="Còn 4 câu, khoảng 5 phút" number={3} isLoading action={{ label: 'Học tiếp', onAction: noop }} />,
};

export const LongWords: Story = {
  render: () => <G.Ticket title="Cấu trúc điều khiển rẽ nhánh và lặp lồng nhau nhiều tầng" meta="Khoảng 25 phút, có 40 câu hỏi ôn tập" number={128} action={{ label: 'Bắt đầu bài học đầu tiên', onAction: noop }} />,
};
