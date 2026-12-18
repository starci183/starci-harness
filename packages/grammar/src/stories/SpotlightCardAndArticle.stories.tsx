import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State, placeholderImage } from './fixtures.js';

/**
 * SurfaceCard (`kind="spotlight"`, `groundTone` on body/spotlight) and Markdown / MarkdownArticle (`kind="article"` vs `"note"`).
 * Renders in both Core and Offset Pop families, light and dark via the Storybook toolbar.
 */
const meta: Meta = { title: 'Surfaces & Reading/Spotlight Card & Article Markdown', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const articleSource = `
## Vì sao quy trình phê duyệt cần tách khỏi phòng chat

Khi toàn bộ yêu cầu mua hàng, hoàn tiền và duyệt nội dung nằm chung trong một nhóm chat, đội ngũ mất trung bình 40 phút mỗi ngày chỉ để tìm lại ai đã xác nhận phiên bản cuối cùng.

### Ba dấu hiệu cho thấy quy trình đã quá tải

- Yêu cầu cần duyệt trôi xuống dưới tin nhắn trao đổi thông thường sau vài phút.
- Người phụ trách không rõ hồ sơ nào đang chờ mình quyết định và hồ sơ nào đã hoàn tất.
- Khi cần đối chiếu cuối tháng, kế toán phải chụp lại từng đoạn hội thoại thay vì xuất một bảng tổng hợp.

#### So sánh cách vận hành

| Tiêu chí | Nhóm chat thủ công | Quy trình có trạng thái rõ ràng |
| --- | --- | --- |
| Thời gian tìm lại quyết định | 15–30 phút | Dưới 10 giây |
| Rõ người chịu trách nhiệm | Dễ bỏ sót | Gắn trực tiếp từng bước |
| Nhật ký kiểm toán | Không có cấu trúc | Tự động lưu đầy đủ |
`;

const shortNoteSource = `
## Ghi chú nội bộ

Đã đồng bộ bảng giá mới lúc 09:15. Nếu khách hỏi gói **Scale**, gửi kèm bảng so sánh quyền lợi và lịch hẹn trao đổi 15 phút.
`;

/** Spotlight cards: brand accent ground, quiet secondary ground, split with full-bleed media, and body card with groundTone. */
export const SpotlightAndGroundToneCards: Story = {
  render: () => (
    <Matrix>
      <State label="Spotlight card on accent ground (featured solution)" direction="column">
        <div style={{ maxWidth: '38rem' }}>
          <G.SurfaceCard kind="spotlight" groundTone="accent">
            <G.Stack gap="row">
              <G.Cluster gap="inline" justify="between">
                <G.Text role="label.group">Tự động hoá vận hành</G.Text>
                <G.Badge tone="success">Sẵn sàng</G.Badge>
              </G.Cluster>
              <G.Heading level={3} scale="title">Trợ lý chăm sóc và điều phối đơn hàng đa kênh</G.Heading>
              <G.Text role="body">
                Tự động phân loại yêu cầu từ Zalo, Messenger và email, tạo phiếu xử lý theo đúng quy trình và chỉ chuyển người phụ trách khi cần phê duyệt.
              </G.Text>
              <G.Cluster gap="inline">
                <G.Badge tone="neutral">Phân loại tự động</G.Badge>
                <G.Badge tone="neutral">Chờ duyệt có kiểm soát</G.Badge>
                <G.Badge tone="neutral">Nhật ký 365 ngày</G.Badge>
              </G.Cluster>
              <G.Link href="#solution-detail" variant="head">Xem chi tiết giải pháp</G.Link>
            </G.Stack>
          </G.SurfaceCard>
        </div>
      </State>

      <State label="Spotlight card with full-bleed media (featured blog article)" direction="column">
        <div style={{ maxWidth: '52rem' }}>
          <G.SurfaceCard
            kind="spotlight"
            media={<G.Image src={placeholderImage('Featured article')} alt="Minh hoạ bài viết nổi bật" ratio="4:3" fit="cover" />}
          >
            <G.Stack gap="row">
              <G.Cluster gap="inline">
                <G.Badge tone="accent">Vận hành</G.Badge>
                <G.Badge tone="info">Bài viết nổi bật</G.Badge>
              </G.Cluster>
              <G.Heading level={2} scale="title">
                Cách các đội ngũ 20 người cắt giảm một nửa thời gian xử lý yêu cầu lặp lại
              </G.Heading>
              <G.Text role="body" tone="muted">
                Tổng hợp kinh nghiệm triển khai thực tế từ bốn doanh nghiệp dịch vụ sau 90 ngày chuẩn hoá quy trình phê duyệt và bàn giao.
              </G.Text>
              <G.Link href="#read-article" variant="head">Đọc bài viết</G.Link>
            </G.Stack>
          </G.SurfaceCard>
        </div>
      </State>

      <State label="Body cards with soft groundTone (secondary & accent comparison)" direction="column">
        <div style={{ maxWidth: '48rem' }}>
          <G.Grid kind="cards" columns={2}>
            <G.SurfaceCard groundTone="accent" height="fill">
              <G.Stack gap="row">
                <G.Heading level={3} scale="title">Phù hợp với đội ngũ của bạn khi</G.Heading>
                <G.Text role="body">Cần tự động hoá các bước lặp lại nhưng vẫn giữ quyền phê duyệt rõ ràng trước khi gửi cho khách hàng.</G.Text>
              </G.Stack>
            </G.SurfaceCard>
            <G.SurfaceCard groundTone="secondary" height="fill">
              <G.Stack gap="row">
                <G.Heading level={3} scale="title">Chưa phù hợp nếu bạn chỉ cần</G.Heading>
                <G.Text role="body">Một công cụ ghi chú cá nhân đơn lẻ không có phân quyền hay bàn giao giữa nhiều thành viên.</G.Text>
              </G.Stack>
            </G.SurfaceCard>
          </G.Grid>
        </div>
      </State>

      <State label="Spotlight card loading state (skeleton parity)" direction="column">
        <div style={{ maxWidth: '38rem' }}>
          <G.SurfaceCard kind="spotlight" groundTone="secondary" isLoading>
            <G.Stack gap="row">
              <G.Heading level={3} scale="title">Đang tải nội dung nổi bật</G.Heading>
              <G.Text role="body">Mô tả ngắn của thẻ nổi bật giữ nguyên khung kích thước trong khi dữ liệu đang tải.</G.Text>
            </G.Stack>
          </G.SurfaceCard>
        </div>
      </State>
    </Matrix>
  ),
};

/** Markdown content kind: long-form published `kind="article"` vs default console `kind="note"`. */
export const MarkdownArticleVsNote: Story = {
  render: () => (
    <Matrix>
      <State label='Markdown kind="article" (long-form published article on reading type ramp)' direction="column">
        <div style={{ maxWidth: '44rem' }}>
          <G.Markdown kind="article" source={articleSource} ariaLabel="Bài viết mẫu" />
        </div>
      </State>
      <State label='Markdown kind="note" (default console note on 14px UI text step)' direction="column">
        <div style={{ maxWidth: '44rem' }}>
          <G.Markdown kind="note" source={shortNoteSource} ariaLabel="Ghi chú nội bộ" />
        </div>
      </State>
    </Matrix>
  ),
};
