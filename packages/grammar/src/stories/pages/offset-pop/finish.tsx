import { FinishScreen, type Sticker } from '../../../offset-pop/index.js';

const noop = (): void => undefined;

const stickers: readonly Sticker[] = [
  { id: 'greet', label: 'Chào hỏi', glyph: 'Chào', shape: 'hexagon', tone: 'success' },
  { id: 'order', label: 'Gọi món', glyph: 'Món', shape: 'diamond', tone: 'warning' },
  { id: 'way', label: 'Hỏi đường', glyph: 'Phố', shape: 'circle', tone: 'accent' },
];

export const FinishPage = () => (
  <FinishScreen
    title="Xong bài Gọi món!"
    ticket={{ kicker: 'Đã học', title: 'Gọi món', meta: 'Đúng 7 trên 8 câu' }}
    album={{ items: stickers, earned: ['greet'], label: 'Sổ dán: 2 trong 3 bài', labels: { earned: 'đã dán', missing: 'chưa dán' } }}
    earnedId="order"
    note="Chuỗi 13 ngày. Hẹn gặp lại ngày mai."
    primaryAction={{ label: 'Học bài 3', onAction: noop }}
    secondaryAction={{ label: 'Để mai', href: '/lessons' }}
    labels={{ used: 'Xong' }}
  />
);
