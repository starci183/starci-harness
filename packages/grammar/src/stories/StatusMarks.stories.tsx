import type { Meta, StoryObj } from '@storybook/react-vite';
import { TablerCalendar, TablerMessages, TablerFileText, TablerMail, TablerSpeakerphone, TablerShoppingBag, TablerSparkles, TablerUserPlus } from '../core/leaf/Icon/tabler.js';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

/*
 * THE STATUS-MARK RULE (0.55.0, owner "chốt"). (B) the round 40px tile, (A) the inline status: a bare glyph and its words, no plate.
 * What the tile carries follows the reader's question:
 *   case 1 "how far along is it?" (the steps of ONE thing): the STATUS glyph in the state's tone; the step's name is the subject; time trails.
 *   case 2 "which thing is which?" (DIFFERENT things side by side): the SUBJECT icon on the state's plate; the status trails as (A).
 * Never two large circles side by side: one tile leads, (A) trails.
 */
const meta: Meta = { title: 'Status marks (0.55.0)' };
export default meta;
type Story = StoryObj;

const noop = () => undefined;

const RUN_STEPS: ReadonlyArray<G.TimelineItem> = [
  { id: 'read', title: 'Đọc tin nhắn của khách', status: 'done', timeLabel: '09:12' },
  { id: 'reply', title: 'Soạn câu trả lời', status: 'running', timeLabel: 'đang làm', isCurrent: true },
  { id: 'approve', title: 'Chờ bạn duyệt giá', status: 'waiting', timeLabel: 'từ 09:14', isAttention: true, state: 'cautionary' },
  { id: 'send', title: 'Gửi báo giá qua Zalo', status: 'error', timeLabel: '09:15', description: 'Zalo chưa kết nối lại.' },
  { id: 'note', title: 'Ghi chú vào hồ sơ khách', status: 'skipped', timeLabel: 'bỏ qua' },
  { id: 'follow', title: 'Nhắc lại sau 2 ngày', status: 'notRun' },
];

/** Case 1: a Timeline (a run's step list), a Stepper, a setup checklist and the all-clear, every state. */
export const HowFarAlong: Story = {
  play: async ({ canvasElement }) => {
    // the running mark says running (info), never waiting (warning)
    const mark = canvasElement.querySelector('.starci-core-icon-tile[data-grammar-marker-host="timeline"][data-grammar-mark-state="running"]');
    const dot = mark?.querySelector('.starci-core-icon-tile-dot');
    if (mark == null || dot == null) throw new Error('no running mark');
    await expect(mark.getAttribute('data-tone')).toBe('info');
    const probe = mark.appendChild(document.createElement('i'));
    probe.style.background = 'var(--warning)';
    const waiting = getComputedStyle(probe).backgroundColor;
    probe.remove();
    await expect(getComputedStyle(dot).backgroundColor).not.toBe(waiting);
  },
  render: () => (
    <Matrix maxWidth={880}>
      <State label="Timeline: a run's steps, every state (done, running, waiting, error, skipped, not run)" direction="column">
        <G.Timeline label="Các bước của lượt trả lời" items={RUN_STEPS} />
      </State>
      <State label="Stepper (markers, horizontal): complete, current (the reader's own step: its number), error, paused, upcoming" direction="column">
        <G.Stepper label="Thiết lập cửa hàng" currentStepId="price" steps={[
          { id: 'shop', label: 'Thông tin cửa hàng' },
          { id: 'price', label: 'Bảng giá' },
          { id: 'zalo', label: 'Kết nối Zalo', state: 'error' },
          { id: 'pay', label: 'Thanh toán', state: 'paused' },
          { id: 'go', label: 'Bắt đầu' },
        ]} />
      </State>
      <State label="Stepper (markers, vertical)" direction="column">
        <G.Stepper label="Thiết lập cửa hàng" orientation="vertical" currentStepId="price" steps={[
          { id: 'shop', label: 'Thông tin cửa hàng', description: 'Tên, địa chỉ, giờ mở cửa' },
          { id: 'price', label: 'Bảng giá', description: 'Thêm ít nhất một sản phẩm' },
          { id: 'zalo', label: 'Kết nối Zalo', state: 'error', description: 'Phiên đăng nhập hết hạn' },
          { id: 'go', label: 'Bắt đầu' },
        ]} />
      </State>
      <State label="A setup checklist (EmptyNotice steps): done, current, to do" direction="column">
        <G.EmptyNotice message="Bắt đầu với NIVO" description="Ba bước để trợ lý trả lời khách." steps={[
          { id: 'a', label: 'Kết nối Zalo', isDone: true },
          { id: 'b', label: 'Thêm bảng giá', description: 'Trợ lý dùng giá này để báo khách.' },
          { id: 'c', label: 'Mời nhân viên' },
        ]} actionLabel="Thêm bảng giá" onAction={noop} />
      </State>
      <State label="The all-clear: the one check with no subject of its own" direction="column">
        <G.EmptyNotice isAllClear message="Không có gì cần bạn" description="Mọi tin nhắn đã được trả lời." />
      </State>
    </Matrix>
  ),
};

