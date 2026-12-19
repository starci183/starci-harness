import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/ConflictCard', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="section">
    <G.ConflictCard
      title="Hai ghi chú về chính sách giảm giá đang mâu thuẫn"
      current={{
        label: 'Đang nhớ hiện tại',
        text: 'Chỉ áp dụng mã giảm giá tối đa 10% cho khách mới.',
        source: 'Thiết lập ban đầu, 18/11',
      }}
      proposed={{
        label: 'Đề xuất mới',
        text: 'Cho phép giảm 15% với đơn hàng từ 2 triệu đồng.',
        source: 'Hội thoại sáng nay, 09:30',
      }}
      choices={[
        { label: 'Giữ ghi chú cũ', press: () => undefined },
        { label: 'Dùng đề xuất mới', press: () => undefined },
      ]}
      note="Ghi chú không được chọn sẽ được lưu trữ để tra cứu lại."
    />
    <G.ConflictCard
      title="Đang tải xung đột"
      current={{ label: 'Hiện tại', text: 'Đang tải' }}
      proposed={{ label: 'Mới', text: 'Đang tải' }}
      choices={[{ label: 'Giữ cũ', press: () => undefined }]}
      isLoading
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
