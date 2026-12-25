import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ComponentProps } from 'react';
import '../core/ext/chat/styles.css';
import { PlainPressable, type PlainPressableProps } from '../common/index.js';
import { AiChatThread, type AiChatLabels, type AiChatThreadProps } from '../core/ext/chat/index.js';
import { Text } from '../core/leaf/Text/index.js';

/**
 * Compile-time proof (Law 2 / A03-01): neither `PlainPressable` nor `AiChatThread`
 * accepts a public `className` prop. Re-adding `className` to either exported prop type
 * causes `tsc -p tsconfig.stories.json` to fail here without needing `@ts-expect-error`.
 */
type AssertNoClassName<T> = 'className' extends keyof T ? never : true;

const assertPlainPressablePropsNoClassName: AssertNoClassName<PlainPressableProps> = true;
const assertPlainPressableComponentNoClassName: AssertNoClassName<ComponentProps<typeof PlainPressable>> = true;
const assertAiChatThreadPropsNoClassName: AssertNoClassName<AiChatThreadProps> = true;
const assertAiChatThreadComponentNoClassName: AssertNoClassName<ComponentProps<typeof AiChatThread>> = true;

void assertPlainPressablePropsNoClassName;
void assertPlainPressableComponentNoClassName;
void assertAiChatThreadPropsNoClassName;
void assertAiChatThreadComponentNoClassName;

const labels: AiChatLabels = {
  placeholder: 'Ask the assistant…',
  send: 'Send',
  stop: 'Stop',
  retry: 'Retry',
  copy: 'Copy',
  thinking: 'Thinking…',
  toolRunning: 'Running',
  toolDone: 'Done',
  toolError: 'Error',
  empty: 'No messages yet.',
};

const noop = () => undefined;

const meta: Meta = {
  title: 'Contracts/No className (PlainPressable & AiChat)',
  parameters: { layout: 'padded' },
};
export default meta;
type Story = StoryObj;

export const PlainPressableAndAiChat: Story = {
  render: () => (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      <div>
        <PlainPressable aria-label="Workspace switcher" size="control" onPress={noop}>
          <Text as="span">Workspace</Text>
        </PlainPressable>
      </div>
      <div style={{ blockSize: '28rem' }}>
        <AiChatThread
          messages={[]}
          isRunning={false}
          draft=""
          onDraftChange={noop}
          onSend={noop}
          labels={labels}
          header={<Text role="title.section">Assistant</Text>}
        />
      </div>
    </div>
  ),
};
