// slot-side-problems.mts - declaration checks for one app side against the HFS manifest.
import { backingProblems, optionalSlotProblems } from './declaration-slots.mjs';
import type { Parsed, SlotManifest } from './manifest-shape.mjs';
import { isHttpApp } from '../app/server-transports.mjs';

function sideAppKindProblems(manifest: SlotManifest, side: string, apps: Parsed): string[] {
  const bad: string[] = [];
  for (const app of apps as Parsed[]) if (!(manifest.appKinds[side] as string[]).includes(app.kind)) bad.push(`${side} app ${app.name} has kind ${app.kind}, which is not a ${side} kind (${(manifest.appKinds[side] as string[]).join(', ')})`);
  return bad;
}

function requiredAppKindProblems(manifest: SlotManifest, side: string, declaration: Parsed): string[] {
  const bad: string[] = [];
  const connections = declaration.connections ?? [];
  for (const slot of manifest.slots) {
    if (slot.appKind === undefined || !slot.profiles.includes(side) || slot.presence !== 'required') continue;
    if (slot.requiredWhen === 'connections' && !connections.length) continue;
    const satisfies = (app: Parsed) => (slot.appKind === 'api' ? isHttpApp(app) : app.kind === slot.appKind);
    if (!declaration.apps.some(satisfies)) bad.push(`no ${side} app of kind ${slot.appKind} is declared (${slot.id} is required${slot.requiredWhen ? ' once a connection is declared' : ''})`);
  }
  return bad;
}

/** Problems for one side declaration, preserving the manifest's checks and their order. */
export function sideProblems(manifest: SlotManifest, side: string, declaration: Parsed): string[] {
  const bad = sideAppKindProblems(manifest, side, declaration.apps);
  bad.push(...optionalSlotProblems(manifest, side, declaration), ...backingProblems(manifest, side, declaration));
  for (const read of declaration.reads ?? []) if (!(manifest.sides[side] as { reads: string[] }).reads.includes(read)) bad.push(`sides.${side}.reads names ${read}; ${side} may read only ${(manifest.sides[side] as { reads: string[] }).reads.join(', ') || 'nothing of the other side'}`);
  bad.push(...requiredAppKindProblems(manifest, side, declaration));
  return bad;
}
