import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/CodeBlock', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const SAMPLE_CODE = [
  'export const totalOf = (prices: readonly number[]): number =>',
  '  prices.reduce((sum, item) => sum + item, 0)',
].join('\n');

const Scene = () => (
  <G.Stack gap="section">
    <G.CodeBlock
      language="ts"
      path="src/rules/pricing.ts"
      code={SAMPLE_CODE}
      highlightLines={[2]}
      note="Tổng tiền luôn được tính từ danh sách giá đã xác nhận."
    />
    <G.CodeBlock
      language="ts"
      path="src/rules/pricing.ts"
      diff={[
        { kind: 'same', text: 'export const totalOf = (prices: readonly number[]): number =>' },
        { kind: 'del', text: '  prices.reduce((sum, item) => sum + item)' },
        { kind: 'add', text: '  prices.reduce((sum, item) => sum + item, 0)' },
      ]}
    />
  </G.Stack>
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };
