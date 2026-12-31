// command-worker.mts - `node command-worker.mjs <program> <args...>`: starts one program that npm does not hold (the shell of a CI step of the app, helm, terraform, the
// Sonar scanner) with this process's own streams, and ends as it ended. It lets the check name such a command as a `npm exec` step of its plan (steps.mts), so it queues,
// is measured and is stopped like every other one.
import { spawn } from 'node:child_process';

const [program = '', ...args] = process.argv.slice(2);
const child = spawn(program, args, { stdio: 'inherit', windowsHide: true });
child.on('error', (error) => { process.stderr.write(`${program}: ${error.message}\n`); process.exitCode = 127; });
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal === null ? 1 : 128); });
