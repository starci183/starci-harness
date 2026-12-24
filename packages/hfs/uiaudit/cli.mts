// cli.mts - `starci test ui-audit <area>/<screen> [--builder <agent>] [--auditor <agent>] [--out <brief.md>]`, `starci test ui-audit-close <area>/<screen> --reason <why>`
// (reached as `starci test ui-audit|ui-audit-close`; contexts/media/screen-record/when-used.yaml). The harness itself never calls a model: `run` prepares the round (the shot hashes taken now, the next round written as a
// skeleton of ten open lenses in the screen's screen.yaml) and prints the brief an auditor agent, a different agent from the builder, reads and fills. The rounds are evidence
// for later fixes, never a gate: no check judges what the auditor wrote. `cycle` closes a cycle into `considered` and opens the next, the lawful way back
// after round 4.
// Exit 0 done, 1 a screen could not be prepared, 2 bad usage.
import fs from 'node:fs';
import path from 'node:path';
import { galleryParams } from '../runtime/scripts/hfs/gallery.mjs';
import { cropShots } from '../runtime/scripts/hfs/shot-crops.mjs';
import { auditBrief, nextCycle, nextRound, parseScreen, SCREEN_FILE, shotsOnDisk, stringifyYaml, type Audit } from '../runtime/scripts/hfs/screen-yaml.mjs';

export const USAGE = 'usage: starci test ui-audit <area>/<screen> [--builder <agent>] [--auditor <agent>] [--out <brief.md>] | starci test ui-audit-close <area>/<screen> --reason <why>';

/** The laws an auditor holds a screen to: where they live in the repository the harness serves. */
const LAWS = [
  'contexts/media/ui-change/applies-to.yaml (canvas first, the critique rounds) and contexts/media/screen-record/when-used.yaml (this audit, the seven core lenses and the three content lenses)', 'contexts/ui/words/business-first.yaml (business-first: the audience, the never-render list, the words map)',
  'contexts/ui/structure/fold/part-place.yaml (the place of each region: open, a setting row, an accordion, a dialog, a drawer, its own page, or not drawn)',
  'contexts/grammar/law/ (the DNA laws of every grammar, one file each, named by its id) and the Grammar of the app (hfs.json sides.fe.grammar)',
  'flows/fe-ui.yaml, the truths its guideline names (which Grammar component, rank, step and state; no component the Grammar lacks: say "cần Grammar")',
  'the owner rules: one look per element, no segmented control for a value pick, BottomNav only in the compact slot, the console illustration rule, Vietnamese words with one term per concept',
];

interface Io { cwd: string; stdout: (text: string) => unknown; stderr: (text: string) => unknown }

const readText = (file: string): string | null => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };

interface RunOptions { action: 'run'; screen: string; builder?: string; auditor?: string; out?: string }
interface CycleOptions { action: 'cycle'; screen: string; reason: string }

const SCREEN_ID = /^[a-z0-9-]+\/[a-z0-9-]+$/u;

function parseAudit(argv: readonly string[]): RunOptions | CycleOptions {
  const [action, ...rest] = argv;
  if (action === 'cycle') {
    const at = rest.indexOf('--reason');
    const reason = at < 0 ? undefined : rest[at + 1];
    const others = rest.filter((_, index) => index !== at && index !== at + 1);
    if (reason === undefined || reason.startsWith('--') || reason.trim() === '') throw new Error(`cycle needs --reason <why the screen is looked at again>; ${USAGE}`);
    if (others.length !== 1 || !SCREEN_ID.test(others[0] as string)) throw new Error(`name the screen as <area>/<screen>; ${USAGE}`);
    return { action, screen: others[0] as string, reason: reason.trim() };
  }
  if (action !== 'run') throw new Error(USAGE);
  const opts: RunOptions = { action, screen: '' };
  for (let index = 0; index < rest.length; index += 1) {
    const arg = rest[index] as string;
    if (arg === '--builder' || arg === '--auditor' || arg === '--out') {
      const value = rest[index + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`${arg} needs a value; ${USAGE}`);
      opts[arg.slice(2) as 'builder' | 'auditor' | 'out'] = value;
      index += 1;
    } else if (arg.startsWith('--')) throw new Error(`unknown flag ${arg}; ${USAGE}`);
    else if (opts.screen === '') opts.screen = arg;
    else throw new Error(USAGE);
  }
  if (!SCREEN_ID.test(opts.screen)) throw new Error(`name the screen as <area>/<screen>; ${USAGE}`);
  return opts;
}

