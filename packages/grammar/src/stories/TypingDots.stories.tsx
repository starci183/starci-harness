import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

/**
 * TypingDots: three animated typing dots announcing who is writing via role="status".
 * Covers Core & Offset Pop, light & dark via Storybook globals, standalone and inside MessageBubble.
 */
const meta: Meta = { title: 'Chat/TypingDots', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

/** Standalone status indicator and inside an incoming MessageBubble. */
export const States: Story = {
  render: () => (
    <Matrix maxWidth={480}>
      <State label="Standalone TypingDots (role='status')">
        <G.TypingDots label="Trợ lý bán hàng đang soạn tin" />
      </State>
      <State label="Inside an incoming MessageBubble" direction="column">
        <G.MessageBubble
          side="incoming"
          meta="Vừa xong"
          body={<G.TypingDots label="Mạng xã hội đang soạn tin" />}
        />
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const statuses = within(canvasElement).getAllByRole('status');
    expect(statuses.length).toBeGreaterThanOrEqual(2);
    const dots = canvasElement.querySelectorAll<HTMLElement>('[data-component="TypingDots"]');
    expect(dots.length).toBe(2);
    expect(dots[0]?.getAttribute('data-tier')).toBe('leaf');
  },
};
