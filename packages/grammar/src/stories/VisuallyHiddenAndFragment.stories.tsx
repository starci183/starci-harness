import type { Meta, StoryObj } from '@storybook/react-vite';
import { useEffect, useRef, useState } from 'react';
import { expect } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

/**
 * VisuallyHidden (leaf), Fragment box="fill" (frame), and overlayRootOf (DOM helper).
 *
 * - `VisuallyHidden` replaces direct `.starci-core-visually-hidden` class use in app code.
 * - `Fragment box="fill"` renders a fill-container box in Grammar's own `starci-grammar-common` layer
 *   so external-product regions fill their host slot without apps opening `@layer starci-grammar-common`.
 * - `overlayRootOf(el)` locates the nearest `.grammar-common-root` overlay host so portals inherit
 *   family tokens and CSS without apps querying `.grammar-common-root` directly.
 *
 * Rendered across Core and Offset Pop families, light and dark modes via the Storybook toolbar.
 */
const meta: Meta = {
  title: 'Surfaces/VisuallyHidden, Fragment fill and overlayRootOf',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

/** VisuallyHidden beside real neighbours: inline span, block div with id, and polite live status. */
export const VisuallyHiddenInContext: Story = {
  render: () => {
    const [savedCount, setSavedCount] = useState(1);
    return (
      <Matrix maxWidth={560}>
        <State label="Inline screen-reader label beside a control" direction="column">
          <G.SurfaceCard label="Billing automation workflow">
            <G.Stack gap="row">
              <G.Cluster gap="inline" align="center">
                <G.Badge tone="success">Active</G.Badge>
                <G.Text>Three automated steps run every weekday morning.</G.Text>
                <G.VisuallyHidden id="vh-workflow-summary">
                  Workflow status: active, three automated steps scheduled on weekdays.
                </G.VisuallyHidden>
              </G.Cluster>
              <G.Cluster gap="inline" align="center">
                <G.Button variant="primary" onPress={() => setSavedCount((n) => n + 1)}>
                  Save changes
                </G.Button>
                <G.Button variant="border">Discard draft</G.Button>
                <G.VisuallyHidden as="div" live="polite">
                  {`Saved revision ${String(savedCount)} of billing automation workflow.`}
                </G.VisuallyHidden>
              </G.Cluster>
            </G.Stack>
          </G.SurfaceCard>
        </State>
      </Matrix>
    );
  },
  play: async ({ canvasElement }) => {
    const hiddenNodes = canvasElement.querySelectorAll<HTMLElement>('[data-component="VisuallyHidden"]');
    await expect(hiddenNodes.length).toBe(2);
    const first = hiddenNodes[0];
    const second = hiddenNodes[1];
    await expect(first?.getAttribute('data-tier')).toBe('leaf');
    await expect(first?.tagName).toBe('SPAN');
    await expect(first?.id).toBe('vh-workflow-summary');
    await expect(second?.tagName).toBe('DIV');
    await expect(second?.getAttribute('aria-live')).toBe('polite');
    await expect(second?.getAttribute('aria-atomic')).toBe('true');
    if (first !== undefined) {
      const style = window.getComputedStyle(first);
      await expect(style.position).toBe('absolute');
      await expect(style.width).toBe('1px');
      await expect(style.height).toBe('1px');
      await expect(style.overflow).toBe('hidden');
    }
  },
};

/** Fragment with `box="fill"` fills a bounded host container; default Fragment renders no wrapper element. */
export const FragmentFillBox: Story = {
  render: () => (
    <Matrix maxWidth={640}>
      <State label='Fragment box="fill" inside a bounded host (28rem x 14rem)' direction="column">
        <div
          data-story-fragment-host="fill"
          style={{
            inlineSize: '28rem',
            blockSize: '14rem',
            border: '1px solid var(--border)',
            borderRadius: 'var(--grammar-radius-surface)',
            overflow: 'hidden',
          }}
        >
          <G.Fragment reason="external: ChatGPT" box="fill">
            <div
              data-story-external-canvas="chatgpt"
              style={{
                inlineSize: '100%',
                blockSize: '100%',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                padding: 'var(--grammar-inset)',
                background: 'var(--surface-secondary)',
              }}
            >
              <G.Text isStrong>External product preview (ChatGPT)</G.Text>
              <G.Text role="caption" tone="muted">
                This region fills 100% of its host box through Grammar&apos;s common layer.
              </G.Text>
            </div>
          </G.Fragment>
        </div>
      </State>
      <State label="Default Fragment (no box prop): renders no wrapper element" direction="column">
        <div data-story-fragment-host="default">
          <G.Fragment reason="external: Claude">
            <G.Text>Direct child with no wrapper div added by Fragment.</G.Text>
          </G.Fragment>
        </div>
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const fillHost = canvasElement.querySelector<HTMLElement>('[data-story-fragment-host="fill"]');
    const fillBox = fillHost?.querySelector<HTMLElement>('[data-component="Fragment"][data-grammar-fragment-box="fill"]');
    await expect(fillBox).not.toBeNull();
    await expect(fillBox?.getAttribute('data-tier')).toBe('frame');
    if (fillHost !== null && fillBox !== null && fillBox !== undefined) {
      const hostRect = fillHost.getBoundingClientRect();
      const boxRect = fillBox.getBoundingClientRect();
      await expect(Math.abs(boxRect.width - hostRect.width)).toBeLessThanOrEqual(2);
      await expect(Math.abs(boxRect.height - hostRect.height)).toBeLessThanOrEqual(2);
    }
    const defaultHost = canvasElement.querySelector<HTMLElement>('[data-story-fragment-host="default"]');
    await expect(defaultHost?.querySelector('[data-component="Fragment"]')).toBeNull();
  },
};

/** overlayRootOf resolves to the nearest `.grammar-common-root` (including nested roots) and returns null for null. */
export const OverlayRootResolution: Story = {
  render: () => {
    const outerAnchorRef = useRef<HTMLDivElement>(null);
    const innerAnchorRef = useRef<HTMLDivElement>(null);
    const [status, setStatus] = useState('Resolving overlay roots...');

    useEffect(() => {
      const outerHost = G.overlayRootOf(outerAnchorRef.current);
      const innerHost = G.overlayRootOf(innerAnchorRef.current);
      const nestedOk = innerHost !== null && outerHost !== null && innerHost !== outerHost;
      setStatus(nestedOk ? 'Resolved outer and nested GrammarRoot hosts.' : 'Overlay root resolution mismatch.');
    }, []);

    return (
      <Matrix maxWidth={560}>
        <State label="overlayRootOf resolves nearest .grammar-common-root" direction="column">
          <G.SurfaceCard label="Overlay host lookup">
            <G.Stack gap="row">
              <div ref={outerAnchorRef} data-story-overlay-anchor="outer">
                <G.Text>{status}</G.Text>
              </div>
              <G.GrammarRoot data-story-nested-root="true">
                <div ref={innerAnchorRef} data-story-overlay-anchor="inner">
                  <G.Badge tone="info">Nested GrammarRoot scope</G.Badge>
                </div>
              </G.GrammarRoot>
            </G.Stack>
          </G.SurfaceCard>
        </State>
      </Matrix>
    );
  },
  play: async ({ canvasElement }) => {
    await expect(G.overlayRootOf(null)).toBeNull();
    const outerAnchor = canvasElement.querySelector('[data-story-overlay-anchor="outer"]');
    const innerAnchor = canvasElement.querySelector('[data-story-overlay-anchor="inner"]');
    const nestedRoot = canvasElement.querySelector('[data-story-nested-root="true"]');
    const outerHost = G.overlayRootOf(outerAnchor);
    const innerHost = G.overlayRootOf(innerAnchor);
    await expect(outerHost).not.toBeNull();
    await expect(outerHost?.classList.contains('grammar-common-root')).toBe(true);
    await expect(innerHost).toBe(nestedRoot);
  },
};
