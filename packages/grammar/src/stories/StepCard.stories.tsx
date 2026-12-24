import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState, type ReactNode } from 'react';
import { expect } from 'storybook/test';
import {
  FlowGraph,
  LAYERED_STEP_SPACING,
  STEP_CARD,
  StepCard,
  StepWire,
  WireLegend,
  findOverlaps,
  layoutLayered,
  stepCardHeight,
  type FlowLayout,
  type FlowNode,
  type FlowStatusLabels,
  type GraphEdge,
  type LinkEnds,
  type SizedNode,
  type StepCardActivity,
  type StepCardModeLabels,
  type StepCardRow,
  type StepCardRowTone,
  type StepCardText,
} from '../core/ext/graph/index.js'
import { stepCardFrame } from "../core/ext/graph/stepCardLook.js"
import '../core/ext/graph/styles.css';

/**
 * THE STEP CARD (0.64.2; 0.64.7 the approved canvas: 196 x 96, a kind line over the name, row ports on the right edge, the wire;
 * 0.64.25 one colour: every tile neutral, every wire the one line colour, colour = run state only, and the roomy layered spacing).
 * Every card is 196 x 96 with the step's glyph on the neutral tile (the run state's soft pair with `activity`); the mode badge sits at
 * the bottom-right (auto none, "Hỏi trước" amber, "Studio" purple, "Tự làm" grey). A control step lists its ways out as rows (8px by 12px, a 0.5px seam
 * above each, the first too), each with its hollow dot and its own port on the right edge; during a replay the taken row lights up green, the others fade.
 * The border, the run status on it and the handles are the canvas's: each story draws a plain frame and a dot where the canvas's handle goes.
 * Proof is by reading (GRAMMAR-NO-TESTS): each story names what to look at.
 */
const meta: Meta = { title: 'Graph/Step card (0.64.7)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const MODES: StepCardModeLabels = { ask: 'Hỏi trước', studio: 'Studio', manual: 'Tự làm' };

/** A stand-in for the canvas: the card's border, sized as a canvas sizes it (`stepCardHeight` with the card's own words), and a dot where its handle stands. */
const Frame = ({ rows = 0, text, children }: { readonly rows?: number; readonly text?: StepCardText; readonly children: ReactNode }) => (
  <div {...stepCardFrame(text?.status)} style={{ display: 'flex', boxSizing: 'border-box', inlineSize: STEP_CARD.width, blockSize: stepCardHeight(rows, text), borderRadius: 12, background: 'var(--surface)' }}>{children}</div>
);
const port = () => <span style={{ position: 'absolute', insetBlockStart: '50%', insetInlineEnd: -4, inlineSize: 8, blockSize: 8, borderRadius: 4, background: 'var(--foreground)', transform: 'translateY(-50%)' }} />;
const Row = ({ children }: { readonly children: ReactNode }) => <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, alignItems: 'flex-start' }}>{children}</div>;

/** Look at: the six plain kinds the same size, every glyph on the SAME neutral gray tile (no colour per kind); the badge only on ask, studio and manual. An end is no card: it is the end dot (`StepShape shape="end"`, story `Graph/Step shapes`). */
export const Kinds: Story = {
  render: () => (
    <Row>
      <Frame><StepCard kind="action" title="Gửi tin xác nhận" subtitle="Zalo OA · khách" /></Frame>
      <Frame><StepCard kind="ai" title="Soạn câu trả lời" subtitle="AI · lead-care" mode="studio" modeLabels={MODES} /></Frame>
      <Frame><StepCard kind="wait" title="Chờ khách chuyển cọc" subtitle="tối đa 24 giờ" /></Frame>
      <Frame><StepCard kind="approval" title="Duyệt hoàn cọc" subtitle="Quản lý" mode="ask" modeLabels={MODES} /></Frame>
      <Frame><StepCard kind="code" title="Tính tiền cọc" subtitle="deposit.ts" /></Frame>
      <Frame><StepCard kind="action" title="Gọi lại cho khách" subtitle="Lễ tân" mode="manual" modeLabels={MODES} /></Frame>
    </Row>
  ),
};

