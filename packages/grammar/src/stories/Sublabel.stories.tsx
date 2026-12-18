import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

/**
 * Sublabel: muted 12/500 group label standing above a card or group inside a section (not a heading).
 * Covers Core & Offset Pop, light & dark via Storybook globals.
 */
const meta: Meta = { title: 'Typography/Sublabel', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** Standalone short/long labels and paired above a SurfaceCard inside a Section. */
export const States: Story = {
  render: () => (
    <Matrix maxWidth={560}>
      <State label="Short and long real labels" direction="column">
        <G.Sublabel>Allowed to act alone</G.Sublabel>
        <G.Sublabel id="sublabel-permissions">Quyền phản hồi tự động ngoài giờ làm việc của chi nhánh</G.Sublabel>
      </State>
      <State label="Above a SurfaceCard" direction="column">
        <G.Stack gap="inline">
          <G.Sublabel>Kênh đang kết nối</G.Sublabel>
          <G.SurfaceCard>
            <G.Text>Zalo OA · Facebook Messenger · Instagram Direct</G.Text>
          </G.SurfaceCard>
        </G.Stack>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const labels = canvasElement.querySelectorAll<HTMLElement>('[data-component="Sublabel"]');
    expect(labels.length).toBe(3);
    expect(labels[0]?.getAttribute('data-tier')).toBe('leaf');
  },
};
