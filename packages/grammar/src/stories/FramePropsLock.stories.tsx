import type { ComponentProps } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { PageContainer } from '../core/frame/PageContainer/index.js';
import { familyScope } from './fixtures.js';

type ForbiddenProp =
  | 'style'
  | 'className'
  | 'data-component'
  | 'data-tier'
  | 'data-contract'
  | 'data-grammar-overflow'
  | 'data-grammar-pane-grid'
  | 'data-grammar-nav-layout'
  | 'data-grammar-page-measure'
  | 'data-grammar-top-bar-position';

type AssertNoStyle<T> = 'style' extends keyof T ? false : true;
type AssertNoForbiddenProps<T> = Extract<keyof T, ForbiddenProp> extends never ? true : false;
type AssertTrue<T extends true> = T;

/**
 * Compile-time proof (checked by `tsc -p tsconfig.stories.json`):
 * none of the 7 frame/bar components accept `style`, `className`, or Grammar stamp overrides.
 */
export type FramePropsLockProof = readonly [
  AssertTrue<AssertNoStyle<ComponentProps<typeof G.GrammarRoot>>>,
  AssertTrue<AssertNoForbiddenProps<ComponentProps<typeof G.GrammarRoot>>>,
  AssertTrue<AssertNoStyle<ComponentProps<typeof G.PaneGrid>>>,
  AssertTrue<AssertNoForbiddenProps<ComponentProps<typeof G.PaneGrid>>>,
  AssertTrue<AssertNoStyle<ComponentProps<typeof PageContainer>>>,
  AssertTrue<AssertNoForbiddenProps<ComponentProps<typeof PageContainer>>>,
  AssertTrue<AssertNoStyle<ComponentProps<typeof G.NavLandmark>>>,
  AssertTrue<AssertNoForbiddenProps<ComponentProps<typeof G.NavLandmark>>>,
  AssertTrue<AssertNoStyle<ComponentProps<typeof G.HorizontalScrollRegion>>>,
  AssertTrue<AssertNoForbiddenProps<ComponentProps<typeof G.HorizontalScrollRegion>>>,
  AssertTrue<AssertNoStyle<ComponentProps<typeof G.VerticalScrollRegion>>>,
  AssertTrue<AssertNoForbiddenProps<ComponentProps<typeof G.VerticalScrollRegion>>>,
  AssertTrue<AssertNoStyle<ComponentProps<typeof G.TopBar>>>,
  AssertTrue<AssertNoForbiddenProps<ComponentProps<typeof G.TopBar>>>,
];

const meta: Meta = {
  title: 'Surfaces/Frame props lock',
};
export default meta;
type Story = StoryObj;

export const AllSevenLockedFrames: Story = {
  render: (_args, { globals }) => (
    <G.GrammarRoot {...familyScope(globals)} id="frame-props-lock-root" data-testid="frame-props-lock-root">
      <G.TopBar
        id="frame-props-lock-topbar"
        data-testid="frame-props-lock-topbar"
        position="static"
        brand={<G.IdentityLockup title="Northwind" subtitle="Operations" />}
        navigation={
          <G.NavLandmark id="frame-props-lock-nav" data-testid="frame-props-lock-nav" label="Primary sections" layout="bar">
            <G.Link href="#overview">Overview</G.Link>
            <G.Link href="#deployments">Deployments</G.Link>
            <G.Link href="#incidents">Incidents</G.Link>
          </G.NavLandmark>
        }
        actions={<G.Button variant="primary">New release</G.Button>}
      />
      <PageContainer id="frame-props-lock-container" data-testid="frame-props-lock-container" measure="product">
        <G.PaneGrid
          id="frame-props-lock-grid"
          data-testid="frame-props-lock-grid"
          label="Release workspace"
          areas={['main aside']}
          columns={['fill', 'standard']}
        >
          <G.Pane area="main" head={{ title: 'Active releases', description: 'Production rollouts across regions' }}>
            <G.PaneSection>
              <G.HorizontalScrollRegion
                id="frame-props-lock-hscroll"
                data-testid="frame-props-lock-hscroll"
                aria-label="Regional clusters"
                overflow="needed"
              >
                <G.Cluster gap="row" wrap={false}>
                  <G.Badge tone="success">us-east-1 · Healthy</G.Badge>
                  <G.Badge tone="success">eu-west-1 · Healthy</G.Badge>
                  <G.Badge tone="warning">ap-southeast-1 · Draining</G.Badge>
                  <G.Badge tone="neutral">sa-east-1 · Standby</G.Badge>
                </G.Cluster>
              </G.HorizontalScrollRegion>
            </G.PaneSection>
          </G.Pane>
          <G.Pane area="aside" head={{ title: 'Audit trail' }}>
            <G.PaneSection>
              <G.VerticalScrollRegion
                id="frame-props-lock-vscroll"
                data-testid="frame-props-lock-vscroll"
                aria-label="Recent events"
                isScrollable
                overflow="needed"
              >
                <G.Stack gap="inline">
                  <G.Text>09:42 · Canary promoted to 50% traffic</G.Text>
                  <G.Text>09:30 · Schema check passed with zero drift</G.Text>
                  <G.Text>09:15 · Build 2026.12.18 signed and verified</G.Text>
                </G.Stack>
              </G.VerticalScrollRegion>
            </G.PaneSection>
          </G.Pane>
        </G.PaneGrid>
      </PageContainer>
    </G.GrammarRoot>
  ),
};
