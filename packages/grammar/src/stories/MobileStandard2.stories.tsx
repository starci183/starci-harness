import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState } from 'react';
import * as G from '../common/index.js';
import { BellGlyph, BookGlyph, CaretDownGlyph, ChartGlyph, EllipsisGlyph, GroupGlyph, HomeGlyph, LanguageGlyph, MenuGlyph, SearchGlyph, SettingsGlyph, UserGlyph } from './fixtures.js';

/*
 * THE MOBILE STANDARD, ROUND 2 (0.64.65, lane h-grammar-mobile-2). The eight look bugs NIVO's mobile-adoption lane measured at 375 and 390,
 * fixed once in the Grammar. Every story is drawn at a phone width with no app CSS and no mobile prop: what it shows is what an app gets.
 * - Select: the trigger is exactly 40 on a phone, in every appearance, level with an Input (it was 42).
 * - BackToTop: the round button is 40, the one control size (it was 44).
 * - Accordion: a one-line head is 40 (it was 52); a two-line head grows by its line only.
 * - TopBar: the brand slot is one line. A product chip beside the logo never wraps (dropped under 30rem); a workspace switcher Button in the
 *   brand takes the room the actions leave and ends its name in an ellipsis, its caret whole, the full name on hover and in its accessible name.
 * - BottomNav: five Vietnamese labels fit at 375 ("Khách hàng" whole); a longer one takes a second line, never an ellipsis.
 * - PageToolbar: the search and the folded "Lọc" button share one row on a phone.
 * - Tabs with progress: each tab of an auto-advancing reel draws its progress line; the strip scrolls with its fading edges.
 * The marketing header (item 7) has its own stories: `Compositions/Site header (0.64.65)`.
 */
const meta: Meta = { title: 'Mobile standard 2 (0.64.65)' };
export default meta;
type Story = StoryObj;

const VIEWPORTS = {
  phone360: { name: 'Phone 360 x 740', styles: { width: '360px', height: '740px' }, type: 'mobile' },
  phone375: { name: 'Phone 375 x 812', styles: { width: '375px', height: '812px' }, type: 'mobile' },
  phone390: { name: 'Phone 390 x 844', styles: { width: '390px', height: '844px' }, type: 'mobile' },
} as const;

const at = (value: keyof typeof VIEWPORTS) => ({
  parameters: { viewport: { options: VIEWPORTS }, grammar: { bleed: true } },
  globals: { viewport: { value, isRotated: false } },
});

const noop = (): void => undefined;

/* ---------------------------------------------------------------- 1. Select is 40 */

const PLAN_OPTIONS: ReadonlyArray<G.ListOption> = [
  { id: 'starter', label: 'Khởi đầu' },
  { id: 'team', label: 'Nhóm' },
  { id: 'business', label: 'Doanh nghiệp có nhiều chi nhánh trên toàn quốc' },
];

/** The three appearances of Select beside an Input: every box is 40 on the phone (the vendor's 16px value no longer grows the trigger). */
const SelectHeights = () => (
  <div style={{ padding: 16 }}>
    <G.Stack gap="row">
      <G.Input id="m2-name" name="name" label="Tên khách" defaultValue="Chị Phương Hà" />
      <G.Select label="Kênh quen dùng" placeholder="Chưa chọn" options={PLAN_OPTIONS} />
      <G.Select label="Gói" options={PLAN_OPTIONS} defaultValue="business" />
      <G.Select label="Gói" appearance="pill" prefix="Gói:" options={PLAN_OPTIONS} defaultValue="team" />
      <G.Select label="Gói" isLabelHidden appearance="compact" options={PLAN_OPTIONS} defaultValue="starter" />
    </G.Stack>
  </div>
);

export const Select375: Story = { name: 'Select: the trigger is 40 (375)', ...at('phone375'), render: () => <SelectHeights /> };
export const Select390: Story = { name: 'Select: the trigger is 40 (390)', ...at('phone390'), render: () => <SelectHeights /> };

/* ---------------------------------------------------------------- 2. BackToTop is 40 */

