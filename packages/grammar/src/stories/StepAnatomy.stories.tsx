import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type ReactElement, type ReactNode } from 'react';
import { expect } from 'storybook/test';
import {
  FlowGraph,
  LoopNode,
  STEP_CARD,
  StepCard,
  StepShape,
  StepWire,
  stepCardBox,
  stepCardHeight,
  stepCardPorts,
  stepChipRise,
  type FlowNode,
  type GraphEdge,
  type LayoutPort,
  type LoopNodeProps,
  type StepCardModeLabels,
  type StepCardProps,
  type StepEditTagLabels,
  type StepShapeProps,
} from '../core/ext/graph/index.js'
import { loopNodeBox, loopNodePorts } from "../core/ext/graph/steps/loopNodeSize.js"
import { stepCardFrame } from "../core/ext/graph/stepCardLook.js"
import { stepShapePorts, stepShapeSize } from "../core/ext/graph/steps/stepShapeSize.js"
import '../core/ext/graph/styles.css';

/**
 * THE WORKFLOW NODE ANATOMY (owner-locked 2026-12-08, rule 7 2026-12-18), every rule drawn on every node shape (a card, the if diamond, the switch hexagon,
 * a parallel, a wait, the loop node) and MEASURED on the rendered page by each story's `play` (the numbers land in `window.__stepAnatomy`):
 * 1. ONE badge slot, centred on the top border (a diamond's top vertex) and straddling it: the run status in the run view, the edit tag in the editor (one
 *    of them, by priority: problem, changed, new). The wire in ends at the top of whichever chip is shown.
 * 2. The triggers chip centred on the bottom border, straddling it; the way out starts at its bottom. No trigger: the way out is the hollow dot at the
 *    middle of the bottom border.
 * 3. The mode chip in the body's footer row, inside the frame, never on the border.
 * 4. An execution node (a card) has one in port and one out port; only an if has two outs, yes down and no right, one wire per port.
 * 6. A wire's words: a pill centred on the line, the words inside it.
 * 7. No badge in a corner: every chip that meets the top or bottom border is centred on the node.
 * The words are the story's (the app's), never the Grammar's.
 */
