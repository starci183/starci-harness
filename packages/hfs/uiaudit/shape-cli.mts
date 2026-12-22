// shape-cli.mts - `starci shape review <kind>s/<Name> [--builder <model>] [--reviewer <model>] [--out <brief.md>]`, `starci shape status [--json]`, `starci shape migrate [--execute]
// [--json]` (contexts/project/gallery.md PROJECT-GALLERY-11, -12). The harness never calls a model: `review` records the pictures, prepares the next round in shape.yaml and prints the brief
// a reviewer, never the agent that built it, reads and fills. `review --all` does it for every record without a settled review. `status` says where each review stands. `migrate` rewrites the screens and the schema 1 records as schema 2 records.
// Exit 0 done, 1 a record could not be prepared, 2 bad usage.
import fs from 'node:fs';
import path from 'node:path';
import { stringifyYaml } from '../runtime/engine/yaml.mjs';
import { galleryParams } from '../runtime/scripts/hfs/gallery.mjs';
import { shapeRecords, shapeWorld } from '../runtime/scripts/hfs/rules/gallery-shapes.mjs';
import type { ShapeRecord } from '../runtime/scripts/hfs/rules/gallery-shapes.mjs';
import { nextReview, recordProblems, reviewBrief, reviewState, SHAPE_FILE, SHAPE_KINDS, SHAPE_SCHEMA, shotKeys, shotsOf } from '../runtime/scripts/hfs/shape-yaml.mjs';
import { drawnWith } from './shape-drawn.mjs';
import { applyMigration, planMigration } from './shape-migrate.mjs';

export const USAGE = 'usage: starci shape review <blocks|pages|layouts|overlays>/<Name> [--builder <model>] [--reviewer <model>] [--out <brief.md>] | starci shape review --all --out <folder> [--builder <model>] [--reviewer <model>] | starci shape status [--json] | starci shape migrate [--execute] [--json]';

interface Io { cwd: string; stdout: (text: string) => unknown; stderr: (text: string) => unknown }

const ID = new RegExp(`^(?:${SHAPE_KINDS.map((kind) => `${kind}s`).join('|')})/[^/\\\\.][^/\\\\]*$`, 'u');

/** The flags and operands of `argv`; throws on one it does not know. */
function parse(argv: readonly string[], values: readonly string[], switches: readonly string[]): { flags: Map<string, string>; on: Set<string>; rest: string[] } {
  const flags = new Map<string, string>();
  const on = new Set<string>();
  const rest: string[] = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] as string;
    if (values.includes(arg)) {
      const value = argv[index + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`${arg} needs a value; ${USAGE}`);
      flags.set(arg.slice(2), value);
      index += 1;
    } else if (switches.includes(arg)) on.add(arg.slice(2));
    else if (arg.startsWith('--')) throw new Error(`unknown flag ${arg}; ${USAGE}`);
    else rest.push(arg);
  }
  return { flags, on, rest };
}

/** The first picture of two things of the same kind whose review is settled, the same area first: what the look is compared with. */
function neighbours(cwd: string, { id, kind, doc }: ShapeRecord): string[] {
  const near = (one: ShapeRecord): number => (one.doc?.['area'] === doc?.['area'] ? 0 : 1);
  const found: string[] = [];
  for (const one of shapeRecords(cwd, galleryParams()).filter((other) => other.kind === kind && other.id !== id && other.doc?.['schema'] === SHAPE_SCHEMA).sort((a, b) => near(a) - near(b))) {
    const dir = path.join(cwd, ...path.posix.dirname(one.file).split('/'));
    const disk = shotsOf(dir, one.doc as Record<string, unknown>);
    const [key] = Object.keys(disk);
    if (key === undefined || reviewState(one.doc as Record<string, unknown>, disk).state !== 'ok') continue;
    found.push(path.join(dir, `${key}.png`).replaceAll('\\', '/'));
    if (found.length === 2) break;
  }
  return found;
}

