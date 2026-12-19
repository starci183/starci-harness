import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { ComposerScope } from '../core/composerContext.js';
import { Matrix, State, placeholderImage } from './fixtures.js';

/**
 * Context-driven look ownership (Wave 2 A10-03 & A10-05):
 * - `Textarea` reads `ComposerContext` and stamps `data-grammar-in-composer=""` to drop outer field chrome inside a framed composer box (no `appearance` look prop).
 * - `Image` reads `FramedGroundContext` (provided by media `Link` and bleed `SurfaceCard`) and stamps `data-grammar-in-framed-ground` to drop its plate/corners in its own CSS section (no parent override, no new look prop); character/mascot art uses `Illustration` (`fit="contain"`, transparent ground).
 */
const meta: Meta = {
  title: 'Forms & Media/Context ownership (Textarea and Image)',
};
export default meta;

type Story = StoryObj;

/** Textarea standalone vs inside ComposerScope (Core and Offset Pop, light and dark). */
export const TextareaInComposerContext: Story = {
  render: () => (
    <Matrix maxWidth={560}>
      <State label="Standalone Textarea (keeps field border, radius and background)" direction="column">
        <G.Textarea
          id="ctx-textarea-standalone"
          label="Delivery note"
          placeholder="Add instructions for the driver..."
          defaultValue="Leave parcel at the front desk."
        />
      </State>
      <State label="Textarea inside ComposerScope (stamps data-grammar-in-composer, drops field chrome)" direction="column">
        <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--grammar-radius-surface)', background: 'var(--field-background)', padding: 'var(--grammar-identity-gap)' }}>
          <ComposerScope>
            <G.Textarea
              id="ctx-textarea-composer"
              label="Ask assistant"
              isLabelHidden
              placeholder="Ask about today's orders or pending approvals..."
              defaultValue="Summarize open approvals from the past 24 hours."
            />
          </ComposerScope>
        </div>
      </State>
    </Matrix>
  ),
};

/** Image standalone vs inside media Link (FramedGroundContext) and Illustration for character art. */
export const ImageInFramedGroundContext: Story = {
  render: () => (
    <Matrix maxWidth={560}>
      <State label="Standalone Image (keeps neutral plate and surface corner radius)" direction="column">
        <G.Image
          src={placeholderImage('Standalone product shot')}
          alt="Product workspace overview"
          width={320}
          height={180}
          ratio="16:9"
          fit="cover"
        />
      </State>
      <State label="Illustration (fit=contain) draws character art directly on the ground with no plate" direction="column">
        <div style={{ inlineSize: 160 }}>
          <G.Illustration
            src={placeholderImage('Character art')}
            alt="Workspace character illustration"
            ratio="1:1"
            fit="contain"
          />
        </div>
      </State>
      <State label="Media Link provides FramedGroundContext (link): plate-less Image keeps unclipped corners" direction="column">
        <G.Link
          href="#brand-home"
          label="Return to workspace home"
          media={{
            src: placeholderImage('Brand logo'),
            alt: '',
            width: 160,
            height: 40,
            ratio: 'auto',
            fit: 'contain',
            plate: 'none',
          }}
        />
      </State>
    </Matrix>
  ),
};
