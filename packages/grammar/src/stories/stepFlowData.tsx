import type { StepMark, StepPerson } from '../core/ext/graph/index.js';
import { HeroBell, HeroClock } from '../core/leaf/Icon/heroicons.js';
import { HeroCalendar, HeroPencilSquare, HeroUserGroup } from './heroicons.js';
import type { FlowRoad, FlowStep } from './stepFlow.js';

// The workflow every step-graph story draws: a made-up house that reminds its guests of a booking, its people and its vendors made up too.

const picture = (ground: string, path: string): string =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6" fill="${ground}"/><path d="${path}" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`)}`;

/** The logos of two made-up vendors, as an app holds them: a picture's address. */
export const PARLEY: StepMark = { src: picture('#0068ff', 'M7 7h10l-8 10h8') };
export const STAYLINE: StepMark = { src: picture('#0a9f63', 'M7 8h10M12 8v9') };

export const PEOPLE: readonly StepPerson[] = [
  { id: 'ada', name: 'Ada Brandt', line: 'Owner' },
  { id: 'ben', name: 'Ben Okoro', line: 'Front desk' },
  { id: 'cleo', name: 'Cleo Marsh', line: 'Manager' },
  { id: 'dana', name: 'Dana Ruiz', line: 'Accounts' },
  { id: 'evan', name: 'Evan Holt', line: 'Guest care' },
];
export const some = (...ids: readonly string[]): readonly StepPerson[] => PEOPLE.filter((person) => ids.includes(person.id));
export const morePeople = (hidden: number): string => `${String(hidden)} more people`;

export const startsWays = (count: number): string => `Starts ${String(count)} ways`;

export const REMINDER_STEPS: readonly FlowStep[] = [
  { id: 'due', card: { kind: 'action', icon: HeroCalendar, title: 'A booking needs a reminder', subtitle: 'New booking, or at 08:00', triggers: 2, triggerLabel: startsWays } },
  { id: 'write', card: { kind: 'action', icon: HeroPencilSquare, title: 'Write the reminder', subtitle: 'By service and time', people: some('ben'), peopleLabel: 'Written by', state: { label: '1 running' } } },
  { id: 'send', card: { kind: 'action', mark: PARLEY, title: 'Send the reminder', subtitle: 'Parley, asks first', people: PEOPLE, peopleLabel: '5 people can approve', morePeopleLabel: morePeople, state: { label: '1 waiting for you', tone: 'warning' } } },
  { id: 'reply', shape: { shape: 'wait', icon: HeroClock, title: 'Wait for the reply', subtitle: 'Runs out after 1 day', people: some('ada', 'dana', 'evan'), peopleLabel: 'Guests waited for', state: { label: '12 waiting' } } },
  { id: 'keeps', shape: { shape: 'if', title: 'Booking kept?', subtitle: 'By the reply' } },
  { id: 'both', shape: { shape: 'parallel', title: 'At the same time', subtitle: 'Waits for both' } },
  { id: 'fork', bar: 'fork', count: 2 },
  { id: 'record', card: { kind: 'action', mark: STAYLINE, title: 'Mark as kept', subtitle: 'Stayline', state: { label: '1 error', tone: 'danger' } } },
  { id: 'calendar', card: { kind: 'action', mark: 'telegram', title: 'Tell the team', subtitle: 'Telegram' } },
  { id: 'join', bar: 'join', count: 2 },
  { id: 'prepare', card: { kind: 'action', icon: HeroBell, title: 'Call who prepares', subtitle: '1 hour before', people: some('ben', 'cleo'), peopleLabel: '2 people are told' } },
  { id: 'kept', shape: { shape: 'end', title: 'The guest confirmed' } },
  { id: 'wants', shape: { shape: 'switch', title: 'What next?', count: '3 ways' } },
  { id: 'offer', card: { kind: 'action', mark: PARLEY, title: 'Offer a new time', subtitle: 'Parley' } },
  { id: 'cancel', card: { kind: 'action', mark: STAYLINE, title: 'Cancel booking', subtitle: 'Stayline' } },
  { id: 'call', card: { kind: 'action', icon: HeroUserGroup, title: 'Call guest', subtitle: 'On duty', people: some('ada', 'ben'), peopleLabel: '2 people on duty' } },
  { id: 'cancelled', shape: { shape: 'end', title: 'Booking cancelled' } },
  { id: 'handed', shape: { shape: 'end', title: 'With a person' } },
];

const road = (source: string, target: string, label?: string): FlowRoad => ({ id: `${source}-${target}`, source, target, ...(label === undefined ? {} : { label }) });
export const REMINDER_ROADS: readonly FlowRoad[] = [
  road('due', 'write'), road('write', 'send'), road('send', 'reply'), road('reply', 'keeps'),
  road('keeps', 'both', 'Yes'), road('keeps', 'wants', 'No'),
  road('both', 'fork'), road('fork', 'record'), road('fork', 'calendar'), road('record', 'join'), road('calendar', 'join'), road('join', 'prepare'), road('prepare', 'kept'),
  road('wants', 'offer', 'New time'), road('wants', 'cancel', 'Cancel'), road('wants', 'call', 'Asks more'),
  road('offer', 'reply'), road('cancel', 'cancelled'), road('call', 'handed'),
];
