import { useState } from 'react';
import { HeroRobot, HeroUser } from '../../heroicons.js';
import { Avatar, Badge, Button, ChatFrame, DescriptionList, IconTile, Link, ListBox, MessageBubble, Page, Pane, PaneGrid, PaneHeader, PaneSection, SearchField, Section, Stack, SurfaceCard, Text, type ListBoxItem } from '../../../common/index.js';

const noop = (): void => undefined;

const itemOf = (id: string, name: string, channel: 'zalo' | 'messenger', last: string, at: string, unread = 0): ListBoxItem => ({
  id,
  label: name,
  description: last,
  descriptionLines: 1,
  meta: at,
  leading: <Avatar name={name} channel={channel} isDecorative />,
  ...(unread === 0 ? {} : { trailing: <Badge tone="danger">{String(unread)}</Badge> }),
});
const talks = [
  { id: 'waiting', label: 'Chờ trả lời', items: [
    itemOf('anh', 'Chị Ngọc Anh', 'zalo', 'Vậy em giữ cho chị chiều thứ Bảy được không?', '10:14', 2),
    itemOf('hanh', 'Chị Mỹ Hạnh', 'messenger', 'Bên em có gói cho bà bầu không ạ?', '09:58', 1),
    itemOf('trang', 'Chị Thu Trang', 'zalo', 'Khánh Linh đang trả lời', '09:45', 1),
    itemOf('bao', 'Anh Quốc Bảo', 'zalo', 'Anh đến trễ khoảng 15 phút nhé.', '09:30', 1),
  ] },
  { id: 'recent', label: 'Gần đây', items: [
    itemOf('nam', 'Anh Hoàng Nam', 'zalo', 'Dạ em giữ lịch 10:00 thứ Bảy cho anh rồi ạ.', '09:10'),
    itemOf('thao', 'Chị Phương Thảo', 'messenger', 'Dạ em cảm ơn chị, hẹn gặp chị ạ.', 'Hôm qua'),
    itemOf('lien', 'Cô Kim Liên', 'zalo', 'Dạ spa mở cửa từ 9:00 đến 20:30 mỗi ngày ạ.', 'Hôm qua'),
    itemOf('van', 'Chị Bích Vân', 'messenger', 'Ok em, chị chuyển khoản cọc rồi đó.', '20/12'),
  ] },
];
const customer = <Avatar name="Chị Ngọc Anh" channel="zalo" />;
const speaker = <Avatar name="Chị Ngọc Anh" />;
const care = { soft: 'var(--grammar-pink-soft)', ink: 'var(--grammar-pink-soft-foreground)' } as const;

export const InboxPage = () => {
  const [open, setOpen] = useState('anh');
  return (
    <Page chrome="panes">
      <PaneGrid label="Hộp thư" areas={{ base: ['room'], medium: ['list room'], wide: ['list room aside'] }} columns={{ base: ['fill'], medium: ['list', 'fill'], wide: ['list', 'fill', 'standard'] }}>
        <Pane area="list" content="full" scroll label="Các cuộc trò chuyện">
          <PaneSection gap="row">
            <SearchField label="Tìm khách" isLabelHidden placeholder="Tìm khách" />
            <ListBox label="Các cuộc trò chuyện" selectionMode="single" selectionIndicator="none" selectedIds={[open]} onSelectionChange={(ids) => { setOpen(ids[0] ?? open); }} sections={talks} />
          </PaneSection>
        </Pane>
        <Pane area="room" content="chat" label="Trò chuyện với chị Ngọc Anh">
          <ChatFrame
            label="Tin nhắn với chị Ngọc Anh"
            header={<PaneHeader headingLevel={1} mark={customer} title="Chị Ngọc Anh" description="Zalo, Nhà Mây" actions={<Button variant="border" onPress={noop}>Tiếp quản</Button>} secondary={{ label: 'Thêm lệnh', items: [{ id: 'block', label: 'Chặn', tone: 'danger', onPress: noop }] }} drawerOpener={{ pane: 'aside', icon: HeroUser, label: 'Về khách' }} />}
          >
            <MessageBubble author="Chị Ngọc Anh" avatar={speaker} meta="10:07" body="Chị bị nám hai bên gò má khoảng 2 năm rồi." />
            <MessageBubble side="outgoing" meta="Agent Chăm sóc, 10:08" body="Dạ với nám lâu năm, chị nên được soi da miễn phí trước để chuyên viên xem nám nông hay sâu ạ." />
            <MessageBubble author="Chị Ngọc Anh" avatar={speaker} meta="10:09" body="Ừ, soi da thì mất bao lâu?" />
            <MessageBubble side="outgoing" meta="Agent Chăm sóc, 10:10" body="Dạ khoảng 20 phút thôi ạ. Chị soi xong có thể làm buổi đầu luôn trong ngày." />
            <MessageBubble author="Chị Ngọc Anh" avatar={speaker} meta="10:14" body="Chị làm đủ 5 buổi thì giá bao nhiêu em? Vậy em giữ cho chị chiều thứ Bảy được không?" />
            <SurfaceCard
              ariaLabel="Trả lời chờ duyệt"
              actions={<><Button variant="primary" onPress={noop}>Duyệt và gửi</Button><Button onPress={noop}>Nhờ sửa</Button><Button onPress={noop}>Không gửi</Button></>}
            >
              <Stack gap="row">
                <PaneHeader mark={<IconTile source={HeroRobot} tone={care} />} title="Chăm sóc đã soạn trả lời" description="Lúc 10:15, chưa gửi cho khách" actions={<Badge tone="warning">Chờ duyệt</Badge>} />
                <Text>Dạ trọn 5 buổi là 6.500.000 đ, chị đặt trước được giảm còn 5.900.000 đ ạ. Em giữ cho chị 15:00 chiều thứ Bảy, soi da miễn phí trước buổi đầu nhé chị.</Text>
              </Stack>
            </SurfaceCard>
          </ChatFrame>
        </Pane>
        <Pane area="aside" content="full" scroll label="Về khách" collapse="drawer" trigger="head" collapseLabel="Về khách" closeLabel="Đóng">
          <PaneSection gap="section">
            <Section title="Khách" headingLevel={2} action={<Link variant="head" href="/people/anh">Mở hồ sơ</Link>}>
              <DescriptionList isDivided={false} items={[{ id: 'phone', term: 'Điện thoại', description: '0903 456 218' }, { id: 'since', term: 'Nhắn từ', description: '22/12/2026' }, { id: 'count', term: 'Tin nhắn', description: '10' }, { id: 'also', term: 'Cũng nhắn qua', description: 'Messenger' }]} />
            </Section>
            <Section kind="list" title="Người phụ trách" headingLevel={2} action={<Link variant="head" href="/people/anh/owner">Đổi</Link>} empty={null} items={[{ id: 'lan', title: 'Lan Nguyễn', description: 'Chủ sở hữu', leading: { avatar: { name: 'Lan Nguyễn' } } }, { id: 'linh', title: 'Khánh Linh', description: 'Quản lý', leading: { avatar: { name: 'Khánh Linh' } } }]} />
            <Section kind="list" title="Agent đang làm" count={2} headingLevel={2} empty={null} items={[{ id: 'quote', title: 'Báo giá liệu trình trị nám', description: 'Đợi Khánh Linh duyệt', leading: { icon: HeroRobot, tone: 'success' } }, { id: 'visit', title: 'Hẹn lịch soi da miễn phí', description: 'Đợi Minh Tú duyệt', leading: { icon: HeroRobot, tone: care } }]} />
          </PaneSection>
        </Pane>
      </PaneGrid>
    </Page>
  );
};
