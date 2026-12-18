import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

/**
 * Loading parity stories for controls & feedback components from A18-STORY-06:
 * AvatarGroup, GradedChoice, MessageStatus, PressableField, ProgressCircle, Rating, RelativeTime, Slider.
 * Renders in Core & Offset Pop, light & dark via Storybook toolbar.
 */
const meta: Meta = { title: 'States/Loading Gaps — Controls & Feedback', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const members = [
  { id: 'm1', name: 'Linh Nguyễn' },
  { id: 'm2', name: 'Quốc Bảo' },
  { id: 'm3', name: 'Minh Anh' },
  { id: 'm4', name: 'Hải Đăng' },
] as const;

const gradedOptions = [
  { id: 'a', label: 'Xác thực chữ ký HMAC-SHA256 trước khi đưa vào hàng đợi', isCorrect: true, explanation: 'Đúng — ngăn dữ liệu giả mạo ngay tại cổng vào.' },
  { id: 'b', label: 'Bỏ qua kiểm tra chữ ký để giảm độ trễ xử lý', isCorrect: false, explanation: 'Không an toàn — bất kỳ ai cũng có thể gửi yêu cầu giả.' },
] as const;

export const ControlsDirectLoading: Story = {
  render: () => (
    <Matrix maxWidth={680}>
      <State label="PressableField — ready vs loading" direction="column">
        <G.Stack gap="row">
          <G.PressableField label="Chi nhánh phụ trách" placeholder="Chi nhánh Quận 3" onPress={() => undefined} />
          <G.PressableField label="Chi nhánh phụ trách" placeholder="Chi nhánh Quận 3" onPress={() => undefined} isLoading />
        </G.Stack>
      </State>
      <State label="Rating — ready vs loading" direction="column">
        <G.Stack gap="row">
          <G.Rating label="Mức độ hài lòng của khách" defaultValue={4} valueLabel={(v, m) => `${String(v)} trên ${String(m)} sao`} />
          <G.Rating label="Mức độ hài lòng của khách" defaultValue={4} valueLabel={(v, m) => `${String(v)} trên ${String(m)} sao`} isLoading />
        </G.Stack>
      </State>
      <State label="Slider — ready vs loading" direction="column">
        <G.Stack gap="row">
          <G.Slider label="Ngân sách quảng cáo mỗi ngày (nghìn đồng)" defaultValue={350} minValue={100} maxValue={1000} step={50} />
          <G.Slider label="Ngân sách quảng cáo mỗi ngày (nghìn đồng)" defaultValue={350} minValue={100} maxValue={1000} step={50} isLoading />
        </G.Stack>
      </State>
    </Matrix>
  ),
};

export const FeedbackAndMarksRegionLoading: Story = {
  render: () => (
    <Matrix maxWidth={680}>
      <State label="AvatarGroup, ProgressCircle, RelativeTime, MessageStatus — ready" direction="column">
        <G.Stack gap="row">
          <G.Cluster gap="row">
            <G.AvatarGroup label="Thành viên ca trực" items={members} max={3} overflowLabel={(count) => `+${String(count)} thành viên`} />
            <G.ProgressCircle label="Tiến độ đồng bộ" value={72} />
            <G.RelativeTime dateTime="2026-12-18T06:00:00Z" locale="vi" />
          </G.Cluster>
          <G.MessageBubble side="outgoing" meta="09:15" body="Đã xác nhận lịch hẹn lúc 14:00 chiều nay." footer={<G.MessageStatus kind="receipt" state="seen" label="Đã xem" />} />
        </G.Stack>
      </State>
      <State label="AvatarGroup, ProgressCircle, RelativeTime, MessageStatus — region loading" direction="column">
        <G.SurfaceCard isLoading>
          <G.Stack gap="row">
            <G.Cluster gap="row">
              <G.AvatarGroup label="Thành viên ca trực" items={members} max={3} overflowLabel={(count) => `+${String(count)} thành viên`} />
              <G.ProgressCircle label="Tiến độ đồng bộ" value={72} />
              <G.RelativeTime dateTime="2026-12-18T06:00:00Z" locale="vi" />
            </G.Cluster>
            <G.MessageBubble side="outgoing" meta="09:15" body="Đã xác nhận lịch hẹn lúc 14:00 chiều nay." footer={<G.MessageStatus kind="receipt" state="seen" label="Đã xem" />} />
          </G.Stack>
        </G.SurfaceCard>
      </State>
      <State label="GradedChoice — ready vs region loading" direction="column">
        <G.Stack gap="row">
          <G.GradedChoice label="Chọn phương án bảo mật webhook đúng" options={gradedOptions} defaultPicks={['a']} />
          <G.SurfaceCard isLoading>
            <G.GradedChoice label="Chọn phương án bảo mật webhook đúng" options={gradedOptions} defaultPicks={['a']} />
          </G.SurfaceCard>
        </G.Stack>
      </State>
    </Matrix>
  ),
};
