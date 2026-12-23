import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, userEvent, waitFor } from 'storybook/test';
import * as G from '../common/index.js';

/**
 * A BOARD OF ONE COLUMN. On a phone an app may show one stage at a time and let a filter strip in the Board's own `filter` row choose it. The lone column fills
 * the width, and while the chosen tab already says its name and count the column draws no head: the stage's name stays the column's accessible name. A lone
 * column whose filter row names something else (a scope, a search) keeps its head.
 */
const meta: Meta = { title: 'Surfaces/Board of one column', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

type Stage = { readonly id: string; readonly title: string; readonly people: ReadonlyArray<string> };
const STAGES: ReadonlyArray<Stage> = [
  { id: 'new', title: 'New', people: ['Ada Lovelace', 'Bo Chen'] },
  { id: 'talking', title: 'Talking', people: ['Cy Young'] },
  { id: 'booked', title: 'Booked', people: [] },
];

const columnOf = (stage: Stage): G.BoardColumn => ({
  id: stage.id,
  title: stage.title,
  ...(stage.people.length === 0 ? {} : { count: stage.people.length }),
  items: stage.people.map((name) => ({ id: name, title: name, description: 'From the web form', onPress: () => undefined })),
  empty: <G.Text tone="muted">Nobody here yet</G.Text>,
});

const Scope = () => {
  const [scope, setScope] = useState('all');
  return <G.Tabs kind="filter" shape="pill" label="Whose leads" items={[{ id: 'mine', label: 'Mine' }, { id: 'all', label: 'All' }]} selectedKey={scope} onSelect={setScope} />;
};

const OneStage = () => {
  const [stage, setStage] = useState('new');
  return (
    <G.Board
      label="Sales pipeline"
      columns={STAGES.filter((one) => one.id === stage).map(columnOf)}
      filter={
        <G.Stack gap="row">
          <Scope />
          <G.Tabs kind="filter" label="Stage" items={STAGES.map((one) => ({ id: one.id, label: one.title, count: one.people.length }))} selectedKey={stage} onSelect={setStage} />
        </G.Stack>
      }
    />
  );
};

const lone = (root: HTMLElement): HTMLElement => {
  const columns = root.querySelectorAll<HTMLElement>('.starci-core-board-column');
  if (columns.length !== 1 || columns[0] === undefined) throw new Error(`expected one column, found ${columns.length}`);
  return columns[0];
};
const expectFull = async (root: HTMLElement) => {
  const board = root.querySelector('.starci-core-board');
  await expect(Math.round((board?.getBoundingClientRect().width ?? 0) - lone(root).getBoundingClientRect().width)).toBe(0);
};

/** The stage strip names the column: no head is drawn, the name is the column's accessible name, and it follows the strip to an empty stage. */
export const NamedByTheFilter: Story = {
  render: () => <OneStage />,
  play: async ({ canvasElement }) => {
    await expectFull(canvasElement);
    await waitFor(() => expect(lone(canvasElement).querySelector('.starci-core-board-column-head')).toBeNull());
    await expect(lone(canvasElement).getAttribute('role')).toBe('group');
    await expect(lone(canvasElement).getAttribute('aria-label')).toBe('New');
    const booked = [...canvasElement.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) => tab.textContent?.includes('Booked') === true);
    if (booked === undefined) throw new Error('no Booked tab');
    await userEvent.click(booked);
    await waitFor(() => expect(lone(canvasElement).getAttribute('aria-label')).toBe('Booked'));
    await expect(lone(canvasElement).querySelector('.starci-core-board-column-head')).toBeNull();
    const first = [...canvasElement.querySelectorAll<HTMLElement>('[role="tab"]')].find((tab) => tab.textContent?.includes('New') === true);
    if (first !== undefined) await userEvent.click(first);
    await waitFor(() => expect(lone(canvasElement).getAttribute('aria-label')).toBe('New'));
  },
};

/** The filter row says whose leads, not which stage: the lone column keeps its head and still fills the width. */
export const NamedByItsHead: Story = {
  render: () => <G.Board label="Sales pipeline" columns={STAGES.slice(0, 1).map(columnOf)} filter={<Scope />} />,
  play: async ({ canvasElement }) => {
    await expectFull(canvasElement);
    await expect(lone(canvasElement).querySelector('.starci-core-board-column-head')?.textContent).toBe('New2');
  },
};

/** Several stages keep every head, whatever the strip above has chosen, and a phone still shows the edge of the next one. */
export const SeveralKeepTheirHeads: Story = {
  render: () => (
    <G.Board
      label="Sales pipeline"
      columns={STAGES.map(columnOf)}
      filter={<G.Tabs kind="filter" label="Stage" items={STAGES.map((one) => ({ id: one.id, label: one.title, count: one.people.length }))} selectedKey="new" onSelect={() => undefined} />}
    />
  ),
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelectorAll('.starci-core-board-column-head')).toHaveLength(3);
    const board = canvasElement.querySelector('.starci-core-board')?.getBoundingClientRect().width ?? 0;
    const column = canvasElement.querySelector('.starci-core-board-column')?.getBoundingClientRect().width ?? 0;
    await expect(column).toBeLessThan(board);
  },
};
