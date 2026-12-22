import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../offset-pop/index.js';

/**
 * JOURNEY (Offset Pop): where the reader is, as a road or as a strip in a card. The same group carries the family's repaint of
 * Progress and Timeline. Every state, under `OffsetPopGrammarRoot`. The copy on screen is Vietnamese; the English of each line is in
 * the comment beside it.
 */
const meta: Meta = {
  title: 'Offset Pop/Journey',
  decorators: [(Story) => <G.OffsetPopGrammarRoot><Story /></G.OffsetPopGrammarRoot>],
};
export default meta;
type Story = StoryObj;

const noop = () => undefined;

/* Stop 3 of 4 · Done · You are here · In progress · Not yet · Failed · Paused · Locked */
const LABELS: G.JourneyLabels = {
  complete: 'đã xong', current: 'đang ở đây', running: 'đang làm', upcoming: 'chưa tới',
  error: 'bị lỗi', paused: 'đang tạm dừng', locked: 'chưa mở', position: 'Chặng {current} trên {total}',
};

/* An order: choose the course, check the cart, pay, open the first lesson. */
const order = (third: Partial<G.JourneyProps['steps'][number]> = {}) => [
  { id: 'a', label: 'Chọn khoá học', meta: '09:02' },
  { id: 'b', label: 'Kiểm tra giỏ hàng', meta: '09:05' },
  {
    id: 'c', label: 'Thanh toán 4.500.000đ', description: 'Chuyển khoản tới Vietcombank',
    action: <G.Button variant="primary" width="fill" onPress={noop}>Tôi đã chuyển khoản</G.Button>, ...third,
  },
  { id: 'd', label: 'Mở bài học đầu tiên' },
];

const card = (children: React.ReactNode) => <G.SurfaceCard>{children}</G.SurfaceCard>;
const road = (third: Partial<G.JourneyProps['steps'][number]> = {}, extra: Partial<G.JourneyProps> = {}) => (
  // Order progress
  <G.Journey label="Tiến độ đơn hàng" labels={LABELS} steps={order(third)} currentStepId="c" {...extra} />
);

export const Road: Story = { render: () => road() };
export const Running: Story = { render: () => road({ state: 'running', description: 'Đang đối soát, chừng một phút.', action: undefined }) };
export const Failed: Story = { render: () => road({ state: 'error', description: 'Ngân hàng chưa báo nhận tiền. Chưa bị trừ lần nào.', action: <G.Button width="fill" onPress={noop}>Thử lại</G.Button> }) };
export const Paused: Story = { render: () => road({ state: 'paused', description: 'Chờ chủ lớp duyệt, tự chạy tiếp.', action: undefined }) };
export const Finished: Story = { render: () => road({ state: 'complete', action: undefined }) };
export const Loading: Story = { render: () => road({}, { isLoading: true }) };
/** About money: the pawn only stands, whatever the state. */
export const PlainMoney: Story = { render: () => road({ state: 'error', description: 'Ngân hàng chưa báo nhận tiền.' }, { tone: 'plain' }) };

const LESSONS = [
  'Biến và kiểu', 'Câu điều kiện', 'Vòng lặp while', 'Vòng lặp for', 'Hàm và tham số', 'Danh sách',
  'Làm bài kiểm tra xếp lớp để chọn đúng lộ trình', 'Từ điển', 'Tệp tin', 'Dự án cuối khoá',
];

const Path = () => {
  const [at, setAt] = useState(3);
  const [open, setOpen] = useState('l3');
  return (
    <G.Stack gap="section">
      <G.Journey
        label="Lộ trình Python cơ bản" // Python basics path
        labels={LABELS}
        currentStepId={open}
        onStepSelect={setOpen}
        steps={LESSONS.map((label, index): G.JourneyProps['steps'][number] => {
          const id = `l${index}`;
          if (id === open) {
            return { id, label, description: '5 câu, khoảng 3 phút', action: <G.Button variant="primary" width="fill" onPress={() => { setAt(at + 1); setOpen(`l${at + 1}`); }}>Bắt đầu</G.Button> };
          }
          if (index < at) return { id, label, state: 'complete' };
          return { id, label, state: 'upcoming', isDisabled: index > at };
        })}
      />
    </G.Stack>
  );
};
/** A learning path longer than seven stops scrolls to the current one; a passed stop opens again. */
export const LearningPath: Story = { render: () => <Path /> };

const Advancing = () => {
  const [at, setAt] = useState(1);
  return (
    <G.Stack gap="section">
      <G.Journey label="Đăng ký" labels={LABELS} currentStepId={['a', 'b', 'c', 'd'][at] ?? 'd'} steps={order()} />
      {/* Next stop · Start again */}
      <G.Button onPress={() => setAt((at + 1) % 4)}>{at === 3 ? 'Làm lại' : 'Bước tiếp'}</G.Button>
    </G.Stack>
  );
};
/** The pawn jumps once to the next stop, then the stop it left is stamped. */
export const Hop: Story = { render: () => <Advancing /> };

