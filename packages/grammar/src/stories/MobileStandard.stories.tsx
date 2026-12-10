import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { BookGlyph } from './fixtures.js';

/*
 * THE MOBILE STANDARD (0.64.64, owner 2026-12-10: "chuẩn hóa ux ui cho mobile"). Every story here is drawn at a 360 or a 375 phone with no app CSS
 * and no mobile prop: what it shows is what an app gets by default. Read each with the family toolbar on Core and Offset Pop, light and dark.
 * - Layout primitives: nothing reaches past the right edge, a long unbroken key breaks inside its card.
 * - Auth panel: the centred entry, the sign-in card at the full phone width, the field labels plain text, the eye a link-look icon button
 *   inside the one field box (no segment, no divider; the focus ring rounds the whole box), the language switch a ghost icon button.
 * - Header: the bar's icon actions are ghosts (no ring) at 40.
 * - Table: four columns become the phone list.
 * - Drawer: a side drawer is a full-screen sheet.
 * - Tabs: the strip scrolls, its edges fade and its page controls show; the last tab is never clipped.
 * - Hero and empty state: the main action across the width.
 * - Step progress (Timeline): one round 20 tile per step in its four states.
 */
const meta: Meta = { title: 'Mobile standard' };
export default meta;
type Story = StoryObj;

const VIEWPORTS = {
  phone360: { name: 'Phone 360 x 740', styles: { width: '360px', height: '740px' }, type: 'mobile' },
  phone375: { name: 'Phone 375 x 812', styles: { width: '375px', height: '812px' }, type: 'mobile' },
} as const;

const at = (value: keyof typeof VIEWPORTS) => ({
  parameters: { viewport: { options: VIEWPORTS }, grammar: { bleed: true } },
  globals: { viewport: { value, isRotated: false } },
});

const noop = (): void => undefined;

/** A heroicons outline "language" glyph, as an app passes it to an IconButton. */
const LanguageGlyph = (props: { readonly className?: string }) => (
  <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor" aria-hidden="true" {...props}>
    <path strokeLinecap="round" strokeLinejoin="round" d="m10.5 21 5.25-11.25L21 21m-9-3h7.5M3 5.621a48.474 48.474 0 0 1 6-.371m0 0c1.12 0 2.233.038 3.334.114M9 5.25V3m3.334 2.364C11.176 10.658 7.69 15.08 3 17.502m9.334-12.138c.896.061 1.785.147 2.666.257m-4.589 8.495a18.023 18.023 0 0 1-3.827-5.802" />
  </svg>
);

/** The language menu every entry screen carries: an app passes `variant="border"`, and in a bar the Grammar draws it as a ghost. */
const LanguageSwitch = () => (
  <G.DropdownMenu
    placement="bottom end"
    entries={[{ kind: 'section', id: 'language', label: 'Ngôn ngữ', items: [{ id: 'vi', label: 'Tiếng Việt' }, { id: 'en', label: 'English' }], selection: { mode: 'single', selectedIds: ['vi'], onChange: noop } }]}
    trigger={<G.IconButton source={LanguageGlyph} label="Ngôn ngữ" variant="border" />}
  />
);

/* ---------------------------------------------------------------- layout primitives */

const Primitives = () => (
  <G.Stack gap="section">
    <G.SurfaceCard label="Khoá quản trị của bản cài đặt">
      <G.Stack gap="row">
        <G.Text>Một chuỗi dài không có khoảng trắng tự xuống dòng trong thẻ, không đẩy trang ra ngoài mép phải:</G.Text>
        <G.Text tone="muted">nivo_live_7f3a9c21d84e4b6fa0c5e19b2d7f8a3c6e1b9d04f5a2c7e8b3d6f9a1c4e7b2d5</G.Text>
      </G.Stack>
    </G.SurfaceCard>
    <G.Cluster gap="inline">
      <G.Badge tone="accent">Đang triển khai</G.Badge>
      <G.Badge tone="success">Đã xong 5 bước</G.Badge>
      <G.Badge tone="warning">Chờ migration</G.Badge>
      <G.Badge tone="danger">Một bước lỗi</G.Badge>
    </G.Cluster>
    <G.Grid kind="cards" columns={3}>
      <G.SurfaceCard label="VPS khách hàng A"><G.Text tone="muted">Ubuntu 24.04 · 3,9 GB RAM</G.Text></G.SurfaceCard>
      <G.SurfaceCard label="VPS khách hàng B"><G.Text tone="muted">Ubuntu 22.04 · 7,8 GB RAM</G.Text></G.SurfaceCard>
      <G.SurfaceCard label="VPS khách hàng C"><G.Text tone="muted">Debian 12 · 15,6 GB RAM</G.Text></G.SurfaceCard>
    </G.Grid>
  </G.Stack>
);

