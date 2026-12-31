import { useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import {
  LoopNode,
  PlacedGraph,
  StepBar,
  StepCard,
  StepJump,
  StepPort,
  StepShape,
  StepWire,
  layoutSteps,
  loopNodeBox,
  stepBarSize,
  stepCardBox,
  stepCardPorts,
  stepJumpWidth,
  stepShapeSize,
  useStepsAcross,
  type LayoutPort,
  type LoopNodeProps,
  type StepBarLook,
  type StepCardProps,
  type StepNode,
  type StepShapeProps,
  type StepsLaid,
} from '../core/ext/graph/index.js';
import { stepCardFrame } from '../core/ext/graph/stepCardLook.js';
import '../core/ext/graph/styles.css';

/** One step of a story's flow: a card, a shape, a loop or a bar, with the props it is drawn with (the layout adds its width). */
export type FlowStep =
  | { readonly id: string; readonly card: StepCardProps; readonly isDimmed?: boolean }
  | { readonly id: string; readonly shape: StepShapeProps }
  | { readonly id: string; readonly loop: LoopNodeProps }
  | { readonly id: string; readonly bar: StepBarLook; readonly count: number };

export interface FlowRoad {
  readonly id: string;
  readonly source: string;
  readonly target: string;
  readonly label?: string;
  readonly run?: 'taken' | 'untaken';
}

/** The step as the layout reads it: its kind and its box at a width. */
export const nodeOf = (step: FlowStep): StepNode => {
  if ('card' in step) return { id: step.id, box: (width, isStacked = false) => stepCardBox(step.card.rows?.length ?? 0, { ...step.card, width, isStacked }) };
  if ('loop' in step) return { id: step.id, box: (width, isStacked = false) => loopNodeBox({ ...step.loop, width, isStacked }) };
  if ('bar' in step) return { id: step.id, kind: 'bar', box: (width) => stepBarSize(step.count, width) };
  const { shape } = step.shape;
  return { id: step.id, ...(shape === 'if' || shape === 'end' ? { kind: shape } : {}), box: (width, isStacked = false) => stepShapeSize(shape, { ...step.shape, width, isStacked }) };
};

/** The step drawn at the width and in the form the layout gave it; on a canvas `port` draws the handle at each of its ports. */
export const drawStep = (step: FlowStep, width: number, port?: (at: LayoutPort) => ReactElement, isStacked = false): ReactNode => {
  const ports = port === undefined ? {} : { renderPort: port };
  if ('loop' in step) return <LoopNode {...step.loop} width={width} isStacked={isStacked} {...ports} />;
  if ('bar' in step) return <StepBar look={step.bar} count={step.count} width={width} {...ports} />;
  if ('shape' in step) return <StepShape {...step.shape} width={width} isStacked={isStacked} {...ports} />;
  return (
    <div style={{ position: 'relative', blockSize: '100%' }}>
      <div {...stepCardFrame(step.card.status, false, { isDimmed: step.isDimmed === true })}><StepCard {...step.card} width={width} isStacked={isStacked} /></div>
      {port === undefined ? null : stepCardPorts(step.card.rows?.length ?? 0, { ...step.card, width, isStacked }).map((at) => <span key={at.id} className="starci-step-shape-port" style={{ insetInlineStart: at.at?.x, insetBlockStart: at.at?.y }}>{port(at)}</span>)}
    </div>
  );
};

const pointsOf = (points: readonly (readonly [number, number])[]) => points.map(([x, y]) => ({ x, y }));
const middleOf = (label: { readonly x: number; readonly y: number; readonly width: number; readonly height: number } | undefined) => (label === undefined ? {} : { labelAt: { x: label.x + label.width / 2, y: label.y + label.height / 2 } });

/** How tall a laid-out flow stands. */
export const heightOf = (laid: StepsLaid<FlowRoad>): number =>
  Math.max(...Object.entries(laid.layout.positions).map(([id, at]) => at.y + (laid.layout.boxes[id]?.height ?? 0)), ...laid.jumps.map((jump) => jump.position.y + jump.height));

export interface StepFlowProps {
  readonly label: string;
  readonly steps: readonly FlowStep[];
  readonly roads: readonly FlowRoad[];
  /** The words of a road back, from the name of the step it goes to. */
  readonly backTo?: (name: string) => string;
  readonly editable?: boolean;
}

const nameOf = (step: FlowStep | undefined): string => (step === undefined ? '' : 'card' in step ? step.card.title : 'shape' in step ? step.shape.title : 'loop' in step ? step.loop.title : '');
const backWords = (name: string): string => `Back to: ${name}`;

/** A step graph the way an app draws one: `layoutSteps` places it, the step parts draw it on a `PlacedGraph`. A phone gives the layout its own room across. */
export const StepFlow = ({ label, steps, roads, backTo = backWords, editable = false }: StepFlowProps) => {
  const across = useStepsAcross();
  // Laid out once more in the page: the words are measured in the font of the Grammar's root, which stands only after the first render.
  const [isMounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const [selected, setSelected] = useState<string | null>(null);
  const [inserted, setInserted] = useState('');
  const laid = useMemo(() => {
    const words = (road: FlowRoad) => backTo(nameOf(steps.find((step) => step.id === road.target)));
    return { ...layoutSteps(steps.map(nodeOf), roads, { jumpWidth: (road) => stepJumpWidth(words(road)), ...(across === undefined ? {} : { across }) }), words };
  }, [steps, roads, across, backTo, isMounted]);
  const placed = steps.map((step) => ({ step, at: laid.layout.positions[step.id] ?? { x: 0, y: 0 }, box: laid.layout.boxes[step.id] ?? { width: 0, height: 0 } }));
  return (
    <div style={{ blockSize: heightOf(laid) + 88 }}>
      <PlacedGraph
        label={label}
        height="frame"
        selectedId={selected}
        onSelect={setSelected}
        nodes={[
          ...placed.map(({ step, at, box }) => ({ id: step.id, position: { x: at.x + box.width / 2, y: at.y + box.height / 2 }, width: box.width, height: box.height, render: () => drawStep(step, box.width, (at) => <StepPort port={at} editable={editable} />, laid.stacked.has(step.id)) })),
          ...laid.jumps.map((jump) => ({
            id: jump.id,
            kind: 'jump' as const,
            position: { x: jump.position.x + jump.width / 2, y: jump.position.y + jump.height / 2 },
            width: jump.width,
            height: jump.height,
            render: () => <StepJump targetId={jump.targetId} label={laid.words(jump.link)} width={jump.width} onJump={setSelected} isHighlighted={selected === jump.targetId} renderPort={(at) => <StepPort port={at} />} {...(jump.link.run === undefined ? {} : { run: jump.link.run })} />,
          })),
        ]}
        edges={[
          ...laid.links.map((road) => {
            const route = laid.layout.routes[road.id];
            return { id: road.id, source: road.source, target: road.target, render: () => <StepWire id={road.id} points={pointsOf(route?.points ?? [])} {...middleOf(route?.label)} {...(road.label === undefined ? {} : { label: road.label })} {...(road.run === undefined ? {} : { run: road.run })} editable={editable} insertLabel="Add a step here" onInsert={setInserted} /> };
          }),
          ...laid.jumps.map((jump) => ({ id: jump.link.id, source: jump.link.source, target: jump.id, render: () => <StepWire id={jump.link.id} points={pointsOf(jump.points)} {...middleOf(jump.label)} {...(jump.link.label === undefined ? {} : { label: jump.link.label })} {...(jump.link.run === undefined ? {} : { run: jump.link.run })} /> })),
        ]}
      />
      {editable ? <p>{inserted === '' ? 'Press a plus on a road.' : `onInsert("${inserted}")`}</p> : null}
    </div>
  );
};