/** A long page with the button shown at once (`threshold={-1}`: shown from the top, for the shot); its ring fills as the page scrolls. */
export const BackToTop375: Story = {
  name: 'BackToTop: the round button is 40 (375)',
  ...at('phone375'),
  render: () => (
    <div style={{ padding: 16 }}>
      <G.Stack gap="section">
        {Array.from({ length: 12 }, (_, index) => (
          <G.Text key={index}>Đoạn {index + 1}: một trang dài để nút lên đầu trang có chỗ cuộn, vòng quanh nút đầy dần theo phần đã đọc.</G.Text>
        ))}
      </G.Stack>
      <G.BackToTop label="Lên đầu trang" threshold={-1} />
    </div>
  ),
};

/* ---------------------------------------------------------------- 3. Accordion head is 40 */

const FAQ: ReadonlyArray<G.AccordionItem> = [
  { id: 'install', title: 'Cài đặt mất bao lâu?', content: <G.Text>Chưa đầy một tiếng là có đội ngũ nhân viên AI làm việc.</G.Text> },
  { id: 'data', title: 'Dữ liệu của cửa hàng nằm ở đâu, và ai được phép xem lịch sử trò chuyện với khách?', content: <G.Text>Trên máy chủ của bạn; chỉ người bạn cho phép mới xem được.</G.Text> },
  { id: 'price', title: 'Giá bao nhiêu?', content: <G.Text>Xem trang bảng giá.</G.Text> },
];

/** The first and third heads are one line (40 each); the second wraps on a phone and grows by its line, 8 above and below. The caret ends each head. */
export const Accordion375: Story = {
  name: 'Accordion: a one-line head is 40 (375)',
  ...at('phone375'),
  render: () => <div style={{ padding: 16 }}><G.Accordion label="Câu hỏi thường gặp" items={FAQ} defaultExpandedIds={['price']} /></div>,
};

/* ---------------------------------------------------------------- 4. TopBar degrades */

/** The launch bar: the product's name and its "Launch" chip, the language globe, the signed-in name and sign-out. The chip leaves under 30rem; nothing wraps. */
const LaunchBar = () => (
  <G.TopBar
    position="static"
    brand={<G.Cluster gap="inline" align="center"><G.Text isStrong>NIVO</G.Text><G.Badge tone="accent">Launch</G.Badge></G.Cluster>}
    actions={
      <G.Cluster gap="inline" align="center" wrap={false}>
        <G.IconButton source={LanguageGlyph} label="Ngôn ngữ" variant="border" />
        <G.Button variant="border">Đăng xuất</G.Button>
      </G.Cluster>
    }
  />
);

/**
 * The console bar: the workspace's mark and its switcher (a border Button with a caret, opening the workspace list), then the search glyph,
 * the bell and the account. On a phone the switcher takes every pixel the actions leave and cuts the name with an ellipsis.
 */
const ConsoleBar = ({ workspace }: { readonly workspace: string }) => {
  const [isOpen, setOpen] = useState(false);
  return (
    <G.TopBar
      position="static"
      density="compact"
      menu={{ icon: <G.Icon source={MenuGlyph} usage="control" />, openLabel: 'Mở menu', closeLabel: 'Đóng menu', isOpen, onOpenChange: setOpen, visibility: 'compact' }}
      brand={
        <G.Cluster gap="inline" align="center" wrap={false}>
          <G.Avatar name={workspace} size="sm" isDecorative />
          <G.DropdownMenu
            placement="bottom start"
            entries={[{ id: 'store', label: workspace }, { id: 'demo', label: 'Cửa hàng thử nghiệm' }]}
            trigger={<G.Button variant="border" endContent={<G.Icon source={CaretDownGlyph} usage="control" />}>{workspace}</G.Button>}
          />
        </G.Cluster>
      }
      actions={
        <G.Cluster gap="inline" align="center" wrap={false} justify="end">
          <G.IconButton source={SearchGlyph} label="Tìm kiếm" variant="border" />
          <G.IconButton source={BellGlyph} label="Thông báo" variant="border" />
          <G.Avatar name="Lan Nguyễn" size="md" onPress={() => undefined} />
        </G.Cluster>
      }
    />
  );
};

