import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix } from './fixtures.js';
import { State } from './fixtures.js';
import { TablerCalendar } from '../core/leaf/Icon/tabler.js';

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

/** A toolbar: a picker and a 240px search field in one row; the search fills the row below 30rem (a phone). */
export const ToolbarSearch: Story = {
  render: () => (
    <Matrix maxWidth={900}>
      <State label="measure=toolbar beside a picker" direction="column">
        <div data-story-toolbar="true">
          <G.Cluster gap="inline" align="end">
            <G.SearchField label="Search orders" measure="toolbar" placeholder="Search" />
            <G.Select label="Period" appearance="compact" icon={TablerCalendar} options={[{ id: "week", label: "This week" }, { id: "month", label: "This month" }]} defaultValue="week" />
          </G.Cluster>
        </div>
      </State>
      <State label="compact (26rem) for comparison" direction="column"><G.SearchField label="Search all orders" measure="compact" placeholder="Search" /></State>
    </Matrix>
  ),
}

ToolbarSearch.parameters = { ...{ layout: "padded" }, ...ToolbarSearch.parameters };
