import type { Meta, StoryObj } from '@storybook/react';
import * as G from '../common/index.js';

const meta: Meta = { title: 'Catalog/Avatar' };
export default meta;

type Story = StoryObj;

/** (6) The 56 avatar of the identity being edited, beside its 40 and 24 siblings for scale. */
export const AvatarLarge: Story = {
  render: () => (
    <G.Cluster gap="section" align="center">
      <G.Avatar size="lg" name="Lan" kind="agent" />
      <G.Avatar size="md" name="Lan" kind="agent" />
      <G.Avatar size="sm" name="Lan" kind="agent" />
      <G.Avatar size="lg" name="Mai Hiền" isLoading />
    </G.Cluster>
  ),
};

AvatarLarge.parameters = { ...{ layout: 'padded' }, ...AvatarLarge.parameters };

/** Four plates side by side: generated, accent soft, solid brand, neutral strong; the account `Avatar` carries `tone="strong"`. */
export const AvatarPlates: Story = {
  render: () => (
    <G.Cluster gap="inline">
      <G.Avatar name="Hoa Moc Spa" tone="accent" />
      <G.Avatar name="Hoa Moc Spa" tone="solid" />
      <G.Avatar name="Le Nguyen" tone="strong" />
      <G.Avatar name="Le Nguyen" tone="strong" size="md" onPress={() => undefined} />
      <G.IdentityLockup title="NIVO" subtitle="Owner" markTone="solid" size="control" />
    </G.Cluster>
  ),
};

AvatarPlates.parameters = { ...{ layout: 'padded' }, ...AvatarPlates.parameters };
