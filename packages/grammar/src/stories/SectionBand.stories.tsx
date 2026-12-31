import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State } from './fixtures.js';

const meta: Meta = { title: 'Surfaces/Section roles and anchor' };
export default meta;
type Story = StoryObj;

const workflowRows: readonly G.ListRowData[] = [
  { id: 'order-intake', title: 'Order intake and confirmation', description: 'Reads incoming messages, drafts the order summary, and waits for owner approval before posting.' },
  { id: 'shipping-updates', title: 'Shipping status updates', description: 'Notifies customers automatically when carrier tracking moves to out for delivery.' },
];

export const SectionRoles: Story = {
  render: () => (
    <Matrix maxWidth={1080}>
      <State label="Document page auto-alternates adjacent content sections, plus callout and brand roles" direction="column">
        <G.Page chrome="document">
          <G.Section
            sectionRole="content"
            id="overview"
            eyebrow="Overview"
            title="Document overview"
            caption="Centres content within the page measure and keeps overflow visible so sticky descendants stick."
          >
            <G.Text>
              A content section holds long-form reading or legal copy without clipping overflow, so a sticky table of contents beside the document stays pinned while scrolling.
            </G.Text>
          </G.Section>
          <G.Section
            sectionRole="content"
            id="workflows"
            eyebrow="Operations"
            kind="list"
            title="Automated workflows"
            count={workflowRows.length}
            items={workflowRows}
            empty={<G.EmptyNotice message="No workflows yet." />}
          />
          <G.Section sectionRole="callout" id="security" ariaLabel="Security commitments">
            <G.Stack gap="row">
              <G.Heading level={2}>Workspace data stays isolated</G.Heading>
              <G.Text>
                Every tenant runs with scoped credentials, audit logs, and explicit approval rules for external writes.
              </G.Text>
              <G.Cluster gap="inline">
                <G.Button variant="primary">Read security policy</G.Button>
                <G.Button variant="border">View audit log format</G.Button>
              </G.Cluster>
            </G.Stack>
          </G.Section>
          <G.Section sectionRole="brand" id="get-started" ariaLabel="Get started">
            <G.Stack gap="row">
              <G.Heading level={2}>Start with one real workflow today</G.Heading>
              <G.Text>
                Connect your inbox and review the first ten runs before enabling automatic replies.
              </G.Text>
              <G.Cluster gap="inline">
                <G.Button variant="primary">Create workspace</G.Button>
                <G.Button variant="border">Talk to sales</G.Button>
              </G.Cluster>
            </G.Stack>
          </G.Section>
        </G.Page>
      </State>
    </Matrix>
  ),
};

export const AnchorHostAndStates: Story = {
  render: () => (
    <Matrix maxWidth={960}>
      <State label="Anchored sections expose standard id scroll clearance, eyebrow, loading and error states" direction="column">
        <G.Stack gap="section">
          <G.Cluster gap="inline">
            <G.Link href="#sales-jobs">Jump to Sales</G.Link>
            <G.Link href="#support-jobs">Jump to Support</G.Link>
          </G.Cluster>
          <G.Section
            id="sales-jobs"
            eyebrow="Revenue"
            title="Sales operations"
            action={<G.Link href="#sales-jobs" variant="head">Open sales workflows</G.Link>}
          >
            <G.Grid kind="cards" columns={2}>
              <G.SurfaceCard kind="body" label="Lead qualification">
                <G.Text>Scores inbound requests and routes qualified accounts to the assigned owner.</G.Text>
              </G.SurfaceCard>
              <G.SurfaceCard kind="body" label="Quote follow-up">
                <G.Text>Drafts a polite check-in three days after a proposal is sent without a reply.</G.Text>
              </G.SurfaceCard>
            </G.Grid>
          </G.Section>
          <G.Section
            id="support-jobs"
            eyebrow="Service"
            title="Customer support"
            isLoading
          >
            <G.Text>Loading support workflows.</G.Text>
          </G.Section>
          <G.Section
            sectionRole="content"
            id="support-error"
            eyebrow="Billing"
            title="Billing integrations"
            error={{ message: 'The billing section could not be loaded.' }}
          >
            <G.Text>Unused while errored.</G.Text>
          </G.Section>
        </G.Stack>
      </State>
    </Matrix>
  ),
};
