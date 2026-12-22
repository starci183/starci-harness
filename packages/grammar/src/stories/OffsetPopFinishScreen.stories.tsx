import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../offset-pop/index.js';

/** The end of a lesson: stamp, tear, sticker, one after the other; the buttons answer from the first frame. */
const meta: Meta = { title: 'Offset Pop/FinishScreen', globals: { grammarFamily: 'offset-pop' }, parameters: { grammar: { bleed: false } } };
export default meta;
type Story = StoryObj;

const noop = () => undefined;
const ticket = { kicker: 'Đã học', title: 'Vòng lặp for', meta: 'Đúng 7 trên 8 câu' };
const album = {
  items: [
    { id: 'vars', label: 'Biến và kiểu dữ liệu', glyph: 'x =', shape: 'hexagon', tone: 'success' },
    { id: 'if', label: 'Câu lệnh if', glyph: 'if', shape: 'diamond', tone: 'warning' },
    { id: 'for', label: 'Vòng lặp for', glyph: 'for', shape: 'circle', tone: 'accent' },
    { id: 'def', label: 'Viết hàm', glyph: 'def', shape: 'burst', tone: 'success' },
  ],
  earned: ['vars', 'if'],
  label: 'Sổ dán: 3 trong 4 bài',
  labels: { earned: 'đã dán', missing: 'chưa dán' },
} as const;

export const WithSticker: Story = {
  render: () => (
    <G.FinishScreen title="Xong bài 3!" ticket={ticket} album={album} earnedId="for" note="Chuỗi 13 ngày. Hẹn gặp lại ngày mai."
      primaryAction={{ label: 'Học bài 4', onAction: noop }} secondaryAction={{ label: 'Để mai', onAction: noop }} labels={{ used: 'Xong' }} />
  ),
};

export const TicketOnly: Story = {
  render: () => <G.FinishScreen title="Xong phần ôn tập" ticket={ticket} primaryAction={{ label: 'Về đường học', href: '#path' }} labels={{ used: 'Xong' }} />,
};
