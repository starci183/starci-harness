import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { BellGlyph, ChartGlyph, GroupGlyph, Matrix, SettingsGlyph, State } from './fixtures.js';

/**
 * CheckList: a semantic `<ul>`/`<li>` check-bullet list with a required round check-mark disc per item.
 * Draws in both Core and Offset Pop families, light and dark via the Storybook toolbar.
 */
const meta: Meta = { title: 'Navigation & Data/CheckList', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const planFeatures: readonly G.CheckListItem[] = [
  { id: 'agents', label: 'Không giới hạn số lượng nhân viên AI hoạt động đồng thời trên mọi kênh' },
  { id: 'handover', label: <>Bàn giao hội thoại có <strong>bối cảnh đầy đủ</strong> khi khách hàng yêu cầu gặp người thật</> },
  { id: 'audit', label: 'Nhật ký thao tác lưu giữ 365 ngày với phân quyền theo từng bộ phận' },
  { id: 'sla', label: 'Hỗ trợ kỹ thuật trực tiếp qua kênh riêng trong giờ hành chính' },
];

const fitYesItems: readonly G.CheckListItem[] = [
  { id: 'yes-1', label: 'Đội ngũ vận hành từ 5 đến 50 người cần tự động hoá quy trình lặp lại hàng ngày' },
  { id: 'yes-2', label: 'Cần kiểm soát rõ bước nào chạy tự động, bước nào bắt buộc chờ duyệt thủ công' },
  { id: 'yes-3', label: 'Dữ liệu khách hàng cần tách biệt theo không gian làm việc và có thể xuất ra bất kỳ lúc nào' },
];

const fitNoItems: readonly G.CheckListItem[] = [
  { id: 'no-1', kind: 'excluded', label: 'Cần tuỳ biến mã nguồn lõi và tự vận hành cụm máy chủ riêng tại chỗ' },
  { id: 'no-2', kind: 'excluded', label: 'Chỉ dùng một công cụ ghi chú cá nhân không có bước duyệt hay phân quyền' },
];

const describedItems: readonly G.CheckListItem[] = [
  {
    id: 'encrypt',
    label: 'Mã hoá dữ liệu đầu cuối khi truyền và khi lưu trữ',
    description: 'Khoá mã hoá được xoay vòng định kỳ theo chuẩn ngành, không lưu khoá ở dạng văn bản thuần.',
  },
  {
    id: 'backup',
    label: 'Sao lưu tự động mỗi ngày trên hai vùng độc lập',
    description: 'Khôi phục theo thời điểm cụ thể trong vòng 30 ngày gần nhất khi có sự cố nhập liệu.',
  },
  {
    id: 'export',
    label: 'Xuất toàn bộ hồ sơ bất cứ lúc nào',
    description: 'Định dạng JSON và CSV chuẩn để đội ngũ tự lưu trữ hoặc chuyển đổi hệ thống.',
  },
];

const toneItems: readonly G.CheckListItem[] = [
  { id: 'accent', tone: 'accent', label: 'Accent: brand feature or plan highlight' },
  { id: 'success', tone: 'success', label: 'Success: verified requirement or passed check' },
  { id: 'info', tone: 'info', label: 'Info: factual note or capability' },
  { id: 'warning', tone: 'warning', label: 'Warning: caveat that needs attention before rollout' },
  { id: 'danger', tone: 'danger', label: 'Danger: blocking issue or critical constraint' },
  { id: 'neutral', tone: 'neutral', label: 'Neutral: quiet statement or baseline rule' },
];

/** Default accent feature list with inline emphasis, plus meaning tones and excluded items. */
export const DefaultAndTones: Story = {
  render: () => (
    <Matrix>
      <State label="Default (accent, inline emphasis, real copy)" direction="column">
        <G.CheckList label="Quyền lợi gói dịch vụ" items={planFeatures} />
      </State>
      <State label="All tones (per-item fact tones)" direction="column">
        <G.CheckList label="Meaning tones" items={toneItems} />
      </State>
      <State label="With descriptions" direction="column">
        <G.CheckList label="Cam kết bảo mật" items={describedItems} tone="success" />
      </State>
    </Matrix>
  ),
};

/** Fit / no-fit comparison using included (check) and excluded (minus) item kinds, and wrapping in a narrow column. */
export const IncludedExcludedAndNarrow: Story = {
  render: () => (
    <Matrix>
      <State label="Included (fit)" direction="column">
        <G.CheckList label="Phù hợp khi" items={fitYesItems} tone="accent" />
      </State>
      <State label="Excluded (not fit)" direction="column">
        <G.CheckList label="Chưa phù hợp khi" items={fitNoItems} />
      </State>
      <State label="In a narrow 18rem column" direction="column">
        <div style={{ maxWidth: '18rem' }}>
          <G.CheckList label="Quyền lợi tóm tắt" items={planFeatures} />
        </div>
      </State>
    </Matrix>
  ),
};

/** Beside its neighbours: inside a SurfaceCard plan card (tightens gap automatically via SurfaceHostContext). */
export const InsideSurfaceCard: Story = {
  render: () => (
    <Matrix>
      <State label="Plan card (in-surface context)" direction="column">
        <div style={{ maxWidth: '22rem' }}>
          <G.FeaturedSurface>
            <G.SurfaceCard>
              <G.Stack gap="row">
                <G.Badge tone="accent">Phổ biến nhất</G.Badge>
                <G.Heading level={3} scale="title">Scale</G.Heading>
                <G.Text role="body" tone="muted">Dành cho đội ngũ vận hành nhiều kênh bán hàng và chăm sóc khách hàng.</G.Text>
                <G.Button variant="primary" width="fill">Bắt đầu dùng thử</G.Button>
                <G.CheckList label="Tính năng gói Scale" items={planFeatures} />
              </G.Stack>
            </G.SurfaceCard>
          </G.FeaturedSurface>
        </div>
      </State>
    </Matrix>
  ),
};

/** Skeleton parity: loading keeps known item boxes under a shimmer; empty loading renders 3 rows; empty draws nothing. */
export const LoadingAndEmpty: Story = {
  render: () => (
    <Matrix>
      <State label="Ready" direction="column">
        <G.CheckList label="Cam kết bảo mật" items={describedItems.slice(0, 2)} tone="success" />
      </State>
      <State label="Loading (known items kept for box parity)" direction="column">
        <G.CheckList label="Cam kết bảo mật" items={describedItems.slice(0, 2)} tone="success" isLoading />
      </State>
      <State label="Loading (no items yet)" direction="column">
        <G.CheckList label="Cam kết bảo mật" items={[]} isLoading />
      </State>
      <State label="Empty (draws nothing)" direction="column">
        <G.CheckList label="Cam kết bảo mật" items={[]} />
      </State>
    </Matrix>
  ),
};

const iconBullets: readonly G.CheckListItem[] = [
  { id: 'control', icon: SettingsGlyph, label: <><strong>Bạn giữ quyền duyệt.</strong> Mọi tin gửi ra ngoài chờ chủ doanh nghiệp bấm đồng ý cho tới khi bạn bật tự động.</> },
  { id: 'team', icon: GroupGlyph, label: <><strong>Cả đội cùng thấy một việc.</strong> Ai đang giữ khách nào, việc nào đang chờ ai, hiện trên một bảng.</> },
  { id: 'alerts', icon: BellGlyph, label: <><strong>Nhắc đúng lúc.</strong> Khách chờ quá hạn thì người phụ trách nhận thông báo ngay.</>, description: 'Ngưỡng nhắc chỉnh được cho từng quy trình.' },
  { id: 'report', icon: ChartGlyph, label: <><strong>Số liệu mỗi tuần.</strong> Doanh thu, số đơn và thời gian phản hồi gửi về hộp thư vào sáng thứ Hai.</>, tone: 'success' },
];

/** The icon bullet list (A21): each point states its own glyph on the same toned disc in place of the check; lead and sentence in one label. */
export const IconBullets: Story = {
  render: () => (
    <Matrix>
      <State label="Icon bullets, accent (the list tone) and one per-item tone" direction="column">
        <G.CheckList label="Bạn kiểm soát được gì" items={iconBullets} />
      </State>
      <State label="Icon bullets beside checked and excluded items, narrow" direction="column">
        <div style={{ maxWidth: '20rem' }}>
          <G.CheckList
            label="Gói Khởi đầu"
            items={[
              { id: 'icon', icon: GroupGlyph, label: 'Tối đa năm người dùng trong một không gian làm việc' },
              { id: 'check', label: 'Hai quy trình chạy cùng lúc' },
              { id: 'excluded', kind: 'excluded', label: 'Không gồm tên miền riêng' },
            ]}
          />
        </div>
      </State>
      <State label="Icon bullets in a card" direction="column">
        <G.SurfaceCard kind="body" label="Vì sao chọn gói Doanh nghiệp">
          <G.CheckList label="Lý do chọn gói" items={iconBullets.slice(0, 2)} />
        </G.SurfaceCard>
      </State>
    </Matrix>
  ),
};