const IF: readonly StepCardRow[] = [
  { id: 'yes', label: 'đã chuyển cọc · Gửi xác nhận', tone: 'main' },
  { id: 'no', label: 'còn lại · Gửi nhắc', tone: 'else' },
];
const SWITCH: readonly StepCardRow[] = [
  { id: 'vip', label: '= "vip" · Gọi ngay', tone: 'main' },
  { id: 'late', label: '= "trễ hẹn" · Nhắc lịch', tone: 'warning' },
  { id: 'else', label: 'còn lại · Gửi mẫu chung', tone: 'else' },
];
const LOOP: readonly StepCardRow[] = [
  { id: 'body', label: 'mỗi vòng · Tư vấn tiếp', tone: 'back' },
  { id: 'next', label: 'dừng khi: khách chốt lịch', tone: 'stop' },
  { id: 'exhausted', label: 'hết vòng · Báo quản lý', tone: 'else' },
];
const PARALLEL: readonly StepCardRow[] = [
  { id: 'zalo', label: 'Đăng Zalo', tone: 'branch' },
  { id: 'facebook', label: 'Đăng Facebook', tone: 'branch' },
  { id: 'tiktok', label: 'Đăng TikTok', tone: 'branch' },
];

/** Look at: an if has exactly two rows, a switch three, the last row the "else"; every row's dot is the same gray, and every row has its own port on the right edge. */
export const Branches: Story = {
  render: () => (
    <Row>
      <Frame rows={2}><StepCard kind="branch" title="Đã cọc chưa?" subtitle="Nếu · 2 đường" rows={IF} renderPort={port} /></Frame>
      <Frame rows={3}><StepCard kind="branch" title="Loại khách" subtitle="Rẽ nhánh · 3 đường" rows={SWITCH} renderPort={port} /></Frame>
    </Row>
  ),
};

/** Look at: a loop's three rows and its round in the subtitle; a parallel's one row per branch; every dot gray, no row coloured by its meaning. */
export const LoopAndParallel: Story = {
  render: () => (
    <Row>
      <Frame rows={3}><StepCard kind="loop" title="Vòng tư vấn" subtitle="Lặp · tối đa 5 vòng" rows={LOOP} renderPort={port} /></Frame>
      <Frame rows={3}><StepCard kind="parallel" title="Đăng đa kênh" subtitle="Song song · chờ tất cả" rows={PARALLEL} renderPort={port} /></Frame>
      <Frame><StepCard kind="join" title="Gom kết quả" subtitle="chờ tất cả" /></Frame>
    </Row>
  ),
};

/** Look at: a replay. The taken row lights up green (the run's state), the others fade; the loop says its round; each parallel branch shows its own mark. */
export const Replay: Story = {
  render: () => (
    <Row>
      <Frame rows={3}><StepCard kind="branch" title="Loại khách" subtitle="Rẽ nhánh · 3 đường" rows={SWITCH.map((row) => ({ ...row, state: row.id === 'late' ? 'taken' : 'dimmed' }))} renderPort={port} /></Frame>
      <Frame rows={3}><StepCard kind="loop" title="Vòng tư vấn" subtitle="Lặp · tối đa 5 vòng · vòng 2/5" rows={LOOP.map((row) => ({ ...row, state: row.id === 'body' ? 'taken' : 'dimmed' }))} renderPort={port} /></Frame>
      <Frame rows={3}>
        <StepCard
          kind="parallel"
          title="Đăng đa kênh"
          subtitle="Song song · chờ tất cả"
          rows={[
            { ...PARALLEL[0]!, state: 'done', stateLabel: 'Xong' },
            { ...PARALLEL[1]!, state: 'error', stateLabel: 'Lỗi' },
            { ...PARALLEL[2]!, state: 'running', stateLabel: 'Đang chạy' },
          ]}
          renderPort={port}
        />
      </Frame>
    </Row>
  ),
};

const WORDS: FlowStatusLabels = { done: 'Xong', running: 'Đang chạy', wait: 'Đang chờ', error: 'Lỗi', skipped: 'Bỏ qua', todo: 'Chưa tới' };

/** Look at: the run graph draws the same step cards (`FlowNode.card`); the run status stays on the card's top edge, the switch's taken row is lit, the others fade. */
export const InFlowGraph: Story = {
  render: () => {
    const nodes: readonly FlowNode[] = [
      { id: 'ask', label: 'Soạn câu trả lời', status: 'done', card: { kind: 'ai', mode: 'studio', modeLabels: MODES } },
      { id: 'kind', label: 'Loại khách', status: 'done', kind: 'switch', card: { kind: 'branch', subtitle: 'Rẽ nhánh · 3 đường', rows: SWITCH.map((row) => ({ ...row, state: row.id === 'late' ? 'taken' : 'dimmed' })) } },
      { id: 'remind', label: 'Nhắc lịch', status: 'running', card: { kind: 'action', mode: 'ask', modeLabels: MODES } },
    ];
    const edges: readonly GraphEdge[] = [{ source: 'ask', target: 'kind' }, { source: 'kind', target: 'remind', variant: 'taken' }];
    return <div style={{ maxInlineSize: 900 }}><FlowGraph label="Lượt chạy" nodes={nodes} edges={edges} statusLabels={WORDS} height="content" /></div>;
  },
};