/** Case 2: different things side by side, the subject icon on the state's plate, the status trailing as (A). */
export const WhichIsWhich: Story = {
  render: () => (
    <Matrix maxWidth={880}>
      <State label="A run list: the workflow's icon on the state's plate, the status trails as glyph + words + time" direction="column">
        <G.Section kind="list" title="Việc trợ lý làm hôm nay" empty={null} items={[
          { id: 'r1', title: 'Trả lời khách hỏi giá', description: 'Chị Lan · Zalo', leading: { icon: TablerMessages, state: 'done' }, value: <G.InlineStatus state="done" label="Đã xong" meta="09:12" /> },
          { id: 'r2', title: 'Tạo đơn hàng', description: 'Anh Minh · Facebook', leading: { icon: TablerShoppingBag, state: 'running' }, value: <G.InlineStatus state="running" label="Đang chạy" meta="1 phút" /> },
          { id: 'r3', title: 'Gửi báo giá', description: 'Chị Hoa · Zalo', leading: { icon: TablerFileText, state: 'waiting' }, value: <G.InlineStatus state="waiting" label="Chờ bạn duyệt" meta="5 phút" /> },
          { id: 'r4', title: 'Gửi email cảm ơn', description: 'Khách mới', leading: { icon: TablerMail, state: 'error' }, value: <G.InlineStatus state="error" label="Lỗi" meta="09:20" /> },
          { id: 'r5', title: 'Đăng bài khuyến mãi', description: 'TikTok', leading: { icon: TablerSpeakerphone, state: 'skipped' }, value: <G.InlineStatus state="skipped" label="Bỏ qua" /> },
          { id: 'r6', title: 'Chào khách mới', description: 'Lúc 18:00', leading: { icon: TablerUserPlus, state: 'notRun' }, value: <G.InlineStatus state="notRun" label="Chưa chạy" /> },
        ]} />
      </State>
      <State label="A chat run card (MessageBubble content=card): the workflow's icon on its state's plate, the status as (A) beside the title">
        <G.MessageBubble
          content="card"
          meta="09:14"
          avatar={<G.IconTile source={TablerFileText} state="waiting" />}
          body={
            <G.Stack gap="inline">
              <G.Cluster gap="inline" align="center"><G.Text role="label.item">Báo giá cho chị Hoa</G.Text><G.InlineStatus state="waiting" label="Chờ bạn duyệt" /></G.Cluster>
              <G.Text role="body">3 sản phẩm, tổng 1.250.000đ.</G.Text>
            </G.Stack>
          }
          keyboard={{ kind: 'rows', label: 'Duyệt báo giá', rows: [[{ id: 'ok', label: 'Duyệt và gửi', kind: 'primary', onPress: noop }, { id: 'open', label: 'Xem chi tiết', opens: true, onPress: noop }]] }}
        />
      </State>
      <State label="IconTile: one round 40px plate; identity tiles in their tone, then every status, then a subject on every state">
        <G.IconTile source={TablerMessages} />
        <G.IconTile source={TablerMessages} tone="accent" />
        {G.MARK_STATES.map((state) => <G.IconTile key={state} state={state} />)}
        {G.MARK_STATES.map((state) => <G.IconTile key={`s-${state}`} source={TablerShoppingBag} state={state} />)}
      </State>
      <State label="InlineStatus (A): every state">
        {G.MARK_STATES.map((state) => <G.InlineStatus key={state} state={state} label={{ done: 'Đã xong', running: 'Đang chạy', waiting: 'Chờ duyệt', error: 'Lỗi', skipped: 'Bỏ qua', notRun: 'Chưa chạy' }[state]} />)}
      </State>
    </Matrix>
  ),
};

/** The words of each run state in the owner's table (2026-11-30), and of the subject at rest. */
const ACTIVITY_WORDS: Readonly<Record<G.TileActivity, string>> = {
  running: 'Đang chạy', inProgress: 'Đang làm', needsYou: 'Chờ bạn', ask: 'Hỏi bạn', pending: 'Đang đợi', done: 'Xong', error: 'Lỗi', expired: 'Hết hạn', stopped: 'Đã dừng', idle: 'Chưa chạy',
};

/** The Badge tone that trails each run state (the chip of the table): `ask` is the pink Badge (0.64.21). */
const ACTIVITY_BADGE: Readonly<Partial<Record<G.TileActivity, 'info' | 'warning' | 'neutral' | 'success' | 'danger' | 'pink'>>> = {
  ask: 'pink', running: 'info', inProgress: 'info', needsYou: 'warning', pending: 'neutral', done: 'success', error: 'danger', expired: 'neutral', stopped: 'neutral', idle: 'neutral',
};

