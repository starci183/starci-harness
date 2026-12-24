import { Page, Section, Ticket } from '../../../offset-pop/index.js';

export const DetailPage = () => (
  <Page measure="reading" header={{ breadcrumbs: { label: 'Đường dẫn', items: [{ id: 'pho', label: 'Đi ăn phở', href: '/' }, { id: 'seat', label: 'Bài 2' }] }, title: 'Bài 2' }}>
    <Ticket title="Xin một bàn hai người" meta="Đúng 7 trên 8 câu" isUsed labels={{ used: 'Xong' }} action={{ label: 'Học lại', href: '/bai/2/hoc' }} />
    <Section
      kind="list"
      ariaLabel="Còn lại từ bài này"
      empty={null}
      items={[
        { id: 'wrong', title: 'Câu làm sai', description: '1 câu', href: '/bai/2/cau-sai' },
        { id: 'words', title: 'Từ của bài', description: 'table, seat, menu và 9 từ nữa', href: '/bai/2/tu' },
      ]}
    />
  </Page>
);
