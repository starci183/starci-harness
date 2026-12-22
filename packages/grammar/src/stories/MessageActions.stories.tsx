import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, State, noop } from './fixtures.js';

/**
 * MessageActions: hover/focus action rail beside a chat message bubble (react picker, reply, overflow menu).
 * Covers Core & Offset Pop, light & dark via Storybook globals, with real Vietnamese/English labels.
 */
const meta: Meta = { title: 'Chat/MessageActions', parameters: { layout: 'padded', grammar: { minHeight: '22rem' } } };
export default meta;
type Story = StoryObj;

const LABELS: G.MessageActionsLabels = {
  react: 'Bày tỏ cảm xúc',
  reply: 'Trả lời',
  more: 'Thêm thao tác',
  picker: 'Chọn biểu cảm',
  reactWith: (emoji) => `Bày tỏ ${emoji}`,
  allEmoji: 'Tất cả biểu cảm',
};

const MENU: readonly G.DropdownMenuEntry[] = [
  { id: 'copy', label: 'Sao chép nội dung' },
  { id: 'pin', label: 'Ghim tin nhắn' },
  { id: 'recall', label: 'Thu hồi tin nhắn', tone: 'danger' },
];

const RAIL: G.MessageActionsConfig = { labels: LABELS, onReact: noop, onReply: noop, onMore: noop, menu: MENU, onMenuAction: noop };

/** The rail never widens its thread: at a phone's width and in a narrow column, for others' and own messages, short and long. */
export const RailInsideThread: Story = {
  render: () => (
    <Matrix maxWidth={1040}>
      {[390, 560, 900].map((width) => (
        <State key={width} label={`Thread ${String(width)} wide`} direction="column">
          <div style={{ inlineSize: width, maxInlineSize: '100%', blockSize: 420 }}>
            <G.ChatFrame label={`Thread ${String(width)}`} header={<G.PaneHeader title="Hoa Mộc Spa" />}>
              <G.MessageBubble side="incoming" author="Khánh Linh" avatar={<G.Avatar name="Khánh Linh" />} meta="09:03" body="Chị Lan hẹn chiều nay gọi lại về gói chăm sóc da, nhớ gửi kèm bảng giá combo trước năm giờ chiều." messageActions={RAIL} />
              <G.MessageBubble side="incoming" author="Khánh Linh" avatar={<G.Avatar name="Khánh Linh" />} meta="09:04" body="Ok" messageActions={RAIL} />
              <G.MessageBubble side="outgoing" meta="09:05" body="Em gửi chị bảng giá combo trước 17:00, kèm lịch trống của tuần sau để chị chọn ngày cho khách." messageActions={RAIL} />
              <G.MessageBubble side="outgoing" meta="09:06" body="Dạ" messageActions={RAIL} />
            </G.ChatFrame>
          </div>
        </State>
      ))}
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const threads = [...canvasElement.querySelectorAll<HTMLElement>('.starci-core-chat-frame-thread')];
    expect(threads).toHaveLength(3);
    for (const thread of threads) {
      expect(thread.scrollWidth).toBe(thread.clientWidth);
      for (const button of within(thread).getAllByRole('button', { name: LABELS.reply })) {
        button.focus();
        expect(thread.scrollWidth).toBe(thread.clientWidth);
        expect(thread.scrollLeft).toBe(0);
      }
    }
  },
};

/** Visible rail on incoming and outgoing sides, with active reaction, reply, and menu. */
export const SidesAndStates: Story = {
  render: () => (
    <Matrix maxWidth={640}>
      <State label="Incoming message rail (visible, with reaction, reply and menu)" direction="column">
        <div data-grammar-message-actions-host="true" style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 'var(--grammar-inline-gap)' }}>
          <G.MessageBubble side="incoming" meta="09:12" body="Khách vừa xác nhận lịch hẹn lúc 14:30 chiều nay." />
          <G.MessageActions side="incoming" labels={LABELS} onReact={noop} onReply={noop} onMore={noop} menu={MENU} onMenuAction={noop} reaction="❤️" isVisible />
        </div>
      </State>
      <State label="Outgoing message rail (visible)" direction="column">
        <div data-grammar-message-actions-host="true" style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', gap: 'var(--grammar-inline-gap)' }}>
          <G.MessageActions side="outgoing" labels={LABELS} onReact={noop} onReply={noop} menu={MENU} onMenuAction={noop} isVisible />
          <G.MessageBubble side="outgoing" meta="09:13" body="Đã lưu lịch và gửi tin nhắc tự động cho khách." />
        </div>
      </State>
      <State label="Inside a loading region (hidden while loading)" direction="column">
        <G.SurfaceCard isLoading>
          <G.MessageActions side="incoming" labels={LABELS} onReact={noop} onReply={noop} isVisible />
        </G.SurfaceCard>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const rails = canvasElement.querySelectorAll<HTMLElement>('[data-component="MessageActions"]');
    expect(rails.length).toBeGreaterThanOrEqual(2);
    const reactButtons = within(canvasElement).getAllByRole('button', { name: 'Bày tỏ cảm xúc' });
    if (reactButtons[0] !== undefined) {
      await userEvent.click(reactButtons[0]);
      await userEvent.keyboard('{Escape}');
    }
  },
};
