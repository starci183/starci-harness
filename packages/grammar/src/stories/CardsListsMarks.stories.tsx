import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { HomeGlyph, noop, placeholderImage } from './fixtures.js';

/**
 * CARDS, LISTS AND MARKS (owner 2026-12-02). The card that waits on the reader (`SurfaceCard isHighlight`: a neutral edge and one short streak in the tone's
 * strong colour travelling round it, still under reduced motion); a brand logo as the plain image; a number always on the round 20 tile (a Stepper, a step
 * mark, `IconTile step progress`); a subject's own picture ringed by its state's plate; a list inside a pane keeping the row's 16 inset, its rows carrying a
 * detail line, a trailing chip and a bordered action with no card, their ends aligned in columns (`trail="aligned"`); a cards Grid pinning each card's
 * actions band at its foot. Every word is the app's (NIVO's).
 */
const meta: Meta = { title: 'Frames/Cards, lists and marks (0.64.33)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** Look at: ONE highlighted card among peers. Its edge is the neutral border all round; the only colour is the short red streak going round it (2.6 s a lap). */
export const HighlightedCard: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 16, maxInlineSize: 560 }}>
      <G.SurfaceCard label="Đơn chờ bạn duyệt" tone="danger" isHighlight>
        <G.Text>Đơn #1042 của chị Lan cần bạn duyệt trước 17:00.</G.Text>
      </G.SurfaceCard>
      <G.SurfaceCard label="Đơn hôm nay">
        <G.Text>12 đơn đã giao, 3 đơn đang giao.</G.Text>
      </G.SurfaceCard>
    </div>
  ),
};

/** Look at: the warning streak; under reduced motion (emulate it) the streak stands still at the top-left corner on a 2px neutral edge. */
/** Something is broken or blocked: the glow beats three times, then rests; the highlighted card on the same page keeps still. */
export const AlarmCard: Story = {
  render: () => (
    <div style={{ maxInlineSize: 560 }}>
      <G.Stack gap="section">
        <G.SurfaceCard label="Dung lượng" tone="danger" actions={<G.Button variant="primary">Nâng cấp gói</G.Button>}>
          <G.Text>Đã đầy. Tải tệp và thêm tài liệu đang bị chặn.</G.Text>
        </G.SurfaceCard>
        <G.SurfaceCard label="Chờ bạn duyệt" tone="warning" isHighlight>
          <G.Text>Báo giá 4.500.000 ₫ gửi khách Trần Thu Hà.</G.Text>
        </G.SurfaceCard>
      </G.Stack>
    </div>
  ),
};

/** In a page the glow fades out inside the gutter: the body's clip stands at the gutter's outer edge, never beside the card. */
export const AlarmCardInPage: Story = {
  parameters: { layout: 'fullscreen' },
  render: () => (
    <G.Page header={{ breadcrumbs: 'root', title: 'Credit và gói' }}>
      <G.SurfaceCard label="Dung lượng" tone="danger" actions={<G.Button variant="primary">Nâng cấp gói</G.Button>}>
        <G.Text>Đã đầy. Tải tệp và thêm tài liệu đang bị chặn.</G.Text>
      </G.SurfaceCard>
    </G.Page>
  ),
  play: async ({ canvasElement }) => {
    const body = canvasElement.querySelector('.starci-core-page-body');
    if (body === null) throw new Error('no page body');
    const card = canvasElement.querySelector('[data-grammar-tone-edge="danger"]');
    const page = canvasElement.querySelector('.starci-core-page');
    if (card === null || page === null) throw new Error('no alarm card in a page');
    const reach = Number.parseFloat(/[\d.]+px/.exec(getComputedStyle(body).getPropertyValue('overflow-clip-margin'))?.[0] ?? '0');
    const inset = Number.parseFloat(getComputedStyle(page).getPropertyValue('--grammar-page-inset')) * 16;
    await expect(reach).toBe(inset);
    await expect(getComputedStyle(body).overflowY).toBe('visible');
  },
};

