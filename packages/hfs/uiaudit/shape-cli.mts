// shape-cli.mts - `starci test ui-review <record> --by <model> [--out <brief.md>]` (contexts/media/shape/review-commands.yaml). The harness never calls a model: the command
// hands out the one look at a record, writing who looks and at which shapes into its `review`, and prints the brief a reviewer, never the agent that built it, reads before it
// writes its findings there. `--all` does it for every record that is due, in one brief; `--again` hands out another look, on the owner's word alone.
// Exit 0 done, 1 a record could not be handed out, 2 bad usage.
import fs from 'node:fs';
import path from 'node:path';
import { stringifyYaml } from '../runtime/engine/yaml.mjs';
import { declaredBasePort, galleryParams, galleryPort, type GalleryParams } from '../runtime/scripts/hfs/gallery.mjs';
import { shapeRecords, shapeWorld } from '../runtime/scripts/hfs/rules/gallery-shapes.mjs';
import type { ShapeRecord } from '../runtime/scripts/hfs/rules/gallery-shapes.mjs';
import { nextReview, recordProblems, reviewBrief, reviewState } from '../runtime/scripts/hfs/shape-yaml.mjs';
import { findStackDeclaration } from '../runtime/scripts/lib/stack-declaration.mjs';

export const USAGE = 'usage: starci test ui-review <record> [--by <model>] [--again] [--out <brief.md>] | starci test ui-review --all [--by <model>] [--again] [--out <brief.md>]; <record> is a folder under fe/, or its last name where only one folder has it';

interface Io { cwd: string; stdout: (text: string) => unknown; stderr: (text: string) => unknown }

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

const lastName = (id: string): string => id.slice(id.lastIndexOf('/') + 1);

/** The name a record goes by in the address of the sheet: its folder's last name where only one folder has it, else its path under `fe/`. */
const sheetName = (records: readonly ShapeRecord[], { id }: ShapeRecord): string => (records.filter((one) => lastName(one.id) === lastName(id)).length === 1 ? lastName(id) : id);

/** The address of the live sheet of `things` (contexts/media/shape/shots.yaml), on the gallery port of the app where it declares one. */
function sheetAddress(cwd: string, params: GalleryParams, things: readonly string[]): string {
  const stack = findStackDeclaration(cwd);
  const port = galleryPort(stack.doc ? declaredBasePort(stack.doc) : null, params);
  return `${port === null ? '' : `http://localhost:${String(port)}`}/#/sheet?things=${things.map((thing) => encodeURI(thing)).join(',')}`;
}

/** A record handed out, with the shapes to look at; or why it gets no look. */
type Handed = { record: ShapeRecord; shapes: string[] } | { error: string };

/** Writes the look into one record. */
function hand(cwd: string, record: ShapeRecord, by: string | undefined, again: boolean): Handed {
  const { kind, file, doc, planned } = record;
  if (doc === null) return { error: `${file} is missing or not YAML` };
  if (planned) return { error: `${file} is written before its code: there is nothing to look at yet` };
  const problems = recordProblems(doc, kind, shapeWorld(cwd, galleryParams()));
  if (problems.length > 0) return { error: `${file} ${problems.slice(0, 6).join('; ')}` };
  const next = nextReview(doc, { by, again, now: new Date().toISOString() });
  if ('error' in next) return next;
  fs.writeFileSync(path.join(cwd, ...file.split('/')), stringifyYaml(next.value));
  return { record, shapes: next.shapes };
}

