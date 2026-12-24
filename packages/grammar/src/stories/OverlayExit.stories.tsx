import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ReactNode } from 'react';
import { expect, userEvent, waitFor } from 'storybook/test';
import * as G from '../common/index.js';

/**
 * AN OVERLAY LEAVES (0.64.126). Escape and a press outside take the panel out of the document, and focus goes back to what opened it. An animation that never ends on the
 * element that exits (the scroll fade) holds the panel for ever: it is closed, `data-exiting`, and still there.
 */
const meta: Meta = { title: 'Overlays/An overlay leaves', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const OPTIONS = [{ id: 'hcm', label: 'TP. Hồ Chí Minh' }, { id: 'dn', label: 'Đà Nẵng' }, { id: 'hn', label: 'Hà Nội' }];
const PEOPLE = ['Mai', 'An', 'Bình', 'Chi', 'Dũng', 'Hà'].map((name) => ({ id: name, name }));

const Place = ({ children }: { readonly children: ReactNode }) => (
  <G.Stack gap="section">
    <p data-case="outside">Chỗ bấm ra ngoài</p>
    <G.Cluster gap="inline">{children}</G.Cluster>
  </G.Stack>
);

interface Way {
  /** What stands on the page only while the overlay is open. */
  readonly panel: string;
  readonly trigger: (page: HTMLElement) => HTMLElement;
  readonly open?: (trigger: HTMLElement) => Promise<void>;
  /** Whether a press outside closes it. */
  readonly isPressedAway?: boolean;
}

const button = (page: HTMLElement): HTMLElement => page.querySelector<HTMLElement>('button') as HTMLElement;
const isOpen = (panel: string): boolean => document.querySelector(panel) !== null;

const leaves = ({ panel, trigger, open = async (one) => { await userEvent.click(one); }, isPressedAway = true }: Way): NonNullable<Story['play']> => async ({ canvasElement }) => {
  const opener = trigger(canvasElement);
  const shown = async (): Promise<void> => {
    await open(opener);
    await waitFor(() => expect(isOpen(panel)).toBe(true), { timeout: 2000 });
    // Let the entrance end, so what is measured is the exit.
    await new Promise((resolve) => { setTimeout(resolve, 400); });
  };
  const gone = async (): Promise<void> => waitFor(() => expect(isOpen(panel)).toBe(false), { timeout: 2000 });

  await shown();
  await userEvent.keyboard('{Escape}');
  await gone();
  await waitFor(() => expect(opener.contains(document.activeElement)).toBe(true), { timeout: 2000 });
  if (!isPressedAway) return;
  opener.blur();
  await shown();
  await userEvent.setup({ pointerEventsCheck: 0 }).click(canvasElement.querySelector<HTMLElement>('[data-case="outside"]') as HTMLElement);
  await gone();
};

export const Popover: Story = {
  render: () => <Place><G.Popover title="Chi nhánh" trigger={<G.Button variant="border">Mở</G.Button>}><G.Text as="p">Ba chi nhánh đang mở cửa.</G.Text></G.Popover></Place>,
  play: leaves({ panel: '.starci-core-popover', trigger: button }),
};

export const AvatarGroup: Story = {
  render: () => <Place><G.AvatarGroup label="Nhóm trực" items={PEOPLE} max={3} overflowLabel={(count) => `Thêm ${String(count)} người`} /></Place>,
  play: leaves({
    panel: '.starci-core-avatar-group-popover',
    trigger: (page) => page.querySelector<HTMLElement>('.starci-core-avatar-group-trigger') as HTMLElement,
  }),
};

export const DropdownMenu: Story = {
  render: () => <Place><G.DropdownMenu trigger={<G.Button variant="border">Mở</G.Button>} entries={[{ id: 'copy', label: 'Chép' }, { id: 'move', label: 'Chuyển' }]} /></Place>,
  play: leaves({ panel: '[role="menu"]', trigger: button }),
};

export const Select: Story = {
  render: () => <Place><G.Select label="Thành phố" options={OPTIONS} defaultValue="hcm" /></Place>,
  play: leaves({ panel: '[role="listbox"]', trigger: button }),
};

export const ComboBox: Story = {
  render: () => <Place><G.ComboBox label="Thành phố" options={OPTIONS} /></Place>,
  play: leaves({
    panel: '[role="listbox"]',
    trigger: (page) => page.querySelector<HTMLElement>('input') as HTMLElement,
    open: async (input) => { await userEvent.click(input); await userEvent.keyboard('{ArrowDown}'); },
  }),
};

export const Tooltip: Story = {
  render: () => <Place><G.Tooltip content="Chép địa chỉ" trigger={<G.Button variant="border">Chép</G.Button>} /></Place>,
  play: leaves({ panel: '[role="tooltip"]', trigger: button, open: async () => { await userEvent.tab(); } }),
};

export const Dialog: Story = {
  render: () => <Place><G.Dialog title="Đổi giờ" closeLabel="Đóng" trigger={<G.Button variant="border">Mở</G.Button>}><G.Text as="p">Chọn giờ khác trong ngày.</G.Text></G.Dialog></Place>,
  play: leaves({ panel: '.starci-core-dialog', trigger: button }),
};

export const Drawer: Story = {
  render: () => <Place><G.Drawer title="Lịch hẹn" closeLabel="Đóng" trigger={<G.Button variant="border">Mở</G.Button>}><G.Text as="p">10:00, cắt tóc.</G.Text></G.Drawer></Place>,
  play: leaves({ panel: '.starci-core-drawer', trigger: button }),
};

export const DatePicker: Story = {
  render: () => <Place><G.DatePicker label="Ngày hẹn" /></Place>,
  play: leaves({ panel: '[role="dialog"]', trigger: button }),
};