export const LayoutPrimitives360: Story = { name: 'Layout primitives (360)', ...at('phone360'), render: () => <div style={{ padding: 16 }}><Primitives /></div> };
export const LayoutPrimitives375: Story = { name: 'Layout primitives (375)', ...at('phone375'), render: () => <div style={{ padding: 16 }}><Primitives /></div> };

/* ---------------------------------------------------------------- auth panel */

const SignIn = ({ invalid = false }: { readonly invalid?: boolean }) => {
  const [name, setName] = useState('');
  const [secret, setSecret] = useState('khoa-quan-tri-rat-dai-1234567890');
  return (
    <G.EntryFrame layout="centred" label="Đăng nhập Launch" identity={<G.Cluster gap="inline" align="center"><G.Text isStrong>NIVO</G.Text><G.Badge tone="accent">Launch</G.Badge></G.Cluster>} tools={<LanguageSwitch />} footer={null}>
      <G.SurfaceCard ariaLabel="Đăng nhập Launch">
        <G.Stack gap="region">
          <G.Stack gap="row">
            <G.Heading level={1}>Đăng nhập Launch</G.Heading>
            <G.Text tone="muted">Dành cho nhân viên NIVO cài và cập nhật NIVO trên VPS của khách.</G.Text>
          </G.Stack>
          <G.Form label="Đăng nhập Launch" onSubmit={noop}>
            <G.Stack gap="row">
              <G.Input id="mobile-operator" name="operator" label="Tên của bạn" placeholder="Ví dụ: Mai Anh" description="Tên này được ghi vào mọi biên bản bàn giao bạn tạo." isRequired value={name} onValueChange={setName} />
              <G.Input
                id="mobile-master-key"
                name="masterKey"
                kind="password"
                label="Khoá quản trị"
                description="Khoá chỉ nằm trong bộ nhớ của trang. Tải lại trang là phải nhập lại."
                revealLabel="Hiện khoá"
                hideLabel="Ẩn khoá"
                isRequired
                value={secret}
                onValueChange={setSecret}
                {...(invalid ? { isInvalid: true, errorMessage: 'Khoá không đúng.' } : {})}
              />
              <G.Button variant="primary" width="fill" type="submit">Đăng nhập</G.Button>
            </G.Stack>
          </G.Form>
        </G.Stack>
      </G.SurfaceCard>
    </G.EntryFrame>
  );
};

export const AuthPanel360: Story = { name: 'Auth panel (360)', ...at('phone360'), render: () => <SignIn /> };
export const AuthPanel375: Story = { name: 'Auth panel (375)', ...at('phone375'), render: () => <SignIn /> };
export const AuthPanelInvalid375: Story = { name: 'Auth panel, wrong key (375)', ...at('phone375'), render: () => <SignIn invalid /> };

