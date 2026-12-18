import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

/**
 * Loading parity stories for data & surface components from A18-STORY-06:
 * Accordion, Disclosure, Expandable, CodeBlock, ApprovalCard, ConflictCard.
 * Renders in Core & Offset Pop, light & dark via Storybook toolbar.
 */
const meta: Meta = { title: 'States/Loading Gaps — Data & Surfaces', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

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

const sampleCode = `export const verifyWebhook = (payload: string, signature: string): boolean => {\n  return timingSafeEqual(sign(payload), signature)\n}`;

export const DisclosureAccordionExpandable: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="Accordion — ready" direction="column">
        <G.Accordion
          label="Câu hỏi vận hành"
          items={[
            { id: 'q1', title: 'Thời gian lưu trữ nhật ký kiểm toán', content: <G.Text>Mọi thao tác phê duyệt được lưu giữ 365 ngày theo không gian làm việc.</G.Text> },
            { id: 'q2', title: 'Phân quyền phê duyệt đơn hàng', content: <G.Text>Quản lý trực tiếp có thể duyệt đơn vượt hạn mức trong cùng một màn hình.</G.Text> },
          ]}
        />
      </State>
      <State label="Accordion — region loading" direction="column">
        <G.SurfaceCard isLoading>
          <G.Accordion
            label="Câu hỏi vận hành"
            items={[
              { id: 'q1', title: 'Thời gian lưu trữ nhật ký kiểm toán', content: <G.Text>Mọi thao tác phê duyệt được lưu giữ 365 ngày theo không gian làm việc.</G.Text> },
              { id: 'q2', title: 'Phân quyền phê duyệt đơn hàng', content: <G.Text>Quản lý trực tiếp có thể duyệt đơn vượt hạn mức trong cùng một màn hình.</G.Text> },
            ]}
          />
        </G.SurfaceCard>
      </State>
      <State label="Disclosure & Expandable — ready" direction="column">
        <G.Stack gap="row">
          <G.Disclosure title="Chi tiết kết nối kênh Zalo OA" summary="Đã đồng bộ 5 phút trước" body={<G.Text>Trạng thái webhook đang hoạt động ổn định.</G.Text>} />
          <G.Expandable kind="clamp" content="Bản tóm tắt ca trực tối thứ Sáu: 42 hội thoại đã được phân loại tự động, 4 yêu cầu hoàn tiền chuyển trưởng ca duyệt và 100% khách hàng nhận phản hồi dưới 2 phút." expandLabel="Xem thêm" collapseLabel="Thu gọn" />
        </G.Stack>
      </State>
      <State label="Disclosure & Expandable — region loading" direction="column">
        <G.SurfaceCard isLoading>
          <G.Stack gap="row">
            <G.Disclosure title="Chi tiết kết nối kênh Zalo OA" summary="Đã đồng bộ 5 phút trước" body={<G.Text>Trạng thái webhook đang hoạt động ổn định.</G.Text>} />
            <G.Expandable kind="clamp" content="Bản tóm tắt ca trực tối thứ Sáu: 42 hội thoại đã được phân loại tự động, 4 yêu cầu hoàn tiền chuyển trưởng ca duyệt và 100% khách hàng nhận phản hồi dưới 2 phút." expandLabel="Xem thêm" collapseLabel="Thu gọn" />
          </G.Stack>
        </G.SurfaceCard>
      </State>
    </Matrix>
  ),
};

export const CodeBlockLoading: Story = {
  render: () => (
    <Matrix maxWidth={720}>
      <State label="CodeBlock — ready vs loading" direction="column">
        <G.Stack gap="row">
          <G.CodeBlock code={sampleCode} language="ts" path="src/webhook/verify.ts" />
          <G.CodeBlock code={sampleCode} language="ts" path="src/webhook/verify.ts" isLoading />
        </G.Stack>
      </State>
    </Matrix>
  ),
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
            onSave={() => undefined}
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
            onSave={() => undefined}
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
