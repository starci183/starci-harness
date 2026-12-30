import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings } from '../../../../test/helpers/hfs-arch-fixture.mjs';

// FE_SWR_MUTATION_RESOURCE_IDENTITY (`fe-transport-owner`): a fetcher may hand a function on (the transport a stream reader sends through). What that function
// declares itself, its parameters and locals, is filled by whoever calls it and is no identity of the hook; what it closes over still is.

const SWR = {
  '../node_modules/swr/package.json': JSON.stringify({ name: 'swr', version: '2.3.0', types: 'index.d.ts', exports: { '.': { types: './index.d.ts' }, './mutation': { types: './mutation.d.ts' }, './package.json': './package.json' } }),
  '../node_modules/swr/index.d.ts': 'export default function useSWR(key: unknown, fetcher: unknown): { data: unknown }\n',
  '../node_modules/swr/mutation.d.ts': 'export default function useSWRMutation<D, E, K, A>(key: K, fetcher: (key: K, options: { arg: A }) => Promise<D>): { trigger: (arg: A) => Promise<D>; error: E | undefined }\n',
};

const MODULE = 'apps/web/src/modules/turns';

const FILES = {
  ...SWR,
  [`${MODULE}/transport.ts`]: [
    'const send = async (input: string, init: RequestInit | undefined): Promise<Response> => {',
    '  const answer = await fetch(input, init)',
    '  if (answer.status >= 500) throw new Error(String(answer.status))',
    '  return answer',
    '}',
    'export const httpFetch = (input: string, init?: RequestInit): Promise<Response> => send(input, init)',
    '',
  ].join('\n'),
  [`${MODULE}/stream.ts`]: [
    'export interface TurnRead { readonly turnId: string }',
    'export const readTurn = async (send: (input: string, init?: RequestInit) => Promise<Response>, read: TurnRead): Promise<void> => { await send(`/turns/${read.turnId}`) }',
    '',
  ].join('\n'),
};

/** The names the rule asks the key for, in a hook whose body is `lines`. */
const asked = (t: Parameters<typeof archFixture>[0], lines: string[]): string[] => {
  const hook = [
    'import useSWRMutation from "swr/mutation"',
    'import { httpFetch } from "./transport"',
    'import { readTurn, type TurnRead } from "./stream"',
    'export const useTurn = (workspaceId: string) => {',
    ...lines,
    '}',
    'export const kept = [httpFetch, readTurn]',
    '',
  ].join('\n');
  const report = runArch(archFixture(t, { profile: 'fe', files: { ...FILES, [`${MODULE}/useTurn.ts`]: hook } }));
  return findings(report, 'FE_SWR_MUTATION_RESOURCE_IDENTITY').map(item => String((item as { identity?: unknown }).identity)).sort();
};

test('`fe-transport-owner`: a function handed to the reader asks the key for none of its own parameters or locals', t => {
  assert.deepEqual(asked(t, ['  return useSWRMutation<void, unknown, string, TurnRead>("READ_TURN", (_key, { arg }) => readTurn(httpFetch, arg))']), []);
});

test('`fe-transport-owner`: what the hook itself closes over is still asked for', t => {
  assert.deepEqual(asked(t, ['  return useSWRMutation<void, unknown, string, TurnRead>("READ_TURN", (_key, { arg }) => readTurn(httpFetch, { turnId: workspaceId + arg.turnId }))']), ['workspaceId']);
});

test('`fe-transport-owner`: so is what a handed function closes over, and only that', t => {
  assert.deepEqual(asked(t, [
    '  const send = (input: string, init?: RequestInit) => fetch(input, { ...init, headers: { "X-Workspace-Id": workspaceId } })',
    '  return useSWRMutation<void, unknown, string, TurnRead>("READ_TURN", (_key, { arg }) => readTurn(send, arg))',
  ]), ['workspaceId']);
});
