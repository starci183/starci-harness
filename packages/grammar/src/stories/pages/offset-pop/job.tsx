import type { ReactNode } from 'react';
import { EntryFrame, IconButton, Stack } from '../../../common/index.js';

const noop = (): void => undefined;

/** The frame of every job: a way out, how far along, the one thing in the middle, its button at the foot under the thumb. */
export const Job = ({ label, progress, foot, children }: { readonly label: string; readonly progress?: ReactNode; readonly foot?: ReactNode; readonly children: ReactNode }) => (
  <EntryFrame layout="centred" label={label} tools={<IconButton variant="border" label="Để sau" onPress={noop} />} footer={foot === undefined ? null : <Stack gap="row" measure="form">{foot}</Stack>}>
    <Stack gap="section">{progress}{children}</Stack>
  </EntryFrame>
);
