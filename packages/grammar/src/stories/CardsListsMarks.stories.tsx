import type { Meta, StoryObj } from '@storybook/react-vite';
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
export const HighlightedCardWarning: Story = {
  render: () => (
    <div style={{ maxInlineSize: 560 }}>
      <G.SurfaceCard label="Kết nối sắp hết hạn" tone="warning" isHighlight>
        <G.Text>Kết nối Meta hết hạn sau 2 ngày. Đăng nhập lại để luồng không dừng.</G.Text>
      </G.SurfaceCard>
    </div>
  ),
};

/** Look at: a brand logo is the plain image: no plate, no border, no ring round it, alone or in a group. */
export const PlainLogos: Story = {
  render: () => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
      <G.Avatar name="Meta" kind="logo" src={placeholderImage('M', 220)} />
      <G.Avatar name="Zalo" kind="logo" src={placeholderImage('Z', 200)} size="sm" />
      <G.AvatarGroup
        label="Kết nối"
        size="md"
        overflowLabel={(count) => `+${String(count)} kết nối`}
        items={[
          { id: 'meta', name: 'Meta', kind: 'logo', src: placeholderImage('M', 220) },
          { id: 'zalo', name: 'Zalo', kind: 'logo', src: placeholderImage('Z', 200) },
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
