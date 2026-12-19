import type { Meta, StoryObj } from '@storybook/react-vite';
import * as G from '../common/index.js';
import { Matrix, State, UploadGlyph, noop } from './fixtures.js';

const meta: Meta = {
  title: 'Self/FileButton',
};
export default meta;

type Story = StoryObj;

export const Default: Story = {
  render: () => (
    <Matrix maxWidth={480}>
      <State label="Text trigger with description" direction="column">
        <G.FileButton
          label="Upload invoice"
          text="Upload invoice"
          accept="image/*,.pdf"
          description="PNG, JPEG or PDF, up to 5 MB"
          onFilesChange={noop}
        />
      </State>
      <State label="Glyph-only trigger" direction="column">
        <G.FileButton
          label="Attach a file"
          source={UploadGlyph}
          multiple
          onFilesChange={noop}
        />
      </State>
      <State label="Error and disabled states" direction="column">
        <G.FileButton
          label="Upload company logo"
          text="Upload logo"
          errorMessage="Only PNG, JPEG or WebP files are accepted"
          onFilesChange={noop}
        />
        <G.FileButton
          label="Upload disabled"
          text="Upload locked"
          isDisabled
          onFilesChange={noop}
        />
      </State>
    </Matrix>
  ),
};

export const Loading: Story = {
  render: () => (
    <Matrix maxWidth={480}>
      <State label="Loading (text and glyph forms)">
        <G.FileButton label="Upload invoice" text="Upload invoice" isLoading onFilesChange={noop} />
        <G.FileButton label="Attach a file" source={UploadGlyph} isLoading onFilesChange={noop} />
      </State>
    </Matrix>
  ),
};