/**
 * (C) The subject tile (0.64.1; the eight run states 0.64.17, the owner's run-state table of 2026-11-30, "ok sửa"): a workflow's own icon on ONE round
 * tile wherever it stands, toned by what its run is doing, each a soft pair: running blue with a blue arc spinning round it, needs-you amber pulsing
 * gently, ask pink, pending grey and still, done green, error the danger red, expired grey dimmed, stopped grey, and at rest grey. Motion only for
 * running and needs-you, still under reduced motion. The page head wears the 48 tile, a row the 40 one, a workflow named inside a sentence the 20.
 * Light, then dark.
 */
export const SubjectTile: Story = {
  render: () => (
    <G.Stack gap="section">
      {(['light', 'dark'] as const).map((theme) => (
        <div key={theme} className={theme} data-theme={theme} style={{ background: 'var(--background)', color: 'var(--foreground)', padding: 16 }}>
          <Matrix maxWidth={880}>
            <State label={`${theme}: IconTile activity, every run state and rest, at the head (48), row (40) and item (20) sizes`} direction="column">
              {(['head', 'row', 'item'] as const).map((size) => (
                <G.Cluster key={size} gap="row" align="center">
                  {G.TILE_ACTIVITIES.map((activity) => <G.IconTile key={activity} source={activity === 'ask' ? TablerSparkles : TablerMessages} activity={activity} size={size} ariaLabel={ACTIVITY_WORDS[activity]} />)}
                </G.Cluster>
              ))}
            </State>
            <State label={`${theme}: a runs list, the subject tile leads, the state's chip trails`} direction="column">
              <G.Section kind="list" title="Lần chạy" empty={null} items={G.TILE_ACTIVITIES.map((activity) => {
                const badge = ACTIVITY_BADGE[activity];
                return {
                  id: activity,
                  title: { running: 'Bắt khách từ tin nhắn', inProgress: 'Soạn mẫu báo giá', needsYou: 'Duyệt giảm giá 15%', ask: 'Chọn mẫu báo giá', pending: 'Đợi tiền về đơn #1042', done: 'Gửi báo giá', error: 'Đăng đa kênh theo giờ', expired: 'Duyệt hoàn tiền', stopped: 'Nhắc lịch hẹn', idle: 'Báo cáo ngày' }[activity],
                  description: 'Sales AI',
                  leading: { icon: activity === 'ask' ? TablerSparkles : TablerMessages, activity },
                  value: badge === undefined ? <G.Text tone="muted">{ACTIVITY_WORDS[activity]}</G.Text> : <G.Badge tone={badge}>{ACTIVITY_WORDS[activity]}</G.Badge>,
                };
              })} />
            </State>
            <State label={`${theme}: InlineStatus (A) of every run state: the Heroicons glyph at 16 in the state's ink, no plate`}>
              {G.TILE_ACTIVITIES.map((activity) => <G.InlineStatus key={activity} state={activity} label={ACTIVITY_WORDS[activity]} />)}
            </State>
            <State label={`${theme}: InlineStatus inside list rows: the glyph at 20`} direction="column">
              <G.Section kind="list" title="Trợ lý" empty={null} items={G.TILE_ACTIVITIES.map((activity) => ({
                id: `a-${activity}`, title: 'Sales AI', isAgent: true, description: 'Trả lời khách hỏi giá', value: <G.InlineStatus state={activity} label={ACTIVITY_WORDS[activity]} meta="09:12" />,
              }))} />
            </State>
            <State label={`${theme}: the 20 inside a sentence (a workflow named in a line of text)`} direction="column">
              <G.Text>Luồng <G.IconTile source={TablerShoppingBag} activity="running" size="item" ariaLabel="Đang chạy" /> Tạo đơn hàng đang chạy bước 2/4.</G.Text>
              <G.Text>Luồng <G.IconTile source={TablerFileText} activity="needsYou" size="item" ariaLabel="Chờ bạn" /> Gửi báo giá đang chờ bạn duyệt.</G.Text>
              <G.Text>Luồng <G.IconTile source={TablerCalendar} activity="error" size="item" ariaLabel="Lỗi" /> Đăng đa kênh lỗi lúc 09:12.</G.Text>
            </State>
          </Matrix>
        </div>
      ))}
    </G.Stack>
  ),
};

/**
 * The Alert (owner: "alert nói rõ là icon 24 soft-foreground trên nền soft thôi mà? và button phải là màu tương ứng, ko phải border"): the bare 24px
 * Heroicon in the soft foreground on the soft box, no tile; its action Button SOLID in the banner's tone. Every tone, each with an action.
 */
