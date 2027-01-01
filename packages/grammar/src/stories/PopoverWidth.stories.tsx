import type { Meta, StoryObj } from '@storybook/react-vite';
import type { SVGProps } from 'react';
import { HeroDocumentText, HeroSignalSlash } from '../core/leaf/Icon/heroicons.js';
import * as G from '../common/index.js';
import { BellGlyph, UserGlyph, noop } from './fixtures.js';

/**
 * THE POPOVER WIDTH. A `Popover` is 26rem wide, or the viewport less 2rem, so a panel of rows (a leading mark, the
 * copy, an action) never collapses to one word per line and no app sets a width. A short note stands in the same panel.
 */
const meta: Meta = { title: 'Overlays/Popover width (0.45.1)', parameters: { grammar: { minHeight: '46rem' } } };
export default meta;
type Story = StoryObj;

const DocumentGlyph = (props: SVGProps<SVGSVGElement>) => HeroDocumentText({ width: '1em', height: '1em', ...props });
const SignalGlyph = (props: SVGProps<SVGSVGElement>) => HeroSignalSlash({ width: '1em', height: '1em', ...props });

const NOTICES: readonly G.ListRowData[] = [
  { id: 'n1', title: 'Approve a quote of 8,640,000 VND', description: 'Waits for you, 2 h 58 min left', leading: { icon: DocumentGlyph, tone: 'warning' }, emphasis: 'unread', unreadLabel: 'Unread', meta: { text: '3 min' }, onPress: noop },
  { id: 'n2', title: 'The chat channel lost its connection', description: 'Broken, 5 retries failed', leading: { icon: SignalGlyph, tone: 'danger' }, emphasis: 'unread', unreadLabel: 'Unread', meta: { text: '09:12' }, onPress: noop },
  { id: 'n3', title: 'Call a customer back', description: '1 day late', leading: { icon: UserGlyph }, meta: { text: 'Yesterday' }, onPress: noop },
];

/**
 * A notification panel. Each row wears the icon of its kind on a round tile; a row that waits for the reader takes the warning tone, a broken one the danger tone, and the
 * line under the title says it in words. An unread row has the dot. It opens 26rem wide (the viewport less 2rem at 390).
 */
export const Panel: Story = {
  render: () => (
    <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: '1rem' }}>
      <G.Popover defaultOpen placement="bottom" title="Notifications" trigger={<G.IconButton label="Notifications" source={BellGlyph} variant="border" />}>
        <G.Section kind="list" ariaLabel="Notifications" items={NOTICES} empty={<G.EmptyNotice message="Nothing new." />} />
      </G.Popover>
    </div>
  ),
};

/** A short note stands in the same 26rem panel, not a sliver. */
export const Short: Story = {
  render: () => (
    <div style={{ paddingTop: '1rem' }}>
      <G.Popover defaultOpen label="Shortcut" trigger={<G.Button variant="border">Shortcut</G.Button>}>
        <G.Text role="body">Press Ctrl K to search.</G.Text>
      </G.Popover>
    </div>
  ),
};

/**
 * THE POPOVER SIZE. `size` is `sm` (18rem), `md` (26rem, the default) or `lg` (36rem), each capped at the viewport less 2rem: on a phone all three are the same
 * full-width panel. A panel is never as narrow as its trigger.
 */
export const Sizes: Story = {
  render: () => (
    <div style={{ display: 'flex', gap: '1rem', paddingTop: '1rem', flexWrap: 'wrap' }}>
      {(['sm', 'md', 'lg'] as const).map((size) => (
        <G.Popover key={size} size={size} label={`Size ${size}`} trigger={<G.IconButton label={`Open ${size}`} source={BellGlyph} variant="border" />}>
          <G.Text role="body">{`Panel of size ${size}`}</G.Text>
        </G.Popover>
      ))}
    </div>
  ),
  play: async ({ canvasElement }) => {
    for (const size of ['sm', 'md', 'lg']) {
      const trigger = [...canvasElement.querySelectorAll<HTMLElement>('button')].find((button) => button.getAttribute('aria-label') === `Open ${size}`);
      if (trigger === undefined) throw new Error(`no trigger for ${size}`);
      trigger.click();
      trigger.click();
    }
  },
};
