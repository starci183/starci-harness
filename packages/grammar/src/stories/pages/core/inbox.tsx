import { useState } from 'react';
import { TablerUser as IconUser } from '../../../core/leaf/Icon/tabler.js';
import { Avatar, Button, ChatFrame, DescriptionList, Divider, Link, ListBox, MessageBubble, Page, Pane, PaneGrid, PaneHeader, PaneSection, RadioGroup, SearchField, Section, Stack, Textarea } from '../../../common/index.js';

const noop = (): void => undefined;

const threads = [
  { id: 'ha', name: 'Trần Thu Hà', channel: 'zalo', last: 'Chị dời sang thứ Sáu được không em?', at: '10:42', isUnread: true },
  { id: 'phuc', name: 'Lê Hoàng Phúc', channel: 'messenger', last: 'Em bôi thuốc bị rát nhẹ, có sao không ạ', at: '10:31', isUnread: true },
  { id: 'ngoc', name: 'Nguyễn Bảo Ngọc', channel: 'zalo', last: 'Phòng khám ở tầng mấy vậy ạ?', at: '10:05', isUnread: true },
  { id: 'dung', name: 'Phạm Quốc Dũng', channel: 'zalo', last: 'Bạn: Dạ mai 9 giờ anh nhé', at: '09:48', isUnread: false },
  { id: 'mai', name: 'Đỗ Phương Mai', channel: 'email', last: 'Cảm ơn phòng khám, bé đỡ ngứa nhiều rồi', at: '09:12', isUnread: false },
  { id: 'khoa', name: 'Võ Đăng Khoa', channel: 'messenger', last: 'Bạn: Gói 4 buổi là 5.600.000 đ ạ', at: 'Hôm qua', isUnread: false },
  { id: 'yen', name: 'Bùi Hải Yến', channel: 'zalo', last: 'Ok em, thứ Bảy chị qua', at: 'Hôm qua', isUnread: false },
  { id: 'nhan', name: 'Hoàng Trọng Nhân', channel: 'email', last: 'Bạn: Em gửi anh kết quả xét nghiệm', at: 'Thứ Hai', isUnread: false },
  { id: 'loan', name: 'Huỳnh Kim Loan', channel: 'zalo', last: 'Da cô đều màu rồi, cảm ơn các cháu', at: 'Thứ Hai', isUnread: false },
] as const;

const patient = <Avatar name="Trần Thu Hà" channel="zalo" />;

export const InboxPage = () => {
  const [open, setOpen] = useState<string | null>('ha');
  const [slot, setSlot] = useState('1630');
  return (
    <Page chrome="panes" layout="workspace" header={{ title: 'Tin nhắn' }} headerCollapse="narrow">
      <PaneGrid
        label="Tin nhắn của khách"
        areas={{ base: [open === null ? 'list' : 'room'], medium: ['list room'], wide: ['list room aside'] }}
        columns={{ base: ['fill'], medium: ['list', 'fill'], wide: ['list', 'fill', 'compact'] }}
      >
        <Pane area="list" label="Các cuộc trò chuyện" content="full" scroll>
          <PaneSection><SearchField label="Tìm cuộc trò chuyện" isLabelHidden placeholder="Tìm khách" /></PaneSection>
          <PaneSection>
            <ListBox
              label="Các cuộc trò chuyện"
              inset="panel"
              descriptionLines={1}
              selectionMode="single"
              selectionIndicator="none"
              selectedIds={open === null ? [] : [open]}
              onSelectionChange={(ids) => { setOpen(ids[0] ?? open); }}
              items={threads.map((thread) => ({
                id: thread.id,
                label: thread.name,
                description: thread.last,
                meta: thread.at,
                leading: <Avatar name={thread.name} channel={thread.channel} isDecorative />,
                ...(thread.isUnread ? { emphasis: 'unread' as const } : {}),
              }))}
            />
          </PaneSection>
        </Pane>
        <Pane area="room" content="chat" label="Trò chuyện với Trần Thu Hà">
          <ChatFrame
            label="Tin nhắn với Trần Thu Hà"
            header={<PaneHeader headingLevel={2} mark={patient} title="Trần Thu Hà" description="Hẹn 14:00 hôm nay, trị nám buổi 3" back={{ label: 'Về danh sách', onPress: () => { setOpen(null); } }} drawerOpener={{ pane: 'aside', icon: IconUser, label: 'Về chị Hà' }} />}
            footer={<Textarea label="Trả lời chị Hà" isLabelHidden placeholder="Trả lời qua Zalo" startAction={{ glyph: 'attach', label: 'Gửi ảnh hoặc tệp', onPress: noop }} send={{ label: 'Gửi', onPress: noop }} onSubmitShortcut={noop} />}
          >
            <Divider label="Hôm qua" />
            <MessageBubble side="outgoing" meta="16:20" body="Dạ chào chị Hà, mai chị có hẹn 14:00 với bác sĩ Minh, buổi 3 trị nám. Chị nhớ thoa kem chống nắng và đừng tẩy da chết tối nay nhé." />
            <MessageBubble author="Trần Thu Hà" avatar={patient} meta="16:34" body="Cảm ơn em. Chị có cần nhịn ăn không?" />
            <MessageBubble side="outgoing" meta="16:35" body="Dạ không ạ, chị ăn uống bình thường." />
            <Divider label="Hôm nay" />
            <MessageBubble author="Trần Thu Hà" avatar={patient} meta="10:40" groupPosition="first" body="Em ơi, chiều nay công ty chị họp đột xuất tới 5 giờ." />
            <MessageBubble avatar={patient} meta="10:42" groupPosition="last" body="Chị dời sang thứ Sáu được không em? Sau 4 giờ chiều là chị rảnh." />
          </ChatFrame>
        </Pane>
        <Pane area="aside" label="Về chị Hà" content="full" scroll collapse="drawer" trigger="head" collapseLabel="Về chị Hà" closeLabel="Đóng">
          <PaneSection gap="section">
            <Section title="Dời lịch hẹn" headingLevel={2}>
              <Stack gap="row">
                <RadioGroup label="Thứ Sáu 25/12, BS. Minh còn trống" value={slot} onValueChange={setSlot} options={[{ value: '1630', label: '16:30' }, { value: '1715', label: '17:15' }]} />
                <Button width="fill" onPress={noop}>Dời và nhắn chị Hà</Button>
              </Stack>
            </Section>
            <Section title="Hồ sơ" headingLevel={2} action={<Link variant="head" href="/customers/ha">Mở</Link>}>
              <DescriptionList
                layout="stacked"
                isDivided={false}
                items={[
                  { id: 'care', term: 'Đang điều trị', description: 'Trị nám, đã xong 2 trên 8 buổi' },
                  { id: 'allergy', term: 'Dị ứng', description: 'Hydroquinone' },
                  { id: 'spent', term: 'Đã chi', description: '12.400.000 đ, không nợ' },
                ]}
              />
            </Section>
          </PaneSection>
        </Pane>
      </PaneGrid>
    </Page>
  );
};
