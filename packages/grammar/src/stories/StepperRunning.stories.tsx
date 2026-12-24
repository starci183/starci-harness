import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

/** A running step among symbol marks. */
const meta: Meta = { title: 'Navigation & Data/Stepper running' };
export default meta;
type Story = StoryObj;

export const RunningSymbol: Story = {
  render: () => (
    <G.Stepper
      label="Đơn DH0123"
      orientation="vertical"
      marks="symbol"
      currentStepId="can"
      steps={[{ id: 'dat', label: 'Đặt hàng', state: 'complete' }, { id: 'can', label: 'Cân cá', state: 'running' }, { id: 'giao', label: 'Giao hàng', state: 'upcoming' }]}
    />
  ),
};
