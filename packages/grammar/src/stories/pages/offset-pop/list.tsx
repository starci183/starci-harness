import { Page, Section, StickerAlbum, Ticket, type Sticker } from '../../../offset-pop/index.js';

const noop = (): void => undefined;

const stickers: readonly Sticker[] = [
  { id: 'greet', label: 'Chào hỏi', glyph: 'Chào', shape: 'hexagon', tone: 'success' },
  { id: 'order', label: 'Gọi món', glyph: 'Món', shape: 'diamond', tone: 'warning' },
  { id: 'way', label: 'Hỏi đường', glyph: 'Phố', shape: 'circle', tone: 'accent' },
];

export const ListPage = () => (
  <Page measure="reading" header={{ title: 'Bài học' }}>
    <StickerAlbum items={stickers} earned={['greet']} label="Sổ dán: 1 trong 3 bài" labels={{ earned: 'đã dán', missing: 'chưa dán' }} />
    <Ticket kicker="Đang học" title="Gọi món" meta="Còn 3 câu, khoảng 4 phút" number={2} action={{ label: 'Học tiếp', onAction: noop }} />
    <Section
      kind="list"
      ariaLabel="Bài học"
      empty={null}
      items={[
        { id: 'greet', title: 'Chào hỏi', description: 'Đã xong', state: 'affirmative', href: '/lessons/greet' },
        { id: 'order', title: 'Gọi món', description: 'Đang học', edgeTone: 'accent', href: '/lessons/order' },
        { id: 'way', title: 'Hỏi đường', description: 'Mở khi xong bài 2', state: 'unavailable' },
      ]}
    />
  </Page>
);