/** Prepares the next round of one record and gives its brief, or says why it cannot. */
function prepare(cwd: string, record: ShapeRecord, flags: ReadonlyMap<string, string>): { brief: string; note: string } | { error: string } {
  const { id, kind, file, doc } = record;
  if (doc === null) return { error: `${file} is not YAML` };
  if (doc['schema'] !== SHAPE_SCHEMA) return { error: `${file} is schema ${String(doc['schema'])}: run \`starci shape migrate\` first` };
  const problems = recordProblems(doc, kind, shapeWorld(cwd, galleryParams()));
  if (problems.length > 0) return { error: `${file} ${problems.slice(0, 6).join('; ')}` };
  const dir = path.join(cwd, ...path.posix.dirname(file).split('/'));
  const next = nextReview(doc, { disk: shotsOf(dir, doc), builder: flags.get('builder'), reviewer: flags.get('reviewer'), now: new Date().toISOString() });
  if ('error' in next) return next;
  fs.writeFileSync(path.join(dir, SHAPE_FILE), stringifyYaml(next.value));
  const keys = shotKeys(next.value);
  const pictures = keys.map((key) => path.join(dir, `${key}.png`).replaceAll('\\', '/'));
  const skeletons = keys.map((key) => path.join(dir, `${key.replace(/\.(\d+)$/u, '.loading.$1')}.png`)).filter((one) => fs.existsSync(one)).map((one) => `${one.replaceAll('\\', '/')} (its skeleton)`);
  const drawn = drawnWith(cwd, [doc['source'], ...(Array.isArray(doc['with']) ? doc['with'] as unknown[] : [])].filter((one): one is string => typeof one === 'string'));
  return { brief: reviewBrief({ id, file, doc: next.value, pictures: [...pictures, ...skeletons], drawn, beside: neighbours(cwd, record) }), note: next.note };
}

/** Every record that has no settled review of its pictures: a brief each in the folder `out`. */
function reviewAll(records: readonly ShapeRecord[], flags: ReadonlyMap<string, string>, { cwd, stdout }: Io): number {
  const out = flags.get('out');
  if (out === undefined) throw new Error(`--all needs --out <folder> for its briefs; ${USAGE}`);
  let [ready, settled, waits] = [0, 0, 0];
  for (const record of records) {
    const dir = path.join(cwd, ...path.posix.dirname(record.file).split('/'));
    if (record.doc?.['schema'] === SHAPE_SCHEMA) {
      const { state, detail } = reviewState(record.doc, shotsOf(dir, record.doc));
      if (state === 'ok') { settled += 1; continue; }
      // an open finding is the builder's to settle before anyone looks again
      if (state === 'open' || state === 'needs-owner') { waits += 1; stdout(`${state.padEnd(12)} ${record.id}  ${detail}\n`); continue; }
    }
    const made = prepare(cwd, record, flags);
    if ('error' in made) { waits += 1; stdout(`not ready    ${record.id}  ${made.error}\n`); continue; }
    const brief = path.resolve(cwd, out, `${record.id.replace('/', '.')}.md`);
    fs.mkdirSync(path.dirname(brief), { recursive: true });
    fs.writeFileSync(brief, `${made.brief}\n`);
    ready += 1;
  }
  stdout(`shape review: ${String(records.length)} record(s): ${String(ready)} brief(s) in ${out}, ${String(settled)} already reviewed, ${String(waits)} not ready\n`);
  return waits === 0 ? 0 : 1;
}

