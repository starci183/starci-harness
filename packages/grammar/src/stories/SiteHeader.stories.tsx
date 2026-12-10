import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import * as G from '../common/index.js';
import { BookGlyph, ChartGlyph, GroupGlyph, HomeGlyph, LanguageGlyph, SettingsGlyph, StarGlyph, UserGlyph } from './fixtures.js';

/*
 * THE SITE HEADER (0.64.65, lane h-grammar-mobile-2): the header of a public marketing site, with mega menus and a phone sheet. The data
 * below is shaped like NIVO's landing header (D:/Repositories/nivoos-lite/fe/apps/landing, `SiteHeader`, `SiteMegaMenu`, `SiteMobileMenu`):
 * five entries (four open a mega menu, "Bảng giá" is a page), the language globe, "Đăng nhập" and the one primary "Bắt đầu với NIVO".
 * NIVO needs the full layout from 1280 (`wideFrom="xl"`): at 1024 its five entries and two actions ran past the window.
 * - Wide (1280): the row, then a menu opened by a press (a hover opens it after 120ms), its caret turned up, the page dimmed under it.
 * - 1024 with `wideFrom="xl"`: still the phone layout.
 * - Phone (375): the logo, the ghost globe, the short primary and the ghost menu button; the sheet with its two levels.
 * The globe is passed as `IconButton variant="border"`, as an app writes it; the header draws it as a ghost (no ring).
 */
const meta: Meta = { title: 'Compositions/Site header (0.64.65)' };
export default meta;
type Story = StoryObj;

const VIEWPORTS = {
  phone375: { name: 'Phone 375 x 812', styles: { width: '375px', height: '812px' }, type: 'mobile' },
  tablet1024: { name: 'Tablet 1024 x 768', styles: { width: '1024px', height: '768px' }, type: 'tablet' },
  desktop1280: { name: 'Desktop 1280 x 800', styles: { width: '1280px', height: '800px' }, type: 'desktop' },
} as const;

const at = (value: keyof typeof VIEWPORTS) => ({
  parameters: { viewport: { options: VIEWPORTS }, grammar: { bleed: true, minHeight: '760px' } },
  globals: { viewport: { value, isRotated: false } },
});

/** A neutral word mark standing in for the app's logo (the app passes its own, usually a link home). */
const Brand = () => <G.Link href="#home" variant="plain">NIVO</G.Link>;

/** The language menu as an app passes it: a border IconButton; inside the header it is drawn as a ghost. */
const Globe = () => (
  <G.DropdownMenu
    placement="bottom end"
    entries={[{ kind: 'section', id: 'language', label: 'Ngôn ngữ', items: [{ id: 'vi', label: 'Tiếng Việt' }, { id: 'en', label: 'English' }], selection: { mode: 'single', selectedIds: ['vi'], onChange: () => undefined } }]}
    trigger={<G.IconButton source={LanguageGlyph} label="Ngôn ngữ" variant="border" />}
  />
);

/** A placeholder thumbnail for a column of examples (the app passes its own `Image`). */
const Thumb = () => <div style={{ aspectRatio: '4 / 3', background: 'var(--surface-secondary)' }} />;

const ENTRIES: ReadonlyArray<G.SiteHeaderEntry> = [
  {
    id: 'solutions',
    label: 'Giải pháp',
    isCurrent: true,
    menu: {
      intro: 'Đội ngũ nhân viên AI cho từng phần việc của doanh nghiệp.',
      columns: [
        {
          id: 'by-work',
          heading: 'Theo phần việc',
          isWide: true,
          items: [
            { id: 'sales', title: 'Bán hàng', description: 'Trả lời khách, báo giá, chốt đơn.', href: '#sales', icon: ChartGlyph },
            { id: 'care', title: 'Chăm sóc khách', description: 'Hỏi thăm sau mua, đổi trả.', href: '#care', icon: GroupGlyph },
            { id: 'operations', title: 'Vận hành', description: 'Nhập hàng, tồn kho, giao hàng.', href: '#operations', icon: SettingsGlyph },
            { id: 'books', title: 'Tiền và sổ sách', description: 'Thu chi, công nợ, báo cáo.', href: '#books', icon: BookGlyph },
          ],
        },
        {
          id: 'by-trade',
          heading: 'Theo ngành',
          items: [
            { id: 'spa', title: 'Spa và làm đẹp', description: 'Lịch hẹn, nhắc khách quay lại.', href: '#spa', media: <Thumb /> },
            { id: 'retail', title: 'Cửa hàng bán lẻ', description: 'Đơn hàng từ mọi kênh.', href: '#retail', media: <Thumb /> },
          ],
        },
      ],
      feature: {
        heading: 'Câu chuyện thành công',
        media: <div style={{ aspectRatio: '16 / 9', background: 'var(--surface-secondary)' }} />,
        status: <G.Badge tone="success">Đang chạy</G.Badge>,
        title: 'Một cửa hàng tăng 20% doanh thu sau bốn tháng',
        description: 'Đội ngũ nhân viên AI trả lời khách cả ngày lẫn đêm.',
        action: { label: 'Đọc câu chuyện', href: '#story' },
      },
      overview: { label: 'Xem tất cả giải pháp', href: '#solutions' },
      hint: 'Esc để đóng',
    },
  },
  {
    id: 'product',
    label: 'Sản phẩm',
    menu: {
      columns: [
        { id: 'parts', heading: 'Các phần', items: [
          { id: 'office', title: 'Office', description: 'Nơi việc chờ bạn duyệt.', href: '#office', icon: HomeGlyph },
          { id: 'flows', title: 'Luồng việc', description: 'Việc chạy tự động từng bước.', href: '#flows', icon: ChartGlyph },
          { id: 'brain', title: 'Kiến thức', description: 'Điều đội ngũ biết về cửa hàng.', href: '#brain', icon: BookGlyph },
        ] },
      ],
      overview: { label: 'Xem sản phẩm', href: '#product' },
    },
  },
  {
    id: 'customers',
    label: 'Khách hàng',
    menu: {
      columns: [{ id: 'stories', heading: 'Câu chuyện', items: [{ id: 'tandung', title: 'Một nhà phân phối', description: 'Bốn tháng với đội ngũ nhân viên AI.', href: '#tandung', icon: StarGlyph }] }],
      feature: { heading: 'Bắt đầu', title: 'Thử với cửa hàng của bạn', action: { label: 'Đăng ký trải nghiệm', href: '#start', look: 'primary' } },
    },
  },
  {
    id: 'company',
    label: 'Doanh nghiệp',
    menu: { columns: [{ id: 'about', heading: 'Về chúng tôi', items: [{ id: 'team', title: 'Đội ngũ', href: '#team', icon: UserGlyph }] }] },
  },
  { id: 'pricing', label: 'Bảng giá', href: '#pricing' },
];