export const HighlightedCardWarning: Story = {
  render: () => (
    <div style={{ maxInlineSize: 560 }}>
      <G.SurfaceCard label="Kết nối sắp hết hạn" tone="warning" isHighlight>
        <G.Text>Kết nối Meta hết hạn sau 2 ngày. Đăng nhập lại để luồng không dừng.</G.Text>
      </G.SurfaceCard>
    </div>
  ),
};

/** A logo drawn as an SVG data URI, for the stories: a square mark, a wide wordmark, a mark on a transparent ground. */
const logoImage = (width: number, height: number, body: string): string =>
  `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${String(width)}" height="${String(height)}" viewBox="0 0 ${String(width)} ${String(height)}">${body}</svg>`)}`;
const SQUARE_LOGO = logoImage(64, 64, '<rect width="64" height="64" rx="14" fill="#1877f2"/><path d="M36 52V34h6l1-7h-7v-4c0-2 1-3 3-3h4v-6h-6c-6 0-8 4-8 9v4h-6v7h6v18z" fill="#fff"/>');
const WIDE_LOGO = logoImage(160, 40, '<text x="0" y="30" font-family="sans-serif" font-size="30" font-weight="700" fill="#0068ff">Wordmark</text>');
const TRANSPARENT_LOGO = logoImage(64, 64, '<circle cx="32" cy="32" r="24" fill="none" stroke="#e1306c" stroke-width="6"/><circle cx="32" cy="32" r="9" fill="#e1306c"/>');

/** Look at: a brand logo is the FULL image in its size box: no circle clip, border, ring or tile ground, contained: a square mark, a wide wordmark, a transparent mark; a missing logo falls back to its initials. */
export const PlainLogos: Story = {
  render: () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
      <G.Avatar name="Facebook" kind="logo" src={SQUARE_LOGO} />
      <G.Avatar name="Wordmark" kind="logo" src={WIDE_LOGO} />
      <G.Avatar name="Instagram" kind="logo" src={TRANSPARENT_LOGO} />
      <G.Avatar name="Zalo" kind="logo" src={SQUARE_LOGO} size="sm" />
      <G.Avatar name="Tiki Shop" kind="logo" />
      <G.AvatarGroup
        label="Kết nối"
        size="md"
        overflowLabel={(count) => `+${String(count)} kết nối`}
        items={[
          { id: 'fb', name: 'Facebook', kind: 'logo', src: SQUARE_LOGO },
          { id: 'ig', name: 'Instagram', kind: 'logo', src: TRANSPARENT_LOGO },
          { id: 'meta', name: 'Meta', kind: 'logo', src: placeholderImage('M', 220) },
        ]}
      />
    </div>
  ),
};

const steps: ReadonlyArray<G.StepperStep> = [
  { id: 'open', label: 'Mở trang Meta' },
  { id: 'login', label: 'Đăng nhập lại' },
  { id: 'allow', label: 'Cho phép NIVO' },
  { id: 'back', label: 'Quay lại NIVO' },
];

/** Look at: "Đăng nhập lại Meta": every number on the round 20 tile: done the bare check, the current step its number on info soft, the rest their number in the outline circle. */
export const StepNumbersAre20: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: 24, maxInlineSize: 640 }}>
      <G.Stepper label="Đăng nhập lại Meta" steps={steps} currentStepId="login" orientation="vertical" />
      <G.Stepper label="Đăng nhập lại Meta" steps={steps} currentStepId="allow" />
      <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
        <G.IconTile step={1} progress="done" ariaLabel="Bước 1: xong" />
        <G.IconTile step={2} progress="current" ariaLabel="Bước 2: đang làm" />
        <G.IconTile step={3} progress="todo" ariaLabel="Bước 3: chưa tới" />
        <G.IconTile step={4} ariaLabel="Bài 4" />
      </div>
    </div>
  ),
};

/** Look at: a workflow's own picture, round inside its tile, ringed by the plate of what it is doing; the status trails as words. */
export const PictureKeepsState: Story = {
  render: () => (
    <div style={{ maxInlineSize: 640 }}>
      <G.Section
        kind="list"
        title="Luồng"
        empty={null}
        items={[
          { id: 'a', title: 'Chăm sóc khách mới', leading: { image: { src: placeholderImage('C', 160), alt: '' }, activity: 'running' }, description: 'Đang gửi tin chào' },
          { id: 'b', title: 'Nhắc thanh toán', leading: { image: { src: placeholderImage('N', 30), alt: '' }, activity: 'needsYou' }, description: 'Chờ bạn duyệt' },
          { id: 'c', title: 'Báo cáo cuối ngày', leading: { image: { src: placeholderImage('B', 260), alt: '' }, state: 'error' }, description: 'Lỗi lúc 18:00' },
          { id: 'd', title: 'Đặt lịch', leading: { icon: HomeGlyph, activity: 'idle' }, description: 'Chưa chạy' },
        ]}
      />
    </div>
  ),
};

const threads: ReadonlyArray<G.ListRowData> = [
  { id: '1', title: 'Chị Lan', description: 'Cho em hỏi đơn #1042 giao chưa ạ?', meta: { text: '2 phút' }, badges: [{ label: 'Cần bạn', tone: 'warning' }], action: { label: 'Trả lời', press: noop }, actionPlacement: 'end' },
  { id: '2', title: 'Anh Minh', description: 'Đã nhận hàng, cảm ơn shop', meta: { text: '1 giờ' }, badges: [{ label: 'Xong', tone: 'success' }], action: { label: 'Xem', press: noop }, actionPlacement: 'end' },
  { id: '3', title: 'Cửa hàng Hoa Mai', description: 'Gửi báo giá lô hàng tháng 12', meta: { text: 'Hôm qua' }, badges: [{ label: 'Đang chạy', tone: 'info' }], action: { label: 'Mở luồng', press: noop }, actionPlacement: 'end' },
];

/** Look at: a list inside a pane keeps the row's 16 inline padding; each row a detail line, a trailing chip and a bordered action, no card; time, chip and action in columns. */
export const PaneListAlignedTrail: Story = {
  render: () => (
    <div style={{ blockSize: 420 }}>
      <G.PaneGrid label="Hội thoại" areas={['list aside']} columns={['fill', 'standard']}>
        <G.Pane area="list" scroll label="Hội thoại">
          <G.PaneSection grow>
            <G.Section kind="list" ariaLabel="Hội thoại" trail="aligned" items={threads} empty={null} />
          </G.PaneSection>
        </G.Pane>
        <G.Pane area="aside" label="Chi tiết">
          <G.PaneSection><G.Text>Chọn một hội thoại để xem.</G.Text></G.PaneSection>
        </G.Pane>
      </G.PaneGrid>
    </div>
  ),
};

/** Look at: in a cards Grid every card of a row is the row's height and its actions band stands at its foot, on one line across the row. */
export const CardsGridPinnedActions: Story = {
  render: () => (
    <G.Grid kind="cards" columns={3}>
      <G.SurfaceCard label="Gói Cơ bản" actions={<G.Button variant="border" onPress={noop}>Chọn</G.Button>}>
        <G.Text>1 cửa hàng.</G.Text>
      </G.SurfaceCard>
      <G.SurfaceCard label="Gói Bán chạy" actions={<G.Button variant="border" onPress={noop}>Chọn</G.Button>}>
        <G.Text>3 cửa hàng, báo cáo hằng ngày, nhắc thanh toán tự động và luồng chăm sóc khách mới.</G.Text>
      </G.SurfaceCard>
      <G.SurfaceCard label="Gói Doanh nghiệp" actions={<G.Button variant="border" onPress={noop}>Liên hệ</G.Button>}>
        <G.Text>Không giới hạn.</G.Text>
      </G.SurfaceCard>
    </G.Grid>
  ),
};