/** The words of the text-lines story: a short card, a two-line name, a two-line description, both cut past two lines, and a kind line with a badge. */
const LINES: readonly (StepCardText & { readonly id: string; readonly kind: 'action' | 'ai' | 'wait' })[] = [
  { id: 'short', kind: 'action', title: 'Gửi QR', subtitle: 'Zalo OA' },
  { id: 'name', kind: 'action', title: 'Gửi tin xác nhận lịch hẹn cho khách', subtitle: 'Zalo OA · khách' },
  { id: 'words', kind: 'ai', title: 'Soạn câu trả lời', subtitle: 'Đọc lịch sử chat, bảng giá và lịch trống rồi soạn câu trả lời đúng giọng tiệm' },
  { id: 'long', kind: 'wait', kindLabel: 'Chờ sự kiện', title: 'Chờ khách chuyển tiền cọc qua mã VietQR của tiệm trước giờ hẹn', subtitle: 'sepay.payment.paid · tối đa 30 phút, quá giờ thì nhả chỗ cho khách khác và báo nhóm', mode: 'ask', modeLabels: MODES },
];

/**
 * Look at (owner 2026-12-02): the name in the medium weight on up to TWO lines, the description under the head in the secondary ink at the caption size on
 * up to TWO lines, an ellipsis only past that; each frame is exactly as tall as its words (`stepCardHeight(0, props)`: 96 for the first three, taller
 * for the kind line, the two-line name, the two-line description and the badge's footer row), so no empty space under a one-line name and no words cut by
 * the frame. The description (12/17, muted) stands in the name's column beside the tile; the mode badge on its own footer row 8px under it, right-aligned.
 */
export const TextLines: Story = {
  render: () => (
    <Row>
      {LINES.map(({ id, ...card }) => (
        <Frame key={id} text={card}><StepCard {...card} /></Frame>
      ))}
      <Frame text={{ title: 'Gửi tin xác nhận lịch hẹn cho khách', subtitle: 'Đang gửi qua Zalo OA' }}><StepCard kind="action" activity="running" title="Gửi tin xác nhận lịch hẹn cho khách" subtitle="Đang gửi qua Zalo OA" /></Frame>
    </Row>
  ),
};

/** The run states of the state-colour story, each with a long description (the app's words). */
const RUN_CARDS: readonly (StepCardText & { readonly id: string; readonly kind: 'action' | 'ai' | 'wait' | 'approval'; readonly activity?: 'done' | 'running' | 'needsYou' | 'error' })[] = [
  { id: 'done', kind: 'ai', activity: 'done', title: 'Soạn báo giá', subtitle: 'Đọc yêu cầu của khách, bảng giá dịch vụ và lịch trống rồi soạn báo giá đúng giọng tiệm', status: { state: 'done', label: 'Xong · <1s' } },
  { id: 'running', kind: 'action', activity: 'running', title: 'Gửi báo giá qua Zalo OA cho khách vừa hỏi', subtitle: 'Trả lời đúng kênh khách nhắn, kèm mã VietQR cọc 40% và hạn giữ chỗ', status: { state: 'running', label: 'Đang chạy' } },
  { id: 'waiting', kind: 'approval', activity: 'needsYou', title: 'Chủ tiệm duyệt', subtitle: 'Giá vượt 2 triệu nên cần chủ tiệm xem lại trước khi gửi cho khách', status: { state: 'waiting', label: 'Đang đợi · 3 phút' }, mode: 'ask', modeLabels: MODES },
  { id: 'error', kind: 'wait', activity: 'error', title: 'Chờ tiền cọc', subtitle: 'sepay.payment.paid · tối đa 30 phút, quá giờ thì nhả chỗ cho khách khác', status: { state: 'error', label: 'Lỗi · hết giờ' } },
  { id: 'notRun', kind: 'action', title: 'Gửi hợp đồng', subtitle: 'Gửi hợp đồng dịch vụ và lịch hẹn đã chốt cho khách ký', status: { state: 'notRun', label: 'Chưa tới' } },
];