/** The one brief of the records handed out: to the file of `out`, else to the output. */
function brief(records: readonly ShapeRecord[], handed: readonly Extract<Handed, { record: ShapeRecord }>[], out: string | undefined, { cwd, stdout }: Io): void {
  const params = galleryParams();
  const written = reviewBrief({ sheet: sheetAddress(cwd, params, handed.map(({ record }) => sheetName(records, record))), records: handed.map(({ record, shapes }) => ({ file: record.file, shapes })) });
  if (out === undefined) { stdout(`${written}\n`); return; }
  const file = path.resolve(cwd, out);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${written}\n`);
}

/** Every record that is due, in one brief. */
function reviewAll(records: readonly ShapeRecord[], flags: ReadonlyMap<string, string>, again: boolean, io: Io): number {
  const handed: Extract<Handed, { record: ShapeRecord }>[] = [];
  let [settled, waits, refused, planned] = [0, 0, 0, 0];
  for (const record of records) {
    if (record.planned) { planned += 1; continue; }
    if (record.doc !== null && !again) {
      const { state, detail } = reviewState(record.doc);
      if (state === 'ok') { settled += 1; continue; }
      // a finding is the builder's to answer and a question the owner's, before anyone looks again
      if (state === 'open' || state === 'needs-owner') { waits += 1; io.stdout(`${state.padEnd(12)} ${record.id}  ${detail}\n`); continue; }
    }
    const made = hand(io.cwd, record, flags.get('by'), again);
    if ('error' in made) { refused += 1; io.stdout(`not ready    ${record.id}  ${made.error}\n`); continue; }
    handed.push(made);
  }
  const out = flags.get('out');
  if (handed.length > 0) brief(records, handed, out, io);
  (out === undefined ? io.stderr : io.stdout)(`test ui-review: ${String(records.length)} record(s): ${String(handed.length)} in the brief${out === undefined || handed.length === 0 ? '' : ` ${out}`}, ${String(settled)} already looked at, ${String(waits)} waiting for the builder or the owner, ${String(refused)} not ready${planned === 0 ? '' : `, ${String(planned)} planned`}\n`);
  return refused === 0 ? 0 : 1;
}

/** The record `name` says: a folder under `fe/` (with `fe/` or `shape.yaml` or without), or a last name one folder alone has. */
function named(records: readonly ShapeRecord[], name: string): ShapeRecord {
  const wanted = name.replaceAll('\\', '/').replace(/\/shape\.yaml$/u, '').replace(/\/+$/u, '').replace(/^fe\//u, '');
  const whole = records.find((one) => one.id === wanted);
  if (whole !== undefined) return whole;
  const last = records.filter((one) => lastName(one.id) === wanted);
  if (last.length === 1) return last[0] as ShapeRecord;
  throw new Error(last.length === 0 ? `the front end has no record ${name} (contexts/media/shape/record.yaml); ${USAGE}` : `${name} names ${String(last.length)} records: ${last.map((one) => one.id).join(', ')}`);
}

function review(argv: readonly string[], io: Io): number {
  const { flags, on, rest } = parse(argv, ['--by', '--out'], ['--all', '--again']);
  const records = shapeRecords(io.cwd, galleryParams());
  if (on.has('all')) { if (rest.length > 0) throw new Error(USAGE); return reviewAll(records, flags, on.has('again'), io); }
  const [name] = rest;
  if (name === undefined || rest.length !== 1) throw new Error(`name one record, or pass --all; ${USAGE}`);
  const record = named(records, name);
  const made = hand(io.cwd, record, flags.get('by'), on.has('again'));
  if ('error' in made) { io.stderr(`starci shape: ${record.id}: ${made.error}\n`); return 1; }
  const out = flags.get('out');
  brief(records, [made], out, io);
  io.stderr(`starci shape: ${record.id}: ${String(made.shapes.length)} shape(s) to look at${out === undefined ? '' : `; brief written to ${out}`}\n`);
  return 0;
}

/** `starci test ui-review`. */
export function shapeMain(argv: string[], io: Io): number {
  const [action, ...rest] = argv;
  try {
    if (action === 'review') return review(rest, io);
    throw new Error(USAGE);
  } catch (error) { io.stderr(`starci shape: ${(error as Error).message}\n`); return 2; }
}