const Header = ({ wideFrom = 'xl' }: { readonly wideFrom?: G.SiteHeaderBreakpoint }) => (
  <G.SiteHeader
    label="Đầu trang"
    navigationLabel="Điều hướng chính"
    brand={<Brand />}
    entries={ENTRIES}
    tools={<Globe />}
    secondary={{ label: 'Đăng nhập', href: '#login' }}
    primary={{ label: 'Bắt đầu với NIVO', shortLabel: 'Bắt đầu', href: '#start' }}
    phoneMenu={{ openLabel: 'Mở menu', closeLabel: 'Đóng menu', title: 'Menu', backLabel: 'Quay lại' }}
    wideFrom={wideFrom}
  />
);

/** A page under the header, so the sticky ground, the dim layer and the shrink on scroll have something to stand on. */
const Page = ({ wideFrom }: { readonly wideFrom?: G.SiteHeaderBreakpoint }) => (
  <div>
    <Header {...(wideFrom === undefined ? {} : { wideFrom })} />
    <div style={{ padding: 24 }}>
      <G.Stack gap="section">
        {Array.from({ length: 6 }, (_, index) => <G.Text key={index}>Đoạn {index + 1} của trang chủ: nội dung đứng dưới đầu trang dính.</G.Text>)}
      </G.Stack>
    </div>
  </div>
);

/** 1280, `wideFrom="xl"`: the full row, entries at 40, the ghost globe, "Đăng nhập" and the primary. */
export const Wide1280: Story = { name: 'Wide (1280)', ...at('desktop1280'), render: () => <Page wideFrom="xl" /> };

/** 1280: "Giải pháp" pressed: its panel spans the window under the row, the caret turned up, the page dimmed. */
export const WideMenuOpen1280: Story = {
  name: 'Wide: a mega menu open (1280)',
  ...at('desktop1280'),
  render: () => <Page wideFrom="xl" />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(await page.findByRole('button', { name: 'Giải pháp' }));
  },
};

/** 1024 with `wideFrom="xl"`: the phone layout still (NIVO's entries do not fit 1024). With the default `lg` it would be the full row. */
export const Tablet1024Xl: Story = { name: 'wideFrom xl at 1024: the phone layout', ...at('tablet1024'), render: () => <Page wideFrom="xl" /> };
export const Tablet1024Lg: Story = { name: 'wideFrom lg at 1024: the full layout', ...at('tablet1024'), render: () => <Page wideFrom="lg" /> };

/** 375: the logo, the ghost globe, "Bắt đầu" and the ghost menu button, one line. */
export const Phone375: Story = { name: 'Phone (375)', ...at('phone375'), render: () => <Page /> };

/** 375: the sheet open on its first level (the entries, then the primary and "Đăng nhập" across the width). */
export const PhoneSheet375: Story = {
  name: 'Phone: the sheet (375)',
  ...at('phone375'),
  render: () => <Page />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(await page.findByRole('button', { name: 'Mở menu' }));
  },
};

/** 375: the second level of "Giải pháp": back, each column as a list, the feature's link and the overview. */
export const PhoneSheetLevel375: Story = {
  name: 'Phone: the sheet, second level (375)',
  ...at('phone375'),
  render: () => <Page />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(await page.findByRole('button', { name: 'Mở menu' }));
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByRole('button', { name: 'Giải pháp' }));
  },
};