/** `starci app uiaudit`: run or cycle. */
export function uiauditMain(argv: string[], { cwd, stdout, stderr }: Io): number {
  let opts: RunOptions | CycleOptions;
  try { opts = parseAudit(argv); } catch (error) { stderr(`starci audit: ${(error as Error).message}\n`); return 2; }
  const params = galleryParams();
  const folder = `${params.pages}/${opts.screen}`;
  const file = path.join(cwd, ...folder.split('/'), SCREEN_FILE);
  const text = readText(file);
  if (text === null) { stderr(`starci audit: ${folder}/${SCREEN_FILE} does not exist: write it (contexts/media/screen-record/when-used.yaml)\n`); return 2; }
  const parsed = parseScreen(text, opts.screen);
  if (parsed.value === null || parsed.parseError !== null || parsed.doc.length > 0) { stderr(`starci audit: ${folder}/${SCREEN_FILE} ${parsed.parseError ?? parsed.doc.slice(0, 6).join('; ')}\n`); return 1; }
  if (opts.action === 'cycle') {
    const cycled = nextCycle(parsed.value, { reason: opts.reason });
    if ('error' in cycled) { stderr(`starci audit: ${opts.screen} ${cycled.error}\n`); return 1; }
    fs.writeFileSync(file, stringifyYaml(cycled.value));
    stdout(`starci audit: ${opts.screen}: ${cycled.note}\n`);
    return 0;
  }
  const disk = shotsOnDisk(cwd, folder);
  const missing = (['1440', '390'] as const).filter((width) => disk[width] === undefined);
  if (missing.length > 0) { stderr(`starci audit: ${folder}/${missing.map((width) => `${width}.png`).join(' and ')} is missing: shoot the screen at 1440 and 390 first, the audit judges the shots\n`); return 2; }
  const next = nextRound(parsed.value, { disk, builder: opts.builder, auditor: opts.auditor, now: new Date().toISOString() });
  // a closed cycle: nothing written, no brief (the round 4 verdicts never pass to a reshot image)
  if (next.value === parsed.value) { stderr(`starci audit: ${opts.screen}: ${next.note}
`); return 0; }
  fs.writeFileSync(file, stringifyYaml(next.value));
  const shotPaths = (['1440', '390'] as const).map((width) => path.join(cwd, ...folder.split('/'), `${width}.png`).replaceAll('\\', '/'));
  const crops = cropShots(path.join(cwd, ...folder.split('/')));
  for (const note of crops.notes) stderr(`starci audit: ${note}\n`);
  const cropPaths = crops.written.map((crop) => crop.replaceAll('\\', '/'));
  const brief = auditBrief({ id: opts.screen, folder, value: next.value, shotPaths, cropPaths, laws: LAWS });
  if (opts.out !== undefined) { fs.writeFileSync(path.resolve(cwd, opts.out), `${brief}\n`); stdout(`starci audit: ${next.note}; brief written to ${opts.out}\n`); } else stdout(`${brief}\n\n`);
  stderr(`starci audit: ${next.note}; ${folder}/${SCREEN_FILE} is the skeleton for the auditor${(next.value['audit'] as Audit).builder.agent === '' ? '; name the builder with --builder' : ''}\n`);
  return 0;
}
