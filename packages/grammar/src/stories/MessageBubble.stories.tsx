import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { HeroDocumentText } from '../core/leaf/Icon/heroicons.js';
import { Matrix } from './fixtures.js';
import { State } from './fixtures.js';

const meta: Meta = { title: 'Catalog/MessageBubble', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="row">
    <G.MessageBubble
      side="incoming"
      author="Lan Nguyễn"
      meta="09:41"
      body={<G.Text>Báo giá tháng 12 đã gửi khách hàng rồi nhé.</G.Text>}
    />
    <G.MessageBubble
      side="outgoing"
      meta="09:42"
      body={<G.Text>Cảm ơn Lan, mình sẽ theo dõi phản hồi chiều nay.</G.Text>}
    />
    <G.MessageBubble isLoading side="incoming" hasAvatar />
    <G.MessageBubble isLoading side="outgoing" />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };

/** An agent's sender line: the role is a trait, said as quiet text after the name, never a chip in every message. */
export const AgentSender: Story = {
  render: () => <G.MessageBubble side="incoming" author="Bán hàng" isAgent agentLabel="Agent" meta="09:41" body={<G.Text>Dạ bên em còn đủ 20 chậu ạ.</G.Text>} />,
};

const members = [
  { id: 'm1', name: 'Linh Nguyễn' },
  { id: 'm2', name: 'Quốc Bảo' },
  { id: 'm3', name: 'Minh Anh' },
  { id: 'm4', name: 'Hải Đăng' },
] as const;

const gradedOptions = [
  { id: 'a', label: 'Xác thực chữ ký HMAC-SHA256 trước khi đưa vào hàng đợi', isCorrect: true, explanation: 'Đúng — ngăn dữ liệu giả mạo ngay tại cổng vào.' },
  { id: 'b', label: 'Bỏ qua kiểm tra chữ ký để giảm độ trễ xử lý', isCorrect: false, explanation: 'Không an toàn — bất kỳ ai cũng có thể gửi yêu cầu giả.' },
] as const;

export const FeedbackAndMarksRegionLoading: Story = {
  render: () => (
    <Matrix maxWidth={680}>
      <State label="AvatarGroup, RelativeTime, MessageStatus — ready" direction="column">
        <G.Stack gap="row">
          <G.Cluster gap="row">
            <G.AvatarGroup label="Thành viên ca trực" items={members} max={3} overflowLabel={(count) => `+${String(count)} thành viên`} />
            <G.RelativeTime dateTime="2026-12-18T06:00:00Z" locale="vi" />
          </G.Cluster>
          <G.MessageBubble side="outgoing" meta="09:15" body="Đã xác nhận lịch hẹn lúc 14:00 chiều nay." footer={<G.MessageStatus kind="receipt" state="seen" label="Đã xem" />} />
        </G.Stack>
      </State>
      <State label="AvatarGroup, RelativeTime, MessageStatus — region loading" direction="column">
        <G.SurfaceCard isLoading>
          <G.Stack gap="row">
            <G.Cluster gap="row">
              <G.AvatarGroup label="Thành viên ca trực" items={members} max={3} overflowLabel={(count) => `+${String(count)} thành viên`} />
              <G.RelativeTime dateTime="2026-12-18T06:00:00Z" locale="vi" />
            </G.Cluster>
            <G.MessageBubble side="outgoing" meta="09:15" body="Đã xác nhận lịch hẹn lúc 14:00 chiều nay." footer={<G.MessageStatus kind="receipt" state="seen" label="Đã xem" />} />
          </G.Stack>
        </G.SurfaceCard>
      </State>
      <State label="GradedChoice — ready vs region loading" direction="column">
        <G.Stack gap="row">
          <G.GradedChoice label="Chọn phương án bảo mật webhook đúng" options={gradedOptions} defaultPicks={['a']} />
          <G.SurfaceCard isLoading>
            <G.GradedChoice label="Chọn phương án bảo mật webhook đúng" options={gradedOptions} defaultPicks={['a']} />
          </G.SurfaceCard>
        </G.Stack>
      </State>
    </Matrix>
  ),
};

FeedbackAndMarksRegionLoading.parameters = { ...{ layout: 'padded' }, ...FeedbackAndMarksRegionLoading.parameters };

/** Plain words run as wide with a footer (suggested answers, sources) as without one. */
export const FooterKeepsTheWidth: Story = {
  render: () => {
    const words = 'Đơn hoa lan của chị sẽ giao vào sáng thứ Bảy. Cửa hàng gọi trước khi giao, và nếu chị vắng nhà thì người nhận thay chỉ cần đọc số điện thoại đặt hàng.';
    return (
      <G.Stack gap="row">
        <G.MessageBubble side="incoming" body={<G.Text>{words}</G.Text>} />
        <G.MessageBubble side="incoming" body={<G.Text>{words}</G.Text>} footer={<G.Text role="caption" tone="muted">Nguồn: chính sách giao hàng</G.Text>} />
      </G.Stack>
    );
  },
};

/** A short name keeps the button at the end of its row; a long reason with no room beside the button sends it under the words. */
export const CardAndNoticeInAMessage: Story = {
  globals: { grammarFamily: 'core', grammarTheme: 'light' },
  render: () => (
    <G.Stack gap="row">
      <G.MessageBubble side="incoming" author="Sales" body={<G.Alert kind="callout" leading={<G.IconTile size="row" source={HeroDocumentText} />} title="Báo giá chị Thu Trang" description="8.640.000 đ, còn 2 giờ" action={{ label: 'Xem', onAction: () => undefined }} />} />
      <G.MessageBubble side="incoming" author="Sales" body={<G.Alert kind="callout" leading={<G.IconTile size="row" tone="danger" source={HeroDocumentText} />} title="Gửi báo giá" description="Em chưa trả lời được vì lượt dùng AI của tháng này đã hết, anh chị tăng hạn mức rồi gửi lại giúp em." action={{ label: 'Gửi lại', onAction: () => undefined }} />} />
    </G.Stack>
  ),
};

/** A thread that is narrow on a wide screen: the words wrap and a button with no room goes under them, and a card or a list in the words of a message takes the message's width. */
export const CardsInANarrowThread: Story = {
  globals: { grammarFamily: 'core', grammarTheme: 'light' },
  render: () => (
    <div style={{ inlineSize: 340, maxInlineSize: '100%' }}>
      <G.Stack gap="row">
        <G.MessageBubble side="incoming" author="Assistant" body={<G.Alert kind="callout" leading={<G.IconTile size="row" source={HeroDocumentText} />} title="The morning order waits for an answer" description="The customer asked to move the delivery to Thursday." action={{ label: 'Connect again', onAction: () => undefined }} />} />
        <G.MessageBubble side="incoming" author="Assistant" body={<G.SurfaceCard label="New delivery day" headingLevel={3} actions={<><G.Button variant="border">Change it</G.Button><G.Button>Agree</G.Button></>}><G.Text>Thursday at 14:00, the same address.</G.Text></G.SurfaceCard>} />
        <G.MessageBubble side="incoming" author="Assistant" body={<G.Section kind="list" ariaLabel="Files" empty={null} items={[{ id: 'prices', title: 'Price list of the week', description: 'Twelve prices changed since Monday', action: { label: 'Review', press: () => undefined } }]} />} />
      </G.Stack>
    </div>
  ),
};