function review(argv: readonly string[], io: Io): number {
  const { cwd, stdout, stderr } = io;
  const { flags, on, rest } = parse(argv, ['--builder', '--reviewer', '--out'], ['--all']);
  const records = shapeRecords(cwd, galleryParams());
  if (on.has('all')) { if (rest.length > 0) throw new Error(USAGE); return reviewAll(records, flags, io); }
  const [id] = rest;
  if (id === undefined || rest.length !== 1 || !ID.test(id)) throw new Error(`name the thing as blocks/<Name>, pages/<Name>, layouts/<Name> or overlays/<Name>, or pass --all; ${USAGE}`);
  const record = records.find((one) => one.id === id);
  if (record === undefined) { stderr(`starci shape: the gallery has no ${id} (PROJECT-GALLERY-11)\n`); return 2; }
  const made = prepare(cwd, record, flags);
  if ('error' in made) { stderr(`starci shape: ${id}: ${made.error}\n`); return 1; }
  const out = flags.get('out');
  if (out === undefined) stdout(`${made.brief}\n`);
  else fs.writeFileSync(path.resolve(cwd, out), `${made.brief}\n`);
  stderr(`starci shape: ${id}: ${made.note}${out === undefined ? '' : `; brief written to ${out}`}\n`);
  return 0;
}

function status(argv: readonly string[], { cwd, stdout }: Io): number {
  const { on, rest } = parse(argv, [], ['--json']);
  if (rest.length > 0) throw new Error(USAGE);
  const rows = shapeRecords(cwd, galleryParams()).map(({ id, file, doc }) => {
    if (doc === null) return { id, state: 'invalid', detail: `${file} is not YAML` };
    if (doc['schema'] !== SHAPE_SCHEMA) return { id, state: 'invalid', detail: 'not schema 2 yet: starci shape migrate' };
    return { id, ...reviewState(doc, shotsOf(path.join(cwd, ...path.posix.dirname(file).split('/')), doc)) };
  });
  if (on.has('json')) { stdout(`${JSON.stringify({ shapes: rows })}\n`); return 0; }
  for (const row of rows) if (row.state !== 'ok' && row.state !== 'none') stdout(`${row.state.padEnd(12)} ${row.id}  ${row.detail}\n`);
  const count = (state: string): number => rows.filter((row) => row.state === state).length;
  stdout(`shapes: ${String(rows.length)} record(s): ${String(count('ok'))} reviewed, ${String(count('none'))} not reviewed yet, ${String(rows.length - count('ok') - count('none'))} needing attention\n`);
  return 0;
}

function migrate(argv: readonly string[], { cwd, stdout }: Io): number {
  const { on, rest } = parse(argv, [], ['--execute', '--json']);
  if (rest.length > 0) throw new Error(USAGE);
  const plan = planMigration(cwd, galleryParams());
  if (on.has('execute')) applyMigration(cwd, plan);
  if (on.has('json')) { stdout(`${JSON.stringify({ executed: on.has('execute'), records: plan.records.length, moved: plan.moves.length, written: plan.samples.length, removed: plan.removals.length, left: plan.left, byHand: plan.byHand })}\n`); return 0; }
  for (const note of plan.byHand) stdout(`by hand       ${note}\n`);
  for (const id of plan.left) stdout(`left          ${id}: no record is seen on it; make it a shape of its page, block or overlay, or delete it\n`);
  stdout(`shape migrate: ${String(plan.records.length)} record(s) in schema 2, ${String(plan.moves.length)} sample(s) moved to gallery/data and ${String(plan.samples.length)} written there, ${String(plan.removals.length)} old file(s) removed, ${String(plan.left.length)} screen(s) left, ${String(plan.byHand.length)} to settle by hand${on.has('execute') ? '' : ' (nothing written: add --execute)'}\n`);
  return 0;
}

/** `starci shape`: review, status or migrate. */
export function shapeMain(argv: string[], io: Io): number {
  const [action, ...rest] = argv;
  try {
    if (action === 'review') return review(rest, io);
    if (action === 'status') return status(rest, io);
    if (action === 'migrate') return migrate(rest, io);
    throw new Error(USAGE);
  } catch (error) { io.stderr(`starci shape: ${(error as Error).message}\n`); return 2; }
}