/**
 * Look at (owner 2026-12-02, final): one state, one colour. Done: a success-green frame AND a green status pill; error: a danger-red frame and a red pill;
 * running info, waiting warning; a step the run has not reached: a dashed neutral frame. The pill is a bordered pill seated on the top edge (its border
 * and words the state's colour, the surface fill), the head lower so the tile keeps 4px clear of it. Each long description wraps to two lines and ends in
 * an ellipsis in the name's column; the mode badge stands on its own footer row. Every frame is `stepCardFrame(status)` at `stepCardHeight(0, props)`.
 */
export const StateColours: Story = {
  render: () => (
    <Row>
      {RUN_CARDS.map(({ id, ...card }) => (
        <Frame key={id} text={card}><StepCard {...card} /></Frame>
      ))}
    </Row>
  ),
};

const TRIGGER_WORDS = { triggerLabel: (count: number) => `${String(count)} trigger` } as const;

/**
 * Look at (owner 2026-12-02, final: every step is a door a run may enter with its input), the setup view: a step no automatic trigger points at
 * (`triggers` left out, or `0`) draws nothing extra; a step with automatic triggers (`3`, `1`) seats the bordered pill "3 trigger" with the bolt on its
 * bottom edge, left-aligned, mirroring the status pill. Only a pill reserves room in the frame; the next wire leaves below it (`stepCardPorts`).
 * Pressing a pill prints `onTriggersPress`.
 */
export const Triggers: Story = {
  render: () => {
    const [pressed, setPressed] = useState('');
    const cards = [
      { id: 'none', title: 'Gửi báo giá', subtitle: 'Trả lời đúng kênh khách nhắn' },
      { id: 'zero', title: 'Kiểm kho cuối ngày', subtitle: 'Nhân viên bấm chạy khi đóng cửa', triggers: 0 },
      { id: 'three', title: 'Soạn báo giá', subtitle: 'Đọc yêu cầu của khách rồi soạn báo giá', triggers: 3 },
      { id: 'one', title: 'Nhắc lịch hẹn', subtitle: 'Zalo OA · trước giờ hẹn 2 tiếng', triggers: 1 },
    ];
    return (
      <div>
        <Row>
          {cards.map(({ id, ...card }) => (
            <Frame key={id} text={{ ...card, ...TRIGGER_WORDS }}><StepCard kind="action" {...card} {...TRIGGER_WORDS} onTriggersPress={() => setPressed(`onTriggersPress() on "${id}"`)} /></Frame>
          ))}
        </Row>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>{pressed}</p>
      </div>
    );
  },
};

/**
 * Look at: the same in a run: the triggers pill on the bottom edge under a done status pill on the top, with a long two-line name and a two-line
 * description inside the card; a step with 0 triggers shows nothing extra; a step not reached yet keeps its dashed frame.
 */
export const TriggersInRun: Story = {
  render: () => {
    const cards = [
      { id: 'three', kind: 'ai' as const, activity: 'done' as const, title: 'Soạn báo giá dịch vụ chăm sóc da cho khách hỏi qua Zalo OA và Messenger', subtitle: 'Đọc yêu cầu của khách, bảng giá dịch vụ và lịch trống rồi soạn báo giá đúng giọng tiệm', status: { state: 'done' as const, label: 'Xong · <1s' }, triggers: 3 },
      { id: 'zero', kind: 'action' as const, activity: 'running' as const, title: 'Kiểm kho cuối ngày', subtitle: 'Nhân viên bấm chạy khi đóng cửa', status: { state: 'running' as const, label: 'Đang chạy' }, triggers: 0 },
      { id: 'later', kind: 'action' as const, title: 'Gửi hợp đồng', subtitle: 'Gửi hợp đồng cho khách ký', status: { state: 'notRun' as const, label: 'Chưa tới' }, triggers: 1 },
    ];
    return (
      <Row>
        {cards.map(({ id, ...card }) => (
          <Frame key={id} text={{ ...card, ...TRIGGER_WORDS }}><StepCard {...card} {...TRIGGER_WORDS} onTriggersPress={() => undefined} /></Frame>
        ))}
      </Row>
    );
  },
};

