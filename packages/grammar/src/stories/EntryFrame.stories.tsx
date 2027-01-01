import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';
import { placeholderImage } from './fixtures.js';

const meta: Meta = { title: 'Frames/EntryFrame', parameters: { layout: 'fullscreen', grammar: { bleed: true } } };
export default meta;
type Story = StoryObj;

const EntryDemo = ({ state = 'ready', long = false }: { readonly state?: 'ready' | 'loading' | 'error'; readonly long?: boolean }) => (
  <G.EntryFrame
    label="Access your workspace"
    artwork={<G.Image src={placeholderImage('A welcoming place to begin', 1200)} alt="" ratio="3:4" fit="cover" plate="none" />}
    intro={
      <G.Stack gap="inline">
        <G.Heading level={1}>{long ? 'One secure place for the work you do together, wherever the day begins' : 'A clear place to begin'}</G.Heading>
        <G.Text tone="muted">Keep your people, decisions and next steps together.</G.Text>
      </G.Stack>
    }
    identity={<G.Text isStrong>Northstar</G.Text>}
    tools={<G.Link href="#language">Language and region</G.Link>}
    footer={
      <G.NavLandmark label="Legal information" layout="bar">
        <G.Link href="#privacy">Privacy</G.Link>
        <G.Link href="#terms">Terms</G.Link>
      </G.NavLandmark>
    }
  >
    <G.Stack gap="row">
      <G.Stack gap="inline">
        <G.Heading level={2}>Sign in</G.Heading>
        <G.Text tone="muted">{long ? 'Use the address your organisation invited so the right workspace and access remain connected.' : 'Use your workspace email to continue.'}</G.Text>
      </G.Stack>
      {state === 'error' ? <G.Alert title="We could not complete sign-in" description="Check your connection, then try again." tone="negative" /> : null}
      <G.Input id="entry-email" name="email" label="Email address" kind="email" isLoading={state === 'loading'} />
      <G.Input id="entry-password" name="password" label="Password" kind="password" isLoading={state === 'loading'} />
      <G.Button variant="primary" width="fill" isLoading={state === 'loading'}>Continue</G.Button>
    </G.Stack>
  </G.EntryFrame>
);

export const Ready: Story = { render: () => <EntryDemo /> };
export const LongCopy: Story = { render: () => <EntryDemo long /> };
export const LoadingForm: Story = { render: () => <EntryDemo state="loading" /> };
export const ErrorForm: Story = { render: () => <EntryDemo state="error" /> };

const noop = (): void => undefined;
const PROVIDERS = [
  { id: 'google', label: 'Continue with Google' },
  { id: 'github', label: 'Continue with GitHub' },
] as const;

const Mark = () => <G.Avatar name="Cedar Thread" shape="rounded" tone="strong" isDecorative />;
const LANGUAGES = [
  { id: 'vi', label: 'Tiếng Việt' },
  { id: 'en', label: 'English' },
] as const;

const Languages = () => {
  const [language, setLanguage] = useState('en');
  return <G.LanguageChoice label="Language" options={LANGUAGES} selectedId={language} onChoose={setLanguage} />;
};

const SignInForm = ({ isInvalid = false }: { readonly isInvalid?: boolean }) => (
  <G.Form label="Sign in with email" onSubmit={noop}>
    <G.Stack gap="row">
      <G.Input id="centred-email" name="email" label="Email address" kind="email" placeholder="you@company.com" {...(isInvalid ? { isInvalid: true, errorMessage: 'This address has no account here.' } : {})} />
      <G.Input id="centred-password" name="password" label="Password" kind="password" revealLabel="Show password" hideLabel="Hide password" />
      <G.Button type="submit" variant="primary" width="fill">Sign in</G.Button>
    </G.Stack>
  </G.Form>
);

const OtherWays = () => (
  <G.Cluster gap="row" justify="between">
    <G.Link href="#forgot">Forgot password?</G.Link>
    <G.Link href="#sign-up">Sign up</G.Link>
  </G.Cluster>
);

/** A sign-in: the head, the form, the other ways in, the links, straight on the ground. The form column spaces them. */
export const Centred: Story = {
  render: () => (
    <G.EntryFrame layout="centred" label="Sign in" footer={<Languages />}>
      <G.EntryHead identity={<Mark />} title="Sign in" description="Cedar Thread" />
      <SignInForm />
      <G.SocialSignIn providers={PROVIDERS} dividerLabel="or" pendingLabel="Leaving for Google…" onChoose={noop} />
      <OtherWays />
    </G.EntryFrame>
  ),
};

/** A control with a line is as tall as one without, and a link stands level with the words beside it. */
export const LevelWithItsNeighbour: Story = {
  parameters: { layout: 'padded', grammar: { bleed: false } },
  render: () => (
    <G.Stack gap="section">
      <G.Grid kind="cards">
        <G.Button variant="primary" width="fill">Sign in</G.Button>
        <G.Button variant="border" width="fill" startBrand="google">Continue with Google</G.Button>
      </G.Grid>
      <G.Cluster gap="inline">
        <G.Text>No account yet?</G.Text>
        <G.Link href="#sign-up">Sign up</G.Link>
      </G.Cluster>
    </G.Stack>
  ),
};

