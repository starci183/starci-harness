import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = {
  title: 'Overlays/Dialog',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.Dialog
      presentation="inline"
      size="md"
      title="Tạo không gian làm việc mới"
      description="Thiết lập tên hiển thị và múi giờ cho đội ngũ vận hành."
      closeLabel="Đóng hộp thoại"
      footer={
        <G.Cluster gap="inline">
          <G.Button variant="border">Huỷ</G.Button>
          <G.Button variant="primary">Tạo không gian</G.Button>
        </G.Cluster>
      }
    >
      <G.Stack gap="row">
        <G.Input id="dialog-ws-name" name="workspaceName" label="Tên không gian" placeholder="NIVO Operations" />
        <G.Textarea label="Mô tả ngắn" placeholder="Mục tiêu vận hành của nhóm" />
      </G.Stack>
    </G.Dialog>
  ),
};

export const ModalTrigger: Story = {
  render: () => (
    <G.Dialog
      size="sm"
      title="Cập nhật quyền truy cập"
      description="Thay đổi vai trò của thành viên trong không gian làm việc."
      closeLabel="Đóng hộp thoại"
      trigger={<G.Button variant="border">Mở hộp thoại phân quyền</G.Button>}
      footer={(close) => (
        <G.Cluster gap="inline">
          <G.Button variant="border" onPress={close}>Đóng</G.Button>
          <G.Button variant="primary" onPress={close}>Lưu thay đổi</G.Button>
        </G.Cluster>
      )}
    >
      <G.Text>Thành viên sẽ nhận thông báo qua email ngay khi vai trò mới có hiệu lực.</G.Text>
    </G.Dialog>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Dialog
      presentation="inline"
      size="md"
      title="Chi tiết phiếu yêu cầu"
      description="Đang tải dữ liệu phê duyệt từ hệ thống."
      closeLabel="Đóng hộp thoại"
      isLoading
      footer={
        <G.Cluster gap="inline">
          <G.Button variant="border" isDisabled>Huỷ</G.Button>
          <G.Button variant="primary" isDisabled>Xác nhận</G.Button>
        </G.Cluster>
      }
    >
      <G.Stack gap="row">
        <G.Input id="dialog-loading-title" name="requestTitle" label="Tiêu đề phiếu" />
        <G.Textarea label="Nội dung đề xuất" />
      </G.Stack>
    </G.Dialog>
  ),
};