export const AlertMarks: Story = {
  render: () => (
    <Matrix maxWidth={880}>
      {(['informative', 'accent', 'affirmative', 'cautionary', 'negative', 'pending', 'neutral', 'unavailable'] as const).map((tone) => (
        <G.Alert
          key={tone}
          tone={tone}
          title={{ informative: 'Có bản cập nhật mới', accent: 'Chào mừng bạn đến với NIVO', affirmative: 'Đã kết nối Zalo', cautionary: 'Sắp hết lượt tin nhắn', negative: 'Không gửi được tin nhắn', pending: 'Đang đồng bộ đơn hàng', neutral: 'Chưa có dữ liệu tuần này', unavailable: 'Tính năng chưa mở' }[tone]}
          description="Câu mô tả ngắn, 14/20 ở 400."
          action={{ label: { informative: 'Cập nhật', accent: 'Bắt đầu', affirmative: 'Xem kênh', cautionary: 'Mua thêm', negative: 'Thử lại', pending: 'Xem', neutral: 'Thêm dữ liệu', unavailable: 'Tìm hiểu' }[tone], onAction: noop }}
        />
      ))}
    </Matrix>
  ),
};

/** The "AI" Chip after an agent's name is small (caption 12/16, on the name's baseline): in a ListRow title and in a card head. */
export const AgentNameSmallChip: Story = {
  render: () => (
    <Matrix maxWidth={880}>
      <State label="ListRow titles" direction="column">
        <G.Section kind="list" title="Trợ lý" empty={null} items={[
          { id: 'sales', title: 'Sales', isAgent: true, description: 'Trả lời khách hỏi giá', value: <G.InlineStatus state="running" label="Đang làm việc" /> },
          { id: 'care', title: 'Chăm sóc khách', isAgent: true, description: 'Nhắc lịch hẹn' },
          { id: 'lan', title: 'Nguyễn Thị Lan', description: 'Quản lý cửa hàng' },
        ]} />
      </State>
      <State label="A card head" direction="column">
        <G.SurfaceCard label="Sales" isAgent><G.Text>Tuần này: 42 đơn chốt.</G.Text></G.SurfaceCard>
      </State>
    </Matrix>
  ),
};

/** RadioGroup appearance="rows", the grouped card: the chosen row is quiet (the dot and the 500 label say which; no fill, no coloured or thicker edge). */
export const RadioRowsChosen: Story = {
  render: () => (
    <Matrix maxWidth={880}>
      <State label="the chosen row" direction="column">
        <G.RadioGroup label="Gói dịch vụ" appearance="rows" defaultValue="team" options={[
          { value: 'solo', label: 'Cá nhân', description: '1 trợ lý, 1 kênh' },
          { value: 'team', label: 'Nhóm', description: '5 trợ lý, mọi kênh' },
          { value: 'shop', label: 'Cửa hàng', description: 'Không giới hạn' },
        ]} />
      </State>
    </Matrix>
  ),
};

const people: ReadonlyArray<G.AvatarGroupItem> = [
  { id: 'lan', name: 'Nguyễn Thị Lan', seed: 'm-lan' },
  { id: 'minh', name: 'Trần Văn Minh', seed: 'm-minh' },
  { id: 'hoa', name: 'Đỗ Thị Hoa', seed: 'm-hoa' },
  { id: 'an', name: 'Lê Văn An', seed: 'm-an' },
  { id: 'binh', name: 'Phạm Bình', seed: 'm-binh' },
];
const channels: ReadonlyArray<G.AvatarGroupItem> = [
  { id: 'zalo', name: 'Zalo', mark: { logo: <TablerMessages /> } },
  { id: 'fb', name: 'Facebook', mark: { logo: <TablerSpeakerphone />, tone: 'strong' } },
  { id: 'mail', name: 'Email', mark: { logo: <TablerMail /> } },
  { id: 'shop', name: 'Shopee', mark: { logo: <TablerShoppingBag />, tone: 'strong' } },
  { id: 'tt', name: 'TikTok', mark: { logo: <TablerUserPlus /> } },
];
const more = (count: number) => `${count} nữa`;

