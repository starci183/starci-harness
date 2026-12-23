import { EntryFrame, FinishScreen, type Sticker } from '../../../offset-pop/index.js';

const noop = (): void => undefined;

const stickers: readonly Sticker[] = [
  { id: 'hello', label: 'Chào', glyph: 'Chào', shape: 'burst', tone: 'success' },
  { id: 'seat', label: 'Xin bàn', glyph: 'Bàn', shape: 'hexagon', tone: 'accent' },
  { id: 'order', label: 'Gọi phở', glyph: 'Phở', shape: 'circle', tone: 'warning' },
  { id: 'ask', label: 'Xin thêm', glyph: 'Rau', shape: 'diamond', tone: 'success' },
  { id: 'pay', label: 'Tính tiền', glyph: 'Tiền', shape: 'shield', tone: 'accent' },
  { id: 'thank', label: 'Khen ngon', glyph: 'Ngon', shape: 'burst', tone: 'warning' },
];

export const FinishPage = () => (
  <EntryFrame layout="centred" label="Xong bài" identity={null} tools={null} footer={null}>
    <FinishScreen
      title="Phở tới rồi!"
      ticket={{ kicker: 'Bài 3', title: 'Gọi một bát phở', meta: 'Đúng 7 trên 8 câu' }}
      album={{ items: stickers, earned: ['hello', 'seat'], label: 'Đã dán 3 trong 6 nhãn', labels: { earned: 'đã dán', missing: 'chưa dán' } }}
      earnedId="order"
      note="13 ngày liền. Bài sau: xin thêm rau, thêm chanh."
      primaryAction={{ label: 'Học bài 4', onAction: noop }}
      secondaryAction={{ label: 'Để mai', href: '/' }}
      labels={{ used: 'Xong' }}
    />
  </EntryFrame>
);