/** One way in only: no divider, and the whole stands in the middle of the window. */
export const CentredOneProvider: Story = {
  render: () => (
    <G.EntryFrame layout="centred" label="Sign in" footer={null}>
      <G.EntryHead identity={<Mark />} title="Sign in" description="Cedar Thread" />
      <G.SocialSignIn providers={PROVIDERS.slice(0, 1)} pendingLabel="Leaving for Google…" onChoose={noop} />
    </G.EntryFrame>
  ),
};

/** It failed: the notice stands between the head and the form, and the field says what is wrong with it. */
export const CentredFailed: Story = {
  render: () => (
    <G.EntryFrame layout="centred" label="Sign in" footer={<Languages />}>
      <G.EntryHead identity={<Mark />} title="Sign in" description="Cedar Thread" />
      <G.Alert tone="negative" title="You are not in yet" description="This Google account does not belong to company.com. Choose the company's account." />
      <SignInForm isInvalid />
      <G.SocialSignIn providers={PROVIDERS} dividerLabel="or" pendingLabel="Leaving for Google…" onChoose={noop} />
      <OtherWays />
    </G.EntryFrame>
  ),
};

/** The workspace is not read yet: the head holds its height. */
export const CentredLoadingHead: Story = {
  render: () => (
    <G.EntryFrame layout="centred" label="Sign in" footer={<Languages />}>
      <G.EntryHead identity={<Mark />} title="Sign in" description="Cedar Thread" isLoading />
      <SignInForm />
    </G.EntryFrame>
  ),
};

/** The head keeps its 32 as the first child of a `Form` and of a `Stack` too: the two columns of fields start at the same height. */
export const HeadInAFormAndAStack: Story = {
  parameters: { layout: 'padded', grammar: { bleed: false } },
  render: () => (
    <G.Grid kind="cards">
      <G.Form label="In a form" onSubmit={noop}>
        <G.EntryHead identity={<Mark />} title="In a form" description="Cedar Thread" />
        <G.Input id="in-form" name="in-form" label="Email address" kind="email" />
      </G.Form>
      <G.Stack gap="row">
        <G.EntryHead identity={<Mark />} title="In a Stack" description="Cedar Thread" />
        <G.Input id="in-stack" name="in-stack" label="Email address" kind="email" />
      </G.Stack>
    </G.Grid>
  ),
};

/** Settings at the top and the legal links under the form: the block stays in the middle of the window. */
export const CentredWithTools: Story = {
  render: () => (
    <G.EntryFrame
      layout="centred"
      label="Sign in"
      tools={<G.Link href="#help">Help</G.Link>}
      footer={<G.NavLandmark label="Legal information" layout="bar"><G.Link href="#privacy">Privacy</G.Link><G.Link href="#terms">Terms</G.Link></G.NavLandmark>}
    >
      <G.EntryHead identity={<Mark />} title="Sign in" />
      <SignInForm />
    </G.EntryFrame>
  ),
};

/** A card with no head of its own: the footer names the app 32 under it, and the two stand in the middle as one block. */
export const CentredConsent: Story = {
  render: () => (
    <G.EntryFrame layout="centred" label="Allow access" footer={<G.Text tone="muted">Cedar Thread</G.Text>}>
      <G.SurfaceCard ariaLabel="Allow access">
        <G.Stack gap="row">
          <G.Heading level={1} scale="title">Allow access?</G.Heading>
          <G.Text tone="muted">The assistant wants to read the orders of this workspace.</G.Text>
          <G.Button variant="primary" width="fill">Allow</G.Button>
          <G.Button variant="border" width="fill">Cancel</G.Button>
        </G.Stack>
      </G.SurfaceCard>
    </G.EntryFrame>
  ),
};

/** A task kept on a card: the card under the head, 424 wide, and edge to edge on a phone. */
export const CentredCard: Story = {
  render: () => (
    <G.EntryFrame layout="centred" label="Accept the invitation" footer={<Languages />}>
      <G.EntryHead identity={<Mark />} title="Join Cedar Thread Hotels and Residences" description="Alex Morgan invited you" />
      <G.SurfaceCard ariaLabel="Your account">
        <SignInForm />
      </G.SurfaceCard>
    </G.EntryFrame>
  ),
};

/** Two names meet before the sign-in: the two marks lap, named together; a mark alone stays 40 and silent. */
export const CentredPair: Story = {
  render: () => (
    <G.EntryFrame layout="centred" label="Connect" footer={<Languages />}>
      <G.EntryHead
        identity={{ marks: [<Mark key="product" />, <img key="customer" src={placeholderImage('CT', 200)} alt="" />], name: 'Northstar and Cedar Thread' }}
        title="Sign in"
        description="Northstar for Cedar Thread"
      />
      <SignInForm />
    </G.EntryFrame>
  ),
};
