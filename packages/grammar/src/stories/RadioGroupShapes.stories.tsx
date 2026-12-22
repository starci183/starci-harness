import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/**
 * A choice is drawn from WHAT is chosen: things seen (`preview`), colours (`color`), amounts (`detail`), options with a sentence
 * (`description`) and two or three short words. Every one is one radio group (arrow keys move and select, Tab leaves it).
 */
const meta: Meta = { title: 'Forms/RadioGroup shapes', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** A small picture of a screen in a theme, the app's own drawing handed in as `preview`. */
const screen = (ground: string, line: string, card: string, half?: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="230" height="104" viewBox="0 0 230 104" preserveAspectRatio="none">` +
      `<rect width="230" height="104" fill="${ground}"/>` +
      (half === undefined ? '' : `<path d="M140 0H230V104H92z" fill="${half}"/>`) +
      `<rect x="12" y="12" width="120" height="8" rx="4" fill="${line}"/>` +
      (card === '' ? '' : `<rect x="12" y="30" width="206" height="34" rx="8" fill="${card}"/>`) +
      `<rect x="12" y="76" width="42" height="16" rx="8" fill="#e11d48"/></svg>`,
  )}`;
const picture = (src: string) => <img src={src} alt="" />;

const THEMES: readonly G.RadioOption[] = [
  { value: 'light', label: 'Sáng', preview: picture(screen('#f1f1f3', '#d4d4d8', '#ffffff')) },
  { value: 'dark', label: 'Tối', preview: picture(screen('#18181b', '#52525b', '#2c2c30')) },
  { value: 'system', label: 'Theo máy', preview: picture(screen('#f1f1f3', '#d4d4d8', '', '#18181b')) },
];

const COLORS: readonly G.RadioOption[] = [
  ['#e11d48', 'Đỏ hồng'], ['#ea580c', 'Cam'], ['#ca8a04', 'Vàng'], ['#0a8f63', 'Xanh lá'], ['#0369a1', 'Xanh biển'], ['#4f46e5', 'Chàm'], ['#18181b', 'Đen'],
].map(([color, label]) => ({ value: color as string, label: label as string, color: color as string }));

const AMOUNTS: readonly G.RadioOption[] = [
  ['10K', '100.000đ'], ['40K', '400.000đ'], ['80K', '800.000đ'], ['120K', '1.200.000đ'], ['230K', '2.300.000đ'], ['450K', '4.500.000đ'], ['700K', '7.000.000đ'], ['1,3 triệu', '13.000.000đ'],
].map(([label, detail]) => ({ value: label as string, label: label as string, detail: detail as string }));

const PAYMENT: readonly G.RadioOption[] = [
  { value: 'key', label: 'Khoá riêng của bạn', description: 'Nhà cung cấp tính tiền thẳng' },
  { value: 'plan', label: 'Gói đăng ký của bạn', description: 'Hết lượt thì kết nối từ chối' },
  { value: 'credit', label: 'Credit NIVO', description: 'Trả bằng số dư trong ví', disabledReason: 'Cần thêm tài khoản NIVO trước' },
];

const SEND: readonly G.RadioOption[] = [{ value: 'turn', label: 'Lần lượt' }, { value: 'all', label: 'Gửi tất cả' }];

export const Seen: Story = {
  render: () => (
    <G.SurfaceCard>
      <G.Stack gap="section">
        <G.RadioGroup label="Giao diện mặc định" defaultValue="system" options={THEMES} />
        <G.RadioGroup label="Màu chính" defaultValue="#e11d48" options={COLORS} ownColor={{ label: 'Màu riêng' }} />
        <G.RadioGroup label="Màu riêng đang chọn" defaultValue="#7c3aed" options={COLORS.slice(0, 3)} ownColor={{ label: 'Màu riêng' }} />
      </G.Stack>
    </G.SurfaceCard>
  ),
};

export const Amounts: Story = {
  render: () => (
    <G.SurfaceCard>
      <G.RadioGroup label="Nạp credit" defaultValue="40K" options={AMOUNTS} />
    </G.SurfaceCard>
  ),
};

export const Sentences: Story = {
  render: () => (
    <G.SurfaceCard>
      <G.Stack gap="section">
        <G.RadioGroup label="Cách trả tiền" defaultValue="key" options={PAYMENT} />
        <G.RadioGroup label="Cách chọn kết nối" defaultValue="turn" options={SEND} />
        <G.RadioGroup
          label="Ai được dùng trợ lý"
          errorMessage="Chọn ít nhất một người trước khi lưu."
          options={[
            { value: 'team', label: 'Cả đội', description: 'Mọi thành viên đều dùng được.' },
            { value: 'some', label: 'Người được chọn', description: 'Chỉ những người bạn thêm.', reveal: <G.Input id="people" name="people" label="Thêm người" /> },
          ]}
          defaultValue="some"
        />
      </G.Stack>
    </G.SurfaceCard>
  ),
};

/** The group disabled, long words, and the loading box of each shape. */
export const StatesAndLoading: Story = {
  render: () => (
    <G.SurfaceCard>
      <G.Stack gap="section">
        <G.RadioGroup label="Đã khoá" isDisabled defaultValue="turn" options={SEND} />
        <G.RadioGroup label="Chữ dài" defaultValue="a" options={[{ value: 'a', label: 'Tự động hoàn toàn' }, { value: 'b', label: 'Hỏi ý kiến trước' }, { value: 'c', label: 'Không bao giờ' }]} />
        <G.RadioGroup label="Đang tải giao diện" isLoading options={THEMES} />
        <G.RadioGroup label="Đang tải thẻ" isLoading options={PAYMENT.slice(0, 2)} />
        <G.RadioGroup label="Đang tải nút gạt" isLoading options={SEND} />
      </G.Stack>
    </G.SurfaceCard>
  ),
};
