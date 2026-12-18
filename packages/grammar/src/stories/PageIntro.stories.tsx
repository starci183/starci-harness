import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/PageIntro', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="section">
    <G.PageIntro
      title="Tiệm bánh Mây Sài Gòn"
      mark={<G.Avatar name="Mây Sài Gòn" tone="accent" size="md" isDecorative />}
      lines={[
        { id: 'addr', text: '128 Nguyễn Đình Chiểu, Quận 3, TP.HCM' },
        { id: 'hours', text: 'Mở cửa 08:00 - 21:00 hằng ngày' },
      ]}
      description="Đặt lịch nhận bánh trực tiếp hoặc giao tận nơi trong 2 giờ."
    />
    <G.PageIntro
      title="Đang tải thông tin cửa hàng"
      headingLevel={2}
      mark={<G.Avatar name="Mây Sài Gòn" tone="accent" size="md" isDecorative />}
      lines={[{ id: 'addr', text: 'Đang tải địa chỉ' }]}
      description="Đang tải mô tả"
      isLoading
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
