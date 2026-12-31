import type { Meta, StoryObj } from '@storybook/react-vite';
import {
  AgentName,
  EmptyNotice,
  PaneHeader,
  Section,
  Stack,
  SurfaceCard,
  Text,
  type BadgeProps,
  type HeadingProps,
  type LinkProps,
} from '../common/index.js';

/**
 * Pure-TS compile-time proofs (Law 2 & Law 7 / A11-04):
 * Context-owned typography adds ZERO look props to `Heading`, `Link`, or `Badge`.
 */
type AssertNoProp<T, K extends string> = K extends keyof T ? never : true;

const assertLinkNoAppearance: AssertNoProp<LinkProps, 'appearance'> = true;
const assertLinkNoUnderline: AssertNoProp<LinkProps, 'underline'> = true;
const assertHeadingNoPaneProp: AssertNoProp<HeadingProps, 'inPaneHeader'> = true;
const assertBadgeNoSizeProp: AssertNoProp<BadgeProps, 'size'> = true;

void assertLinkNoAppearance;
void assertLinkNoUnderline;
void assertHeadingNoPaneProp;
void assertBadgeNoSizeProp;

const meta: Meta = {
  title: 'Contracts/Typography Host Contexts (A11-04)',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const AllTypographyHosts: Story = {
  render: () => (
    <Stack gap="section" measure="reading">
      <PaneHeader
        title="Chi tiết quy trình xử lý đơn đổi địa chỉ"
        headingLevel={2}
        description="Heading tự nhận title.section qua PaneHostContext; trong pane trắng là cỡ tiêu đề trang"
      />

      <SurfaceCard
        label="Cấu hình phê duyệt"
        isAgent
        agentLabel="AI"
        note="Mọi thay đổi áp dụng ngay cho lượt chạy tiếp theo (SurfaceCard note qua Text role=caption)."
      >
        <Text>
          Khi khách nhắn đổi địa chỉ giao hàng, trợ lý kiểm tra phí chênh lệch và gửi phiếu duyệt cho chủ cửa hàng.
        </Text>
      </SurfaceCard>

      <SurfaceCard
        kind="tile"
        name="Cửa hàng đang kết nối Zalo OA"
        tone="accent"
        description="Label trên nền tint tự đọc --_ground-ink qua GroundContext."
      />

      <Section
        kind="list"
        title="Danh sách đơn gần đây"
        empty={<EmptyNotice message="Chưa có đơn nào." />}
        items={[
          {
            id: 'ord-1042',
            title: 'Đơn #1042 — Nguyễn Minh Anh (Link tự nhận typography và hit-area qua LinkHostContext)',
            description: 'Chờ xác nhận địa chỉ Quận 3',
            href: '#order-1042',
          },
        ]}
      />

      <Stack gap="inline">
        <AgentName name="Trợ lý chăm sóc khách hàng" isAgent agentLabel="AI" />
        <SurfaceCard label="Đang tải tên trợ lý" isAgent agentLabel="AI" isLoading>
          <Text>Nội dung đang tải</Text>
        </SurfaceCard>
      </Stack>

      <Stack gap="row">
        <EmptyNotice
          message="Chưa có phản hồi nào trong ca trực này"
          description="EmptyNotice vùng dùng trực tiếp Text role=title.section."
        />
        <EmptyNotice
          mark="none"
          message="Không có kết quả khớp với bộ lọc hiện tại."
        />
        <EmptyNotice
          scope="page"
          message="Chưa có quy trình nào được tạo"
          description="EmptyNotice toàn trang dùng trực tiếp Text role=title.page."
        />
      </Stack>
    </Stack>
  ),
};
