import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/GradedChoice', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Scene = () => (
  <G.GradedChoice
    label="Khi khách yêu cầu hoàn tiền đơn đã giao, bước đầu tiên là gì?"
    defaultPicks={['verify']}
    options={[
      {
        id: 'refund',
        label: 'Chuyển khoản hoàn tiền ngay lập tức',
        isCorrect: false,
        explanation: 'Cần kiểm tra tình trạng đơn và bằng chứng nhận hàng trước khi duyệt hoàn.',
      },
      {
        id: 'verify',
        label: 'Kiểm tra mã đơn và chính sách đổi trả áp dụng',
        isCorrect: true,
        explanation: 'Chính xác: đối chiếu mã đơn giúp xác định điều kiện hoàn tiền đúng quy trình.',
      },
    ]}
  />
);

export const CoreLight: Story = { globals: { grammarFamily: 'core', grammarTheme: 'light' }, render: () => <Scene /> };
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Scene /> };
export const OffsetPopLight: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'light' }, render: () => <Scene /> };
export const OffsetPopDark: Story = { globals: { grammarFamily: 'offset-pop', grammarTheme: 'dark' }, render: () => <Scene /> };

const words = ['that', 'which', 'where', 'who'].map((id) => ({ id, label: id }));
const verdictLabels = { grading: 'Đã chọn', correct: 'Đúng', wrong: 'Chưa đúng' };
const noop = () => undefined;

/** One question with one try, from open to closed, and locked while no answer can be taken: every answer stays where it was. */
export const OneTry: Story = {
  render: () => (
    <G.Grid kind="cards" columns={2} gap="card">
      <G.GradedChoice grading="server" label="Đang mở" options={words} verdicts={{}} labels={verdictLabels} onPick={noop} />
      <G.GradedChoice grading="server" label="Đã chọn, chờ bên kia" options={words} verdicts={{}} pendingId="which" labels={verdictLabels} onPick={noop} />
      <G.GradedChoice grading="server" label="Đang nối lại" options={words} verdicts={{}} labels={verdictLabels} isDisabled onPick={noop} />
      <G.GradedChoice grading="server" label="Đáp án là which" options={words} verdicts={{ which: { state: 'correct' }, that: { state: 'wrong' } }} labels={verdictLabels} onPick={noop} />
    </G.Grid>
  ),
};