/** Entity summary composition: SurfaceCard wholeAction + AgentName + InlineStatus + Section kind="figures" + AvatarGroup. */
export const EntitySummary: Story = {
  render: () => (
    <Matrix maxWidth={880}>
      <G.Grid kind="cards">
        <G.SurfaceCard wholeAction={{ kind: 'link', href: '#sales', label: 'Mở Sales AI' }} tone="warning">
          <G.Stack gap="row">
            <G.Cluster gap="inline" align="center" justify="between">
              <G.AgentName name="Sales AI" isAgent />
              <G.InlineStatus state="running" label="Đang làm việc" />
            </G.Cluster>
            <G.Text role="body" tone="muted">Trả lời khách hỏi giá và chốt đơn trên Zalo, Facebook.</G.Text>
            <G.Section
              kind="figures"
              title="Tuần này"
              items={[
                { id: 'orders', term: 'Đơn chốt', value: '42', delta: { text: '+12% so với tuần trước', tone: 'success' } },
                { id: 'revenue', term: 'Doanh thu', value: '18,4tr', delta: { text: '+3,1tr', tone: 'success' } },
                { id: 'complaints', term: 'Khách phàn nàn', value: '3', delta: { text: '+2', tone: 'danger' } },
              ]}
            />
            <G.InlineStatus state="waiting" label="3 báo giá chờ bạn duyệt" />
            <G.Cluster gap="row" align="center">
              <G.AvatarGroup label="Kênh" items={channels} overflowLabel={more} max={4} size="sm" hasMemberList={false} />
              <G.AvatarGroup label="Người phụ trách" items={people} overflowLabel={more} max={4} size="sm" hasMemberList={false} />
            </G.Cluster>
          </G.Stack>
        </G.SurfaceCard>
        <G.SurfaceCard wholeAction={{ kind: 'link', href: '#care', label: 'Mở Chăm sóc khách' }}>
          <G.Stack gap="row">
            <G.Cluster gap="inline" align="center" justify="between">
              <G.AgentName name="Chăm sóc khách" isAgent />
              <G.InlineStatus state="waiting" label="Tạm dừng" />
            </G.Cluster>
            <G.Text role="body" tone="muted">Nhắc lịch hẹn và hỏi thăm khách sau khi mua.</G.Text>
            <G.Section
              kind="figures"
              title="Tuần này"
              items={[
                { id: 'appointments', term: 'Lịch hẹn giữ được', value: '27' },
                { id: 'returning', term: 'Khách quay lại', value: '9', delta: { text: 'như tuần trước', tone: 'neutral' } },
                { id: 'reviews', term: 'Đánh giá 5 sao', value: '14' },
              ]}
            />
            <G.Cluster gap="row" align="center">
              <G.AvatarGroup label="Kênh" items={channels.slice(0, 2)} overflowLabel={more} size="sm" hasMemberList={false} />
            </G.Cluster>
          </G.Stack>
        </G.SurfaceCard>
        <G.SurfaceCard wholeAction={{ kind: 'link', href: '#loading', label: 'Mở' }} isLoading>
          <G.Stack gap="row">
            <G.Cluster gap="inline" align="center" justify="between">
              <G.AgentName name="Sales AI" isAgent />
              <G.InlineStatus state="done" label="Đang làm việc" />
            </G.Cluster>
            <G.Text role="body" tone="muted">Trả lời khách hỏi giá và chốt đơn trên Zalo, Facebook.</G.Text>
            <G.Section
              kind="figures"
              title="Tuần này"
              items={[
                { id: 'orders', term: 'Đơn chốt', value: '42' },
                { id: 'revenue', term: 'Doanh thu', value: '18,4tr' },
                { id: 'complaints', term: 'Khách phàn nàn', value: '3' },
              ]}
            />
            <G.Cluster gap="row" align="center">
              <G.AvatarGroup label="Kênh" items={channels} overflowLabel={more} size="sm" hasMemberList={false} />
            </G.Cluster>
          </G.Stack>
        </G.SurfaceCard>
      </G.Grid>
    </Matrix>
  ),
};

/*
 * THE THREE STATUS GLYPHS (owner 2026-11-22, overview-v2): circle-check done, circle-x error, the plain circle waiting, skipped and not run (the
 * colour tells them apart), spinning while running. The round 40px tile (B) carries their bare equivalents (no circle in a circle).
 */
export const TileGlyphVariants: Story = {
  render: () => (
    <Matrix maxWidth={880}>
      <State label="The 40px tile: the bare three (check, x, the small ring; the ring spins while running)">
        {G.MARK_STATES.map((state) => <G.IconTile key={state} state={state} />)}
      </State>
      <State label="The inline status: circle-check, circle-x, the plain circle (spinning while running)">
        {G.MARK_STATES.map((state) => <G.InlineStatus key={state} state={state} label={{ done: 'Đã xong', running: 'Đang chạy', waiting: 'Chờ duyệt', error: 'Lỗi', skipped: 'Bỏ qua', notRun: 'Chưa chạy' }[state]} />)}
      </State>
      <State label="A card that waits on the reader: tone=warning draws the edge in --warning-border; a tile names an agent with isAgent">
        <G.SurfaceCard label="Báo giá chờ duyệt" tone="warning"><G.InlineStatus state="waiting" label="Chờ bạn duyệt" meta="5 phút" /></G.SurfaceCard>
        <G.SurfaceCard kind="tile" name="Sales AI" isAgent byline="Trả lời khách hỏi giá" />
        <G.Progress label="Đang đồng bộ đơn hàng" value={40} tone="success" />
      </State>
    </Matrix>
  ),
};

