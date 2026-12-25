import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix } from './fixtures.js';
import { State } from './fixtures.js';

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
      onSave={async () => 'done'}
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

const schema: G.SchemaFormField = {
  type: 'object',
  required: ['title'],
  properties: {
    title: { type: 'string', title: 'Tiêu đề bài đăng' },
    note: { type: 'string', title: 'Ghi chú triển khai' },
  },
};

const formLabels: G.SchemaFormLabels = {
  edited: 'Đã chỉnh sửa',
  writing: 'Đang soạn',
  missing: 'Bắt buộc',
  proposes: 'Đề xuất mới',
  current: 'Hiện tại',
  suggested: 'Đề xuất',
  accept: 'Áp dụng',
  reject: 'Giữ nguyên',
  remove: (item) => `Xoá ${item}`,
  moveUp: (item) => `Đưa ${item} lên`,
  moveDown: (item) => `Đưa ${item} xuống`,
  atMost: (max) => `Tối đa ${String(max)}`,
  uploadPrompt: 'Chọn tệp đính kèm',
  empty: 'Chưa có dữ liệu',
};

export const AgentSurfacesLoading: Story = {
  render: () => (
    <Matrix maxWidth={760}>
      <State label="ApprovalCard — ready vs loading" direction="column">
        <G.Stack gap="row">
          <G.ApprovalCard
            title="Duyệt nội dung thông báo lịch nghỉ lễ"
            meta="Hạn duyệt 17:00 hôm nay"
            schema={schema}
            value={{ title: 'Lịch hoạt động dịp lễ', note: 'Gửi qua Zalo OA và email khách hàng thân thiết' }}
            editable={['note']}
            onSave={async () => 'done'}
            formLabels={formLabels}
            labels={{ edit: 'Sửa nhanh', save: 'Lưu', cancel: 'Huỷ' }}
            approve={{ label: 'Phê duyệt', press: () => undefined }}
          />
          <G.ApprovalCard
            title="Duyệt nội dung thông báo lịch nghỉ lễ"
            meta="Hạn duyệt 17:00 hôm nay"
            schema={schema}
            value={{ title: 'Lịch hoạt động dịp lễ', note: 'Gửi qua Zalo OA và email khách hàng thân thiết' }}
            editable={['note']}
            onSave={async () => 'done'}
            formLabels={formLabels}
            labels={{ edit: 'Sửa nhanh', save: 'Lưu', cancel: 'Huỷ' }}
            approve={{ label: 'Phê duyệt', press: () => undefined }}
            isLoading
          />
        </G.Stack>
      </State>
      <State label="ConflictCard — ready vs loading" direction="column">
        <G.Stack gap="row">
          <G.ConflictCard
            title="Hai ghi chú về mức chiết khấu đang khác nhau"
            current={{ label: 'Đang áp dụng', text: 'Chiết khấu tối đa 10% cho đơn đầu tiên.', source: 'Thiết lập ngày 10 Th12' }}
            proposed={{ label: 'Đề xuất mới', text: 'Chiết khấu tối đa 15% cho khách đặt lại lần hai.', source: 'Hội thoại hôm nay' }}
            choices={[{ label: 'Giữ quy tắc cũ', press: () => undefined }, { label: 'Áp dụng quy tắc mới', press: () => undefined }]}
          />
          <G.ConflictCard
            title="Hai ghi chú về mức chiết khấu đang khác nhau"
            current={{ label: 'Đang áp dụng', text: 'Chiết khấu tối đa 10% cho đơn đầu tiên.', source: 'Thiết lập ngày 10 Th12' }}
            proposed={{ label: 'Đề xuất mới', text: 'Chiết khấu tối đa 15% cho khách đặt lại lần hai.', source: 'Hội thoại hôm nay' }}
            choices={[{ label: 'Giữ quy tắc cũ', press: () => undefined }, { label: 'Áp dụng quy tắc mới', press: () => undefined }]}
            isLoading
          />
        </G.Stack>
      </State>
    </Matrix>
  ),
};

AgentSurfacesLoading.parameters = { ...{ layout: 'padded' }, ...AgentSurfacesLoading.parameters };
