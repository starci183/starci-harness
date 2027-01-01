import { useState } from 'react';
import { HeroFunnel } from '../../heroicons.js';
import { Avatar, Button, Cluster, DescriptionList, IconButton, Page, PageToolbar, Pane, PaneGrid, PaneHeader, PaneSection, SearchField, Section, Text, type ListRowData } from '../../../common/index.js';

const noop = (): void => undefined;

const people = [
  { id: 'ha', name: 'Trần Thu Hà', channel: 'zalo', last: 'Chị ơi còn lịch chiều nay không?', step: 'Mới, cần gọi', at: '09:00', unread: 1 },
  { id: 'vy', name: 'Đỗ Khánh Vy', channel: 'messenger', last: 'Em muốn đổi lịch triệt lông sang thứ 7, với lại cho em hỏi thêm gói 10 buổi', step: 'Đang tư vấn', at: '08:12', unread: 3 },
  { id: 'tam', name: 'Bùi Thanh Tâm', channel: 'zalo', last: 'Bên mình có làm chủ nhật không shop', step: 'Mới, cần gọi', at: 'Hôm qua', unread: 1 },
  { id: 'anh', name: 'Phạm Ngọc Anh', channel: 'zalo', last: 'Bạn: Dạ chị đến sớm 10 phút giúp em nhé', step: 'Đã đặt lịch', at: '08:40', unread: 0 },
  { id: 'quan', name: 'Lê Minh Quân', channel: 'zalo', last: 'Bạn: Em gửi anh bảng giá rồi ạ, anh xem giúp em', step: null, at: 'Hôm qua', unread: 0 },
  { id: 'thao', name: 'Trần Thị Phương Thảo', channel: 'messenger', last: 'Bạn: Em giữ lịch 14 giờ thứ năm cho chị rồi ạ', step: 'Đã đặt lịch', at: '20/12', unread: 0 },
  { id: 'duyen', name: 'Đặng Mỹ Duyên', channel: null, last: 'Bạn: Hoá đơn tháng 12 em gửi kèm thư này ạ', step: null, at: '15/12', unread: 0 },
  { id: 'bao', name: 'Ngô Gia Bảo', channel: 'messenger', last: 'Đã gửi ảnh hoặc tệp', step: null, at: '08/12', unread: 0 },
  { id: 'lan', name: 'Hồ Thị Lan', channel: 'zalo', last: 'Dạ để em suy nghĩ thêm', step: null, at: '27/11', unread: 0 },
  { id: 'nam', name: 'Võ Hoàng Nam', channel: null, last: 'Chưa có tin nhắn', step: 'Mới, cần gọi', at: null, unread: 0 },
] as const;

export const PeoplePage = () => {
  const [open, setOpen] = useState('ha');
  const [view, setView] = useState('all');
  const rowOf = (person: (typeof people)[number]): ListRowData => ({
    id: person.id,
    title: person.name,
    description: person.last,
    descriptionLines: 1,
    leading: { avatar: { name: person.name, ...(person.channel === null ? {} : { channel: person.channel }) } },
    isCurrent: person.id === open,
    onPress: () => { setOpen(person.id); },
    ...(person.step === null ? {} : { value: person.step }),
    ...(person.at === null ? {} : { meta: { text: person.at } }),
    ...(person.unread === 0 ? {} : { badges: [{ label: String(person.unread), tone: 'danger' as const }] as const }),
  });
  return (
    <Page chrome="panes">
      <PaneGrid label="Khách hàng" areas={{ base: ['main'], wide: ['main aside'] }} columns={{ base: ['fill'], wide: ['fill', 'standard'] }}>
        <Pane area="main" content="full" scroll label="Khách hàng">
          <PaneSection gap="row">
            <PaneHeader headingLevel={1} title="Khách hàng" description="10 khách, 3 đang chờ" actions={<Cluster gap="inline" wrap={false}><Button variant="primary" onPress={noop}>Thêm khách hàng</Button><IconButton variant="link" glyph="more" label="Thêm lệnh" onPress={noop} /></Cluster>} />
            <PageToolbar
              label="Lọc khách hàng"
              tabs={{ kind: 'filter', label: 'Khách hàng', selectedKey: view, onSelect: setView, items: [{ id: 'all', label: 'Tất cả' }, { id: 'today', label: 'Hôm nay', count: 3 }, { id: 'waiting', label: 'Chưa trả lời', count: 3 }, { id: 'nobody', label: 'Chưa ai nhận', count: 2 }] }}
              search={<SearchField label="Tìm khách" isLabelHidden placeholder="Tên, số, email" />}
              filters={<Button onPress={noop}>Lọc</Button>}
            />
            <Section kind="list" trail="aligned" headingLevel={2} title="Chưa trả lời" count={3} isAttention empty={null} items={people.filter((person) => person.unread > 0).map(rowOf)} />
            <Section kind="list" trail="aligned" headingLevel={2} title="Khách còn lại" count={7} empty={null} items={people.filter((person) => person.unread === 0).map(rowOf)} />
          </PaneSection>
        </Pane>
        <Pane area="aside" content="full" scroll label="Trần Thu Hà">
          <PaneSection gap="section">
            <Section ariaLabel="Tin mới nhất">
              <PaneHeader mark={<Avatar name="Trần Thu Hà" channel="zalo" />} title="Trần Thu Hà" description="Nhắn từ Zalo, lúc 09:00" />
              <Text>Chị ơi còn lịch chiều nay không?</Text>
              <Cluster gap="inline"><Button onPress={noop}>Trả lời</Button><Button onPress={noop}>Mở hồ sơ</Button></Cluster>
            </Section>
            <Section title="Thông tin" headingLevel={2}>
              <DescriptionList isDivided={false} items={[{ id: 'phone', term: 'Điện thoại', description: '0901 234 567' }, { id: 'label', term: 'Nhãn', description: 'Tiềm năng' }, { id: 'channel', term: 'Kênh', description: 'Zalo' }]} />
            </Section>
            <Section kind="list" title="Lead đang mở" count={1} headingLevel={2} empty={null} items={[{ id: 'lead', title: 'Mới, cần gọi', description: 'Chưa ai nhận', leading: { icon: HeroFunnel }, badges: [{ label: 'Chờ nhận', tone: 'warning' }] }]} />
          </PaneSection>
        </Pane>
      </PaneGrid>
    </Page>
  );
};
