import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fireEvent, waitFor } from 'storybook/test';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

/**
 * A19-08: ResizableSplitPane (frame), PrimaryRailLayout sticky aside (`isRailSticky`),
 * and TableOfContents grouped anchor nav (`groups`, `count`, `footer`).
 *
 * Rendered across Core and Offset Pop families, light and dark modes via the Storybook toolbar.
 */
const meta: Meta = {
  title: 'Layout/ResizableSplitPane, Sticky Aside and Anchor Nav',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

/** Three-pane workspace split with controlled leading/trailing widths and keyboard-accessible separators. */
export const ThreePaneWorkspace: Story = {
  render: () => {
    const [leadingWidth, setLeadingWidth] = useState(240);
    const [trailingWidth, setTrailingWidth] = useState(260);
    const [dragging, setDragging] = useState(false);

    return (
      <Matrix maxWidth={1040}>
        <State label={`Leading ${String(leadingWidth)}px / Trailing ${String(trailingWidth)}px${dragging ? ' (dragging)' : ''}`} direction="column">
          <div
            style={{
              blockSize: '26rem',
              border: '1px solid var(--border)',
              borderRadius: 'var(--grammar-radius-surface)',
              overflow: 'hidden',
            }}
          >
            <G.ResizableSplitPane
              label="Operations workspace"
              onDraggingChange={setDragging}
              leading={{
                width: leadingWidth,
                minWidth: 180,
                maxWidth: 340,
                resizeLabel: 'Resize navigation pane',
                onWidthChange: setLeadingWidth,
                content: (
                  <G.Inset>
                    <G.Stack gap="row">
                      <G.Sublabel>Workspaces</G.Sublabel>
                      <G.Text isStrong>Billing operations</G.Text>
                      <G.Text tone="muted">Customer onboarding</G.Text>
                      <G.Text tone="muted">Weekly audit trail</G.Text>
                    </G.Stack>
                  </G.Inset>
                ),
              }}
              trailing={{
                width: trailingWidth,
                minWidth: 200,
                maxWidth: 360,
                resizeLabel: 'Resize inspector pane',
                onWidthChange: setTrailingWidth,
                content: (
                  <G.Inset>
                    <G.Stack gap="row">
                      <G.Sublabel>Inspector</G.Sublabel>
                      <G.Badge tone="success">Synced</G.Badge>
                      <G.Text role="caption" tone="muted">
                        Last verified 2 minutes ago from production webhook.
                      </G.Text>
                    </G.Stack>
                  </G.Inset>
                ),
              }}
            >
              <G.Inset>
                <G.Stack gap="row">
                  <G.Heading level={2} scale="title">Invoice reconciliation flow</G.Heading>
                  <G.Text>
                    Drag either separator or focus a handle and press ArrowLeft, ArrowRight, Home, or End to resize columns.
                  </G.Text>
                </G.Stack>
              </G.Inset>
            </G.ResizableSplitPane>
          </div>
        </State>
      </Matrix>
    );
  },
  play: async ({ canvasElement }) => {
    const separators = canvasElement.querySelectorAll<HTMLElement>('[role="separator"]');
    await expect(separators.length).toBe(2);
    const leadingHandle = separators[0];
    const trailingHandle = separators[1];
    await expect(leadingHandle?.getAttribute('aria-valuenow')).toBe('240');
    await expect(trailingHandle?.getAttribute('aria-valuenow')).toBe('260');
    if (leadingHandle !== undefined) {
      // the width is drawn in React's next render, so each step waits for its own value
      fireEvent.keyDown(leadingHandle, { key: 'ArrowRight' });
      await waitFor(() => { void expect(leadingHandle.getAttribute('aria-valuenow')).toBe('256'); });
      fireEvent.keyDown(leadingHandle, { key: 'Home' });
      await waitFor(() => { void expect(leadingHandle.getAttribute('aria-valuenow')).toBe('180'); });
      fireEvent.keyDown(leadingHandle, { key: 'End' });
      await waitFor(() => { void expect(leadingHandle.getAttribute('aria-valuenow')).toBe('340'); });
    }
  },
};

/** Two-pane split with uncontrolled width management. */
export const TwoPaneUncontrolled: Story = {
  render: () => (
    <Matrix maxWidth={860}>
      <State label="Uncontrolled leading pane (defaultWidth 220)" direction="column">
        <div
          style={{
            blockSize: '18rem',
            border: '1px solid var(--border)',
            borderRadius: 'var(--grammar-radius-surface)',
            overflow: 'hidden',
          }}
        >
          <G.ResizableSplitPane
            label="Document editor split"
            leading={{
              defaultWidth: 220,
              minWidth: 160,
              maxWidth: 320,
              resizeLabel: 'Resize outline pane',
              content: (
                <G.Inset>
                  <G.Stack gap="row">
                    <G.Sublabel>Outline</G.Sublabel>
                    <G.Text>1. Scope and eligibility</G.Text>
                    <G.Text>2. Approval thresholds</G.Text>
                    <G.Text>3. Escalation policy</G.Text>
                  </G.Stack>
                </G.Inset>
              ),
            }}
          >
            <G.Inset>
              <G.Stack gap="row">
                <G.Heading level={2} scale="title">Approval thresholds</G.Heading>
                <G.Text tone="muted">
                  Orders above the monthly threshold route to finance before disbursement.
                </G.Text>
              </G.Stack>
            </G.Inset>
          </G.ResizableSplitPane>
        </div>
      </State>
    </Matrix>
  ),
};

/** PrimaryRailLayout with `isRailSticky` for sticky aside columns (leading FAQ nav and trailing summary card). */
export const StickyAsideLayout: Story = {
  render: () => {
    const [activeGroup, setActiveGroup] = useState('faq-billing');
    return (
      <Matrix maxWidth={1040}>
        <State label="Leading sticky aside with TableOfContents counts" direction="column">
          <G.PrimaryRailLayout
            railPosition="leading"
            railWidth="compact"
            isRailSticky
            rail={
              <G.TableOfContents
                title="Question groups"
                activeId={activeGroup}
                onActiveChange={setActiveGroup}
                items={[
                  { id: 'faq-billing', label: 'Billing and credits', count: 4 },
                  { id: 'faq-security', label: 'Security and data access', count: 6 },
                  { id: 'faq-rollout', label: 'Team onboarding', count: 3 },
                ]}
              />
            }
            primary={
              <G.Stack gap="section">
                <section id="faq-billing">
                  <G.SurfaceCard label="Billing and credits">
                    <G.Text tone="muted">
                      Every workspace receives a monthly allocation with transparent per-run usage reporting.
                    </G.Text>
                  </G.SurfaceCard>
                </section>
                <section id="faq-security">
                  <G.SurfaceCard label="Security and data access">
                    <G.Text tone="muted">
                      Role-based permissions isolate production credentials and keep an immutable audit log.
                    </G.Text>
                  </G.SurfaceCard>
                </section>
                <section id="faq-rollout">
                  <G.SurfaceCard label="Team onboarding">
                    <G.Text tone="muted">
                      Start with one operational workflow and expand across departments without migrating data.
                    </G.Text>
                  </G.SurfaceCard>
                </section>
              </G.Stack>
            }
          />
        </State>
        <State label="Trailing sticky aside with summary card" direction="column">
          <G.PrimaryRailLayout
            railPosition="trailing"
            railWidth="standard"
            isRailSticky
            primary={
              <G.Stack gap="row">
                <G.SurfaceCard label="Step 1: Team size">
                  <G.Text tone="muted">15 to 40 people coordinating daily handoffs.</G.Text>
                </G.SurfaceCard>
                <G.SurfaceCard label="Step 2: Primary channel">
                  <G.Text tone="muted">Shared inbox and structured approval queues.</G.Text>
                </G.SurfaceCard>
              </G.Stack>
            }
            rail={
              <G.FeaturedSurface>
                <G.SurfaceCard label="Recommended path">
                  <G.Stack gap="row">
                    <G.Text tone="muted">Self-guided setup with two prebuilt approval templates.</G.Text>
                    <G.Button variant="primary" width="fill">Start workspace setup</G.Button>
                  </G.Stack>
                </G.SurfaceCard>
              </G.FeaturedSurface>
            }
          />
        </State>
      </Matrix>
    );
  },
  play: async ({ canvasElement }) => {
    const stickyLayouts = canvasElement.querySelectorAll('[data-grammar-layout-rail-sticky="true"]');
    await expect(stickyLayouts.length).toBe(2);
    const counts = canvasElement.querySelectorAll('.starci-core-toc-count');
    await expect(counts.length).toBe(3);
  },
};

/** Grouped TableOfContents (`groups`) with a `footer` slot (e.g. article share actions). */
export const GroupedAnchorNavWithFooter: Story = {
  render: () => (
    <Matrix maxWidth={420}>
      <State label="Grouped anchor nav with footer slot" direction="column">
        <G.TableOfContents
          title="On this page"
          activeId="story-principles"
          groups={[
            {
              label: 'Foundation',
              items: [
                { id: 'story-origin', label: 'Why we built the system' },
                { id: 'story-principles', label: 'Operating principles' },
              ],
            },
            {
              label: 'Execution',
              items: [
                { id: 'story-architecture', label: 'Workspace architecture', count: 5 },
                { id: 'story-roadmap', label: 'Quarterly milestones', count: 3 },
              ],
            },
          ]}
          footer={
            <G.Cluster gap="inline">
              <G.Button variant="border" size="sm">Copy link</G.Button>
              <G.Button variant="border" size="sm">Share article</G.Button>
            </G.Cluster>
          }
        />
      </State>
    </Matrix>
  ),
  play: async ({ canvasElement }) => {
    const groupLabels = canvasElement.querySelectorAll('.starci-core-toc-group-label');
    await expect(groupLabels.length).toBe(2);
    const footer = canvasElement.querySelector('.starci-core-toc-footer');
    await expect(footer).not.toBeNull();
    const activeLink = canvasElement.querySelector('[data-grammar-toc-active="true"]');
    await expect(activeLink?.getAttribute('aria-current')).toBe('location');
  },
};
