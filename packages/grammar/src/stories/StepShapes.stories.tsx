import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import {
  LoopNode,
  RoundStrip,
  StepBar,
  StepShape,
  StepWire,
  findOverlaps,
  layoutLayered,
  type FlowLayout,
  type LinkEnds,
  type LoopRound,
  type RoundStripWords,
  type SizedNode,
  type StepCardModeLabels,
  type StepShapeKind,
  type StepShapeProps,
} from '../core/ext/graph/index.js'
import { LOOP_NODE, loopNodeBox, loopNodePorts } from "../core/ext/graph/steps/loopNodeSize.js"
import { STEP_SHAPE, stepShapePorts, stepShapeSize } from "../core/ext/graph/steps/stepShapeSize.js"
import { stepBarPorts, stepBarSize } from "../core/ext/graph/steps/stepBarSize.js"
import type { MarkState } from '../core/statusMark.js';
import '../core/ext/graph/styles.css';

/**
 * THE STEP GRAPH'S SHAPES (owner 2026-12-02, on the drawn mockups): in a step graph (`density: "steps"`, top-down) a control step is its own shape, never a
 * card with rows: an if a diamond (yes out of the bottom vertex, no out of the right), a switch a flat hexagon with its count into a hollow split bar, a
 * parallel a square-cornered rectangle with solid fork and join bars, a wait a pill with a clock (its timeout dashed amber), an end the end dot (a filled dark dot in a ring, its reason under it). A loop is
 * ONE compact node (its body only in the subgraph the app opens on `onLoopOpen`), and `RoundStrip` is the rounds above that subgraph.
 * The run view adds the state chip on the top edge and paints the outline in the state's tone; the setup view keeps a neutral outline and may show the
 * mode badge and a waiting line. Every word here is the story's (the app's), never the Grammar's. Proof is by reading (GRAMMAR-NO-TESTS).
 */
