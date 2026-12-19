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

const Scene = () => (
  <G.Stack gap="section">
    <G.Stepper label="Onboarding progress" steps={STEPS} currentStepId="rules" />
    <G.Stepper label="Mobile onboarding" kind="bar" steps={STEPS} currentStepId="rules" />
    <G.Stepper label="Loading stepper" steps={STEPS} currentStepId="rules" isLoading />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
