import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { CheckBar } from '../offset-pop/index.js';

const meta: Meta = { title: 'Offset Pop/CheckBar', parameters: { grammar: { bleed: false } } };
export default meta;
type Story = StoryObj;

const noop = () => undefined;

/** Every status, and the graded answers a question screen draws above the bar. */
const Panel = () => (
  <G.Stack gap="section">
    <G.RadioGroup
      label="Đoạn lệnh này in ra gì?" // What does this code print?
      value="a"
      options={[{ value: 'a', label: '1' }, { value: 'b', label: '3' }, { value: 'c', label: 'Báo lỗi IndexError' }]}
      result={{ answer: 'b', labels: { right: 'Đúng', wrong: 'Sai', answer: 'Đáp án đúng' } }}
    />
    <CheckBar status="idle" actionLabel="Chọn một đáp án" onAction={noop} />
    <CheckBar status="ready" actionLabel="Kiểm tra" onAction={noop} />
    <CheckBar status="checking" actionLabel="Đang chấm" onAction={noop} />
    <CheckBar status="right" title="Chuẩn rồi!" message="so[-1] là phần tử cuối cùng." actionLabel="Tiếp tục" onAction={noop} />
    <CheckBar status="wrong" title="Gần được rồi" message="Số âm đếm từ cuối: so[-1] là 3." actionLabel="Tiếp tục" onAction={noop} />
  </G.Stack>
);

export const States: Story = { name: 'States', globals: { grammarFamily: 'offset-pop', grammarPalette: 'family' }, render: () => <Panel /> };
export const StatesDark: Story = { name: 'States · dark', globals: { grammarFamily: 'offset-pop', grammarPalette: 'family', grammarTheme: 'dark' }, render: () => <Panel /> };
