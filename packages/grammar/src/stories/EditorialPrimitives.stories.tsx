import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ComponentProps } from 'react';
import {
  ChangelogEntry,
  Clause,
  FigureFrame,
  Heading,
  Quote,
  Section,
  Stack,
  SurfaceCard,
  Text,
  type ChangelogEntryProps,
  type ClauseProps,
  type FigureFrameProps,
} from '../common/index.js';

/**
 * Pure-TS compile-time proofs (Law 2 & Law 3 / A19-22):
 * - No public `className` or `style` on `Clause`, `FigureFrame`, or `ChangelogEntry`.
 * - `Clause` and `ChangelogEntry` are `composite` tier and enforce `NoChildren`.
 */
type AssertNoProp<T, K extends string> = K extends keyof T ? never : true;
type AssertNoChildren<T> = T extends { readonly children?: never } ? true : never;

const assertClauseNoClassName: AssertNoProp<ClauseProps, 'className'> = true;
const assertClauseNoStyle: AssertNoProp<ClauseProps, 'style'> = true;
const assertClauseNoChildren: AssertNoChildren<ClauseProps> = true;
const assertFigureNoClassName: AssertNoProp<FigureFrameProps, 'className'> = true;
const assertFigureNoStyle: AssertNoProp<FigureFrameProps, 'style'> = true;
const assertChangelogNoClassName: AssertNoProp<ChangelogEntryProps, 'className'> = true;
const assertChangelogNoStyle: AssertNoProp<ChangelogEntryProps, 'style'> = true;
const assertChangelogNoChildren: AssertNoChildren<ChangelogEntryProps> = true;
const assertFigureComponentNoClassName: AssertNoProp<ComponentProps<typeof FigureFrame>, 'className'> = true;

void assertClauseNoClassName;
void assertClauseNoStyle;
void assertClauseNoChildren;
void assertFigureNoClassName;
void assertFigureNoStyle;
void assertChangelogNoClassName;
void assertChangelogNoStyle;
void assertChangelogNoChildren;
void assertFigureComponentNoClassName;

const meta: Meta = {
  title: 'Editorial/Editorial Primitives',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const LegalClauses: Story = {
  render: () => (
    <Stack gap="row" measure="reading">
      <Heading level={2}>Điều 1. Phạm vi dịch vụ và dữ liệu cửa hàng</Heading>
      <Text role="lead" as="p">
        Mọi dữ liệu đơn hàng, khách hàng và quy trình vận hành thuộc toàn quyền sở hữu của cửa hàng; hệ thống chỉ xử lý để thực thi các bước đã được chủ cửa hàng phê duyệt.
      </Text>
      <Clause
        id="clause-1-1"
        number="1.1"
        body="Chủ cửa hàng quyết định kênh kết nối (Zalo OA, Messenger, bảng tính) và có thể ngắt kết nối bất kỳ lúc nào mà không làm mất lịch sử chạy trước đó."
      />
      <Clause
        id="clause-1-2"
        number="1.2"
        heading="Thời hạn lưu trữ."
        body="Bản ghi thực thi và nhật ký kiểm toán được giữ trong 90 ngày mặc định; khi tài khoản đóng, toàn bộ dữ liệu gốc được xóa vĩnh viễn sau 30 ngày kể từ ngày xác nhận."
      />
      <Clause number="1.3" body="" isLoading />
    </Stack>
  ),
};

export const NumberedStoryColumn: Story = {
  render: () => (
    <Stack gap="section" measure="reading">
      <Stack gap="inline">
        <Heading level={2}>Vì sao chúng tôi bắt đầu từ quy trình thật của cửa hàng</Heading>
        <Text role="lead" as="p">
          Phần mềm vận hành không nên bắt chủ shop học thêm mười màn hình mới; nó nên giữ nguyên nhịp làm việc quen thuộc và gánh phần lặp lại.
        </Text>
      </Stack>
      <div>
        <Clause
          kind="entry"
          number="01"
          heading="Bắt đầu từ tin nhắn thật"
          body="Mỗi ngày cửa hàng nhận hàng trăm tin nhắn hỏi giá, đổi địa chỉ và xác nhận giao hàng trên nhiều kênh khác nhau."
        />
        <Clause
          kind="entry"
          number="02"
          heading="Mọi bước đều nhìn thấy được"
          body="Thay vì hộp đen tự trả lời, từng bước xử lý đều ghi rõ đầu vào, quyết định phê duyệt và kết quả gửi cho khách."
        />
        <Clause
          kind="entry"
          number="03"
          body="Khi quy trình đổi, chủ shop chỉnh một chỗ và toàn bộ ca làm việc hôm sau chạy theo bản mới ngay lập tức."
        />
      </div>
      <Quote
        source="Nguyên tắc vận hành"
        text="Không bắt đầu từ công cụ mới. Bắt đầu từ việc giảm thời gian lặp lại mỗi ngày của người làm thật."
      />
    </Stack>
  ),
};

export const CaptionedFigure: Story = {
  render: () => (
    <Stack gap="section" measure="reading">
      <FigureFrame
        id="fig-approval-queue"
        label="Hình 1."
        caption="Hàng đợi phê duyệt đơn đổi địa chỉ: mỗi dòng giữ nguyên ngữ cảnh khách hàng và trạng thái kiểm tra tự động trước khi gửi xác nhận."
        source="Nguồn: Ảnh chụp luồng vận hành mẫu NIVO Q4/2026"
      >
        <SurfaceCard label="Hàng đợi phê duyệt hôm nay">
          <Stack gap="row">
            <Text role="label.item">Đơn #1042 — Nguyễn Minh Anh đổi địa chỉ giao sang Quận 3</Text>
            <Text tone="muted">Đã kiểm tra phí vận chuyển chênh lệch 0đ · chờ chủ cửa hàng duyệt gửi tin Zalo OA.</Text>
          </Stack>
        </SurfaceCard>
      </FigureFrame>
    </Stack>
  ),
};

export const ProductChangelog: Story = {
  render: () => (
    <Stack gap="section" measure="reading">
      <Section ariaLabel="Nhật ký phát hành tháng 12">
        <Stack gap="row">
          <Heading level={2} scale="title">Tuần 12 Thg 12, 2026</Heading>
          <ChangelogEntry
            id="rel-2026-12-12"
            date="12 Thg 12, 2026"
            dateTime="2026-12-12"
            version="v0.64.81"
            category={{ label: 'Mới', tone: 'success' }}
            title="Hỗ trợ tách đơn giao nhiều đợt ngay trong luồng xác nhận"
            summary="Chủ cửa hàng có thể tách một đơn hàng thành nhiều kiện giao theo tồn kho thực tế mà không cần tạo lại phiếu mới."
            items={[
              'Tự động giữ nguyên mã giảm giá và ghi chú khách hàng trên từng kiện con.',
              'Gửi tin nhắn cập nhật tiến độ riêng cho từng đợt giao qua Zalo OA.',
              'Hiển thị tổng số lượng đã giao và còn lại ngay trên dòng đơn hàng.',
            ]}
          />
          <ChangelogEntry
            id="rel-2026-12-09"
            date="09 Thg 12, 2026"
            dateTime="2026-12-09"
            category={{ label: 'Sửa lỗi', tone: 'warning' }}
            title="Sửa lỗi không hiển thị nút thử lại khi kết nối bảng tính bị hết hạn phiên"
            summary="Các bước ghi dữ liệu vào Google Sheets nay báo rõ trạng thái chờ kết nối lại thay vì dừng im lặng."
          />
          <ChangelogEntry
            date="01 Thg 12, 2026"
            dateTime="2026-12-01"
            title="Đang tải mục nhật ký"
            isLoading
          />
        </Stack>
      </Section>
    </Stack>
  ),
};
