import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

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