export const TopBar375: Story = {
  name: 'TopBar: one line, the switcher ellipsised (375)',
  ...at('phone375'),
  render: () => (
    <G.Stack gap="section">
      <LaunchBar />
      <ConsoleBar workspace="Cửa hàng mẫu Hoa Mộc" />
      <ConsoleBar workspace="Mỹ" />
    </G.Stack>
  ),
};

export const TopBar360: Story = {
  name: 'TopBar: one line, the switcher ellipsised (360)',
  ...at('phone360'),
  render: () => (
    <G.Stack gap="section">
      <LaunchBar />
      <ConsoleBar workspace="Cửa hàng mẫu Hoa Mộc" />
    </G.Stack>
  ),
};

/* ---------------------------------------------------------------- 5. BottomNav labels fit */

const PLACES: ReadonlyArray<G.BottomNavItem> = [
  { id: 'office', label: 'Office', source: BellGlyph, badge: 2, badgeTone: 'danger', badgeLabel: '2 việc chờ bạn' },
  { id: 'overview', label: 'Tổng quan', source: HomeGlyph },
  { id: 'flows', label: 'Luồng việc', source: ChartGlyph },
  { id: 'customers', label: 'Khách hàng', source: GroupGlyph },
];

const MORE: G.BottomNavMore = {
  label: 'Kiến thức',
  source: BookGlyph,
  closeLabel: 'Đóng',
  items: [
    { id: 'knowledge', label: 'Kiến thức', source: BookGlyph },
    { id: 'settings', label: 'Cài đặt', source: SettingsGlyph },
    { id: 'team', label: 'Đội ngũ', source: UserGlyph },
  ],
};

/** "Khách hàng" current (semibold, its ground drawn): the five labels fit on one line at 375; a long label takes a second line instead of an ellipsis. */
const PhoneShell = ({ long = false }: { readonly long?: boolean }) => {
  const [selected, setSelected] = useState('customers');
  const places = long ? PLACES.map((place) => (place.id === 'flows' ? { ...place, label: 'Luồng việc tự động' } : place)) : PLACES;
  return (
    <G.WorkspaceShell
      viewport="fixed"
      primaryLabel="Nội dung"
      primary={<G.Page header={{ title: 'Khách hàng' }}><G.Text>Thanh dưới cùng là các chỗ dùng hằng ngày.</G.Text></G.Page>}
      compactNavigation={<G.BottomNav items={places} more={MORE} selectedKey={selected} onAction={setSelected} />}
      compactNavigationLabel="Các chỗ trong workspace"
    />
  );
};

export const BottomNav375: Story = { name: 'BottomNav: the labels fit (375)', ...at('phone375'), render: () => <PhoneShell /> };
export const BottomNav360Long: Story = { name: 'BottomNav: a long label takes two lines (360)', ...at('phone360'), render: () => <PhoneShell long /> };

/* ---------------------------------------------------------------- 6. PageToolbar keeps one row */

const StatusFilters = () => (
  <G.Select label="Trạng thái" isLabelHidden appearance="compact" options={[{ id: 'all', label: 'Tất cả' }, { id: 'running', label: 'Đang chạy' }, { id: 'failed', label: 'Lỗi' }]} defaultValue="all" />
);

/** The launch list's toolbar: the search grows and the folded "Lọc" (its count) stands on the SAME row, at 375. */
export const PageToolbar375: Story = {
  name: 'PageToolbar: search and Lọc on one row (375)',
  ...at('phone375'),
  render: () => (
    <div style={{ padding: 16 }}>
      <G.Stack gap="section">
        <G.PageToolbar
          label="Lọc bản triển khai"
          search={<G.SearchField label="Tìm" isLabelHidden placeholder="Tìm theo khách, tên miền, license" />}
          filters={<StatusFilters />}
          collapse={{ label: 'Lọc', count: 1, closeLabel: 'Đóng' }}
        />
        <G.PageToolbar
          label="Lọc bản triển khai"
          search={<G.SearchField label="Tìm" isLabelHidden placeholder="Tìm theo khách" />}
          filters={<StatusFilters />}
        />
      </G.Stack>
    </div>
  ),
};