export const CanvasCards: Story = {
  render: () => (
    <Row>
      <Frame text={{ title: 'Nhận yêu cầu cọc', triggers: 3, ...TRIGGER_WORDS }}><StepCard kind="action" kindLabel="Hành động" title="Nhận yêu cầu cọc" triggers={3} {...TRIGGER_WORDS} /></Frame>
      <Frame><StepCard kind="ai" kindLabel="AI" title="Soạn QR cọc" subtitle="VietQR · 40% giá · mã lịch" /></Frame>
      <Frame><StepCard kind="action" kindLabel="Hành động" title="Gửi QR" subtitle="Trả lời đúng kênh khách nhắn" mode="ask" modeLabels={MODES} /></Frame>
      <Frame><StepCard kind="wait" kindLabel="Chờ sự kiện" title="Chờ tiền về" subtitle="sepay.payment.paid · tối đa 30 phút" /></Frame>
      <Frame><StepCard kind="ai" kindLabel="AI" title="Cảm ơn khách" subtitle="Tin xác nhận và giờ hẹn" mode="studio" modeLabels={MODES} /></Frame>
    </Row>
  ),
};

/** Look at: a wire is straight between two side midpoints; its start dot hollow with its centre on the source's border, its V open (stroke only) with its point on the target's border; every wire the ONE solid 2px line in the secondary text colour; a taken wire (run state) green; the legend (bottom right) shows solid green "đã đi" and dashed "không đi". */
export const Wires: Story = {
  render: () => (
    <div style={{ position: 'relative', inlineSize: 520, blockSize: 220, border: '1px solid var(--border)', borderRadius: 8 }}>
      <svg width={520} height={220} style={{ position: 'absolute', inset: 0 }} aria-hidden>
        <rect x={20} y={20} width={120} height={60} rx={10} fill="var(--surface)" stroke="var(--border)" />
        <rect x={162} y={20} width={120} height={60} rx={10} fill="var(--surface)" stroke="var(--border)" />
        <StepWire points={[{ x: 140, y: 50 }, { x: 162, y: 50 }]} />
        <rect x={340} y={20} width={120} height={40} rx={10} fill="var(--surface)" stroke="var(--border)" />
        <rect x={340} y={80} width={120} height={40} rx={10} fill="var(--surface)" stroke="var(--border)" />
        <rect x={340} y={140} width={120} height={40} rx={10} fill="var(--surface)" stroke="var(--border)" />
        <StepWire points={[{ x: 282, y: 40 }, { x: 311, y: 40 }, { x: 311, y: 40 }, { x: 340, y: 40 }]} tone="main" />
        <StepWire points={[{ x: 282, y: 60 }, { x: 318, y: 60 }, { x: 318, y: 100 }, { x: 340, y: 100 }]} tone="warning" />
        <StepWire points={[{ x: 282, y: 75 }, { x: 325, y: 75 }, { x: 325, y: 160 }, { x: 340, y: 160 }]} tone="else" />
        <rect x={20} y={140} width={120} height={60} rx={10} fill="var(--surface)" stroke="var(--border)" />
        <rect x={162} y={140} width={120} height={60} rx={10} fill="var(--surface)" stroke="var(--border)" />
        <StepWire points={[{ x: 140, y: 170 }, { x: 162, y: 170 }]} tone="main" run="taken" />
      </svg>
      <WireLegend label="Đường nối" items={[{ run: 'taken', label: 'đã đi' }, { run: 'untaken', label: 'không đi' }]} />
    </div>
  ),
};

