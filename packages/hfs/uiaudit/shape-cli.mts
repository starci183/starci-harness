// shape-cli.mts - `starci shape review <kind>s/<Name> [--builder <model>] [--reviewer <model>] [--out <brief.md>]`, `starci shape status [--proposals] [--json]`, `starci shape migrate [--execute]
// [--json]` (contexts/project/gallery.md PROJECT-GALLERY-11, -12). The harness never calls a model: `review` records the pictures, prepares the next round in shape.yaml and prints the brief
// a reviewer, never the agent that built it, reads and fills. `review --all` does it for every record without a settled review. `status` says where each review stands. `migrate` rewrites the screens and the schema 1 records as schema 2 records.
// Exit 0 done, 1 a record could not be prepared, 2 bad usage.
import fs from 'node:fs';
import path from 'node:path';
import { stringifyYaml } from '../runtime/engine/yaml.mjs';
import { galleryParams } from '../runtime/scripts/hfs/gallery.mjs';
import { shapeRecords, shapeWorld } from '../runtime/scripts/hfs/rules/gallery-shapes.mjs';
import type { ShapeRecord } from '../runtime/scripts/hfs/rules/gallery-shapes.mjs';
import { isAnswerDue, isPictured, isPlanned, nextReview, recordProblems, reviewBrief, reviewState, SHAPE_FILE, SHAPE_KINDS, SHAPE_SCHEMA, shotKeys, shotsOf } from '../runtime/scripts/hfs/shape-yaml.mjs';
import type { Proposal } from '../runtime/scripts/hfs/shape-yaml.mjs';
import { applyMigration, planMigration } from './shape-migrate.mjs';

export const USAGE = 'usage: starci shape review <blocks|pages|layouts|overlays>/<Name> [--builder <model>] [--reviewer <model>] [--out <brief.md>] | starci shape review --all --out <folder> [--builder <model>] [--reviewer <model>] | starci shape status [--proposals] [--json] | starci shape migrate [--execute] [--json]';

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

/** The most records whose pictures stand beside the ones under review. */
const MAX_BESIDE = 8;

/** The pictures of `keys` in `dir` that are on this machine, the phone before the desktop. */
const picturesOf = (dir: string, keys: readonly string[]): string[] => [...keys].sort((a, b) => Number(b.endsWith('.390')) - Number(a.endsWith('.390'))).map((key) => path.join(dir, `${key}.png`).replaceAll('\\', '/')).filter((file) => fs.existsSync(file));

/** The pictures of the first shape of the other records at the same address, pages first. */
function besideOf(cwd: string, records: readonly ShapeRecord[], { id, doc }: ShapeRecord): string[] {
  if (doc?.['at'] === undefined) return [];
  return records.filter((one) => one.id !== id && one.doc?.['schema'] === SHAPE_SCHEMA && one.doc['at'] === doc['at'] && one.doc['app'] === doc['app'])
    .sort((a, b) => Number(b.kind === 'page') - Number(a.kind === 'page'))
    .map((one) => {
      const keys = shotKeys(one.doc as Record<string, unknown>);
      const first = keys[0]?.replace(/\.\d+$/u, '');
      return picturesOf(path.join(cwd, ...path.posix.dirname(one.file).split('/')), keys.filter((key) => key.replace(/\.\d+$/u, '') === first));
    })
    .filter((pictures) => pictures.length > 0).slice(0, MAX_BESIDE).flat();
}

/** Prepares the next round of one record and gives its brief, or says why it cannot. */
function prepare(cwd: string, records: readonly ShapeRecord[], record: ShapeRecord, flags: ReadonlyMap<string, string>): { brief: string; note: string } | { error: string } {
  const { id, kind, file, doc } = record;
  if (doc === null) return { error: `${file} is not YAML` };
  if (doc['schema'] !== SHAPE_SCHEMA) return { error: `${file} is schema ${String(doc['schema'])}: run \`starci shape migrate\` first` };
  const dir = path.join(cwd, ...path.posix.dirname(file).split('/'));
  const problems = recordProblems(doc, kind, shapeWorld(cwd, galleryParams()), isPictured(dir));
  if (problems.length > 0) return { error: `${file} ${problems.slice(0, 6).join('; ')}` };
  const next = nextReview(doc, { disk: shotsOf(dir, doc), builder: flags.get('builder'), reviewer: flags.get('reviewer'), now: new Date().toISOString() });
  if ('error' in next) return next;
  fs.writeFileSync(path.join(dir, SHAPE_FILE), stringifyYaml(next.value));
  const keys = shotKeys(next.value);
  const skeletons = picturesOf(dir, keys.map((key) => key.replace(/\.(\d+)$/u, '.loading.$1'))).map((one) => `${one} (its skeleton)`);
  return { brief: reviewBrief({ id, file, doc: next.value, pictures: [...picturesOf(dir, keys), ...skeletons], beside: besideOf(cwd, records, record) }), note: next.note };
}

