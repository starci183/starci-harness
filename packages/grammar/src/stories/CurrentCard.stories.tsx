import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent } from 'storybook/test';
import * as G from '../common/index.js';

/** A group of cards, one of them open beside the group: `wholeAction.isCurrent` rings it in ink. */
const meta: Meta = { title: 'Catalog/Current card', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const CHANGES = [
  { id: 'late', title: 'Nhắc sách quá hạn', text: 'Luồng việc, chạy thử đạt', badge: 'Sửa', tone: 'info' },
  { id: 'ask', title: 'Hỏi thăm sau khi trả sách', text: 'Luồng việc, chưa chạy thử', badge: 'Thêm', tone: 'success' },
  { id: 'fine', title: 'Giảm tiền phạt', text: 'Quy định: phải hỏi trước', badge: 'Sửa', tone: 'info' },
] as const;

const Changes = () => {
  const [open, setOpen] = useState('late');
  return (
    <div style={{ maxWidth: '20rem' }}>
      <G.Section title="Sẽ thay đổi" count={3}>
        <G.Stack gap="inline">
          {CHANGES.map((one) => (
            <G.SurfaceCard key={one.id} ariaLabel={one.title} wholeAction={{ kind: 'button', label: one.title, press: () => setOpen(one.id), isCurrent: one.id === open }}>
              <G.Cluster gap="inline" justify="between" align="start" wrap={false}>
                <G.Stack gap="identity"><G.Text>{one.title}</G.Text><G.Text role="caption" tone="muted">{one.text}</G.Text></G.Stack>
                <G.Badge tone={one.tone}>{one.badge}</G.Badge>
              </G.Cluster>
            </G.SurfaceCard>
          ))}
        </G.Stack>
      </G.Section>
    </div>
  );
};

export const CoreLight: Story = {
  globals: { grammarFamily: 'core', grammarTheme: 'light' },
  render: () => <Changes />,
  play: async ({ canvasElement }) => {
    const current = () => [...canvasElement.querySelectorAll('[data-grammar-whole-action]')].map((press) => press.getAttribute('aria-current'));
    await expect(current()).toEqual(['true', null, null]);
    await userEvent.click(canvasElement.querySelectorAll('[data-grammar-whole-action]')[1] as HTMLElement);
    await expect(current()).toEqual([null, 'true', null]);
  },
};
export const CoreDark: Story = { globals: { grammarFamily: 'core', grammarTheme: 'dark' }, render: () => <Changes /> };
export const OffsetPop: Story = { globals: { grammarFamily: 'offset-pop' }, render: () => <Changes /> };
