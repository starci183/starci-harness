import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Stepper', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const STEPS: ReadonlyArray<G.StepperStep> = [
  { id: 'connect', label: 'Kết nối kênh', description: 'Chọn Zalo hoặc Facebook' },
  { id: 'rules', label: 'Thiết lập quy tắc', description: 'Phân loại đơn hàng tự động' },
  { id: 'launch', label: 'Bật vận hành', description: 'Theo dõi kết quả trực tiếp' },
];

const PAY: ReadonlyArray<G.StepperStep> = [
  { id: 'plan', label: 'Cấu hình', meta: '09:02' },
  { id: 'cart', label: 'Giỏ hàng', meta: '09:05' },
  { id: 'pay', label: 'Thanh toán 4.500.000đ', description: 'Chuyển khoản tới Vietcombank', action: <G.Button>Tôi đã chuyển khoản</G.Button> },
  { id: 'setup', label: 'Thiết lập' },
];
const withPay = (change: Partial<G.StepperStep>): ReadonlyArray<G.StepperStep> => PAY.map((step) => (step.id === 'pay' ? { ...step, ...change } : step));

/** Number, symbol, both in one flow, the system at work, a failure. */
const MarksScene = () => (
  <G.Stack gap="section">
    <G.Stepper label="Number" orientation="vertical" steps={PAY} currentStepId="pay" />
    <G.Stepper label="Symbol" orientation="vertical" marks="symbol" steps={PAY} currentStepId="pay" />
    <G.Stepper label="Both" steps={withPay({ label: 'Thanh toán', mark: 'symbol' })} currentStepId="pay" />
    <G.Stepper label="Running" steps={withPay({ label: 'Đang đối soát', state: 'running' })} currentStepId="pay" />
    <G.Stepper label="Failed" steps={withPay({ label: 'Đối soát lỗi', state: 'error' })} currentStepId="pay" />
  </G.Stack>
);

const Scene = () => (
  <G.Stack gap="section">
    <G.Stepper label="Onboarding progress" steps={STEPS} currentStepId="rules" />
    <G.Stepper label="Mobile onboarding" kind="bar" steps={STEPS} currentStepId="rules" />
    <G.Stepper label="Loading stepper" steps={STEPS} currentStepId="rules" isLoading />
  </G.Stack>
);

export const MarksCoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <MarksScene /> };
export const MarksCoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <MarksScene /> };
export const MarksOffsetPop: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <MarksScene /> };
export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
