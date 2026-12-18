import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = {
  title: 'Forms/SearchField',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.SearchField label="Tìm đơn hàng hoặc khách hàng" placeholder="Nhập mã đơn, tên hoặc số điện thoại" clearLabel="Xoá từ khoá" />
      <G.SearchField label="Lọc danh sách" measure="compact" defaultValue="Nguyễn Minh" clearLabel="Xoá từ khoá" />
      <G.SearchField label="Tìm nhanh trên thanh công cụ" measure="toolbar" placeholder="Tìm nhanh" clearLabel="Xoá từ khoá" />
    </G.Stack>
  ),
};

export const States: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.SearchField label="Đang tìm kiếm" defaultValue="Đơn giao gấp" isPending clearLabel="Xoá từ khoá" />
      <G.SearchField label="Tìm kiếm bị khoá" defaultValue="Lưu trữ 2025" isDisabled clearLabel="Xoá từ khoá" />
      <G.SurfaceCard label="Ô tìm kiếm trong thẻ">
        <G.SearchField label="Tìm tài liệu hướng dẫn" placeholder="Quy trình đối soát" clearLabel="Xoá từ khoá" />
      </G.SurfaceCard>
    </G.Stack>
  ),
};

export const Loading: Story = {
  render: () => (
    <G.Stack gap="section" measure="form">
      <G.SearchField label="Tìm đơn hàng hoặc khách hàng" description="Đang khởi tạo chỉ mục tìm kiếm." isLoading />
    </G.Stack>
  ),
};
