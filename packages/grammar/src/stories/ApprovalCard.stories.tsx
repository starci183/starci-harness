import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/ApprovalCard', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const SCHEMA: G.SchemaFormField = {
  type: 'object',
  properties: {
    channel: { type: 'string', title: 'Kênh gửi' },
    discount: { type: 'string', title: 'Mức ưu đãi' },
  },
};

const FORM_LABELS: G.SchemaFormLabels = {
  edited: 'Bạn đã sửa',
  writing: 'Đang viết',
  missing: 'Bắt buộc',
  proposes: 'Đề xuất mới',
  current: 'Hiện tại',
  suggested: 'Đề xuất',
  accept: 'Chấp nhận',
  reject: 'Bỏ qua',
  remove: (item) => `Xoá ${item}`,
  moveUp: (item) => `Đưa ${item} lên`,
  moveDown: (item) => `Đưa ${item} xuống`,
  atMost: (max) => `Tối đa ${max}`,
  uploadPrompt: 'Chọn tệp để tải lên',
  empty: 'Chưa thiết lập',
};

const Scene = () => (
  <G.Stack gap="section">
    <G.ApprovalCard
      title="Duyệt chương trình ưu đãi tháng 12"
      meta="Hạn duyệt 18:00 hôm nay"
      schema={SCHEMA}
      value={{ channel: 'Zalo OA', discount: 'Giảm 10% cho đơn từ 500.000 VND' }}
      editable={['discount']}
      onSave={() => undefined}
      formLabels={FORM_LABELS}
      labels={{ edit: 'Sửa nhanh', save: 'Lưu', cancel: 'Huỷ' }}
      approve={{ label: 'Phê duyệt', press: () => undefined }}
      open={{ label: 'Mở trình chỉnh sửa', href: '#studio' }}
      note="Sửa nhanh chỉ cập nhật mức ưu đãi cho lần gửi này."
    />
    <G.ApprovalCard
      title="Đang tải yêu cầu duyệt"
      schema={SCHEMA}
      value={{ channel: 'Zalo OA', discount: '10%' }}
      formLabels={FORM_LABELS}
      labels={{ edit: 'Sửa nhanh', save: 'Lưu', cancel: 'Huỷ' }}
      approve={{ label: 'Phê duyệt', press: () => undefined }}
      isLoading
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