/** The secret field's states side by side: rest, revealed, with copy, disabled. Hover, press and keyboard focus are read by pointing and tabbing. */
export const SecretFieldStates: Story = {
  name: 'Secret field: the eye is a link-look icon button inside the box (375)',
  ...at('phone375'),
  render: () => (
    <div style={{ padding: 16 }}>
      <G.Stack gap="section">
        <G.Input id="secret-rest" name="secretRest" kind="password" label="Khoá quản trị" revealLabel="Hiện khoá" hideLabel="Ẩn khoá" defaultValue="khoa-quan-tri-1234" description="Chữ phụ bên dưới mới là muted." />
        <G.Input id="secret-copy" name="secretCopy" kind="password" label="API key" revealLabel="Hiện khoá" hideLabel="Ẩn khoá" isCopyable copyLabel="Sao chép" copiedLabel="Đã sao chép" defaultValue="key_b564bbce026c88a12f034ecfbee4387" />
        <G.Input id="secret-invalid" name="secretInvalid" kind="password" label="Khoá quản trị" revealLabel="Hiện khoá" hideLabel="Ẩn khoá" defaultValue="sai" isInvalid errorMessage="Khoá không đúng." />
        <G.Input id="secret-disabled" name="secretDisabled" kind="password" label="Khoá quản trị" revealLabel="Hiện khoá" hideLabel="Ẩn khoá" defaultValue="khoa-quan-tri-1234" isDisabled />
        <G.Input id="plain-text" name="plainText" label="Tên của bạn" placeholder="Ví dụ: Mai Anh" />
      </G.Stack>
    </div>
  ),
};

/* ---------------------------------------------------------------- header */

export const Header360: Story = {
  name: 'Header: ghost icon actions (360)',
  ...at('phone360'),
  render: () => (
    <G.TopBar
      position="sticky"
      brand={<G.Cluster gap="inline" align="center"><G.Text isStrong>NIVO</G.Text><G.Badge tone="accent">Launch</G.Badge></G.Cluster>}
      actions={
        <G.Cluster gap="inline" align="center" wrap={false}>
          <LanguageSwitch />
          <G.IconButton glyph="more" label="Thêm" variant="border" />
        </G.Cluster>
      }
    />
  ),
};

/* ---------------------------------------------------------------- table */

type Deployment = { readonly id: string; readonly customer: string; readonly host: string; readonly state: string; readonly started: string };
const DEPLOYMENTS: ReadonlyArray<Deployment> = [
  { id: 'd1', customer: 'Công ty TNHH Thương mại Tấn Phát', host: 'vps-01.tanphat.vn', state: 'Đang cài', started: '15:33' },
  { id: 'd2', customer: 'Spa Hiền Mai', host: '103.77.12.4', state: 'Xong', started: 'Hôm qua' },
  { id: 'd3', customer: 'Nhà sách Phương Nam', host: 'vps-hn-02', state: 'Lỗi', started: '08/12' },
];
const DEPLOYMENT_COLUMNS: ReadonlyArray<G.DataTableColumn<Deployment>> = [
  { id: 'customer', label: 'Khách hàng', isRowHeader: true },
  { id: 'host', label: 'Máy' },
  { id: 'state', label: 'Trạng thái' },
  { id: 'started', label: 'Bắt đầu', align: 'end' },
];

export const Table360: Story = {
  name: 'Table: the phone list (360)',
  ...at('phone360'),
  render: () => (
    <div style={{ padding: 16 }}>
      <G.DataTable label="Lượt triển khai" columns={DEPLOYMENT_COLUMNS} rows={DEPLOYMENTS} renderCell={(row, column) => row[column as keyof Deployment]} emptyContent="Chưa có lượt triển khai." />
    </div>
  ),
};

/* ---------------------------------------------------------------- drawer */

export const DrawerSheet375: Story = {
  name: 'Drawer: a full-screen sheet (375)',
  ...at('phone375'),
  parameters: { viewport: { options: VIEWPORTS }, grammar: { bleed: true, minHeight: '812px' } },
  render: () => (
    <G.Drawer title="Chi tiết lượt triển khai" closeLabel="Đóng" placement="right" isOpen onOpenChange={noop} trigger={<G.Button>Mở</G.Button>}>
      <G.Text>Ngăn bên phải phủ hết chiều ngang điện thoại, không để lại dải trang phía sau.</G.Text>
    </G.Drawer>
  ),
};

/* ---------------------------------------------------------------- tabs */

const TAB_ITEMS = [
  { id: 'deployments', label: 'Lượt triển khai' },
  { id: 'licenses', label: 'Giấy phép' },
  { id: 'hosts', label: 'Máy chủ' },
  { id: 'handover', label: 'Biên bản bàn giao' },
  { id: 'settings', label: 'Cài đặt' },
];

