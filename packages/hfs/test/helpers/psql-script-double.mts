// What a real psql does with the script of many transactions (db/psql-script.mts), for a spec that has none: it commits the transactions in order, says so, and ends at the red one.
import fs from 'node:fs';
import type { RunResult } from '../../stack/context.mjs';

/** The script psql is asked to run, or undefined when this call is another one. */
export function scriptOf(args: readonly string[]): string | undefined {
  const file = args[args.indexOf('-f') + 1];
  return args.includes('-f') && file !== undefined && fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('\ncommit;\n') ? fs.readFileSync(file, 'utf8') : undefined;
}

/** Runs the script: `commit` gets each migration file with its version; the one that holds `red` fails at the line of that text, as psql names it. */
export function playScript(args: readonly string[], commit: (file: string, version: string) => void, red?: string): RunResult {
  const script = scriptOf(args) ?? '';
  const at = red === undefined ? -1 : script.indexOf(red);
  let stdout = '';
  for (const part of script.matchAll(/^-- (\d{14}_\S+\.sql)\n[\s\S]*?\\echo (\S+)\n/gmu)) {
    if (at >= 0 && at < part.index + part[0].length) {
      const line = script.slice(0, at).split('\n').length;
      return { status: 3, stdout, stderr: `psql:${String(args[args.indexOf('-f') + 1])}:${String(line)}: ERROR:  relation "missing" does not exist\nLINE 1: ${String(red)}\n` } as RunResult;
    }
    commit(part[1] as string, /values \('(\d{14})'/u.exec(part[0])?.[1] ?? '');
    stdout += `${String(part[2])}\n`;
  }
  return { status: 0, stdout, stderr: '' } as RunResult;
}