/** Look at: a step graph (every node a step card) is laid out roomy (`LAYERED_STEP_SPACING`): one straight main row, every wire on its own track, no words on a row's wire; a branch's other ways stack below. */
export const CanvasGraph: Story = {
  render: () => {
    const nodes: readonly FlowNode[] = [
      { id: 'start', label: 'Nhận yêu cầu cọc', card: { kind: 'action', kindLabel: 'Hành động', subtitle: 'Khách chọn giờ cọc', triggers: 2, ...TRIGGER_WORDS } },
      { id: 'qr', label: 'Soạn QR cọc', card: { kind: 'ai', kindLabel: 'AI', subtitle: 'VietQR · 40% giá' } },
      { id: 'send', label: 'Gửi QR', card: { kind: 'action', kindLabel: 'Hành động', subtitle: 'Trả lời đúng kênh', mode: 'ask', modeLabels: MODES } },
      { id: 'check', label: 'Đủ tiền?', kind: 'switch', card: { kind: 'branch', subtitle: 'Rẽ nhánh · 3 đường', rows: [{ id: 'ok', label: 'tiền ≥ cọc · đủ', tone: 'main' }, { id: 'low', label: 'tiền < cọc · thiếu', tone: 'warning' }, { id: 'late', label: 'còn lại · quá hạn', tone: 'else' }] }, outputs: [{ id: 'ok', label: 'đủ' }, { id: 'low', label: 'thiếu' }, { id: 'late', label: 'quá hạn' }] },
      { id: 'paid', label: 'Đã cọc', card: { kind: 'action', kindLabel: 'Hành động', subtitle: 'Lịch hẹn chuyển Đã cọc' } },
      { id: 'notify', label: 'Báo nhóm', card: { kind: 'action', kindLabel: 'Hành động', subtitle: 'Nhóm Telegram chủ tiệm' } },
      { id: 'release', label: 'Nhả chỗ', card: { kind: 'action', kindLabel: 'Hành động', subtitle: 'Trả giờ cho khách khác' } },
    ];
    const edges: readonly GraphEdge[] = [
      { source: 'start', target: 'qr' }, { source: 'qr', target: 'send' }, { source: 'send', target: 'check' },
      { source: 'check', target: 'paid', sourcePort: 'ok' }, { source: 'check', target: 'notify', sourcePort: 'low' }, { source: 'check', target: 'release', sourcePort: 'late' },
    ];
    return <div style={{ maxInlineSize: 1328 }}><FlowGraph label="Sơ đồ" layout="layered" nodes={nodes} edges={edges} statusLabels={WORDS} height="content" /></div>;
  },
};

const ACTIVITIES: readonly (StepCardActivity | undefined)[] = [undefined, 'running', 'needsYou', 'ask', 'pending', 'done', 'error', 'expired', 'stopped'];

/** Look at (0.64.25, colour = run STATE only): the first card has no `activity` and stays neutral; each other card's tile takes its run state's soft pair (running info with its turning ring, needs you amber pulsing, ask pink, pending grey, done green, error red, expired dimmed, stopped grey). */
export const RunStates: Story = {
  render: () => (
    <Row>
      {ACTIVITIES.map((activity) => (
        <Frame key={activity ?? 'none'}>
          <StepCard kind="action" kindLabel="Hành động" title={activity ?? 'chưa chạy (neutral)'} subtitle="Gửi QR cọc" {...(activity === undefined ? {} : { activity })} />
        </Frame>
      ))}
    </Row>
  ),
};

/**
 * Look at (0.64.25, the roomy layered spacing): a switch's three ways converge into ONE step ("Ghi CRM"): three wires, each on its own vertical track,
 * meeting only at its entry; the long wire from the start to "Ghi nhật ký" runs round the cards across four columns; the retry returns from "Ghi
 * CRM" to the switch round the outside. No wire runs through a card, none rides another's segment, the main road stays one straight row.
 */
export const ConvergingGraph: Story = {
  render: () => {
    const nodes: readonly FlowNode[] = [
      { id: 'start', label: 'Đọc tin khách', card: { kind: 'ai', kindLabel: 'AI', subtitle: 'Khách nhắn tin' } },
      { id: 'kind', label: 'Loại khách', kind: 'switch', card: { kind: 'branch', subtitle: 'Rẽ nhánh · 3 đường', rows: SWITCH }, outputs: [{ id: 'vip', label: 'vip' }, { id: 'late', label: 'trễ hẹn' }, { id: 'else', label: 'còn lại' }] },
      { id: 'call', label: 'Gọi ngay', card: { kind: 'action', kindLabel: 'Hành động', subtitle: 'Lễ tân gọi khách' } },
      { id: 'remind', label: 'Nhắc lịch', card: { kind: 'action', kindLabel: 'Hành động', subtitle: 'Zalo OA · nhắc giờ hẹn' } },
      { id: 'mail', label: 'Gửi mẫu chung', card: { kind: 'ai', kindLabel: 'AI', subtitle: 'Soạn tin theo mẫu' } },
      { id: 'crm', label: 'Ghi CRM', card: { kind: 'code', kindLabel: 'Mã', subtitle: 'crm.upsert(lead)' } },
      { id: 'log', label: 'Ghi nhật ký', card: { kind: 'action', kindLabel: 'Hành động', subtitle: 'Nhật ký chăm sóc' } },
      { id: 'end', label: 'Kết thúc', card: { kind: 'end', kindLabel: 'Kết thúc' } },
    ];
    const edges: readonly GraphEdge[] = [
      { source: 'start', target: 'kind' },
      { source: 'kind', target: 'call', sourcePort: 'vip' },
      { source: 'kind', target: 'remind', sourcePort: 'late' },
      { source: 'kind', target: 'mail', sourcePort: 'else' },
      { source: 'call', target: 'crm' },
      { source: 'remind', target: 'crm' },
      { source: 'mail', target: 'crm' },
      { source: 'crm', target: 'log' },
      { source: 'start', target: 'log' },
      { source: 'log', target: 'end' },
      { source: 'crm', target: 'kind', variant: 'back' },
    ];
    return (
      <div style={{ position: 'relative', maxInlineSize: 1440 }}>
        <FlowGraph label="Sơ đồ hội tụ" layout="layered" nodes={nodes} edges={edges} statusLabels={WORDS} height="content" />
        <WireLegend label="Đường nối" items={[{ run: 'taken', label: 'đã đi' }, { run: 'untaken', label: 'không đi' }]} />
      </div>
    );
  },
};

