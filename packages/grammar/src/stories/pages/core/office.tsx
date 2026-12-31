import { useState } from 'react';
import { HeroDocumentText, HeroPlus } from '../../../core/leaf/Icon/heroicons.js';
import { HeroPencilSquare, HeroRobot } from '../../heroicons.js';
import { Alert, Avatar, AvatarGroup, Badge, Button, ChatFrame, Cluster, Divider, IconButton, IconTile, ListBox, MessageBubble, Page, Pane, PaneGrid, PaneHeader, PaneSection, Progress, SearchField, Section, Stack, Tabs, Text, Textarea, type ListBoxItem } from '../../../common/index.js';

const noop = (): void => undefined;
const care = { soft: 'var(--grammar-pink-soft)', ink: 'var(--grammar-pink-soft-foreground)' } as const;
const pair = <AvatarGroup layout="grid" label="Lan Nguyễn, Hà Phạm" overflowLabel={(hidden) => `${String(hidden)} người nữa`} items={[{ id: 'lan', name: 'Lan Nguyễn' }, { id: 'ha', name: 'Hà Phạm' }]} />;
const rooms: ReadonlyArray<{ readonly id: string; readonly label: string; readonly items: ReadonlyArray<ListBoxItem> }> = [
  { id: 'groups', label: 'Nhóm', items: [
    { id: 'all', label: 'Cả nhóm', description: 'Sales: Báo giá đã soạn xong', descriptionLines: 1, meta: '09:06', leading: pair, trailing: <Badge tone="danger">2</Badge> },
    { id: 'desk', label: 'Lễ tân', description: 'Hà Phạm: Chị Mai tới lúc 10 giờ', descriptionLines: 1, meta: '08:41', leading: pair },
  ] },
  { id: 'agents', label: 'Agent', items: [
    { id: 'sales', label: 'Sales', description: 'Báo giá chờ bạn duyệt', descriptionLines: 1, meta: '09:06', leading: <IconTile source={HeroRobot} tone="success" /> },
    { id: 'marketing', label: 'Marketing', description: 'Đang soạn ưu đãi tháng 1', descriptionLines: 1, meta: '09:02', leading: <IconTile source={HeroRobot} tone={care} /> },
  ] },
];
const answers = <Cluster gap="inline"><Button onPress={noop}>Từ chối</Button><Button onPress={noop}>Xem và duyệt</Button></Cluster>;

export const OfficePage = ({ startsIn = 'room' }: { readonly startsIn?: 'room' | 'list' }) => {
  const [open, setOpen] = useState('all');
  const [side, setSide] = useState('tasks');
  const [draft, setDraft] = useState('');
  const actions = { side: 'incoming', labels: { react: 'Thả cảm xúc', reply: 'Trả lời', more: 'Thêm', picker: 'Cảm xúc', reactWith: (emoji: string) => emoji, allEmoji: 'Tất cả' }, onReact: noop, onReply: noop, onMore: noop } as const;
  return (
    <Page chrome="panes">
      <PaneGrid label="Office" areas={{ base: [startsIn], medium: ['list room'], wide: ['list room tasks'] }} columns={{ base: ['fill'], medium: ['list', 'fill'], wide: ['list', 'fill', 'standard'] }}>
        <Pane area="list" content="full" scroll label="Các phòng">
          <PaneSection gap="row">
            <PaneHeader headingLevel={2} title="Office" actions={<IconButton source={HeroPlus} label="Phòng mới" onPress={noop} />} />
            <SearchField label="Tìm phòng" isLabelHidden placeholder="Tìm phòng" />
            <ListBox label="Các phòng" selectionMode="single" selectionIndicator="none" selectedIds={[open]} onSelectionChange={(ids) => { setOpen(ids[0] ?? open); }} sections={rooms} />
          </PaneSection>
        </Pane>
        <Pane area="room" content="chat" label="Cả nhóm">
          <ChatFrame
            label="Tin nhắn của cả nhóm"
            header={<PaneHeader headingLevel={1} title="Cả nhóm" description="3 người, 3 agent" back={{ label: 'Các phòng', onPress: noop }} actions={<Button onPress={noop} endContent={<Badge tone="danger">2</Badge>}>Việc</Button>} secondary={{ label: 'Thêm', items: [{ id: 'find', label: 'Tìm trong phòng', onPress: noop }] }} />}
            footer={<Textarea label="Tin nhắn" isLabelHidden placeholder="Nhắn tin, gõ @ để nhờ agent" value={draft} onValueChange={setDraft} onSubmitShortcut={noop} endActions={<><IconButton glyph="attach" label="Đính kèm" onPress={noop} /><IconButton glyph="more" label="Thêm" onPress={noop} /></>} send={{ label: 'Gửi', onPress: noop, isDisabled: draft === '' }} />}
          >
            <Divider label="Hôm nay" />
            <MessageBubble author="Hà Phạm" avatar={<Avatar name="Hà Phạm" />} meta="08:58" body="Chị Thu Trang vừa hỏi gói chăm sóc da 10 buổi, chị ấy muốn có giá trong sáng nay." messageActions={actions} />
            <MessageBubble side="outgoing" measure="wide" meta="09:03 · Đã xem" body="@Sales soạn báo giá gói 10 buổi cho chị Trang, giữ giá đến hết 31/12 nhé." />
            <MessageBubble author="Sales" avatar={<IconTile source={HeroRobot} tone="success" />} meta="09:06" body={<Stack gap="inline"><Text>Em soạn xong rồi: 8.640.000 đ, đã gồm 2 buổi tặng. Em chưa gửi, đang chờ duyệt.</Text><Alert kind="callout" leading={<IconTile source={HeroDocumentText} />} title="Báo giá chị Thu Trang" description="8.640.000 đ, còn 2 giờ" action={{ label: 'Xem', onAction: noop }} /></Stack>} />
          </ChatFrame>
        </Pane>
        <Pane area="tasks" content="full" label="Việc của phòng">
          <PaneSection align="center">
            <Tabs kind="views" inset="none" label="Bên cạnh" selectedKey={side} onSelect={setSide} items={[{ id: 'agent', label: 'Agent' }, { id: 'tasks', label: 'Việc', count: 2 }, { id: 'media', label: 'Ảnh, tệp, link' }]} />
          </PaneSection>
          <PaneSection scroll={{ label: 'Việc của phòng' }}>
            <Section kind="list" title="Chờ bạn duyệt" count={2} isAttention headingLevel={2} empty={null} items={[
              { id: 'quote', title: 'Gửi báo giá cho chị Thu Trang', description: 'Sales · Zalo · 8.640.000 đ · còn 2 giờ', leading: { icon: HeroDocumentText }, detail: answers },
              { id: 'post', title: 'Đăng bài combo gội đầu', description: 'Marketing · Facebook · đăng lúc 18:00', leading: { icon: HeroPencilSquare }, detail: answers },
            ]} />
            <Section kind="list" title="Đang chạy" count={1} headingLevel={2} empty={null} items={[
              { id: 'offer', title: 'Soạn ưu đãi tháng 1', description: 'Marketing · bước 3/4, đối chiếu Kiến thức', leading: { icon: HeroPencilSquare }, menu: { label: 'Lệnh của việc', entries: [{ id: 'open', label: 'Mở việc', onAction: noop }] }, actionsAtRest: 'hidden', detail: <Progress label="Soạn ưu đãi tháng 1" steps={{ total: 4, completed: 2 }} /> },
            ]} />
          </PaneSection>
        </Pane>
      </PaneGrid>
    </Page>
  );
};