const TabStrip = () => {
  const [selected, setSelected] = useState('deployments');
  return (
    <div style={{ padding: 16 }}>
      <G.Tabs label="Bảng điều khiển" labelVisibility="always" scrollPreviousLabel="Cuộn sang trái" scrollNextLabel="Cuộn sang phải" selectedKey={selected} onSelect={setSelected} panelId="mobile-tabs-panel" items={TAB_ITEMS} />
      <div role="tabpanel" id="mobile-tabs-panel" aria-label="Bảng điều khiển" style={{ paddingTop: 8 }}>
        <G.Text>{TAB_ITEMS.find((item) => item.id === selected)?.label}</G.Text>
      </div>
    </div>
  );
};

export const Tabs360: Story = { name: 'Tabs: the strip shows it scrolls (360)', ...at('phone360'), render: () => <TabStrip /> };

/* ---------------------------------------------------------------- hero and empty state */

export const HeroAndEmpty375: Story = {
  name: 'Hero and empty state: full-width main actions (375)',
  ...at('phone375'),
  render: () => (
    <div style={{ padding: 16 }}>
      <G.Stack gap="region">
        <G.Stack gap="row">
          <G.Heading level={1}>Đội ngũ nhân viên AI làm thay việc lặp đi lặp lại</G.Heading>
          <G.Text tone="muted">Chưa đầy một tiếng là có đội ngũ nhân viên AI, không cần biết lập trình.</G.Text>
          <G.Stack gap="inline">
            <G.Button variant="primary" width="fill-narrow">Đăng ký trải nghiệm</G.Button>
            <G.Button width="fill-narrow">Xem câu chuyện thành công</G.Button>
          </G.Stack>
        </G.Stack>
        <G.EmptyNotice message="Chưa có lượt triển khai" description="Tạo lượt đầu tiên để cài NIVO lên VPS của khách." media={{ icon: BookGlyph }} actionLabel="Tạo lượt triển khai" onAction={noop} secondary={{ label: 'Xem hướng dẫn', onPress: noop }} />
      </G.Stack>
    </div>
  ),
};

/* ---------------------------------------------------------------- step progress */

const STEPS: ReadonlyArray<G.TimelineItem> = [
  { id: 'connect', title: 'Kết nối SSH và tải script lên', status: 'done', timeLabel: '15:33', description: '4 giây' },
  { id: 'check', title: 'Kiểm tra máy', status: 'done', description: 'Ubuntu 24.04 · 3,9 GB RAM · 41 GB trống' },
  { id: 'k3s', title: 'Cài k3s và registry', status: 'done', description: 'k3s v1.31.4 · 52 giây' },
  { id: 'helm', title: 'Cài NIVO bằng Helm', status: 'running', isCurrent: true, description: 'Đang kéo image api, web' },
  { id: 'migrate', title: 'Chờ migration và khởi động', status: 'notRun' },
  { id: 'finish', title: 'Hoàn tất, in địa chỉ', status: 'notRun' },
];

const FAILED_STEPS: ReadonlyArray<G.TimelineItem> = [
  { id: 'connect', title: 'Kết nối SSH và tải script lên', status: 'done', timeLabel: '15:33', description: '4 giây' },
  { id: 'check', title: 'Kiểm tra máy', status: 'error', description: 'Máy chỉ còn 2 GB trống, cần ít nhất 20 GB' },
  { id: 'k3s', title: 'Cài k3s và registry', status: 'waiting' },
];

export const StepProgress360: Story = {
  name: 'Step progress: done, running, waiting (360)',
  ...at('phone360'),
  render: () => (
    <div style={{ padding: 16 }}>
      <G.Timeline label="Các bước triển khai" items={STEPS} />
    </div>
  ),
};

export const StepProgressFailed375: Story = {
  name: 'Step progress: a failed step (375)',
  ...at('phone375'),
  render: () => (
    <div style={{ padding: 16 }}>
      <G.Timeline label="Các bước triển khai" items={FAILED_STEPS} />
    </div>
  ),
};

export const StepProgressLoading: Story = {
  name: 'Step progress: loading (375)',
  ...at('phone375'),
  render: () => (
    <div style={{ padding: 16 }}>
      <G.Timeline label="Các bước triển khai" items={STEPS} isLoading />
    </div>
  ),
};
