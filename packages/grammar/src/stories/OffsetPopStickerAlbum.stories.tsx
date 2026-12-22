import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../offset-pop/index.js';

/** The progress of one chapter: what is earned is stuck, what is left is a dashed outline. At most six. */
const meta: Meta = { title: 'Offset Pop/StickerAlbum', globals: { grammarFamily: 'offset-pop' }, parameters: { grammar: { bleed: false } } };
export default meta;
type Story = StoryObj;

const items: readonly G.Sticker[] = [
  { id: 'vars', label: 'Biến và kiểu dữ liệu', glyph: 'x =', shape: 'hexagon', tone: 'success' },
  { id: 'if', label: 'Câu lệnh if', glyph: 'if', shape: 'diamond', tone: 'warning' },
  { id: 'for', label: 'Vòng lặp for', glyph: 'for', shape: 'circle', tone: 'accent' },
  { id: 'while', label: 'Vòng lặp while', glyph: 'loop', shape: 'shield', tone: 'success' },
  { id: 'def', label: 'Viết hàm', glyph: 'def', shape: 'burst', tone: 'warning' },
  { id: 'list', label: 'Danh sách', glyph: '[ ]', shape: 'hexagon', tone: 'accent' },
];
const words = { earned: 'đã dán', missing: 'chưa dán' };

export const None: Story = { render: () => <G.StickerAlbum items={items} earned={[]} label="Sổ dán: 0 trong 6 bài" labels={words} /> };
export const Some: Story = { render: () => <G.StickerAlbum items={items} earned={['vars', 'if']} label="Sổ dán: 2 trong 6 bài" labels={words} /> };
export const All: Story = { render: () => <G.StickerAlbum items={items} earned={items.map((item) => item.id)} label="Sổ dán: đủ 6 bài" labels={words} /> };
export const Loading: Story = { render: () => <G.StickerAlbum items={items} earned={[]} label="Đang tải sổ dán" isLoading /> };