const strip = (n: number, at: number, state?: 'running' | 'error' | 'paused', isSelectable = false) => (
  <G.Journey
    kind="strip"
    label="Đơn #2041" // Order #2041
    labels={LABELS}
    currentStepId={`s${at}`}
    {...(isSelectable ? { onStepSelect: noop } : {})}
    steps={Array.from({ length: n }, (_, index) => ({
      id: `s${index}`,
      label: index === at ? 'Đang đóng gói hàng' : `Chặng ${index + 1}`,
      ...(index === at && state !== undefined ? { state } : {}),
    }))}
  />
);
export const Strip: Story = {
  render: () => (
    <G.Stack gap="section">
      {card(strip(4, 2))}
      {card(strip(3, 1, 'running'))}
      {card(strip(5, 2, 'error'))}
      {card(strip(4, 2, 'paused', true))}
      {card(strip(4, 2, undefined, false))}
      <div style={{ inlineSize: '12rem' }}>{card(strip(7, 4, 'error'))}</div>
      {card(<G.Journey kind="strip" label="Đơn #2041" steps={order()} currentStepId="c" isLoading />)}
    </G.Stack>
  ),
};

/** The family's Progress: an ink tube, beads for steps, a belt while nothing can be measured. */
export const ProgressBars: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Progress label="Khoá TypeScript cơ bản" value={56} />
      <G.Progress label="Chưa bắt đầu" value={0} />
      <G.Progress label="Xong" value={100} tone="success" />
      <G.Progress label="Câu 3 trên 7" steps={{ total: 7, completed: 3 }} />
      <G.Progress label="Đang tải bài học" isIndeterminate />
      <G.Progress label="Đang tải" isLoading />
    </G.Stack>
  ),
};

/* Order log */
const LOG: ReadonlyArray<G.TimelineItem> = [
  { id: '1', title: 'Đã đặt đơn', timeLabel: '09:02', description: '1 khoá học', status: 'done' },
  { id: '2', title: 'Đã nhận chuyển khoản', timeLabel: '09:05', description: '4.500.000đ', status: 'done' },
  { id: '3', title: 'Bỏ qua mã giảm giá', timeLabel: '09:05', status: 'skipped' },
  { id: '4', title: 'Chưa gửi được email hoá đơn', timeLabel: '09:06', description: 'Địa chỉ thư bị đầy', status: 'error', state: 'negative', isAttention: true },
  { id: '5', title: 'Đang mở khoá tài khoản', timeLabel: 'Bắt đầu 09:07', status: 'running', isCurrent: true },
  { id: '6', title: 'Chờ chủ lớp duyệt', status: 'waiting' },
  { id: '7', title: 'Bài học đầu tiên', status: 'notRun' },
];
export const Log: Story = { render: () => card(<G.Timeline label="Nhật ký đơn hàng" items={LOG} />) };
export const LogLoading: Story = { render: () => card(<G.Timeline label="Nhật ký đơn hàng" items={LOG.slice(0, 3)} isLoading />) };

/* Where Common composites draw Core's Stepper or numbered tiles themselves: they wear the family's marks. */
const WIZARD_STEPS = [
  { id: 'a', label: 'Khoá học', content: <G.Text>Chọn khoá học muốn đặt.</G.Text> }, // Course · Choose the course to book.
  { id: 'b', label: 'Giỏ hàng', content: <G.Text>Kiểm tra giỏ hàng.</G.Text> }, // Cart · Check the cart.
  { id: 'c', label: 'Thanh toán', content: <G.Text>Chuyển khoản tới Vietcombank.</G.Text> }, // Payment · Transfer to the bank.
];
/* Sign-up · Back · Continue · Finish */
const WIZARD_LABELS = { progress: 'Đăng ký', back: 'Quay lại', next: 'Tiếp tục', finish: 'Hoàn tất' };
export const ComposedElsewhere: Story = {
  render: () => (
    <G.Stack gap="section">
      <G.Wizard label="Đăng ký" labels={WIZARD_LABELS} steps={WIZARD_STEPS} activeStepId="b" />
      <G.Wizard label="Đăng ký lại" labels={WIZARD_LABELS} steps={WIZARD_STEPS} activeStepId="b" allowStepSelect />
      {/* A course in three stages */}
      <G.StepSequence label="Ba chặng của khoá học" steps={[{ id: '1', title: 'Học', description: 'Xem bài' }, { id: '2', title: 'Làm', description: 'Giải bài tập' }, { id: '3', title: 'Ôn', description: 'Nhắc lại' }]} />
    </G.Stack>
  ),
};