/** Every record that has no settled review of its pictures: a brief each in the folder `out`. */
function reviewAll(records: readonly ShapeRecord[], flags: ReadonlyMap<string, string>, { cwd, stdout }: Io): number {
  const out = flags.get('out');
  if (out === undefined) throw new Error(`--all needs --out <folder> for its briefs; ${USAGE}`);
  const world = shapeWorld(cwd, galleryParams());
  let [ready, settled, waits, planned] = [0, 0, 0, 0];
  for (const record of records) {
    const dir = path.join(cwd, ...path.posix.dirname(record.file).split('/'));
    if (record.doc?.['schema'] === SHAPE_SCHEMA) {
      if (isPlanned(record.doc, world, isPictured(dir))) { planned += 1; continue; }
      const { state, detail } = reviewState(record.doc, shotsOf(dir, record.doc));
      if (state === 'ok') { settled += 1; continue; }
      // an open finding is the builder's or the owner's to settle before anyone looks again
      if (isAnswerDue(record.doc)) { waits += 1; stdout(`${state.padEnd(12)} ${record.id}  ${detail}\n`); continue; }
    }
    const made = prepare(cwd, records, record, flags);
    if ('error' in made) { waits += 1; stdout(`not ready    ${record.id}  ${made.error}\n`); continue; }
    const brief = path.resolve(cwd, out, `${record.id.replace('/', '.')}.md`);
    fs.mkdirSync(path.dirname(brief), { recursive: true });
    fs.writeFileSync(brief, `${made.brief}\n`);
    ready += 1;
  }
  stdout(`shape review: ${String(records.length)} record(s): ${String(ready)} brief(s) in ${out}, ${String(settled)} already reviewed, ${String(waits)} not ready${planned === 0 ? '' : `, ${String(planned)} planned`}\n`);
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
  const made = prepare(cwd, records, record, flags);
  if ('error' in made) { stderr(`starci shape: ${id}: ${made.error}\n`); return 1; }
  const out = flags.get('out');
  if (out === undefined) stdout(`${made.brief}\n`);
  else fs.writeFileSync(path.resolve(cwd, out), `${made.brief}\n`);
  stderr(`starci shape: ${id}: ${made.note}${out === undefined ? '' : `; brief written to ${out}`}\n`);
  return 0;
}

function status(argv: readonly string[], { cwd, stdout }: Io): number {
  const { on, rest } = parse(argv, [], ['--json', '--proposals']);
  if (rest.length > 0) throw new Error(USAGE);
  const records = shapeRecords(cwd, galleryParams());
  if (on.has('proposals')) {
    const proposals = records.flatMap(({ id, doc }) => ((doc?.['review'] as { proposals?: Proposal[] } | null | undefined)?.proposals ?? []).map(({ picture, says }) => ({ id, picture: `${id}/${picture}.png`, says })));
    if (on.has('json')) { stdout(`${JSON.stringify({ proposals })}\n`); return 0; }
    for (const { picture, says } of proposals) stdout(`${picture}  ${says}\n`);
    stdout(`shapes: ${String(proposals.length)} proposal(s) for a law\n`);
    return 0;
  }
  const world = shapeWorld(cwd, galleryParams());
  const rows = records.map(({ id, file, doc }) => {
    if (doc === null) return { id, state: 'invalid', detail: `${file} is not YAML` };
    if (doc['schema'] !== SHAPE_SCHEMA) return { id, state: 'invalid', detail: 'not schema 2 yet: starci shape migrate' };
    const dir = path.join(cwd, ...path.posix.dirname(file).split('/'));
    if (isPlanned(doc, world, isPictured(dir))) return { id, state: 'planned', detail: 'its code is not there yet' };
    return { id, ...reviewState(doc, shotsOf(dir, doc)) };
  });
  if (on.has('json')) { stdout(`${JSON.stringify({ shapes: rows })}\n`); return 0; }
  for (const row of rows) if (row.state !== 'ok' && row.state !== 'none') stdout(`${row.state.padEnd(12)} ${row.id}  ${row.detail}\n`);
  const count = (state: string): number => rows.filter((row) => row.state === state).length;
  stdout(`shapes: ${String(rows.length)} record(s): ${String(count('ok'))} reviewed, ${String(count('none'))} not reviewed yet, ${count('planned') === 0 ? '' : `${String(count('planned'))} planned, `}${String(rows.length - count('ok') - count('none') - count('planned'))} needing attention\n`);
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
