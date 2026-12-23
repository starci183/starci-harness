// codex.mts - one picture from the Codex CLI of this machine (contexts/project/brand.md PROJECT-BRAND-6). The person's own Codex sign-in draws it: this module reads no key and no sign-in file, hands the
// child no API key, and has no second road when Codex is missing or gives nothing. Codex keeps what it draws under `<codex home>/generated_images/<session id>/`; only that one session's folder is opened.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** A drawing that did not happen, in words for the person who asked. */
export class CodexRefusal extends Error {}

/** The keys Codex could bill instead of the person's sign-in: never handed on. */
const KEYS: readonly string[] = ['OPENAI_API_KEY', 'CODEX_API_KEY'];
const ASK = 'Use the built-in image generation tool once and hand it the whole art direction below as it is, with every NEVER DRAW list and the attached reference pictures in their order. '
  + 'No code, no files, no API key and no other way of drawing: when the tool is not there, say so and stop.';
const SESSION = /session id:\s*([0-9a-f]{8}-[0-9a-f-]{27})/iu;
const TIMEOUT_MS = 10 * 60_000;

export interface CodexHost { env: NodeJS.ProcessEnv; platform: NodeJS.Platform; timeoutMs?: number }
export interface Picture { bytes: Buffer; extension: 'png' | 'jpg' | 'webp' }

const isFile = (file: string): boolean => { try { return fs.statSync(file).isFile(); } catch { return false; } };
const variable = (env: NodeJS.ProcessEnv, name: string): string => Object.entries(env).find(([key]) => key.toUpperCase() === name)?.[1] ?? '';

/**
 * How this machine starts Codex without a shell: the program and what stands before its arguments. On Windows npm installs `codex` as a .cmd, which no process can start without a
 * shell, so the script that .cmd runs is started with this Node; a codex.exe is started as it is.
 */
export function codexCommand({ env, platform }: CodexHost): readonly [string, ...string[]] {
  const windows = platform === 'win32';
  for (const folder of variable(env, 'PATH').split(windows ? ';' : ':').map((entry) => entry.replaceAll('"', '')).filter((entry) => entry !== '')) {
    const program = path.join(folder, windows ? 'codex.exe' : 'codex');
    if (isFile(program)) return [program];
    const script = path.join(folder, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
    if (windows && isFile(path.join(folder, 'codex.cmd')) && isFile(script)) return [process.execPath, script];
  }
  throw new CodexRefusal('the Codex CLI is not on PATH, and it is the only thing that draws: install it (npm install -g @openai/codex), sign in with `codex login`, then run this again');
}

/** Ends a child and everything it started: Codex runs its real program as a grandchild. */
function endTree(pid: number, platform: NodeJS.Platform): void {
  if (platform === 'win32') { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); return; }
  try { process.kill(-pid, 'SIGKILL'); } catch { /* already gone */ }
}

function run([program, ...before]: readonly [string, ...string[]], args: readonly string[], input: string, cwd: string, { env, platform, timeoutMs = TIMEOUT_MS }: CodexHost): Promise<{ status: number | null; output: string; timedOut: boolean }> {
  return new Promise((settle, refuse) => {
    const kept = Object.fromEntries(Object.entries(env).filter(([key]) => !KEYS.includes(key.toUpperCase())));
    const child = spawn(program, [...before, ...args], { cwd, env: kept, windowsHide: true, detached: platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
    let output = '';
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; if (child.pid !== undefined) endTree(child.pid, platform); }, timeoutMs);
    for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text: string) => { output += text; });
    child.stdin.on('error', () => { /* it left before it read the prompt: its exit says why */ });
    child.on('error', (error) => { clearTimeout(timer); refuse(new CodexRefusal(`Codex could not be started (${error.message})`)); });
    child.on('close', (status) => { clearTimeout(timer); settle({ status, output, timedOut }); });
    child.stdin.end(input);
  });
}

/** The kind of a picture by its first bytes; null for anything else. */
function kindOf(bytes: Buffer): Picture['extension'] | null {
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP' ? 'webp' : null;
}

/** The newest picture of one session; null when the session drew none. */
function drawnIn(folder: string): Picture | null {
  if (!fs.existsSync(folder)) return null;
  const files = fs.readdirSync(folder).map((name) => path.join(folder, name)).filter(isFile).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  for (const file of files) {
    const bytes = fs.readFileSync(file);
    const extension = kindOf(bytes);
    if (extension !== null) return { bytes, extension };
  }
  return null;
}

/** Draws one picture from `prompt` and the reference pictures, in their order. Codex starts in an empty folder and may write nothing. */
export async function drawPicture(prompt: string, references: readonly { bytes: Buffer; extension: string }[], host: CodexHost): Promise<Picture> {
  const command = codexCommand(host);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-draw-'));
  try {
    const empty = path.join(scratch, 'empty');
    fs.mkdirSync(empty);
    // Copies with plain names: Codex splits an --image value at a comma, and an app's own path may hold one.
    const attached = references.flatMap(({ bytes, extension }, index) => {
      const file = path.join(scratch, `reference-${String(index + 1)}${extension}`);
      fs.writeFileSync(file, bytes);
      return ['-i', file];
    });
    const { status, output, timedOut } = await run(command, ['exec', '--skip-git-repo-check', '-s', 'read-only', '-c', 'model_reasoning_effort=low', ...attached, '-'], `${ASK}\n\n${prompt}`, empty, host);
    const last = output.trim().split(/\r?\n/u).filter((line) => line.trim() !== '').slice(-3).join(' | ');
    if (timedOut) throw new CodexRefusal(`Codex drew nothing in ${String(Math.round((host.timeoutMs ?? TIMEOUT_MS) / 1000))} seconds and was ended`);
    if (status !== 0) throw new CodexRefusal(`Codex stopped with exit ${String(status)}; its last words: ${last || 'none'}`);
    const session = SESSION.exec(output)?.[1];
    if (session === undefined) throw new CodexRefusal(`Codex named no session, so its picture cannot be told from others; its last words: ${last || 'none'}`);
    const home = variable(host.env, 'CODEX_HOME') || path.join(os.homedir(), '.codex');
    const picture = drawnIn(path.join(home, 'generated_images', session));
    if (picture === null) throw new CodexRefusal(`Codex answered without a picture (session ${session}); its last words: ${last || 'none'}`);
    return picture;
  } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
}
