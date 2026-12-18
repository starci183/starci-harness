import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/**
 * DataTable phone cards (`phone="cards"`), wrapping prose columns (`isMultiline`), and sideways-scroll hint (`scrollHint`).
 * Wide containers draw the flat table with wrapping cells; phone viewports or narrow containers under 768 px draw each row
 * as a labelled card (`<dl>` of column headings and cell values) with no horizontal scroll.
 */
const meta: Meta = {
  title: 'Surfaces/DataTable phone cards and multiline (A19-14)',
  parameters: { layout: 'padded' },
};
export default meta;

type Story = StoryObj;

type WorkflowRow = G.DataTableRow & {
  readonly workflow: string;
  readonly agent: string;
  readonly human: string;
  readonly sla: string;
};

const WORKFLOW_COLUMNS: ReadonlyArray<G.DataTableColumn<WorkflowRow>> = [
  { id: 'workflow', label: 'Quy trình', isRowHeader: true, width: 220, minWidth: 180, isMultiline: true },
  { id: 'agent', label: 'Trợ lý xử lý tự động', width: 'fill', isMultiline: true },
  { id: 'human', label: 'Người duyệt quyết định', width: 'fill', isMultiline: true },
  { id: 'sla', label: 'Mục tiêu', isNumeric: true },
];

const WORKFLOW_ROWS: ReadonlyArray<WorkflowRow> = [
  {
    id: 'booking',
    workflow: 'Xác nhận lịch hẹn khách mới qua tin nhắn',
    agent: 'Kiểm tra khung giờ trống của kỹ thuật viên, gửi xác nhận lịch và nhắc hẹn trước 2 tiếng.',
    human: 'Duyệt ngoại lệ khi khách yêu cầu đổi phòng riêng hoặc ưu đãi ngoài bảng giá chuẩn.',
    sla: '2 phút',
    edgeTone: 'info',
  },
  {
    id: 'refund',
    workflow: 'Yêu cầu hoàn tiền dịch vụ đã thanh toán',
    agent: 'Đối chiếu hoá đơn, lịch sử sử dụng buổi lẻ và tính số tiền còn lại theo điều khoản.',
    human: 'Phê duyệt lệnh chuyển khoản hoàn tiền và xác nhận trực tiếp với khách hàng.',
    sla: '4 giờ',
    groundTone: 'warning',
  },
  {
    id: 'restock',
    workflow: 'Cảnh báo tồn kho vật tư tiêu hao dưới định mức',
    agent: 'Tổng hợp số lượng tiêu thụ 14 ngày gần nhất và lập phiếu đề xuất nhập hàng dự kiến.',
    human: 'Chốt nhà cung cấp, xác nhận đơn giá nhập và ký duyệt phiếu đặt hàng.',
    sla: '1 ngày',
  },
];

const renderWorkflowCell = (row: WorkflowRow, columnId: string) => {
  if (columnId === 'agent') {
    return (
      <G.Cluster gap="inline" wrap={false} align="center">
        <G.StatusDot tone="neutral" size="sm" aria-label={row.agent} />
        <G.Text>{row.agent}</G.Text>
      </G.Cluster>
    );
  }
  if (columnId === 'human') {
    return (
      <G.Cluster gap="inline" wrap={false} align="center">
        <G.StatusDot tone="accent" size="sm" aria-label={row.human} />
        <G.Text>{row.human}</G.Text>
      </G.Cluster>
    );
  }
  return row[columnId as 'workflow' | 'sla'];
};

type CompareRow = G.DataTableRow & {
  readonly feature: string;
  readonly starter: string;
  readonly growth: string;
  readonly enterprise: string;
};

const COMPARE_COLUMNS: ReadonlyArray<G.DataTableColumn<CompareRow>> = [
  { id: 'feature', label: 'Hạng mục', isRowHeader: true, width: 200, minWidth: 180, isMultiline: true },
  { id: 'starter', label: 'Khởi đầu', width: 'fit' },
  { id: 'growth', label: 'Tăng trưởng', width: 'fit' },
  { id: 'enterprise', label: 'Doanh nghiệp', width: 'fit' },
];

