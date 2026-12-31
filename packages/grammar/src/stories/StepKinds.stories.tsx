import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState, type ReactNode } from 'react';
import { RoundStrip, StepBar, STEP_CARD, type LoopRound, type RoundStripWords, type StepCardProps } from '../core/ext/graph/index.js';
import { HeroBell, HeroPaperAirplane, HeroPencil, HeroTrash } from '../core/leaf/Icon/heroicons.js';
import type { MarkState } from '../core/statusMark.js';
import '../core/ext/graph/styles.css';
import { HeroChatBubbleLeftRight, HeroPencilSquare } from './heroicons.js';
import { drawStep, type FlowStep } from './stepFlow.js';
import { morePeople, PARLEY, PEOPLE, some, startsWays, STAYLINE } from './stepFlowData.js';

/** THE STEPS OF A WORKFLOW GRAPH, one by one: the card, the four shapes, the loop, the bars, and the people and the vendor a step names. */
const meta: Meta = { title: 'Graph/Step kinds', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const Grid = ({ children }: { readonly children: ReactNode }) => (
  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '40px 40px', padding: 24, background: 'var(--surface)', borderRadius: 24 }}>{children}</div>
);
const Named = ({ name, children }: { readonly name: string; readonly children: ReactNode }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
    <div style={{ display: 'flex', alignItems: 'center', minBlockSize: 108 }}>{children}</div>
    <span style={{ fontSize: 14 }}>{name}</span>
  </div>
);
const Card = (props: StepCardProps) => <div style={{ inlineSize: props.width ?? 300 }}>{drawStep({ id: 'card', card: props }, props.width ?? 300)}</div>;

const KINDS: readonly (readonly [string, FlowStep])[] = [
  ['A step', { id: 'a', card: { kind: 'action', icon: HeroPencilSquare, title: 'Write the reminder', subtitle: 'By service and time' } }],
  ['A vendor’s step', { id: 'b', card: { kind: 'action', mark: PARLEY, title: 'Send the reminder', subtitle: 'Parley' } }],
  ['A person’s step', { id: 'c', card: { kind: 'approval', title: 'Call the guest', subtitle: 'On duty', people: PEOPLE, peopleLabel: '5 people on duty', morePeopleLabel: morePeople } }],
  ['If', { id: 'd', shape: { shape: 'if', title: 'Booking kept?', subtitle: 'By the reply' } }],
  ['Switch', { id: 'e', shape: { shape: 'switch', title: 'What next?', count: '3 ways' } }],
  ['Parallel', { id: 'f', shape: { shape: 'parallel', title: 'At the same time', subtitle: 'Waits for both' } }],
  ['Wait', { id: 'g', shape: { shape: 'wait', title: 'Wait for the reply', subtitle: 'Runs out after 1 day', people: some('ada', 'ben', 'cleo'), peopleLabel: 'Guests waited for' } }],
  ['Loop', { id: 'h', loop: { stepId: 'h', variant: 'forEach', title: 'Remind each guest', line: 'Up to 50 guests', openLabel: 'Open the steps inside the loop', state: { label: '3 steps' } } }],
  ['Loop until', { id: 'i', loop: { stepId: 'i', variant: 'until', title: 'Ask again', line: 'Until it is paid, every day', openLabel: 'Open the steps inside the loop' } }],
  ['End', { id: 'j', shape: { shape: 'end', title: 'The guest confirmed' } }],
];

/** Look at: one of each kind: only the outline tells them apart, and the words are the app's. */
export const Kinds: Story = {
  render: () => (
    <Grid>
      {KINDS.map(([name, step]) => <Named key={step.id} name={name}><div style={{ inlineSize: 300 }}>{drawStep(step, 300)}</div></Named>)}
      <Named name="Fork and join"><div style={{ display: 'grid', gap: 40 }}><StepBar look="fork" count={2} width={260} /><StepBar look="join" count={2} width={260} label="Waits for both" /></div></Named>
    </Grid>
  ),
};

const call = { kind: 'action', icon: HeroChatBubbleLeftRight, title: 'Call the guest', subtitle: 'On duty' } as const satisfies StepCardProps;

/**
 * Look at: one to three faces; from four on, three and "+n", which opens the list of all of them with their lines; a role with nobody known yet as one neutral
 * disc whose words are its name and tooltip; the letters stay whole where the faces overlap.
 */
export const People: Story = {
  render: () => (
    <Grid>
      <Named name="One person"><Card {...call} people={some('ada')} peopleLabel="On duty" /></Named>
      <Named name="Two"><Card {...call} people={some('ada', 'ben')} peopleLabel="2 people on duty" /></Named>
      <Named name="Three"><Card {...call} people={some('ada', 'ben', 'cleo')} peopleLabel="3 people on duty" /></Named>
      <Named name="Four"><Card {...call} people={PEOPLE.slice(0, 4)} peopleLabel="4 people on duty" morePeopleLabel={morePeople} /></Named>
      <Named name="Five, in a narrow branch"><Card {...call} width={STEP_CARD.branch} people={PEOPLE} peopleLabel="5 people on duty" morePeopleLabel={morePeople} /></Named>
      <Named name="Nobody known yet"><Card {...call} subtitle="Whoever holds the record" people={{ placeholder: 'Whoever holds the record' }} /></Named>
    </Grid>
  ),
};

/** Look at: a logo from an address, a vendor the Grammar knows by name, and one with no logo at all, which keeps the step's own glyph. */
export const Vendors: Story = {
  render: () => (
    <Grid>
      <Named name="A picture’s address"><Card kind="action" mark={STAYLINE} title="Cancel booking" subtitle="Stayline" /></Named>
      <Named name="A known name"><Card kind="action" mark="telegram" title="Send the photo" subtitle="Telegram" /></Named>
      <Named name="No logo"><Card kind="action" icon={HeroPaperAirplane} mark={{}} title="Send the letter" subtitle="A vendor with no logo" /></Named>
    </Grid>
  ),
};