/** A card of the raw layout story: its entry on the left, its exits on the right (one per row of a control step), its back ports under it. */
const sized = (id: string, rows: number): SizedNode => {
  const height = stepCardHeight(rows);
  const exits =
    rows === 0
      ? [{ id: 'out', side: 'EAST' as const, at: { x: STEP_CARD.width, y: height / 2 } }]
      : Array.from({ length: rows }, (_, index) => ({ id: `r${String(index)}`, side: 'EAST' as const, at: { x: STEP_CARD.width, y: STEP_CARD.head + index * STEP_CARD.row + STEP_CARD.row / 2 } }));
  return {
    id,
    width: STEP_CARD.width,
    height,
    ports: [
      { id: 'in', side: 'WEST', at: { x: 0, y: rows === 0 ? height / 2 : STEP_CARD.head + STEP_CARD.row / 2 } },
      ...exits,
      { id: 'bout', side: 'SOUTH', at: { x: STEP_CARD.width / 2, y: height } },
      { id: 'bin', side: 'SOUTH', at: { x: STEP_CARD.width / 2, y: height } },
    ],
  };
};

const RAW_NODES: readonly SizedNode[] = [sized('start', 0), sized('kind', 3), sized('a', 0), sized('b', 0), sized('c', 0), sized('merge', 0), sized('log', 0), sized('end', 0)];
const RAW_LINKS: readonly (LinkEnds & { readonly tone: StepCardRowTone })[] = [
  { id: 'start-kind', source: 'start', sourcePort: 'out', target: 'kind', targetPort: 'in', tone: 'main' },
  { id: 'kind-a', source: 'kind', sourcePort: 'r0', target: 'a', targetPort: 'in', tone: 'main' },
  { id: 'kind-b', source: 'kind', sourcePort: 'r1', target: 'b', targetPort: 'in', tone: 'warning' },
  { id: 'kind-c', source: 'kind', sourcePort: 'r2', target: 'c', targetPort: 'in', tone: 'else' },
  { id: 'a-merge', source: 'a', sourcePort: 'out', target: 'merge', targetPort: 'in', tone: 'main' },
  { id: 'b-merge', source: 'b', sourcePort: 'out', target: 'merge', targetPort: 'in', tone: 'else' },
  { id: 'c-merge', source: 'c', sourcePort: 'out', target: 'merge', targetPort: 'in', tone: 'else' },
  { id: 'merge-log', source: 'merge', sourcePort: 'out', target: 'log', targetPort: 'in', tone: 'main' },
  { id: 'start-log', source: 'start', sourcePort: 'out', target: 'log', targetPort: 'in', tone: 'else', label: 'chạy tay' },
  { id: 'log-end', source: 'log', sourcePort: 'out', target: 'end', targetPort: 'in', tone: 'main' },
  { id: 'merge-kind', source: 'merge', sourcePort: 'bout', target: 'kind', targetPort: 'bin', tone: 'back', back: true },
];

/**
 * Look at (0.64.25): the raw `layoutLayered` run with `density: "steps"` (no canvas): the boxes are the cards, each wire drawn by `StepWire` from ELK's
 * own route, the one label ("chạy tay") a real box ELK placed on its own edge. The line under it prints `findOverlaps` (the last run of the wires into
 * "merge"'s one entry port is a shared trunk it allows, so it reads none) and the spacing used.
 */