const COMPARE_ROWS: ReadonlyArray<CompareRow> = [
  { id: 'seats', feature: 'Số thành viên quản trị không giới hạn theo chi nhánh', starter: '5 người', growth: '25 người', enterprise: 'Không giới hạn' },
  { id: 'history', feature: 'Lưu trữ lịch sử hội thoại và nhật ký kiểm toán', starter: '90 ngày', growth: '1 năm', enterprise: '5 năm' },
  { id: 'support', feature: 'Kênh hỗ trợ kỹ thuật trực tiếp', starter: 'Email', growth: 'Chat ưu tiên', enterprise: 'Quản lý riêng' },
];

export const WideMultilineTable: Story = {
  render: () => (
    <div style={{ maxInlineSize: '64rem' }}>
      <G.DataTable
        label="Phân công quy trình"
        columns={WORKFLOW_COLUMNS}
        rows={WORKFLOW_ROWS}
        renderCell={renderWorkflowCell}
        emptyContent="Chưa có quy trình nào."
        phone="cards"
      />
    </div>
  ),
};

export const PhoneCardsNarrowContainer: Story = {
  render: () => (
    <div style={{ maxInlineSize: '23rem' }}>
      <G.DataTable
        label="Phân công quy trình trên điện thoại"
        columns={WORKFLOW_COLUMNS}
        rows={WORKFLOW_ROWS}
        renderCell={renderWorkflowCell}
        emptyContent="Chưa có quy trình nào."
        phone="cards"
        totals={{ label: 'Tổng cộng', values: { sla: '3 quy trình' } }}
      />
    </div>
  ),
};

export const PhoneCardsWithGroups: Story = {
  render: () => (
    <div style={{ maxInlineSize: '23rem' }}>
      <G.DataTable
        label="Quy trình theo nhóm"
        columns={WORKFLOW_COLUMNS}
        groups={[
          { id: 'frontdesk', label: 'Lễ tân và chăm sóc khách', fact: '2 mục', rows: WORKFLOW_ROWS.slice(0, 2) },
          { id: 'ops', label: 'Kho vận hành', fact: '1 mục', rows: WORKFLOW_ROWS.slice(2) },
        ]}
        renderCell={renderWorkflowCell}
        emptyContent="Chưa có quy trình nào."
        phone="cards"
      />
    </div>
  ),
};

export const PhoneCardsLoadingAndEmpty: Story = {
  render: () => (
    <G.Stack gap="section">
      <div style={{ maxInlineSize: '23rem' }}>
        <G.DataTable
          label="Đang tải thẻ quy trình"
          columns={WORKFLOW_COLUMNS}
          rows={WORKFLOW_ROWS}
          renderCell={renderWorkflowCell}
          emptyContent="Chưa có quy trình nào."
          phone="cards"
          isLoading
        />
      </div>
      <div style={{ maxInlineSize: '23rem' }}>
        <G.DataTable
          label="Bảng quy trình trống"
          columns={WORKFLOW_COLUMNS}
          rows={[]}
          renderCell={renderWorkflowCell}
          emptyContent="Chưa có quy trình nào phù hợp bộ lọc."
          phone="cards"
        />
      </div>
    </G.Stack>
  ),
};

export const PhoneScrollTableWithHint: Story = {
  render: () => (
    <div style={{ maxInlineSize: '23rem' }}>
      <G.DataTable
        label="So sánh gói dịch vụ"
        columns={COMPARE_COLUMNS}
        rows={COMPARE_ROWS}
        renderCell={(row, columnId) => row[columnId as 'feature' | 'starter' | 'growth' | 'enterprise']}
        emptyContent="Chưa có dữ liệu so sánh."
        phone="table"
        scrollHint="Vuốt ngang để xem thêm cột gói dịch vụ."
      />
    </div>
  ),
};