const meta: Meta = { title: 'Graph/Step shapes (0.64)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const MODES: StepCardModeLabels = { ask: 'Hỏi trước', studio: 'Studio', manual: 'Tự làm' };
const Row = ({ children }: { readonly children: ReactNode }) => <div style={{ display: 'flex', flexWrap: 'wrap', gap: 40, alignItems: 'center', padding: 24 }}>{children}</div>;
/** A stand-in for the canvas's handle at a port. */
const port = () => <span style={{ position: 'absolute', inlineSize: 8, blockSize: 8, borderRadius: 4, background: 'var(--foreground)', transform: 'translate(-50%, -50%)' }} />;

/** Look at: the setup view, every outline neutral: the diamond, the hexagon with "3 nhánh", the square rectangle, the pill with its clock, the end dot with its reason under it; the mode badge and the waiting line where given; a dot at each port, only at the middles of the sides. */
export const SetupView: Story = {
  render: () => (
    <Row>
      <StepShape shape="if" title="Đủ hàng?" subtitle="tồn kho ≥ số lượng" renderPort={port} />
      <StepShape shape="switch" title="Loại khách" count="3 nhánh" renderPort={port} />
      <StepShape shape="parallel" title="Báo cùng lúc" subtitle="gộp: chờ đủ" mode="ask" modeLabels={MODES} renderPort={port} />
      <StepShape shape="wait" title="Chờ khách cọc" subtitle="tối đa 24 giờ" waiting="3 đang chờ" renderPort={port} />
      <StepShape shape="end" title="Xong" renderPort={port} />
      <StepShape shape="end" title="Bị từ chối" renderPort={port} />
    </Row>
  ),
};

/**
 * Look at (owner 2026-12-02, final): the run view: each status a bordered pill seated on the top edge, its border and words in the state's colour, the
 * outline in the same colour (done green, running blue, waiting amber, failed red; a step not reached dashed grey). Every shape carries a long
 * description: secondary text, 12/17, muted, two lines then an ellipsis, never out of its shape (each shape is `stepShapeSize(shape, props)`).
 */
export const RunView: Story = {
  render: () => (
    <Row>
      <StepShape shape="if" title="Đủ hàng?" subtitle="Tồn kho còn đủ số lượng khách đặt cho cả ba dịch vụ trong gói" status={{ state: 'done', label: 'Xong · <1s' }} />
      <StepShape shape="switch" title="Loại khách" subtitle="Theo hạng thành viên và số lần khách đã đặt lịch trong năm" count="3 nhánh" status={{ state: 'running', label: 'Đang chạy' }} />
      <StepShape shape="wait" title="Chờ khách cọc" subtitle="Tối đa 24 giờ, quá hạn thì nhả chỗ cho khách khác và báo nhóm" status={{ state: 'waiting', label: 'Đang đợi · 3 phút' }} />
      <StepShape shape="parallel" title="Báo cùng lúc" subtitle="Gửi Zalo OA, email và tin nhắn cho nhân viên phụ trách ca" status={{ state: 'error', label: 'Lỗi · Zalo OA' }} />
      <StepShape shape="wait" title="Chờ khách ký" subtitle="Hợp đồng dịch vụ gửi qua email, tối đa 3 ngày" status={{ state: 'notRun', label: 'Chưa tới' }} />
      <StepShape shape="end" title="Xong" dimmed />
    </Row>
  ),
};

const WORDS: RoundStripWords = {
  label: 'Các vòng',
  round: (index) => `Vòng ${String(index)}`,
  count: (state, n) => `${({ done: 'Xong', running: 'Đang chạy', waiting: 'Đang đợi', error: 'Lỗi', skipped: 'Bỏ qua', notRun: 'Chưa tới' } satisfies Record<MarkState, string>)[state]} ${String(n)}`,
  jumpToError: 'Tới vòng lỗi',
  folded: 'các vòng giữa',
};
const STATE_LABELS: Record<MarkState, string> = { done: 'Xong', running: 'Đang chạy', waiting: 'Đang đợi', error: 'Lỗi', skipped: 'Bỏ qua', notRun: 'Chưa tới' };

/**
 * Look at: the compact loop node in each state: no body rows and no round dots inside; the chip on the top edge says the rounds; a chevron says it opens.
 * A failing body step stops the run at its round, so the node takes the run's error state there ("Vòng 3/5 · Lỗi"); a round the body refused ends that
 * round only and the next runs ("Xong 4/5 · 1 vòng lỗi", the node done); zero items opens no round and goes on by `next` (neutral "0 vòng"); only an
 * until line says its spacing ("mỗi 1 ngày"). Pressing one prints the event under the row.
 */
export const LoopStates: Story = {
  render: () => {
    const [opened, setOpened] = useState('');
    const open = (stepId: string, round?: number) => setOpened(`onLoopOpen("${stepId}", ${round === undefined ? 'undefined' : String(round)})`);
    const common = { openLabel: 'Mở các bước trong vòng lặp', onLoopOpen: open } as const;
    return (
      <div>
        <Row>
          <LoopNode {...common} stepId="quote" variant="forEach" title="Báo giá từng dịch vụ" line="Mỗi dịch vụ khách hỏi · 5 dịch vụ" activity="running" status={{ state: 'running', label: '3/5 · Đang chạy' }} round={3} />
          <LoopNode {...common} stepId="quote-wait" variant="forEach" title="Báo giá từng dịch vụ" line="Mỗi dịch vụ khách hỏi · 5 dịch vụ" activity="needsYou" status={{ state: 'waiting', label: '3/5 · Đang đợi' }} round={3} />
          <LoopNode {...common} stepId="quote-stop" variant="forEach" title="Báo giá từng dịch vụ" line="Mỗi dịch vụ khách hỏi · 5 dịch vụ" activity="error" status={{ state: 'error', label: 'Vòng 3/5 · Lỗi' }} round={3} />
          <LoopNode {...common} stepId="quote-err" variant="forEach" title="Báo giá từng dịch vụ" line="Mỗi dịch vụ khách hỏi · 5 dịch vụ" activity="done" status={{ state: 'done', label: 'Xong 4/5 · 1 vòng lỗi' }} exits={[{ id: 'next', label: 'xong', taken: true }]} round={2} />
          <LoopNode {...common} stepId="quote-done" variant="forEach" title="Báo giá từng dịch vụ" line="Mỗi dịch vụ khách hỏi · 5 dịch vụ" activity="done" status={{ state: 'done', label: 'Xong 5/5' }} exits={[{ id: 'next', label: 'xong', taken: true }]} />
          <LoopNode {...common} stepId="quote-zero" variant="forEach" title="Báo giá từng dịch vụ" line="Mỗi dịch vụ khách hỏi · khách chưa hỏi dịch vụ nào" status={{ state: 'idle', label: '0 vòng' }} exits={[{ id: 'next', label: 'xong', taken: true }]} />
          <LoopNode {...common} stepId="remind" variant="until" title="Nhắc khách cọc" line="Tới khi khách cọc · mỗi 1 ngày" activity="needsYou" status={{ state: 'waiting', label: 'Lần 3 · tối đa 5' }} exits={[{ id: 'next', label: 'đã cọc' }, { id: 'exhausted', label: 'hết 5 lần' }]} round={3} />
          <LoopNode {...common} stepId="remind-out" variant="until" title="Nhắc khách cọc" line="Tới khi khách cọc · mỗi 1 ngày" activity="done" status={{ state: 'done', label: 'Hết 5 lần · chưa cọc' }} exits={[{ id: 'next', label: 'đã cọc' }, { id: 'exhausted', label: 'hết 5 lần', taken: true }]} round={5} />
          <LoopNode {...common} stepId="send-all" variant="forEach" title="Gửi lịch cho từng khách" line="Mỗi khách trong ca · 48 khách" activity="running" status={{ state: 'running', label: 'Vòng 31/48' }} round={31} />
          <LoopNode {...common} stepId="setup" variant="until" title="Nhắc khách cọc" line="Tới khi khách cọc · mỗi 1 ngày" mode="ask" modeLabels={MODES} waiting="2 đang chờ" />
        </Row>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>{opened}</p>
      </div>
    );
  },
};

const forEachRounds: readonly LoopRound[] = [
  { index: 1, state: 'done', label: 'Cắt tóc' },
  { index: 2, state: 'error', label: 'Nhuộm: từ chối, hết màu' },
  { index: 3, state: 'waiting', label: 'Gội đầu' },
  { index: 4, state: 'notRun', label: 'Uốn' },
  { index: 5, state: 'notRun', label: 'Hấp dầu' },
];

/** Look at: a forEach's five rounds as round 20 status tiles numbered under; round 2 was refused by its body (it ended that round only, so round 3 ran); round 3 is current (its number bold) and selected (outlined) with its item under the strip; the counts by state and the jump to round 2. */
export const RoundStripForEach: Story = {
  render: () => {
    const [selected, setSelected] = useState(3);
    return <RoundStrip rounds={forEachRounds} current={3} selected={selected} onSelect={setSelected} stateLabels={STATE_LABELS} words={WORDS} />;
  },
};

/** Look at: an until's rounds carry their check ("chưa cọc"), the tail says what may still run ("còn tối đa 2 lần"); the rounds use the app's "Lần" word. */
export const RoundStripUntil: Story = {
  render: () => {
    const [selected, setSelected] = useState(3);
    const rounds: readonly LoopRound[] = [
      { index: 1, state: 'done', label: 'chưa cọc' },
      { index: 2, state: 'done', label: 'chưa cọc' },
      { index: 3, state: 'waiting', label: 'đang chờ khách' },
    ];
    return <RoundStrip rounds={rounds} current={3} selected={selected} onSelect={setSelected} stateLabels={STATE_LABELS} words={{ ...WORDS, round: (index) => `Lần ${String(index)}` }} tail="còn tối đa 2 lần" />;
  },
};

/** Look at: 48 rounds never draw 48 tiles: the first three, "…", the current 31 (and the selected one), "…", the last; the counts say 29 done, 1 failed, 1 running, 17 not yet; the jump goes to round 12. */
export const RoundStripMany: Story = {
  render: () => {
    const [selected, setSelected] = useState(31);
    const rounds: readonly LoopRound[] = Array.from({ length: 48 }, (_, i) => ({ index: i + 1, state: i + 1 === 12 ? 'error' : i + 1 < 31 ? 'done' : i + 1 === 31 ? 'running' : 'notRun' }));
    return <RoundStrip rounds={rounds} current={31} selected={selected} onSelect={setSelected} stateLabels={STATE_LABELS} words={WORDS} />;
  },
};

/** A shape, bar or loop node placed by the layout, for the graph story. */
type Box = { readonly id: string; readonly node: SizedNode; readonly draw: ReactNode };

/** A shape's node at the box its own words need (`stepShapeSize`), its ports from the same props. */
const shapeNode = (id: string, shape: keyof typeof STEP_SHAPE, draw: ReactElement<StepShapeProps>): Box => ({ id, node: { id, ...stepShapeSize(shape, draw.props), ports: stepShapePorts(shape, draw.props) }, draw });
const BOXES: readonly Box[] = [
  shapeNode('stock', 'if', <StepShape shape="if" title="Đủ hàng?" subtitle="tồn kho ≥ số lượng" status={{ state: 'done', label: 'Xong' }} />),
  shapeNode('kind', 'switch', <StepShape shape="switch" title="Loại khách" count="3 nhánh" status={{ state: 'done', label: 'Xong' }} />),
  { id: 'split', node: { id: 'split', ...stepBarSize('split', 3), ports: stepBarPorts('split', 3) }, draw: <StepBar look="split" count={3} /> },
  { id: 'vip', node: { id: 'vip', ...LOOP_NODE, ports: loopNodePorts('forEach') }, draw: <LoopNode stepId="vip" variant="forEach" title="Báo giá từng dịch vụ" line="Mỗi dịch vụ · 5 dịch vụ" activity="running" status={{ state: 'running', label: '3/5 · Đang chạy' }} openLabel="Mở" /> },
  shapeNode('regular', 'end', <StepShape shape="end" title="Gửi bảng giá" dimmed />),
  shapeNode('other', 'end', <StepShape shape="end" title="Chuyển nhân viên" dimmed />),
  shapeNode('deposit', 'wait', <StepShape shape="wait" title="Chờ khách cọc" subtitle="tối đa 24 giờ" status={{ state: 'notRun', label: 'Chưa chạy' }} />),
  shapeNode('restock', 'end', <StepShape shape="end" title="Báo hết hàng" dimmed />),
  shapeNode('done', 'end', <StepShape shape="end" title="Xong" />),
  shapeNode('late', 'end', <StepShape shape="end" title="Huỷ lịch" />),
];
type Wire = LinkEnds & { readonly id: string; readonly run?: 'taken' | 'untaken'; readonly road?: 'timeout'; readonly words?: string; readonly dashed?: boolean };
const WIRES: readonly Wire[] = [
  { id: 'w1', source: 'stock', sourcePort: 'out', target: 'kind', targetPort: 'in', run: 'taken' },
  { id: 'w2', source: 'stock', sourcePort: 'side', target: 'restock', targetPort: 'in', run: 'untaken', words: 'Không', dashed: true },
  { id: 'w3', source: 'kind', sourcePort: 'out', target: 'split', targetPort: 'in', run: 'taken' },
  { id: 'w4', source: 'split', sourcePort: 'out:0', target: 'vip', targetPort: 'in', run: 'taken', words: 'Khách VIP' },
  { id: 'w5', source: 'split', sourcePort: 'out:1', target: 'regular', targetPort: 'in', run: 'untaken', words: 'Khách quen' },
  { id: 'w6', source: 'split', sourcePort: 'out:2', target: 'other', targetPort: 'in', run: 'untaken', words: 'Còn lại' },
  { id: 'w7', source: 'vip', sourcePort: 'next', target: 'deposit', targetPort: 'in' },
  { id: 'w8', source: 'deposit', sourcePort: 'out', target: 'done', targetPort: 'in' },
  { id: 'w9', source: 'deposit', sourcePort: 'side', target: 'late', targetPort: 'in', road: 'timeout', words: 'quá hạn' },
];

/**
 * Look at: a top-down step graph laid out by `layoutLayered` (`direction: "TB"`, `density: "steps"`) from the shapes' own ports: the main road one straight
 * column out of the bottom middles; the if's "Không" leaves its right vertex dotted and faded (not taken); the switch's one exit drops into the hollow split
 * bar and each case drops on its own with its words, the taken "Khách VIP" bold after a check; the loop is one compact node and the road goes on down; the
 * wait's timeout leaves its right-mid dashed amber. No back edge anywhere. The line under it prints `findOverlaps`.
 */
export const TopDownGraph: Story = {
  render: () => {
    const [layout, setLayout] = useState<FlowLayout | undefined>(undefined);
    const nodes = BOXES.map((box) => box.node);
    useEffect(() => {
      let live = true;
      void layoutLayered(nodes, WIRES, { direction: 'TB', density: 'steps' }).then((laid) => {
        if (live) setLayout(laid);
      });
      return () => {
        live = false;
      };
    }, []);
    if (layout === undefined) return <p>…</p>;
    const overlaps = findOverlaps(nodes, WIRES, layout);
    const right = Math.max(...nodes.map((node) => (layout.positions[node.id]?.x ?? 0) + node.width)) + 160;
    const bottom = Math.max(...nodes.map((node) => (layout.positions[node.id]?.y ?? 0) + node.height)) + 40;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ position: 'relative', inlineSize: right, blockSize: bottom, margin: 24 }}>
          <svg width={right} height={bottom} style={{ position: 'absolute', inset: 0, overflow: 'visible' }} aria-hidden>
            {WIRES.map((wire) => {
              const route = layout.routes[wire.id];
              return route === undefined ? null : <StepWire key={wire.id} points={route.points.map(([x, y]) => ({ x, y }))} {...(wire.run === undefined ? {} : { run: wire.run })} {...(wire.road === undefined ? {} : { road: wire.road })} {...(wire.words === undefined ? {} : { label: wire.words })} {...(wire.dashed === true ? { tone: 'else' as const } : {})} />;
            })}
          </svg>
          {BOXES.map((box) => {
            const at = layout.positions[box.id] ?? { x: 0, y: 0 };
            return (
              <div key={box.id} style={{ position: 'absolute', insetInlineStart: at.x, insetBlockStart: at.y, display: 'flex' }}>
                {box.draw}
              </div>
            );
          })}
        </div>
        <p style={{ margin: 0, color: 'var(--muted)', fontSize: 13 }}>findOverlaps: {overlaps.length === 0 ? 'none' : overlaps.map((item) => `${item.kind} ${item.a} / ${item.b}`).join(', ')}</p>
      </div>
    );
  },
};

