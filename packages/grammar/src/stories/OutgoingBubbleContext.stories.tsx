import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { noop } from './fixtures.js';

/**
 * OutgoingBubbleContext & DrawerChatContext (A11-03):
 * `MessageBubble` provides `OutgoingBubbleContext` (`{ onAccent, isPicking }`) so `Text`, `Badge`, `Quote`, `ReplyStrip`,
 * and `MessageActions` self-stamp (`data-grammar-on-accent` / `data-grammar-picking`) and own their look in their own CSS section.
 * `ChatFrame` registers with an enclosing `Drawer` via `DrawerChatContext` so `Drawer` self-stamps `data-grammar-drawer-chat`.
 */
const meta: Meta = {
  title: 'Chat/Outgoing bubble context (A11-03)',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

const MESSAGE_LABELS: G.MessageActionsLabels = {
  react: 'Bày tỏ cảm xúc',
  reply: 'Trả lời',
  more: 'Thêm',
  picker: 'Chọn biểu cảm',
  reactWith: (emoji) => `Bày tỏ ${emoji}`,
  allEmoji: 'Tất cả biểu cảm',
};

export const IncomingVsOutgoingChildren: Story = {
  render: () => (
    <div style={{ maxInlineSize: '42rem' }}>
      <G.Stack gap="section">
        <G.MessageBubble
          side="incoming"
          author="Lan Nguyễn"
          meta="09:41"
          messageActions={{ labels: MESSAGE_LABELS, onReact: noop, onReply: noop }}
          body={
            <G.Stack gap="inline">
              <G.ReplyStrip
                author="Minh Trần"
                text="Mình đã gửi bảng báo giá mới nhất cho chi nhánh Quận 1."
                label="Trả lời tin của Minh Trần"
                onPress={noop}
              />
              <G.Quote
                variant="line"
                source="Ghi chú"
                text="Khách ưu tiên khung giờ sáng thứ Bảy."
              />
              <G.Cluster gap="inline" align="center">
                <G.Badge tone="info">@Lan</G.Badge>
                <G.Text>Đã xác nhận lịch hẹn và giữ phòng cho khách.</G.Text>
              </G.Cluster>
              <G.Text role="caption" tone="muted">Cập nhật tự động từ lịch kỹ thuật viên.</G.Text>
            </G.Stack>
          }
        />
        <G.MessageBubble
          side="outgoing"
          author="Bạn"
          meta="09:42"
          messageActions={{ labels: MESSAGE_LABELS, onReact: noop, onReply: noop }}
          body={
            <G.Stack gap="inline">
              <G.ReplyStrip
                author="Lan Nguyễn"
                text="Đã xác nhận lịch hẹn và giữ phòng cho khách."
                label="Trả lời tin của Lan Nguyễn"
                onPress={noop}
              />
              <G.Quote
                source="Chính sách"
                text="Nhắc hẹn trước 2 tiếng qua tin nhắn và gọi xác nhận nếu chưa phản hồi."
                byline="Quy trình lễ tân, 09:40"
              />
              <G.Quote
                variant="line"
                source="Trả lời Lan"
                text="Giữ phòng 204 cho khách VIP."
              />
              <G.Cluster gap="inline" align="center">
                <G.Badge tone="success">@Minh</G.Badge>
                <G.Text>Cảm ơn bạn, mình sẽ đón khách lúc 9 giờ sáng.</G.Text>
              </G.Cluster>
              <G.Text role="caption" tone="muted">Đã gửi lúc 09:42.</G.Text>
            </G.Stack>
          }
        />
      </G.Stack>
    </div>
  ),
};

export const DrawerHostingChatFrame: Story = {
  render: () => (
    <G.Drawer
      title="Hội thoại khách hàng"
      description="Chi nhánh Quận 1"
      closeLabel="Đóng"
      bodyInset="none"
      isOpen
      onOpenChange={noop}
    >
      <G.ChatFrame
        label="Cuộc trò chuyện với khách hàng"
        header={<G.PaneHeader title="Lan Nguyễn" description="Đặt lịch chăm sóc da" />}
      >
        <G.MessageBubble
          side="incoming"
          author="Lan Nguyễn"
          meta="09:41"
          body={<G.Text>Chào bạn, mình muốn đổi lịch sang 10 giờ sáng mai.</G.Text>}
        />
        <G.MessageBubble
          side="outgoing"
          author="Bạn"
          meta="09:42"
          body={
            <G.Stack gap="inline">
              <G.Cluster gap="inline" align="center">
                <G.Badge tone="info">Đã xác nhận</G.Badge>
                <G.Text>Mình đã đổi lịch sang 10 giờ sáng mai cho bạn.</G.Text>
              </G.Cluster>
              <G.Text role="caption" tone="muted">Lịch mới đã đồng bộ.</G.Text>
            </G.Stack>
          }
        />
      </G.ChatFrame>
    </G.Drawer>
  ),
};