/*
 * THE ICON SIZE TABLE (owner 2026-11-23, ramps.css): an inline status mark is text-sized, 1em of the words it sits beside: 14 by its own 14px
 * words, 12 inside a caption line; never a per-call size. An icon beside text, in a chip or a badge is 20.
 */
export const IconSizes: Story = {
  render: () => (
    <Matrix maxWidth={880}>
      <State label="InlineStatus beside 14px text: a 14px glyph">
        {G.MARK_STATES.map((state) => <G.InlineStatus key={state} state={state} label={{ done: 'Đã xong', running: 'Đang chạy', waiting: 'Chờ duyệt', error: 'Lỗi', skipped: 'Bỏ qua', notRun: 'Chưa chạy' }[state]} meta="09:12" />)}
      </State>
      <State label="InlineStatus in a 12px caption line: a 12px glyph">
        <G.Text role="caption">Cập nhật lúc 09:12 · <G.InlineStatus state="done" label="Đã xong" /></G.Text>
        <G.Text role="caption">Đồng bộ · <G.InlineStatus state="running" label="Đang chạy" /></G.Text>
        <G.Text role="caption">Zalo · <G.InlineStatus state="error" label="Lỗi" /></G.Text>
      </State>
      <State label="A Badge with an icon: the 20px chip icon">
        <G.Badge tone="accent" startContent={<G.Icon source={TablerSparkles} usage="control" />}>Mới</G.Badge>
        <G.Badge tone="info" startContent={<G.Icon source={TablerCalendar} usage="control" />}>Hôm nay</G.Badge>
      </State>
    </Matrix>
  ),
};

/** One step of a step-by-step list: done wears the status mark's check, the current step its number on accent, a pending step its number on neutral. */
type StepPhase = 'done' | 'current' | 'pending';

const StepTileOf = ({ step, phase, size }: { readonly step: number; readonly phase: StepPhase; readonly size?: G.IconTileProps['size'] }) =>
  phase === 'done' ? <G.IconTile state="done" ariaLabel={`Bước ${String(step)}, đã xong`} /> : <G.IconTile step={step} tone={phase === 'current' ? 'accent' : 'neutral'} ariaLabel={`Bước ${String(step)}`} {...(size === undefined ? {} : { size })} />;

const STEPS: ReadonlyArray<{ readonly title: string; readonly description: string }> = [
  { title: 'Kết nối Zalo', description: 'Quét mã bằng điện thoại của cửa hàng' },
  { title: 'Nhập bảng giá', description: 'Dán từ Excel hoặc chụp ảnh bảng giá' },
  { title: 'Bật trả lời tự động', description: 'NIVO trả lời khách trong giờ mở cửa' },
];

/** The three moments of a 3-step list: at step 1, at step 2 (1 done), at step 3 (1 and 2 done). */
const PHASES: ReadonlyArray<ReadonlyArray<StepPhase>> = [
  ['current', 'pending', 'pending'],
  ['done', 'current', 'pending'],
  ['done', 'done', 'current'],
];

const StepList = ({ phases }: { readonly phases: ReadonlyArray<StepPhase> }) => (
  <G.Stack gap="row">
    {STEPS.map((step, index) => (
      <G.Cluster key={step.title} gap="row" align="center" wrap={false}>
        <StepTileOf step={index + 1} phase={phases[index] ?? 'pending'} />
        <G.Stack gap="inline">
          <G.Text role="label.item">{step.title}</G.Text>
          <G.Text tone="muted">{step.description}</G.Text>
        </G.Stack>
      </G.Cluster>
    ))}
  </G.Stack>
);

/**
 * (D) The step tile (owner 2026-11-27 "icon tile cũng hỗ trợ số trong mình chứ? để làm step by step"): `IconTile step={n}`, the number on the
 * identity plate, tabular, as tall as the glyph. A 3-step list in each of its three moments: the current step accent, a pending step neutral, a
 * finished step the status mark's check (`state="done"`). Then the row (40) and head (48) sizes, 1 to 12. Light, then dark.
 */
export const StepTiles: Story = {
  render: () => (
    <G.Stack gap="section">
      {(['light', 'dark'] as const).map((theme) => (
        <div key={theme} className={theme} data-theme={theme} style={{ background: 'var(--background)', color: 'var(--foreground)', padding: 16 }}>
          <Matrix maxWidth={880}>
            {PHASES.map((phases, index) => (
              <State key={index} label={`${theme}: at step ${String(index + 1)} of 3`} direction="column">
                <StepList phases={phases} />
              </State>
            ))}
            <State label={`${theme}: step 1, 2, 9, 12 at the row (40) and head (48) sizes, accent and neutral`}>
              {[1, 2, 9, 12].map((step) => <G.IconTile key={`r${String(step)}`} step={step} tone={step === 2 ? 'accent' : 'neutral'} />)}
              {[1, 2, 9, 12].map((step) => <G.IconTile key={`h${String(step)}`} step={step} tone={step === 2 ? 'accent' : 'neutral'} size="head" />)}
            </State>
          </Matrix>
        </div>
      ))}
    </G.Stack>
  ),
};