/* ---------------------------------------------------------------- 8. Tabs with progress */

const REELS = [
  { id: 'sales', label: 'Bán hàng' },
  { id: 'care', label: 'Chăm sóc khách' },
  { id: 'operations', label: 'Vận hành' },
  { id: 'books', label: 'Tiền và sổ sách' },
] as const;

/** A still frame of a reel: the second tab playing at 40%, the first played, the rest waiting. For a shot. */
export const TabsProgressStill375: Story = {
  name: 'Tabs: progress lines, still (375)',
  ...at('phone375'),
  render: () => (
    <div style={{ padding: 16 }}>
      <G.Tabs
        label="Các đoạn phim"
        labelVisibility="always"
        scrollPreviousLabel="Cuộn sang trái"
        scrollNextLabel="Cuộn sang phải"
        selectedKey="care"
        onSelect={noop}
        items={REELS.map((reel, index) => ({ ...reel, progress: index === 0 ? 1 : index === 1 ? 0.4 : 0 }))}
      />
    </div>
  ),
};

/** How long one reel plays in this story; the app's own player owns this clock in a real page. */
const REEL_MS = 6000;

/**
 * The reel playing: the story owns the clock (as a player would), passes the share of the playing tab and hands over to the next tab at the
 * end. A press on a tab jumps there. Under reduced motion the story does not auto-advance (a reader who asked for less motion picks a tab),
 * and the Grammar steps the fill instead of easing it.
 */
const PlayingReel = () => {
  const [active, setActive] = useState(0);
  const [share, setShare] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const next = Math.min(1, (now - started) / REEL_MS);
      setShare(next);
      if (next >= 1) {
        setShare(0);
        setActive((index) => (index + 1) % REELS.length);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active]);
  return (
    <div style={{ padding: 16 }}>
      <G.Tabs
        label="Các đoạn phim"
        labelVisibility="always"
        scrollPreviousLabel="Cuộn sang trái"
        scrollNextLabel="Cuộn sang phải"
        selectedKey={REELS[active]?.id ?? 'sales'}
        onSelect={(key) => { setShare(0); setActive(Math.max(0, REELS.findIndex((reel) => reel.id === key))); }}
        items={REELS.map((reel, index) => ({ ...reel, progress: index === active ? share : 0 }))}
      />
      <div style={{ paddingTop: 16 }}><G.Text tone="muted">Đang phát: {REELS[active]?.label}</G.Text></div>
    </div>
  );
};

export const TabsProgressPlaying375: Story = { name: 'Tabs: an auto-advancing reel (375)', ...at('phone375'), render: () => <PlayingReel /> };

/** The same strip in a HorizontalScrollRegion's place: the strip itself is the scroll region (fading edges, page controls) at 360, the playing tab kept in view. */
export const TabsProgressInScrollRegion360: Story = { name: 'Tabs: progress in a scrolling strip (360)', ...at('phone360'), render: () => <PlayingReel /> };

/* ---------------------------------------------------------------- the ghost "more" a bar keeps */

/** A bar's "..." beside the bell: a ghost icon button at 40, never a ring (unchanged, here so the bar stories read as a set). */
export const BarGhostMore375: Story = {
  name: 'TopBar: ghost icon actions (375)',
  ...at('phone375'),
  render: () => (
    <G.TopBar
      position="static"
      brand={<G.Text isStrong>NIVO</G.Text>}
      actions={<G.Cluster gap="inline" align="center" wrap={false}><G.IconButton source={EllipsisGlyph} label="Thêm thao tác" variant="border" /><G.IconButton source={BellGlyph} label="Thông báo" variant="border" /></G.Cluster>}
    />
  ),
};