/** Look at: a parallel's rectangle into a solid fork bar, its three branches dropping straight, meeting at a solid join bar whose words ("gộp: chờ đủ") stand under its end. */
export const ParallelBars: Story = {
  render: () => (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 24, padding: 24 }}>
      <StepShape shape="parallel" title="Báo cùng lúc" subtitle="3 nhánh" />
      <StepBar look="fork" count={3} />
      <StepBar look="join" count={3} label="gộp: chờ đủ" />
      <StepBar look="split" count={3} />
    </div>
  ),
};

const triggerLabel = (count: number): string => `${String(count)} trigger`;
const TRIGGER_COUNTS = [0, 1, 3] as const;
const TRIGGER_SHAPES: ReadonlyArray<{ readonly shape: Exclude<StepShapeKind, 'end'>; readonly title: string; readonly subtitle: string; readonly count?: string }> = [
  { shape: 'if', title: 'Đủ hàng?', subtitle: 'tồn kho ≥ số lượng' },
  { shape: 'switch', title: 'Loại khách', subtitle: 'Theo hạng thành viên', count: '3 nhánh' },
  { shape: 'parallel', title: 'Báo cùng lúc', subtitle: 'gộp: chờ đủ' },
  { shape: 'wait', title: 'Chờ khách cọc', subtitle: 'tối đa 24 giờ' },
];