/** Look at: the triggers pill on the bottom border. Without `onTriggersPress` it renders a core `Badge` inside `EdgeSlotContext` (read-only); with `onTriggersPress` it renders a pressable button that opens the triggers drawer. */
export const TriggersPill: Story = {
  play: async ({ canvasElement }) => {
    const pill = canvasElement.querySelector('button.starci-step-triggers');
    const words = pill?.querySelector('.starci-step-triggers-words');
    if (pill == null || words == null) throw new Error('no pressable triggers pill');
    // the words' line fits inside the pill's border, at the caption size
    await expect(getComputedStyle(words).fontSize).toBe('12px');
    await expect(Number.parseFloat(getComputedStyle(words).lineHeight)).toBeLessThanOrEqual(pill.clientHeight);
    await expect(words.getBoundingClientRect().bottom).toBeLessThanOrEqual(pill.getBoundingClientRect().bottom);
  },
  render: () => {
    const [opened, setOpened] = useState(0);
    const triggerLabel = (count: number) => `${String(count)} trigger`;
    return (
      <Row>
        <Frame text={{ title: 'Gửi tin xác nhận', subtitle: 'Zalo OA · khách', triggers: 2, triggerLabel }}>
          <StepCard kind="action" title="Gửi tin xác nhận" subtitle="Zalo OA · khách" triggers={2} triggerLabel={triggerLabel} />
        </Frame>
        <Frame text={{ title: 'Soạn câu trả lời', subtitle: 'AI · lead-care', triggers: 3, triggerLabel }}>
          <StepCard
            kind="ai"
            title="Soạn câu trả lời"
            subtitle="AI · lead-care"
            triggers={3}
            triggerLabel={triggerLabel}
            onTriggersPress={() => setOpened((n) => n + 1)}
          />
        </Frame>
        {opened > 0 ? <p style={{ margin: 0, color: 'var(--muted)', fontSize: 12 }}>Mở danh sách trigger ({opened})</p> : null}
      </Row>
    );
  },
};

export const LayeredRoutes: Story = {
  render: () => {
    const [layout, setLayout] = useState<FlowLayout | undefined>(undefined);
    useEffect(() => {
      let live = true;
      void layoutLayered(RAW_NODES, RAW_LINKS, { density: 'steps' }).then((laid) => {
        if (live) setLayout(laid);
      });
      return () => {
        live = false;
      };
    }, []);
    if (layout === undefined) return <p>…</p>;
    const overlaps = findOverlaps(RAW_NODES, RAW_LINKS, layout);
    const points = Object.values(layout.routes).flatMap((route) => route.points);
    const right = Math.max(...RAW_NODES.map((node) => (layout.positions[node.id]?.x ?? 0) + node.width), ...points.map(([x]) => x));
    const bottom = Math.max(...RAW_NODES.map((node) => (layout.positions[node.id]?.y ?? 0) + node.height), ...points.map(([, y]) => y));
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <svg width={right + 40} height={bottom + 40} viewBox={`-20 -20 ${String(right + 40)} ${String(bottom + 40)}`} aria-hidden>
          {RAW_NODES.map((node) => {
            const at = layout.positions[node.id] ?? { x: 0, y: 0 };
            return (
              <g key={node.id}>
                <rect x={at.x} y={at.y} width={node.width} height={node.height} rx={12} fill="var(--surface)" stroke="var(--border)" />
                <text x={at.x + 12} y={at.y + 24} fill="var(--foreground)" fontSize={13}>
                  {node.id}
                </text>
              </g>
            );
          })}
          {RAW_LINKS.map((link) => {
            const route = link.id === undefined ? undefined : layout.routes[link.id];
            if (route === undefined) return null;
            return (
              <g key={link.id}>
                <StepWire points={route.points.map(([x, y]) => ({ x, y }))} tone={link.tone} />
                {route.label === undefined ? null : (
                  <g>
                    <rect x={route.label.x} y={route.label.y} width={route.label.width} height={route.label.height} rx={6} fill="var(--surface)" stroke="var(--border)" />
                    <text x={route.label.x + 10} y={route.label.y + route.label.height / 2 + 4} fill="var(--muted)" fontSize={12}>
                      {link.label}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </svg>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 12 }}>
          findOverlaps: {overlaps.length === 0 ? 'none' : overlaps.map((item) => `${item.kind} ${item.a} / ${item.b}`).join(', ')} · LAYERED_STEP_SPACING {JSON.stringify(LAYERED_STEP_SPACING)}
        </p>
      </div>
    );
  },
};

