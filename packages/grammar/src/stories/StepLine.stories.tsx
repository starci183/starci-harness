import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/** One line and one set of marks under `Timeline` and `Stepper`: what one shows, the other shows alike. */
const meta: Meta = { title: 'Catalog/Step line', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const ENTRIES: ReadonlyArray<G.TimelineItem> = [
  { id: 'a', title: 'Xem đơn hàng', timeLabel: '2 giây', status: 'done' },
  { id: 'b', title: 'Gửi tin thử', timeLabel: 'Kênh từ chối', status: 'error' },
  { id: 'c', title: 'Xem kiến thức', status: 'running' },
  { id: 'd', title: 'Soạn việc xin duyệt', status: 'notRun' },
  { id: 'e', title: 'Báo lại', status: 'notRun' },
];
const STEPS: ReadonlyArray<G.StepperStep> = [
  { id: 'a', label: 'Xem đơn hàng', description: '2 giây', state: 'complete' },
  { id: 'b', label: 'Gửi tin thử', description: 'Kênh từ chối', state: 'error' },
  { id: 'c', label: 'Xem kiến thức', state: 'running' },
  { id: 'd', label: 'Soạn việc xin duyệt', state: 'upcoming' },
  { id: 'e', label: 'Báo lại', state: 'upcoming' },
];
const FORM: ReadonlyArray<G.StepperStep> = [{ id: 'plan', label: 'Chọn gói' }, { id: 'info', label: 'Thông tin' }, { id: 'pay', label: 'Thanh toán' }, { id: 'done', label: 'Thiết lập' }];

const Scene = () => (
  <G.Stack gap="section">
    <G.Grid kind="cards" columns={3}>
      <G.SurfaceCard><G.Timeline label="Run" items={ENTRIES} /></G.SurfaceCard>
      <G.SurfaceCard><G.Stepper label="Symbols" orientation="vertical" marks="symbol" steps={STEPS} currentStepId="c" /></G.SurfaceCard>
      <G.SurfaceCard><G.Stepper label="Numbers" orientation="vertical" steps={STEPS} currentStepId="c" /></G.SurfaceCard>
    </G.Grid>
    <G.SurfaceCard><G.Stepper label="Form, pressed" orientation="vertical" steps={FORM} currentStepId="pay" onStepSelect={() => undefined} /></G.SurfaceCard>
    <G.SurfaceCard><G.Stepper label="Form" steps={FORM} currentStepId="pay" onStepSelect={() => undefined} /></G.SurfaceCard>
    <G.SurfaceCard><G.Stepper label="Form, a failure" steps={FORM.map((step) => (step.id === 'info' ? { ...step, state: 'error' as const } : step.id === 'pay' ? { ...step, state: 'paused' as const } : step))} currentStepId="pay" /></G.SurfaceCard>
    <G.SurfaceCard><G.Stepper label="Form, small" size="dense" steps={FORM} currentStepId="pay" /></G.SurfaceCard>
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPop: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
