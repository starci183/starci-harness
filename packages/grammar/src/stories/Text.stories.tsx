import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Text', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.Stack gap="row">
    <G.Text>Nội dung chính ở cỡ chữ tiêu chuẩn cho màn hình vận hành.</G.Text>
    <G.Text tone="muted">Dòng mô tả phụ nhạt hơn để phân tách thông tin.</G.Text>
    <G.Cluster gap="inline">
      <G.Text tone="success">Đang hoạt động</G.Text>
      <G.Text tone="warning">Sắp hết hạn</G.Text>
      <G.Text tone="danger">Cần kiểm tra</G.Text>
    </G.Cluster>
    <G.Text role="figure" tabular unit="/tháng">1.990.000 VND</G.Text>
    <G.Text mono>INV-2026-0042</G.Text>
    <G.Text isLoading>Loading line</G.Text>
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };

/** (3) A state in words takes the state's ink in any role, a caption included: no dot, no badge. */
export const TextStatusTones: Story = {
  render: () => (
    <G.Stack gap="row">
      <G.Text tone="success">Đang bật</G.Text>
      <G.Text tone="warning">Chờ bạn duyệt</G.Text>
      <G.Text tone="danger">Lỗi ở bước Gửi email</G.Text>
      <G.Text role="caption" tone="success">Đang bật</G.Text>
    </G.Stack>
  ),
};

TextStatusTones.parameters = { ...{ layout: 'padded' }, ...TextStatusTones.parameters };