/** A shape in its layout box with a dot at its `out` port: the dot is where the wire starts, so it must stand BELOW the triggers pill. */
const Boxed = ({ box, children }: { readonly box: { readonly width: number; readonly height: number }; readonly children: ReactNode }) => (
  <div style={{ position: 'relative', inlineSize: box.width, blockSize: box.height, outline: '1px dotted var(--border)' }}>{children}</div>
);

/**
 * Look at (owner 2026-12-02, final: a workflow that starts with a wait must still show its trigger): every shape beside its 0, 1 and 3 triggers, in the setup view
 * and in the run (done green, error red, not reached dashed grey, each with its status pill on the top edge). The bordered "N trigger" pill with the bolt is
 * the card's own, seated on the bottom edge (a diamond's on its lower-left edge, a hexagon's and a wait's past their curves). The dotted box is the layout
 * box (`stepShapeSize`): the dot at its bottom-mid is the `out` port, which stands below the pill, so the wire never runs through it. 0 draws nothing.
 */
export const ShapeTriggers: Story = {
  render: () => (
    <div>
      {([['Cài đặt', undefined], ['Xong', { state: 'done', label: 'Xong · <1s' }], ['Lỗi', { state: 'error', label: 'Lỗi · Zalo OA' }], ['Chưa tới', { state: 'notRun', label: 'Chưa tới' }]] as const).map(([name, status]) => (
        <div key={name}>
          <p style={{ margin: '16px 24px 0', color: 'var(--muted)', fontSize: 13 }}>{name}</p>
          {TRIGGER_SHAPES.map((item) => (
            <Row key={item.shape}>
              {TRIGGER_COUNTS.map((triggers) => {
                const props = { ...item, triggers, triggerLabel, ...(status === undefined ? {} : { status }) };
                return (
                  <Boxed key={triggers} box={stepShapeSize(item.shape, props)}>
                    <StepShape {...props} renderPort={port} onTriggersPress={() => undefined} />
                  </Boxed>
                );
              })}
            </Row>
          ))}
        </div>
      ))}
    </div>
  ),
};