/*
 * The item tile (0.64.9, owner 2026-11-28 "icon tile ở header thì full size, ở nội dung list thì 24"): a tile that leads a header keeps its 40
 * or 48; a tile that leads one line of a list's content is the round 24. Not run at 24 is the empty circle alone.
 */
export const ItemTiles: Story = {
  render: () => (
    <G.Stack gap="section">
      {(['light', 'dark'] as const).map((theme) => (
        <div key={theme} className={theme} data-theme={theme} style={{ background: 'var(--background)', color: 'var(--foreground)', padding: 16 }}>
          <Matrix maxWidth={880}>
            <State label={`${theme}: a checklist (what a case must hold): done, error, not run, skipped, running, waiting`} direction="column">
              {(['done', 'error', 'notRun', 'skipped', 'running', 'waiting'] as const).map((state) => (
                <G.Cluster key={state} gap="inline" align="center" wrap={false}>
                  <G.IconTile state={state} size="item" />
                  <G.Text>{`Order chuyển sang confirmed (${state})`}</G.Text>
                </G.Cluster>
              ))}
            </State>
            <State label={`${theme}: numbered lines (what a lesson teaches): 1, 2, 3 accent, 12 neutral`} direction="column">
              {[1, 2, 3, 12].map((step) => (
                <G.Cluster key={step} gap="inline" align="center" wrap={false}>
                  <G.IconTile step={step} tone={step === 12 ? 'neutral' : 'accent'} size="item" />
                  <G.Text>{`Điều học được số ${String(step)}`}</G.Text>
                </G.Cluster>
              ))}
            </State>
            <State label={`${theme}: a pressable list whose rows are numbered (a course catalog): each number the round 20 (leading: { step }), an icon row's tile 40, titles in one column`} direction="column">
              <G.Section kind="list" ariaLabel="Các bài học" empty={null} items={[
                { id: 'l1', title: 'HTTP', description: 'Frontend gọi backend qua một request.', leading: { step: 1 }, href: '#l1' },
                { id: 'l2', title: 'Database', description: 'Orders được lưu bền vững.', leading: { step: 2 }, href: '#l2' },
                { id: 'l3', title: 'Cache', description: 'Đọc nhanh mà không hỏi database.', leading: { step: 3, tone: 'accent' }, href: '#l3' },
                { id: 'l4', title: 'Queue', description: 'Payments xử lý sau, không chặn request.', leading: { icon: TablerCalendar } },
              ]} />
            </State>
            <State label={`${theme}: header 40 beside list 24`} direction="column">
              <G.Cluster gap="row" align="center" wrap={false}>
                <G.IconTile step={2} tone="accent" />
                <G.Text role="label.item">Điều kiện</G.Text>
              </G.Cluster>
              <G.Cluster gap="inline" align="center" wrap={false}>
                <G.IconTile state="done" size="item" />
                <G.Text>Wallet bị trừ đúng 1.200.000đ</G.Text>
              </G.Cluster>
            </State>
          </Matrix>
        </div>
      ))}
    </G.Stack>
  ),
};

/**
 * A narrow list (0.64.21, the NIVO threads audit): a row with a holder (`value`), a chip (`badges`) and an end command at 390 wide. Under 48rem the title
 * keeps the first line beside its tile and the end parts stand under it on the title's edge; the pink Badge is "Hỏi bạn". Then the same list at 960.
 */
export const NarrowRowsAndPinkChip: Story = {
  render: () => {
    const rows: ReadonlyArray<G.ListRowData> = [
      { id: 't1', title: 'Chị Lan hỏi giá combo gội đầu', description: 'Zalo · 2 phút trước', leading: { icon: TablerMessages, activity: 'ask' }, value: 'Sales AI', badges: [{ label: 'Hỏi bạn', tone: 'pink' }], action: { label: 'Trả lời', press: noop }, actionPlacement: 'end' },
      { id: 't2', title: 'Anh Minh đặt lịch thứ bảy', description: 'Facebook · 5 phút trước', leading: { icon: TablerCalendar, activity: 'needsYou' }, value: 'Thu Trang', badges: [{ label: 'Chờ bạn', tone: 'warning' }], action: { label: 'Duyệt', press: noop }, actionPlacement: 'end' },
      { id: 't3', title: 'Gửi báo giá cho chị Hoa', description: 'Email · 09:12', leading: { icon: TablerFileText, activity: 'running' }, value: 'Sales AI', badges: [{ label: 'Đang chạy', tone: 'info', isDot: true }], action: { label: 'Mở', press: noop }, actionPlacement: 'end' },
    ];
    return (
      <G.Stack gap="section">
        <State label="390 wide: the end parts stand under the title" direction="column">
          <div style={{ width: 390 }}><G.Section kind="list" title="Hội thoại" empty={null} items={rows} /></div>
        </State>
        <State label="960 wide: one line per row" direction="column">
          <div style={{ width: 960 }}><G.Section kind="list" title="Hội thoại" empty={null} items={rows} /></div>
        </State>
        <State label="Badge pink, plain and with a dot; StatusDot pink">
          <G.Badge tone="pink">Hỏi bạn</G.Badge>
          <G.Badge tone="pink" isDot>Hỏi bạn</G.Badge>
          <G.StatusDot tone="pink" aria-label="Hỏi bạn" />
        </State>
      </G.Stack>
    );
  },
};

