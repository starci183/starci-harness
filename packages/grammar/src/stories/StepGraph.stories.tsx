import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type ReactNode } from 'react';
import { expect } from 'storybook/test';
import { FlowGraph, STEP_CARD, findOverlaps, layoutSteps, stepRowLines, type GraphEdge, type StepRunStatus } from '../core/ext/graph/index.js';
import { Pane, PaneGrid, PaneSection } from '../core/index.js';
import { nodeOf, StepFlow, type FlowRoad, type FlowStep } from './stepFlow.js';
import { morePeople, PARLEY, PEOPLE, REMINDER_ROADS, REMINDER_STEPS, STAYLINE } from './stepFlowData.js';

/**
 * A WORKFLOW DRAWN AS A GRAPH: `layoutSteps` places the steps and routes the roads (the same on a server), the step parts draw them on a `PlacedGraph`. The
 * reading view is the steps and one soft grey line: no dots on the ground, no arrow heads, no ports, no frame of its own in a white pane.
 */
const meta: Meta = { title: 'Graph/Step graph', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** The white pane a workflow page draws its graph in: the graph has no frame of its own there. */
const White = ({ children }: { readonly children: ReactNode }) => (
  <PaneGrid label="Workflow" areas={{ base: ['main'] }} columns={{ base: ['fill'] }}>
    <Pane area="main" content="full" scroll label="Workflow"><PaneSection>{children}</PaneSection></Pane>
  </PaneGrid>
);

/**
 * Look at: wide cards down the straight run, narrow ones in the branches; the vendor's logo in a step's tile; three faces and "+2" on the step five people can
 * approve (hover, focus or tap it for all of them); yes and no out of the diamond's sides; the road back as its pill. On a phone the branches stand under each other.
 */
export const Reading: Story = {
  render: () => <White><StepFlow label="Remind a guest" steps={REMINDER_STEPS} roads={REMINDER_ROADS} /></White>,
  play: async () => {
    // Nothing overlaps, on a wide screen or across a phone: the layout is plain code, so it is asked without a page.
    for (const across of [undefined, 358]) {
      const { layout, links } = layoutSteps(REMINDER_STEPS.map(nodeOf), REMINDER_ROADS, across === undefined ? {} : { across });
      const sized = REMINDER_STEPS.map((step) => ({ id: step.id, width: layout.boxes[step.id]?.width ?? 0, height: layout.boxes[step.id]?.height ?? 0 }));
      await expect(findOverlaps(sized, links, layout)).toEqual([]);
    }
  },
};

/** A fork whose two steps have more to say than a column of its own holds: one says who it is given to, one what is running. */
const LONG_STEPS: readonly FlowStep[] = [
  { id: 'kept', shape: { shape: 'if', title: 'Booking kept?', subtitle: 'By the reply' } },
  { id: 'record', card: { kind: 'action', title: 'Write it into the appointment book', subtitle: 'The book at the front desk', state: { label: '1 running' } } },
  { id: 'offer', card: { kind: 'action', title: 'Offer the guest a new time', subtitle: 'Asks first, then sends it', state: { label: '2 waiting' } } },
];
const LONG_ROADS: readonly FlowRoad[] = [{ id: 'yes', source: 'kept', target: 'record', label: 'Yes' }, { id: 'no', source: 'kept', target: 'offer', label: 'No' }];

/**
 * Look at: on a wide screen the two branches are as wide as the longer of their names needs, never wider than a step of the main road, so each name and each line
 * stands on one line beside what ends its row; on a phone they share the width and stack as before.
 */
export const BranchesAsWideAsTheirWords: Story = {
  render: () => <White><StepFlow label="Two branches with long names" steps={LONG_STEPS} roads={LONG_ROADS} /></White>,
  play: async () => {
    const { layout } = layoutSteps(LONG_STEPS.map(nodeOf), LONG_ROADS);
    const [record, offer] = [layout.boxes['record'], layout.boxes['offer']];
    await expect(record?.width).toBe(offer?.width);
    await expect(record?.width).toBeGreaterThan(STEP_CARD.branch);
    await expect(record?.width).toBeLessThanOrEqual(STEP_CARD.width);
    for (const step of LONG_STEPS) {
      if (!('card' in step)) continue;
      const lines = stepRowLines({ ...step.card, width: layout.boxes[step.id]?.width ?? 0 });
      await expect([lines.title, lines.line, lines.isStacked]).toEqual([1, 1, false]);
    }
    const phone = layoutSteps(LONG_STEPS.map(nodeOf), LONG_ROADS, { across: 358 });
    await expect(phone.layout.boxes['record']?.width).toBeLessThan(STEP_CARD.branch);
  },
};

const RUN: Readonly<Record<string, StepRunStatus>> = {
  due: { state: 'done', label: 'Done · 1s' },
  write: { state: 'done', label: 'Done · 12s' },
  send: { state: 'done', label: 'Done · 2s' },
  reply: { state: 'done', label: 'Done · 3h' },
  keeps: { state: 'done', label: 'Yes' },
  both: { state: 'running', label: 'Running' },
  record: { state: 'error', label: 'Error' },
  calendar: { state: 'running', label: 'Running' },
};
const REACHED = new Set([...Object.keys(RUN), 'fork']);
const inRun = (step: FlowStep): FlowStep => {
  const status = RUN[step.id];
  if ('card' in step) {
    const { state: _count, ...card } = step.card;
    return { ...step, isDimmed: status === undefined, card: { ...card, ...(status === undefined ? {} : { status }) } };
  }
  if ('shape' in step) {
    const { state: _count, ...shape } = step.shape;
    return { ...step, shape: { ...shape, ...(status === undefined ? { dimmed: true } : { status }) } };
  }
  return step;
};
const runRoad = (road: FlowRoad): FlowRoad => ({ ...road, run: REACHED.has(road.source) && REACHED.has(road.target) ? 'taken' : 'untaken' });

/** Look at: a run on the same graph: each step's state on its top edge with its line in the state's tone, the roads taken in green, what it did not reach faded. */
export const Running: Story = { render: () => <White><StepFlow label="Remind a guest, a run" steps={REMINDER_STEPS.map(inRun)} roads={REMINDER_ROADS.map(runRoad)} /></White> };

/** Look at: the editing view alone shows a port at each end of a road and a "+" on it, clear of its words. */
export const Editing: Story = { render: () => <StepFlow label="Edit the reminder" steps={REMINDER_STEPS} roads={REMINDER_ROADS} editable /> };

const LABELS = { done: 'Done', running: 'Running', wait: 'Waiting', error: 'Error', skipped: 'Skipped', todo: 'Not yet' } as const;

/** Look at: `FlowGraph` lays the same facts out by itself: the logo in place of a node's glyph, the people at the end of its head. */
export const InFlowGraph: Story = {
  render: () => (
    <White>
      <FlowGraph
        label="A short flow"
        height="content"
        statusLabels={LABELS}
        nodes={[
          { id: 'ask', label: 'Ask for the menu', status: 'done', mark: PARLEY },
          { id: 'check', label: 'Check the menu', status: 'running', people: PEOPLE, peopleLabel: '5 people can check', morePeopleLabel: morePeople },
          { id: 'post', label: 'Put it on the page', status: 'todo', mark: STAYLINE, people: { placeholder: 'Whoever is on duty' } },
        ]}
        edges={[{ id: 'a', source: 'ask', target: 'check' }, { id: 'b', source: 'check', target: 'post' }]}
      />
    </White>
  ),
};

const LONG_EDGES: readonly GraphEdge[] = Array.from({ length: 8 }, (_, index) => ({ id: `e${String(index)}`, source: `s${String(index)}`, target: `s${String(index + 1)}` }));

/** Look at: a still picture (`interactive={false}`) with `floorZoom`: it opens at that zoom on its first step, and follows the running one as the button moves it. */
export const StillFloor: Story = {
  render: () => {
    const [at, setAt] = useState(0);
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, inlineSize: 520 }}>
        <button type="button" onClick={() => setAt((current) => (current + 1) % 9)}>Next step ({String(at + 1)})</button>
        <div style={{ blockSize: 420 }}>
          <FlowGraph
            label="A long flow"
            nodes={Array.from({ length: 9 }, (_, index) => ({ id: `s${String(index)}`, label: `Step ${String(index + 1)}`, status: index < at ? ('done' as const) : index === at ? ('running' as const) : ('todo' as const) }))}
            edges={LONG_EDGES}
            statusLabels={LABELS}
            interactive={false}
            floorZoom={0.8}
          />
        </div>
      </div>
    );
  },
};
