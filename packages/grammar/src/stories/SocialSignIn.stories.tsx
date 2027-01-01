import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import * as G from '../common/index.js';

/**
 * SIGN IN WITH A PROVIDER. Under the form: the "or" divider first, then a full-width border button per provider with the provider's logo at its
 * start (Google's four-colour "G", GitHub's monochrome mark, Grammar's own SVG at the 16 control icon size), the app's label, a pending state that names the provider
 * while every button is disabled. With no form above it, no `dividerLabel` and no divider. Every word is the app's.
 */
const meta: Meta = { title: 'Controls/Social sign-in (0.64.30)', parameters: { layout: 'padded' } };
export default meta;
type Story = StoryObj;

const PROVIDERS = [
  { id: 'google', label: 'Tiếp tục với Google' },
  { id: 'github', label: 'Tiếp tục với GitHub' },
] as const;

/** The block on its own, at rest: press a provider to see the pending state (the button names the provider, both buttons disabled). */
export const Block: Story = {
  render: function Render() {
    const [pendingId, setPendingId] = useState<string | undefined>(undefined);
    const pendingLabel = pendingId === 'github' ? 'Đang chuyển sang GitHub…' : 'Đang chuyển sang Google…';
    return (
      <G.Stack gap="section" measure="form">
        <G.SocialSignIn providers={PROVIDERS} dividerLabel="hoặc" pendingId={pendingId} pendingLabel={pendingLabel} onChoose={setPendingId} />
      </G.Stack>
    );
  },
};

/** The three fixed states side by side: rest, Google pending, GitHub pending, the whole block disabled, and alone with no divider. */
export const States: Story = {
  render: () => (
    <G.Grid kind="cards">
      <G.Stack gap="section" measure="form">
        <G.SocialSignIn providers={PROVIDERS} dividerLabel="hoặc" pendingLabel="Đang chuyển sang Google…" onChoose={() => undefined} />
      </G.Stack>
      <G.Stack gap="section" measure="form">
        <G.SocialSignIn providers={PROVIDERS} dividerLabel="hoặc" pendingId="google" pendingLabel="Đang chuyển sang Google…" onChoose={() => undefined} />
      </G.Stack>
      <G.Stack gap="section" measure="form">
        <G.SocialSignIn providers={PROVIDERS} dividerLabel="hoặc" pendingId="github" pendingLabel="Đang chuyển sang GitHub…" onChoose={() => undefined} />
      </G.Stack>
      <G.Stack gap="section" measure="form">
        <G.SocialSignIn providers={PROVIDERS} dividerLabel="hoặc" pendingLabel="" isDisabled onChoose={() => undefined} />
      </G.Stack>
      <G.Stack gap="section" measure="form">
        <G.SocialSignIn providers={PROVIDERS} pendingLabel="Đang chuyển sang Google…" onChoose={() => undefined} />
      </G.Stack>
    </G.Grid>
  ),
};

/** The provider logos alone (decorative; the label names the provider): Google keeps its colours in light and dark, GitHub follows the foreground. */
export const BrandMarks: Story = {
  render: () => (
    <G.Cluster gap="section" align="center">
      <G.BrandMark name="google" />
      <G.BrandMark name="github" />
    </G.Cluster>
  ),
};

/** `Button startBrand`: the one way a logo stands in a border Button (md, lg); `SocialSignIn` draws it for every provider, an app never places one by hand. */
export const ButtonStartBrand: Story = {
  render: () => (
    <G.Cluster gap="row">
      <G.Button variant="border" size="md" startBrand="google">Tiếp tục với Google</G.Button>
      <G.Button variant="border" size="lg" startBrand="github">Tiếp tục với GitHub</G.Button>
    </G.Cluster>
  ),
};
