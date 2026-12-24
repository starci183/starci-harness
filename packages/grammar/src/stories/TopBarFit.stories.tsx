import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { LanguageGlyph } from './fixtures.js';
import { useState } from 'react';
import { MenuGlyph } from './fixtures.js';
import { CaretDownGlyph } from './fixtures.js';
import { SearchGlyph } from './fixtures.js';
import { BellGlyph } from './fixtures.js';

/**
 * TOPBAR-FIT (0.47.5): `TopBar fit` carries a site header's links and actions as data on one line. What does not fit the row's width moves, whole, into the menu opened by the
 * three-line trigger; an action label is never broken over two lines, every control is the 40px step and the header never overflows the page sideways. The DNA laws
 * `DNA-COMMON-CONTROLS-PHONE-40`, `DNA-COMMON-BUTTON-ONE-LINE`, `DNA-COMMON-HEADER-NO-OVERFLOW` and `DNA-COMMON-HEADER-FIT-ONE-LINE` judge these stories at 320, 360 and 390.
 */
const meta: Meta = { title: 'Surfaces/Top bar fit' };
export default meta;
type Story = StoryObj;

const noop = () => undefined;

const NAVIGATION = [
  { id: 'product', label: 'Sản phẩm', href: '/product', isCurrent: true },
  { id: 'pricing', label: 'Bảng giá', href: '/pricing' },
  { id: 'docs', label: 'Tài liệu', href: '/docs' },
  { id: 'customers', label: 'Khách hàng', href: '/customers' },
];

const ACTIONS = [
  { id: 'contact', label: 'Liên hệ bán hàng', href: '/contact' },
  { id: 'login', label: 'Đăng nhập', href: '/login' },
  { id: 'download', label: 'Tải xuống miễn phí', emphasis: 'primary' as const, onPress: noop },
];

const Header = ({ many }: { many: boolean }) => (
  <G.TopBar
    position="static"
    density="compact"
    brand={<G.IdentityLockup title="NIVO" subtitle="Hệ điều hành doanh nghiệp" />}
    fit={{ navigationItems: many ? NAVIGATION : NAVIGATION.slice(0, 2), actionItems: many ? ACTIONS : ACTIONS.slice(1), overflowLabel: 'Menu' }}
  />
);

/** Four links and three actions: at a phone width the row keeps what fits (the primary action last) and the rest sit in the menu. */
export const TopBarFitManyActions: Story = {
  render: () => <Header many />,
};

/** Two links and two actions: short enough that a phone keeps them in the row, or moves only the links. */
export const TopBarFitFewActions: Story = {
  render: () => <Header many={false} />,
};

const VIEWPORTS = {
  phone360: { name: 'Phone 360 x 740', styles: { width: '360px', height: '740px' }, type: 'mobile' },
  phone375: { name: 'Phone 375 x 812', styles: { width: '375px', height: '812px' }, type: 'mobile' },
  phone390: { name: 'Phone 390 x 844', styles: { width: '390px', height: '844px' }, type: 'mobile' },
} as const;

const at = (value: keyof typeof VIEWPORTS) => ({
  parameters: { viewport: { options: VIEWPORTS }, grammar: { bleed: true } },
  globals: { viewport: { value, isRotated: false } },
});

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