const meta: Meta = { title: 'Graph/Step anatomy (rules 1-7)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const MODES: StepCardModeLabels = { ask: 'Hỏi trước', studio: 'Studio', manual: 'Tự làm' };
const TAGS: StepEditTagLabels = { problem: 'Có lỗi', changed: 'Đã đổi', new: 'Mới' };
const triggerLabel = (n: number): string => `${String(n)} trigger`;

/** What one probe draws: a card, a shape or a loop with its props. */
type Part =
  | { readonly kind: 'card'; readonly props: StepCardProps }
  | { readonly kind: 'shape'; readonly props: StepShapeProps }
  | { readonly kind: 'loop'; readonly props: LoopNodeProps };

const boxOf = (part: Part): { readonly width: number; readonly height: number } =>
  part.kind === 'card' ? stepCardBox(part.props.rows?.length ?? 0, part.props) : part.kind === 'shape' ? stepShapeSize(part.props.shape, part.props) : loopNodeBox(part.props);

const portsOf = (part: Part): readonly LayoutPort[] =>
  part.kind === 'card' ? stepCardPorts(part.props.rows?.length ?? 0, part.props) : part.kind === 'shape' ? stepShapePorts(part.props.shape, part.props) : loopNodePorts(part.props.variant, part.props);

/** The canvas's handle at a port: a 6px dot standing for the app's `StepPort`, tagged with its id so the measure finds it. */
const dot = (port: LayoutPort): ReactElement => (
  <span data-port={port.id} style={{ position: 'absolute', inlineSize: 6, blockSize: 6, borderRadius: 3, background: 'var(--foreground)', transform: 'translate(-50%, -50%)' }} />
);

const WIRE = 44;

/**
 * One node as a canvas places it: its layout box, a wire into its top ending `stepChipRise(props)` above it (on the chip's top when it draws one), and its
 * wire out from every out port (the hollow start dot is the wire's).
 */
const Probe = ({ id, part, label }: { readonly id: string; readonly part: Part; readonly label?: string }): ReactElement => {
  const box = boxOf(part);
  const ports = portsOf(part);
  const rise = stepChipRise(part.props);
  const outs = ports.filter((port) => !port.id.startsWith('in'));
  const node =
    part.kind === 'card' ? (
      <div {...stepCardFrame(part.props.status)} data-frame style={{ position: 'relative', display: 'flex', boxSizing: 'border-box', inlineSize: STEP_CARD.width, blockSize: stepCardHeight(part.props.rows?.length ?? 0, part.props), borderRadius: 'var(--grammar-radius-surface)', background: 'var(--surface)' }}>
        <StepCard {...part.props} />
      </div>
    ) : part.kind === 'shape' ? (
      <StepShape {...part.props} renderPort={dot} />
    ) : (
      <LoopNode {...part.props} renderPort={dot} />
    );
  return (
    <figure data-anatomy={id} data-part={part.kind} data-shape={part.kind === 'shape' ? part.props.shape : part.kind} style={{ position: 'relative', margin: `${String(WIRE + 8)}px 40px ${String(WIRE + 24)}px`, inlineSize: box.width, blockSize: box.height }}>
      <svg data-wire="in" width={box.width} height={WIRE} style={{ position: 'absolute', insetInlineStart: 0, insetBlockStart: -WIRE, overflow: 'visible' }} aria-hidden>
        <StepWire points={[{ x: box.width / 2, y: 0 }, { x: box.width / 2, y: WIRE - rise }]} />
      </svg>
      {node}
      {part.kind === 'card' ? ports.map((port) => <span key={port.id} style={{ position: 'absolute', insetInlineStart: port.at?.x, insetBlockStart: port.at?.y }}>{dot(port)}</span>) : null}
      <svg data-wire="out" width={box.width + WIRE} height={box.height + WIRE} style={{ position: 'absolute', inset: 0, overflow: 'visible', pointerEvents: 'none' }} aria-hidden>
        {outs.map((port) => {
          const at = port.at ?? { x: 0, y: 0 };
          const end = port.side === 'EAST' ? { x: at.x + WIRE, y: at.y } : { x: at.x, y: at.y + WIRE };
          return <StepWire key={port.id} id={port.id} points={[at, end]} {...(label !== undefined && port.side === 'EAST' ? { label } : {})} />;
        })}
      </svg>
      <figcaption style={{ position: 'absolute', insetBlockStart: '100%', insetInlineStart: 0, marginBlockStart: WIRE + 4, color: 'var(--muted)', fontSize: 11, whiteSpace: 'nowrap' }}>{id}</figcaption>
    </figure>
  );
};

const Row = ({ children }: { readonly children: ReactNode }): ReactElement => <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start' }}>{children}</div>;

/** One check of one node: what was measured, against what, and whether it holds (within a pixel). */
interface AnatomyCheck {
  readonly node: string;
  readonly rule: string;
  readonly ok: boolean;
  readonly detail: string;
}

const near = (a: number, b: number, tolerance = 1.5): boolean => Math.abs(a - b) <= tolerance;
const fmt = (n: number): string => n.toFixed(1);

/**
 * Measures every probe of the page: the frame (a card's frame, a shape's outline, the loop node), the top slot, the triggers chip, the mode chip, the
 * ports and the wires, in screen pixels.
 */
const measureAnatomy = (root: ParentNode): readonly AnatomyCheck[] => {
  const checks: AnatomyCheck[] = [];
  for (const figure of Array.from(root.querySelectorAll<HTMLElement>('[data-anatomy]'))) {
    const node = figure.dataset.anatomy ?? '';
    const part = figure.dataset.part;
    const add = (rule: string, ok: boolean, detail: string): void => {
      checks.push({ node, rule, ok, detail });
    };
    const frameEl = part === 'card' ? figure.querySelector('[data-frame]') : part === 'shape' ? figure.querySelector('.starci-step-shape-outline') : figure.querySelector('.starci-loop-node');
    if (frameEl === null) {
      add('frame', false, 'no frame drawn');
      continue;
    }
    const frame = frameEl.getBoundingClientRect();
    const cx = frame.left + frame.width / 2;
    const slot = figure.querySelector('[data-slot="top"]')?.getBoundingClientRect();
    const tip = figure.querySelector('[data-wire="in"] .starci-graph-wire')?.getBoundingClientRect();
    // Rules 1 and 7: the slot centred on the top border, straddling it; the wire in ends on its top (on the frame's top with no chip).
    if (slot !== undefined) {
      add('slot centred', near(slot.left + slot.width / 2, cx), `slot cx ${fmt(slot.left + slot.width / 2)} node cx ${fmt(cx)}`);
      add('slot straddles top', slot.top < frame.top && slot.bottom > frame.top && near(slot.top + slot.height / 2, frame.top), `slot ${fmt(slot.top)}..${fmt(slot.bottom)} top border ${fmt(frame.top)}`);
      if (tip !== undefined) add('wire in ends at chip top', near(tip.bottom, slot.top), `wire tip ${fmt(tip.bottom)} chip top ${fmt(slot.top)}`);
      const status = figure.querySelector('[data-slot="top"]:not(.starci-step-tag)');
      if (status !== null) {
        const glyph = status.querySelector('svg')?.getBoundingClientRect();
        const words = status.querySelector('.starci-core-inline-status-label')?.getBoundingClientRect();
        add('status glyph before words', glyph !== undefined && words !== undefined && glyph.right <= words.left + 0.5, glyph === undefined ? 'no glyph' : `glyph right ${fmt(glyph.right)} words left ${fmt(words?.left ?? 0)}`);
      }
    } else if (tip !== undefined) add('wire in ends at the top border', near(tip.bottom, frame.top), `wire tip ${fmt(tip.bottom)} top ${fmt(frame.top)}`);
    if (figure.querySelectorAll('[data-slot="top"]').length > 1) add('one badge slot', false, 'two chips in the top slot');
    // Rule 2: the triggers chip centred on the bottom border; the way out starts at its bottom. No trigger: at the middle of the bottom border.
    const pill = figure.querySelector('.starci-step-triggers')?.getBoundingClientRect();
    const outs = Array.from(figure.querySelectorAll<HTMLElement>('[data-port]')).filter((el) => !(el.dataset.port ?? '').startsWith('in'));
    const down = outs.filter((el) => el.dataset.port === 'out' || el.dataset.port === 'next').map((el) => el.getBoundingClientRect());
    const out = down[0];
    if (pill !== undefined) {
      add('trigger chip centred', near(pill.left + pill.width / 2, cx), `chip cx ${fmt(pill.left + pill.width / 2)} node cx ${fmt(cx)}`);
      add('trigger chip straddles bottom', pill.top < frame.bottom && pill.bottom > frame.bottom && near(pill.top + pill.height / 2, frame.bottom), `chip ${fmt(pill.top)}..${fmt(pill.bottom)} bottom border ${fmt(frame.bottom)}`);
      if (out !== undefined) add('out port at chip bottom', near(out.top + out.height / 2, pill.bottom) && near(out.left + out.width / 2, cx), `out ${fmt(out.left + out.width / 2)},${fmt(out.top + out.height / 2)} chip bottom ${fmt(pill.bottom)}`);
    } else if (out !== undefined) {
      add('out port mid bottom border', near(out.top + out.height / 2, frame.bottom) && near(out.left + out.width / 2, cx), `out ${fmt(out.left + out.width / 2)},${fmt(out.top + out.height / 2)} bottom ${fmt(frame.bottom)}`);
      const start = figure.querySelector('[data-wire="out"] .starci-graph-wire-dot');
      add('hollow start dot', start !== null, start === null ? 'no start dot' : 'the wire draws its start dot');
    }
    // Rule 4: one in and one out on a card; the if's yes down and no right.
    const ins = figure.querySelectorAll('[data-port^="in"]').length;
    if (part === 'card') add('one in, one out', ins === 1 && outs.length === 1, `${String(ins)} in, ${String(outs.length)} out`);
    if (figure.dataset.shape === 'if') {
      const yes = figure.querySelector('[data-port="out"]')?.getBoundingClientRect();
      const no = figure.querySelector('[data-port="side"]')?.getBoundingClientRect();
      add('if: yes down, no right', yes !== undefined && no !== undefined && near(yes.left + yes.width / 2, cx) && near(no.left + no.width / 2, frame.right), `yes ${fmt((yes?.left ?? 0) + 3)} no ${fmt((no?.left ?? 0) + 3)} right ${fmt(frame.right)}`);
    }
    // Rule 3: the mode chip inside the frame, off its borders.
    const mode = figure.querySelector('.starci-step-card-mode')?.getBoundingClientRect();
    if (mode !== undefined) add('mode chip in body', mode.top > frame.top + 1 && mode.bottom < frame.bottom - 1 && mode.left > frame.left && mode.right < frame.right, `mode ${fmt(mode.top)}..${fmt(mode.bottom)} frame ${fmt(frame.top)}..${fmt(frame.bottom)}`);
    // Rule 7: no badge in a corner: every chip that meets the top or bottom border is centred.
    for (const chip of Array.from(figure.querySelectorAll('.starci-step-state, .starci-step-triggers, .starci-step-card-mode, [data-component="Badge"]'))) {
      const r = chip.getBoundingClientRect();
      const meets = (y: number): boolean => r.top < y && r.bottom > y;
      if ((meets(frame.top) || meets(frame.bottom)) && !near(r.left + r.width / 2, cx)) add('no corner badge', false, `${chip.className} off centre at ${fmt(r.left + r.width / 2)}`);
    }
    // Rule 6: a wire's words in a pill centred on its line, the words inside it.
    for (const words of Array.from(figure.querySelectorAll('.starci-graph-wire-words'))) {
      const rect = words.querySelector('.starci-graph-wire-pill')?.getBoundingClientRect();
      const text = words.querySelector('.starci-graph-wire-label')?.getBoundingClientRect();
      const line = words.closest('.starci-graph-wire')?.querySelector('.starci-graph-wire-line')?.getBoundingClientRect();
      if (rect === undefined || text === undefined || line === undefined) continue;
      add('wire label centred on line', near(rect.top + rect.height / 2, line.top + line.height / 2, 2), `pill cy ${fmt(rect.top + rect.height / 2)} line cy ${fmt(line.top + line.height / 2)}`);
      add('wire label text inside', text.left >= rect.left && text.right <= rect.right && text.top >= rect.top - 1 && text.bottom <= rect.bottom + 1, `text ${fmt(text.left)}..${fmt(text.right)} pill ${fmt(rect.left)}..${fmt(rect.right)}`);
    }
  }
  return checks;
};

/** Measures the page, hands the numbers to `window.__stepAnatomy` (a runner reads them) and fails on any check that does not hold. */
const playAnatomy: Story['play'] = async ({ canvasElement }) => {
  await new Promise((resolve) => setTimeout(resolve, 300));
  const checks = measureAnatomy(canvasElement);
  (window as unknown as { __stepAnatomy?: readonly AnatomyCheck[] }).__stepAnatomy = checks;
  await expect(checks.length).toBeGreaterThan(0);
  await expect(checks.filter((check) => !check.ok)).toEqual([]);
};

const RUN = { done: { state: 'done', label: 'Xong · 2s' }, running: { state: 'running', label: 'Đang làm' }, waiting: { state: 'waiting', label: 'Chờ duyệt' }, error: { state: 'error', label: 'Lỗi' } } as const;

/** Look at: the run view. Each shape's status chip on the centred top slot (the diamond's on its top vertex), the wire in ending on the chip's top. */
export const RunView: Story = {
  render: () => (
    <Row>
      <Probe id="card done" part={{ kind: 'card', props: { kind: 'action', title: 'Gửi báo giá', subtitle: 'Zalo OA', status: RUN.done } }} />
      <Probe id="if running" part={{ kind: 'shape', props: { shape: 'if', title: 'Được duyệt?', status: RUN.running } }} />
      <Probe id="switch waiting" part={{ kind: 'shape', props: { shape: 'switch', title: 'Loại khách', count: '3 nhánh', status: RUN.waiting } }} />
      <Probe id="parallel done" part={{ kind: 'shape', props: { shape: 'parallel', title: 'Báo cùng lúc', status: RUN.done } }} />
      <Probe id="wait waiting" part={{ kind: 'shape', props: { shape: 'wait', title: 'Chờ khách cọc', subtitle: 'tối đa 24 giờ', status: RUN.waiting } }} />
      <Probe id="loop error" part={{ kind: 'loop', props: { stepId: 'l', variant: 'forEach', title: 'Báo giá từng dịch vụ', line: 'Mỗi dịch vụ · 5', openLabel: 'Mở vòng lặp', status: RUN.error } }} />
      <Probe id="card not reached" part={{ kind: 'card', props: { kind: 'action', title: 'Lưu đơn', status: { state: 'notRun', label: 'Chưa tới' } } }} />
    </Row>
  ),
  play: playAnatomy,
};

/** Look at: the editor. The SAME slot shows one edit tag by priority (Có lỗi over Đã đổi over Mới); with a status too, the status wins. */
export const EditorView: Story = {
  render: () => (
    <Row>
      <Probe id="card new" part={{ kind: 'card', props: { kind: 'action', title: 'Gửi báo giá', tags: ['new'], tagLabels: TAGS } }} />
      <Probe id="if changed+new: Đã đổi" part={{ kind: 'shape', props: { shape: 'if', title: 'Được duyệt?', tags: ['new', 'changed'], tagLabels: TAGS } }} />
      <Probe id="switch all three: Có lỗi" part={{ kind: 'shape', props: { shape: 'switch', title: 'Loại khách', count: '3 nhánh', tags: ['new', 'changed', 'problem'], tagLabels: TAGS } }} />
      <Probe id="wait new" part={{ kind: 'shape', props: { shape: 'wait', title: 'Chờ khách cọc', tags: ['new'], tagLabels: TAGS } }} />
      <Probe id="loop changed" part={{ kind: 'loop', props: { stepId: 'l', variant: 'until', title: 'Nhắc tới khi cọc', line: 'mỗi 1 ngày', openLabel: 'Mở vòng lặp', tags: ['changed'], tagLabels: TAGS } }} />
      <Probe id="card status wins" part={{ kind: 'card', props: { kind: 'action', title: 'Lưu đơn', tags: ['problem'], tagLabels: TAGS, status: RUN.done } }} />
    </Row>
  ),
  play: playAnatomy,
};

/** Look at: the triggers chip centred on the bottom border (the diamond's bottom vertex), straddling it; the wire out starts at its bottom. */
export const TriggerChip: Story = {
  render: () => (
    <Row>
      <Probe id="card 3 trigger" part={{ kind: 'card', props: { kind: 'action', title: 'Nhận đơn mới', triggers: 3, triggerLabel } }} />
      <Probe id="card narrow name" part={{ kind: 'card', props: { kind: 'ai', title: 'Soạn trả lời', subtitle: 'Một mô tả dài hai dòng để thẻ cao hơn', triggers: 1, triggerLabel, status: RUN.running } }} />
      <Probe id="if 2 trigger" part={{ kind: 'shape', props: { shape: 'if', title: 'Đủ hàng?', triggers: 2, triggerLabel } }} />
      <Probe id="switch 1 trigger" part={{ kind: 'shape', props: { shape: 'switch', title: 'Loại khách', count: '3 nhánh', triggers: 1, triggerLabel } }} />
      <Probe id="wait 1 trigger" part={{ kind: 'shape', props: { shape: 'wait', title: 'Chờ khách cọc', triggers: 1, triggerLabel } }} />
      <Probe id="loop 4 trigger" part={{ kind: 'loop', props: { stepId: 'l', variant: 'forEach', title: 'Từng dịch vụ', line: 'Mỗi dịch vụ · 5', openLabel: 'Mở vòng lặp', triggers: 4, triggerLabel, exits: [{ id: 'next', label: 'Xong' }] } }} />
    </Row>
  ),
  play: playAnatomy,
};

/** Look at: no trigger. The way out is the wire's hollow start dot at the middle of the bottom border. */
export const NoTrigger: Story = {
  render: () => (
    <Row>
      <Probe id="card" part={{ kind: 'card', props: { kind: 'action', title: 'Gửi báo giá' } }} />
      <Probe id="parallel" part={{ kind: 'shape', props: { shape: 'parallel', title: 'Báo cùng lúc' } }} />
      <Probe id="loop" part={{ kind: 'loop', props: { stepId: 'l', variant: 'forEach', title: 'Từng dịch vụ', line: 'Mỗi dịch vụ · 5', openLabel: 'Mở vòng lặp' } }} />
    </Row>
  ),
  play: playAnatomy,
};

/** Look at: the mode chip ("Hỏi trước", "Studio", "Tự làm") in the body's footer row of every shape, never on a border or in a corner. */
export const ModeChip: Story = {
  render: () => (
    <Row>
      <Probe id="card ask" part={{ kind: 'card', props: { kind: 'approval', title: 'Duyệt báo giá', mode: 'ask', modeLabels: MODES, triggers: 1, triggerLabel } }} />
      <Probe id="control card studio" part={{ kind: 'card', props: { kind: 'parallel', title: 'Song song', mode: 'studio', modeLabels: MODES, rows: [{ id: 'a', label: 'Zalo', tone: 'branch' }, { id: 'b', label: 'Email', tone: 'branch' }] } }} />
      <Probe id="if manual" part={{ kind: 'shape', props: { shape: 'if', title: 'Đủ hàng?', mode: 'manual', modeLabels: MODES } }} />
      <Probe id="switch ask" part={{ kind: 'shape', props: { shape: 'switch', title: 'Loại khách', count: '3 nhánh', mode: 'ask', modeLabels: MODES, status: RUN.done } }} />
      <Probe id="wait studio" part={{ kind: 'shape', props: { shape: 'wait', title: 'Chờ khách cọc', mode: 'studio', modeLabels: MODES, triggers: 1, triggerLabel } }} />
      <Probe id="loop manual" part={{ kind: 'loop', props: { stepId: 'l', variant: 'forEach', title: 'Từng dịch vụ', line: 'Mỗi dịch vụ · 5', openLabel: 'Mở vòng lặp', mode: 'manual', modeLabels: MODES } }} />
    </Row>
  ),
  play: playAnatomy,
};

/** Look at: one in, one out on a card; the if's two outs, yes down and no right with its words in a pill centred on the line. */
export const PortsAndWireLabels: Story = {
  render: () => (
    <Row>
      <Probe id="card" part={{ kind: 'card', props: { kind: 'action', title: 'Gửi báo giá', status: RUN.done } }} />
      <Probe id="if" label="Không" part={{ kind: 'shape', props: { shape: 'if', title: 'Được duyệt?', status: RUN.done } }} />
    </Row>
  ),
  play: playAnatomy,
};

/** A flow long enough that its whole fit is under 0.8; the run is at step `at` (the steps before it done). */
const longFlow = (at: number): readonly FlowNode[] =>
  Array.from({ length: 9 }, (_, index) => ({
    id: `s${String(index)}`,
    label: `Bước ${String(index + 1)}`,
    status: index < at ? ('done' as const) : index === at ? ('running' as const) : ('todo' as const),
    card: { kind: 'action' as const, subtitle: 'Một việc của luồng' },
  }));
const LONG_EDGES: readonly GraphEdge[] = Array.from({ length: 8 }, (_, index) => ({ id: `e${String(index)}`, source: `s${String(index)}`, target: `s${String(index + 1)}` }));
const LABELS = { done: 'Xong', running: 'Đang làm', wait: 'Chờ', error: 'Lỗi', skipped: 'Bỏ qua', todo: 'Chưa tới' } as const;

/**
 * Look at: a still picture (`interactive={false}`) with `floorZoom={0.8}`: a flow whose whole fit is about 0.45 opens AT 0.8 with its first step at the top
 * (the run is at it), then follows the active step (`FlowGraph`'s `focusId` falls back to the running step): press "Bước tiếp" and the running step glides
 * to the middle of the frame, never scrolling past the graph's top.
 */
export const StillFloor: Story = {
  render: () => {
    const [at, setAt] = useState(0);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, inlineSize: 520 }}>
        <button type="button" onClick={() => setAt((current) => (current + 1) % 9)}>Bước tiếp ({String(at + 1)})</button>
        <div style={{ blockSize: 420 }}>
          <FlowGraph label="Luồng dài" nodes={longFlow(at)} edges={LONG_EDGES} statusLabels={LABELS} interactive={false} floorZoom={0.8} />
        </div>
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
    await wait(1200);
    const zoomOf = (): number => {
      const viewport = canvasElement.querySelector<HTMLElement>('.react-flow__viewport');
      return viewport === null ? 0 : new DOMMatrixReadOnly(getComputedStyle(viewport).transform).a;
    };
    const pane = (): DOMRect | undefined => canvasElement.querySelector('.react-flow')?.getBoundingClientRect();
    const box = (id: string): DOMRect | undefined => canvasElement.querySelector(`.react-flow__node[data-id="${id}"]`)?.getBoundingClientRect();
    const opened = { zoom: zoomOf(), frame: pane(), first: box('s0') };
    const button = Array.from(canvasElement.querySelectorAll('button')).find((each) => each.textContent?.startsWith('Bước tiếp') === true);
    for (let step = 0; step < 5; step += 1) button?.click();
    await wait(1500);
    const followed = { zoom: zoomOf(), frame: pane(), step: box('s5') };
    const middle = (followed.frame?.top ?? 0) + (followed.frame?.height ?? 0) / 2;
    const checks: AnatomyCheck[] = [
      { node: 'still floor', rule: 'held at the floor', ok: near(opened.zoom, 0.8, 0.01), detail: `zoom ${opened.zoom.toFixed(3)}` },
      { node: 'still floor', rule: 'opens with the first step at the top', ok: opened.frame !== undefined && opened.first !== undefined && opened.first.top - opened.frame.top < 48 && opened.first.top >= opened.frame.top, detail: `first step top ${fmt((opened.first?.top ?? 0) - (opened.frame?.top ?? 0))} px into the frame` },
      { node: 'still floor', rule: 'follows the active step at the floor', ok: near(followed.zoom, 0.8, 0.01) && followed.step !== undefined && near(followed.step.top + followed.step.height / 2, middle, 4), detail: `zoom ${followed.zoom.toFixed(3)}, step 6 centre ${fmt((followed.step?.top ?? 0) + (followed.step?.height ?? 0) / 2)} frame middle ${fmt(middle)}` },
    ];
    (window as unknown as { __stepAnatomy?: readonly AnatomyCheck[] }).__stepAnatomy = checks;
    await expect(checks.filter((check) => !check.ok)).toEqual([]);
  },
};
