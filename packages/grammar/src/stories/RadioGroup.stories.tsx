import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/RadioGroup', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="section">
    <G.RadioGroup
      label="Quyền truy cập trợ lý"
      defaultValue="team"
      options={[
        { value: 'only-me', label: 'Chỉ mình tôi', description: 'Chỉ tài khoản tạo mới xem và chạy được.' },
        { value: 'team', label: 'Cả đội ngũ', description: 'Mọi thành viên trong không gian làm việc đều dùng được.' },
      ]}
    />
    <G.RadioGroup
      label="Chu kỳ thanh toán"
      appearance="plain"
      defaultValue="monthly"
      options={[
        { value: 'monthly', label: 'Hàng tháng' },
        { value: 'yearly', label: 'Hàng năm' },
      ]}
    />
    <G.RadioGroup
      label="Loading options"
      isLoading
      options={[
        { value: 'a', label: 'Lựa chọn 1' },
        { value: 'b', label: 'Lựa chọn 2' },
      ]}
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
