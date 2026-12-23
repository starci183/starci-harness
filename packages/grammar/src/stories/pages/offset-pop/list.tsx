import { Page, Section, StickerAlbum, type Sticker } from '../../../offset-pop/index.js';

const stickers: readonly Sticker[] = [
  { id: 'hello', label: 'Làm quen', glyph: 'Hi!', shape: 'burst', tone: 'success' },
  { id: 'pho', label: 'Đi ăn phở', glyph: 'Phở', shape: 'circle', tone: 'warning' },
  { id: 'market', label: 'Đi chợ', glyph: 'Chợ', shape: 'hexagon', tone: 'accent' },
  { id: 'way', label: 'Hỏi đường', glyph: 'Phố', shape: 'diamond', tone: 'success' },
  { id: 'bus', label: 'Đi xe buýt', glyph: 'Bus', shape: 'shield', tone: 'warning' },
];

export const ListPage = () => (
  <Page measure="reading" header={{ title: 'Chủ đề' }}>
    <StickerAlbum items={stickers} earned={['hello']} label="Đã dán 1 trong 5 nhãn" labels={{ earned: 'đã dán', missing: 'chưa dán' }} />
    <Section
      kind="list"
      ariaLabel="Chủ đề"
      empty={null}
      items={[
        { id: 'hello', title: 'Làm quen', description: 'Xong cả 5 bài', state: 'affirmative', href: '/chu-de/lam-quen' },
        { id: 'pho', title: 'Đi ăn phở', description: 'Đang ở bài 3 trên 6', edgeTone: 'accent', href: '/' },
        { id: 'market', title: 'Đi chợ', description: 'Mở khi xong Đi ăn phở', state: 'unavailable' },
        { id: 'way', title: 'Hỏi đường', description: 'Mở khi xong Đi chợ', state: 'unavailable' },
        { id: 'bus', title: 'Đi xe buýt', description: 'Mở khi xong Hỏi đường', state: 'unavailable' },
      ]}
    />
  </Page>
);
