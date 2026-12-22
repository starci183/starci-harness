import { useState } from 'react';
import { EmptyNotice, Page, SearchField, Section } from '../../../common/index.js';

const lessons = [
  { id: 'greet', title: 'Chào hỏi', description: '6 phút, đã học' },
  { id: 'order', title: 'Gọi món', description: '8 phút, đang học dở' },
  { id: 'way', title: 'Hỏi đường', description: '7 phút' },
];
export const ListPage = () => {
  const [query, setQuery] = useState('');
  const rows = lessons.filter((lesson) => lesson.title.toLowerCase().includes(query.toLowerCase()));
  return (
    <Page measure="reading" header={{ title: 'Bài học' }}>
      <SearchField label="Tìm bài học" isLabelHidden placeholder="Tìm bài học" value={query} onValueChange={setQuery} />
      <Section
        kind="list"
        ariaLabel="Bài học"
        items={rows.map((lesson) => ({ ...lesson, href: `/lessons/${lesson.id}` }))}
        empty={<EmptyNotice mark="none" message="Không có bài nào khớp." actionLabel="Xoá ô tìm" actionVariant="border" onAction={() => { setQuery(''); }} />}
      />
    </Page>
  );
};
