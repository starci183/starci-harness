import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { BellGlyph, Matrix, SettingsGlyph, State, TrashGlyph, noop } from './fixtures.js';
import { LanguageGlyph } from './fixtures.js';

const meta: Meta = {
  title: 'Self/IconButton',
};
export default meta;

type Story = StoryObj;

export const VariantsAndStates: Story = {
  parameters: { grammar: { catalog: true } },
  render: () => (
    <Matrix>
      <State label="Four looks: primary, border (default), link (ghost), danger">
        <G.IconButton variant="primary" source={BellGlyph} label="Send alert" onPress={noop} />
        <G.IconButton variant="border" source={SettingsGlyph} label="Workspace settings" onPress={noop} />
        <G.IconButton variant="link" glyph="more" label="More row actions" onPress={noop} />
        <G.IconButton variant="danger" source={TrashGlyph} label="Delete item" onPress={noop} />
      </State>
      <State label="With badge, active, pending, disabled, destination">
        <G.IconButton source={BellGlyph} label="Notifications" badge={7} badgeLabel="7 unread" onPress={noop} />
        <G.IconButton variant="link" source={BellGlyph} label="Muted notifications" isActive onPress={noop} />
        <G.IconButton variant="border" source={SettingsGlyph} label="Saving settings" isPending onPress={noop} />
        <G.IconButton variant="border" source={SettingsGlyph} label="Unavailable" isDisabled onPress={noop} />
        <G.IconButton variant="border" glyph="arrow-end" label="Open details" href="#details" />
      </State>
    </Matrix>
  ),
};

export const Loading: Story = {
  render: () => (
    <Matrix>
      <State label="Loading (skeleton parity)">
        <G.IconButton variant="border" source={BellGlyph} label="Notifications" isLoading />
        <G.IconButton variant="primary" source={SettingsGlyph} label="Settings" isLoading />
      </State>
    </Matrix>
  ),
};

export const HeaderBandIconButtons: Story = {
  render: () => (
    <G.TopBar
      brand={<G.Text role="label.item">NIVO Console</G.Text>}
      actions={
        <G.Cluster gap="inline">
          <G.IconButton variant="border" source={LanguageGlyph} label="Language" onPress={() => undefined} />
          <G.IconButton variant="border" source={SettingsGlyph} label="Settings" onPress={() => undefined} />
        </G.Cluster>
      }
    />
  ),
};
