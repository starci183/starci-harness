import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State, noop } from './fixtures.js';

const meta: Meta = {
  title: 'Self/AvatarButton',
};
export default meta;

type Story = StoryObj;

export const SizesAndStates: Story = {
  render: () => (
    <Matrix>
      <State label="Sizes (sm 24 in 40 target, md 40, floating 56 with status)">
        <G.AvatarButton name="Minh Quân" size="sm" onPress={noop} />
        <G.AvatarButton name="Lan Anh" size="md" tone="accent" onPress={noop} />
        <G.AvatarButton
          name="NIVO Assistant"
          kind="agent"
          size="floating"
          tone="accent"
          status={{ tone: 'success', label: 'Online' }}
          onPress={noop}
        />
      </State>
      <State label="Disabled">
        <G.AvatarButton name="Quốc Bảo" size="md" isDisabled onPress={noop} />
      </State>
    </Matrix>
  ),
};

export const Loading: Story = {
  render: () => (
    <Matrix maxWidth={360}>
      <State label="Loading (inherited via loading region)" direction="column">
        <G.Inset label="Account bar" isLoading>
          <G.Cluster gap="inline">
            <G.AvatarButton name="Minh Quân" size="sm" onPress={noop} />
            <G.AvatarButton name="Lan Anh" size="md" tone="accent" onPress={noop} />
          </G.Cluster>
        </G.Inset>
      </State>
    </Matrix>
  ),
};
