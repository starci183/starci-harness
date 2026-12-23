import type { ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';

/**
 * NOTHING MOVES WHEN THE DATA ARRIVES. A row's control and a header's command load in the slot they stand in once loaded: beside the words where they stand beside them,
 * under the words where they stand under them, with the same box. Each story draws the loading one over the loaded one and compares the slots.
 */
const meta: Meta = { title: 'States/Loading slots' };
export default meta;
type Story = StoryObj;

const noop = () => undefined;
const button = (label: string) => <G.Button variant="border" onPress={noop}>{label}</G.Button>;
const PLANS = [{ id: 'free', label: 'Free' }, { id: 'team', label: 'Team' }];

const ROWS: ReadonlyArray<G.ListRowData> = [
  { id: 'repo', title: 'Repository', description: 'github.com/minhan/booking-api', control: button('Change') },
  { id: 'auto', title: 'Automatic runs', control: <G.Switch label="Automatic runs" isLabelHidden isSelected onSelectedChange={noop} /> },
  { id: 'plan', title: 'Plan', description: 'What the team may use', control: <G.Select label="Plan" isLabelHidden options={PLANS} value="free" onValueChange={noop} /> },
  { id: 'both', title: 'Server', description: 'Two commands', control: <G.Cluster gap="inline">{button('Check')}{button('Stop')}</G.Cluster> },
];

const list = (title: string, isLoading: boolean) => <G.Section kind="list" layout="settings" title={title} isLoading={isLoading} items={ROWS} empty={null} />;

/** Where a part stands in its host, in whole px: from the host's top and end edge, and its size. */
const slotIn = (host: Element, part: Element): ReadonlyArray<number> => {
  const outer = host.getBoundingClientRect();
  const box = part.getBoundingClientRect();
  return [box.top - outer.top, outer.right - box.right, box.width, box.height].map(Math.round);
};

/** Compares the slots of the loading half with those of the loaded half. */
const compare = async (canvas: HTMLElement, host: string, part: string) => {
  const [loading, loaded] = ['loading', 'loaded'].map((half) => [...canvas.querySelectorAll(`[data-half="${half}"] ${host}`)]);
  await expect(loaded?.length).toBeGreaterThan(0);
  await expect(loading?.length).toBe(loaded?.length);
  for (const [index, row] of (loaded ?? []).entries()) {
    const other = loading?.[index];
    const to = row.querySelector(part);
    const from = other?.querySelector(part);
    if (other === undefined || to === null || from == null) throw new Error(`no ${part} in ${host} ${index}`);
    await expect(`${index}: ${slotIn(other, from).join(' ')}`).toBe(`${index}: ${slotIn(row, to).join(' ')}`);
  }
};

const halves = (draw: (isLoading: boolean) => ReactNode) => (
  <G.Stack gap="region">
    <div data-half="loading">{draw(true)}</div>
    <div data-half="loaded">{draw(false)}</div>
  </G.Stack>
);

export const RowControls: Story = {
  render: () => halves((isLoading) => list(isLoading ? 'Loading' : 'Loaded', isLoading)),
  play: async ({ canvasElement }) => { await compare(canvasElement, '.starci-core-list-row', '.starci-core-list-row-actions > :first-child'); },
};

const COMMANDS: ReadonlyArray<G.ListRowData> = [
  { id: 'probes', title: 'Kiểm tra từ server', description: '1/1 probe đạt', action: { label: 'Chạy kiểm tra', press: noop } },
  { id: 'device', title: 'Máy của bạn', description: 'Kết quả chạy trên máy chỉ là đang luyện.', action: { label: 'Kết nối máy', press: noop } },
  { id: 'menu', title: 'Bí mật CI', description: 'Đổi nếu bị lộ', action: { label: 'Đổi', press: noop }, menu: { label: 'Việc khác', entries: [{ id: 'copy', label: 'Chép', onAction: noop }] } },
];
/** One long command goes under its words on a phone, and then every row's command does. */
const LONG: ReadonlyArray<G.ListRowData> = [...COMMANDS, { id: 'long', title: 'Cập nhật kết quả của mọi milestone', description: 'Đọc lại từng lần chạy của dự án này', action: { label: 'Cập nhật kết quả từ máy', press: noop } }];
const commands = (rows: ReadonlyArray<G.ListRowData>, isLoading: boolean) => <G.Section kind="list" layout="settings" title={isLoading ? 'Loading' : 'Loaded'} isLoading={isLoading} items={rows} empty={null} />;

/** A row's button loads with its own width and wraps by the loaded row's rule (0.64.126). */
export const RowButtons: Story = {
  render: () => halves((isLoading) => commands(COMMANDS, isLoading)),
  play: async ({ canvasElement }) => { await compare(canvasElement, '.starci-core-list-row', '.starci-core-list-row-actions .starci-core-button'); },
};

export const RowButtonsUnderTheWords: Story = {
  render: () => halves((isLoading) => commands(LONG, isLoading)),
  play: async ({ canvasElement }) => { await compare(canvasElement, '.starci-core-list-row', '.starci-core-list-row-actions .starci-core-button'); },
};

export const HeaderCommand: Story = {
  render: () => halves((isLoading) => (
    <G.Page isLoading={isLoading} header={{ title: 'booking-api', meta: 'Postgres, Go, three milestones and a signed run', actions: button('Update') }}>{null}</G.Page>
  )),
  play: async ({ canvasElement }) => { await compare(canvasElement, '.starci-core-page-header', '.starci-core-page-header-actions'); },
};

export const HeaderCommandWithStatus: Story = {
  render: () => halves((isLoading) => (
    <G.Page isLoading={isLoading} header={{ title: 'booking-api', status: <G.Badge state="done">Practised</G.Badge>, meta: 'Postgres, Go', actions: button('Update results from the machine') }}>{null}</G.Page>
  )),
  play: async ({ canvasElement }) => { await compare(canvasElement, '.starci-core-page-header', '.starci-core-page-header-actions'); },
};

/** On a phone a lone command that does not fit beside the title stands after the facts, never between the title and them. */
export const HeaderCommandAfterTheFacts: Story = {
  render: () => halves((isLoading) => (
    <G.Page isLoading={isLoading} header={{ title: 'Container with the most water', meta: 'Medium, 2 seconds, 256 MB', actions: button('Next problem') }}>{null}</G.Page>
  )),
  play: async ({ canvasElement }) => {
    await compare(canvasElement, '.starci-core-page-header', '.starci-core-page-header-actions');
    for (const header of canvasElement.querySelectorAll('.starci-core-page-header')) {
      const [title, meta, command] = ['title-line', 'meta', 'actions'].map((part) => header.querySelector(`.starci-core-page-header-${part}`)?.getBoundingClientRect());
      if (title === undefined || meta === undefined || command === undefined) throw new Error('a part of the header is missing');
      await expect(meta.top).toBeLessThan(title.bottom + 16);
      if (window.innerWidth < 480) await expect(command.top).toBeGreaterThanOrEqual(meta.bottom);
    }
  },
};