/** Look at: the loop node with 0, 1 and 3 triggers, setup and run; the pill on the left of the bottom edge, the `next` exit moved right of the wire so the two pills never meet, the wire's port below the pill (the box is `loopNodeBox`). */
export const LoopTriggers: Story = {
  render: () => {
    const common = { openLabel: 'Mở các bước trong vòng lặp', triggerLabel, onTriggersPress: () => undefined } as const;
    return (
      <Row>
        {TRIGGER_COUNTS.map((triggers) => (
          <Boxed key={`s${String(triggers)}`} box={loopNodeBox({ triggers, triggerLabel })}>
            <LoopNode {...common} triggers={triggers} stepId="remind" variant="until" title="Nhắc khách cọc" line="Tới khi khách cọc · mỗi 1 ngày" exits={[{ id: 'next', label: 'đã cọc' }, { id: 'exhausted', label: 'hết 5 lần' }]} renderPort={port} />
          </Boxed>
        ))}
        {TRIGGER_COUNTS.map((triggers) => (
          <Boxed key={`r${String(triggers)}`} box={loopNodeBox({ triggers, triggerLabel })}>
            <LoopNode {...common} triggers={triggers} stepId="send" variant="forEach" title="Gửi lịch cho từng khách" line="Mỗi khách trong ca · 48 khách" activity="done" status={{ state: 'done', label: 'Xong 48/48' }} exits={[{ id: 'next', label: 'xong', taken: true }]} renderPort={port} />
          </Boxed>
        ))}
      </Row>
    );
  },
};