/** Look at: the run's state on the top edge and the line in its tone; a step not reached is plain. */
export const RunStates: Story = {
  render: () => (
    <Grid>
      <Named name="Not run"><Card kind="action" mark={PARLEY} title="Send the reminder" subtitle="Parley" status={{ state: 'notRun', label: 'Not yet' }} /></Named>
      <Named name="Running"><Card kind="action" mark={PARLEY} title="Send the reminder" subtitle="Parley" activity="running" status={{ state: 'running', label: 'Running' }} /></Named>
      <Named name="Waiting"><Card kind="action" mark={PARLEY} title="Send the reminder" subtitle="Parley" activity="needsYou" status={{ state: 'waiting', label: 'Waiting for you' }} people={PEOPLE} peopleLabel="5 people can approve" morePeopleLabel={morePeople} /></Named>
      <Named name="Done"><Card kind="action" icon={HeroPencilSquare} title="Write the reminder" subtitle="By service and time" activity="done" status={{ state: 'done', label: 'Done · 12s' }} /></Named>
      <Named name="Error"><Card kind="action" icon={HeroPencilSquare} title="Write the reminder" subtitle="By service and time" activity="error" status={{ state: 'error', label: 'Error' }} /></Named>
      <Named name="If">{drawStep({ id: 'if', shape: { shape: 'if', title: 'Booking kept?', subtitle: 'By the reply', status: { state: 'done', label: 'Yes' } } }, 300)}</Named>
      <Named name="Loop">{drawStep({ id: 'loop', loop: { stepId: 'loop', variant: 'forEach', title: 'Remind each guest', line: 'Up to 50 guests', openLabel: 'Open the steps inside the loop', activity: 'running', status: { state: 'running', label: 'Round 3 of 5' }, round: 3 } }, 300)}</Named>
    </Grid>
  ),
};

const MODES = { ask: 'Asks first', studio: 'Studio', manual: 'By hand' } as const;

/** Look at: a long name on two lines grows the card; the ways a run starts at a step, in a card's row and on a shape's foot; how it runs; an edit tag; the commands and the ways of a card. */
export const Slots: Story = {
  render: () => (
    <Grid>
      <Named name="A long name"><Card kind="action" icon={HeroBell} title="Tell everybody who prepares the room that the guest arrives early" subtitle="1 hour before" /></Named>
      <Named name="Ways it starts"><Card kind="action" icon={HeroBell} title="A booking" subtitle="Every day" triggers={2} triggerLabel={startsWays} onTriggersPress={() => undefined} /></Named>
      <Named name="On a shape">{drawStep({ id: 'sw', shape: { shape: 'switch', title: 'What next?', count: '3 ways', triggers: 2, triggerLabel: startsWays } }, 300)}</Named>
      <Named name="Asks first"><Card kind="action" mark={PARLEY} title="Send it" subtitle="Parley" mode="ask" modeLabels={MODES} /></Named>
      <Named name="Changed"><Card kind="action" icon={HeroPencilSquare} title="Write it" subtitle="By service" tags={['changed']} tagLabels={{ problem: 'Has a fault', changed: 'Changed', new: 'New' }} /></Named>
      <Named name="Commands"><Card kind="action" icon={HeroPencilSquare} title="Write it" subtitle="By service" actions={[{ id: 'edit', label: 'Edit', source: HeroPencil, onPress: () => undefined }, { id: 'drop', label: 'Delete', source: HeroTrash, onPress: () => undefined }]} /></Named>
      <Named name="Ways on a card"><Card kind="branch" title="What next?" subtitle="3 ways" rows={[{ id: 'a', label: 'New time', tone: 'neutral' }, { id: 'b', label: 'Cancel', tone: 'neutral' }]} /></Named>
    </Grid>
  ),
};

const STATE_LABELS: Record<MarkState, string> = { done: 'Done', running: 'Running', waiting: 'Waiting', error: 'Error', skipped: 'Skipped', notRun: 'Not yet' };
const WORDS: RoundStripWords = { label: 'Rounds', round: (index) => `Round ${String(index)}`, count: (state, n) => `${STATE_LABELS[state]} ${String(n)}`, jumpToError: 'Go to the failed round', folded: 'the rounds between' };
const FEW: readonly LoopRound[] = [{ index: 1, state: 'done', label: 'Room 1' }, { index: 2, state: 'error', label: 'Room 2: refused' }, { index: 3, state: 'waiting', label: 'Room 3' }, { index: 4, state: 'notRun', label: 'Room 4' }];
const MANY: readonly LoopRound[] = Array.from({ length: 48 }, (_, i) => ({ index: i + 1, state: i + 1 === 12 ? 'error' : i + 1 < 31 ? 'done' : i + 1 === 31 ? 'running' : 'notRun' }));

/** Look at: the rounds of a loop over its body: few of them all, many folded round the current one, and what an `until` may still run. */
export const Rounds: Story = {
  render: () => {
    const [few, setFew] = useState(3);
    const [many, setMany] = useState(31);
    return (
      <div style={{ display: 'grid', gap: 48, padding: 24, background: 'var(--surface)' }}>
        <RoundStrip rounds={FEW} current={3} selected={few} onSelect={setFew} stateLabels={STATE_LABELS} words={WORDS} tail="2 more at most" />
        <RoundStrip rounds={MANY} current={31} selected={many} onSelect={setMany} stateLabels={STATE_LABELS} words={WORDS} />
      </div>
    );
  },
};
