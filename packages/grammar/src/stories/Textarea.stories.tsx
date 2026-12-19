import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = {
  title: 'Forms/Textarea',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Textarea
        label="Ghi chú bàn giao ca"
        description="Tóm tắt các đầu việc cần ca sau tiếp nhận."
        placeholder="Nhập ghi chú chi tiết cho ca chiều"
      />
      <G.Textarea
        label="Tin nhắn phản hồi khách hàng"
        defaultValue="Đơn hàng của anh đã được xác nhận và bàn giao cho đơn vị vận chuyển."
        send={{ label: 'Gửi', onPress: () => undefined }}
      />
    </G.Stack>
  ),
};

export const States: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Textarea
        label="Lý do từ chối duyệt"
        errorMessage="Vui lòng nêu rõ lý do tối thiểu 10 ký tự."
        isRequired
      />
      <G.Textarea
        label="Biên bản đã chốt"
        defaultValue="Toàn bộ chứng từ quý IV đã được đối soát xong."
        isDisabled
      />
      <G.SurfaceCard label="Ghi chú trong thẻ">
        <G.Textarea label="Mô tả yêu cầu" placeholder="Mô tả ngữ cảnh và kết quả mong muốn" />
      </G.SurfaceCard>
    </G.Stack>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.Textarea label="Ghi chú bàn giao ca" description="Đang tải bản nháp gần nhất." isLoading />
    </G.Stack>
  ),
};