/**
 * A list of verdicts (0.64.126): good, warning and bad each carry a glyph on their soft plate, so the warning never reads as a box nobody ticked. What has no verdict
 * yet keeps the empty ring.
 */
export const VerdictMarks: Story = {
  render: () => (
    <G.Stack gap="row">
      {([['done', 'Cài đặt · Dễ'], ['waiting', 'Kiến trúc · Vấp'], ['error', 'Happy path · Mất dấu'], ['notRun', 'Tổng kết · Chưa đọc']] as const).map(([state, words]) => (
        <G.Cluster key={state} gap="inline" wrap={false}><G.IconTile state={state} size="item" /><G.Text isStrong>{words}</G.Text></G.Cluster>
      ))}
    </G.Stack>
  ),
  play: async ({ canvasElement }) => {
    const mark = (state: string): HTMLElement => {
      const tile = canvasElement.querySelector<HTMLElement>(`[data-grammar-mark-state="${state}"]`);
      if (tile === null) throw new Error(`no mark for ${state}`);
      return tile;
    };
    const sizes = ['done', 'waiting', 'error'].map((state) => mark(state).querySelector('svg')?.getBoundingClientRect().width);
    await expect(sizes[1]).toBeGreaterThan(0);
    await expect(new Set(sizes).size).toBe(1);
    for (const state of ['done', 'waiting', 'error']) await expect(getComputedStyle(mark(state)).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    await expect(getComputedStyle(mark('waiting')).boxShadow).toBe(getComputedStyle(mark('error')).boxShadow);
    await expect(mark('notRun').querySelector('svg')).toBeNull();
  },
};

/**
 * IconTile + MarkerContext (A10-01, Law 7): Stepper and Timeline provide MarkerContext so IconTile stamps
 * `data-grammar-in-marker` and owns its marker look (no `plate` prop, no `shape` prop). EmptyNotice passes
 * `size="head"` directly on its IconTile.
 */
export const MarkerContextAndHeadTile: Story = {
  render: () => (
    <Matrix maxWidth={880}>
      <State label="IconTile item running ring & states (standalone, outside MarkerContext)">
        <G.IconTile state="done" size="item" />
        <G.IconTile state="running" size="item" />
        <G.IconTile state="waiting" size="item" />
        <G.IconTile state="error" size="item" />
        <G.IconTile state="skipped" size="item" />
        <G.IconTile state="notRun" size="item" />
      </State>
      <State label="Stepper markers (MarkerContext host=stepper; Offset Pop drops tile plate via IconTile's own CSS)" direction="column">
        <G.Stepper
          label="Thiết lập kênh bán hàng"
          currentStepId="catalog"
          steps={[
            { id: 'channel', label: 'Kết nối Zalo OA' },
            { id: 'catalog', label: 'Nhập bảng giá dịch vụ' },
            { id: 'staff', label: 'Phân quyền nhân viên tư vấn', state: 'error' },
            { id: 'launch', label: 'Bật trợ lý tự động' },
          ]}
        />
      </State>
      <State label="Timeline markers (MarkerContext host=timeline; IconTile owns dot, info arc & glyph stroke)" direction="column">
        <G.Timeline label="Tiến độ xử lý đơn hàng" items={RUN_STEPS} />
      </State>
      <State label="EmptyNotice head tiles (size=head passed directly; no parent CSS override)" direction="column">
        <G.EmptyNotice message="Chưa có quy trình nào" description="Tạo quy trình đầu tiên để trợ lý tự động chăm sóc khách." actionLabel="Tạo quy trình" onAction={noop} />
        <G.EmptyNotice isAllClear message="Đã xử lý xong toàn bộ" description="Không còn yêu cầu nào chờ duyệt." />
      </State>
      <State label="StateMark composing IconTile + MarkerContext(state) (A13-02)">
        <G.StateMark state="affirmative" />
        <G.StateMark state="neutral" />
      </State>
    </Matrix>
  ),
};
