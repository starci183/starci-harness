import type { ReactNode } from 'react';
import { EntryFrame, IconButton, Stack } from '../../../common/index.js';

const noop = (): void => undefined;

/** The frame of every job: how far along, a way out, the one thing in the middle, its button at the foot under the thumb. */
export const Job = ({ label, progress, foot, children }: { readonly label: string; readonly progress?: ReactNode; readonly foot?: ReactNode; readonly children: ReactNode }) => (
  <EntryFrame layout="centred" label={label} identity={progress} tools={<IconButton variant="border" label="Để sau" onPress={noop} />} footer={foot === undefined ? null : <Stack gap="row" measure="form">{foot}</Stack>}>
    <Stack gap="section">{children}</Stack>
  </EntryFrame>
);
