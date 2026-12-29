# @starci/execa

Start a command in a Node.js process. Pass an executable and a separate argument array. A back end calls this library in its `integrations/process` adapter. A standalone CLI owns its own adapter.

```ts
import { run, runSync } from "@starci/execa"

const version = await run(process.execPath, ["--version"], { timeout: 5_000 })
if (version.failed) throw new Error("The command failed")
const ready = runSync(process.execPath, ["--version"]).exitCode === 0
```

## NestJS

Import `ExecaModule` once in the module that owns the process adapter. The optional `@starci/execa/nest` entry uses the application's NestJS 11 installation. Standalone callers use the package root.

```ts
import { Injectable, Module } from "@nestjs/common"
import { ExecaModule, InjectExeca, type Execa } from "@starci/execa/nest"

@Injectable()
class ProcessAdapter {
    constructor(@InjectExeca() private readonly execa: Execa) {}

    async version(): Promise<string> {
        const result = await this.execa.run(process.execPath, ["--version"], { timeout: 5_000 })
        if (result.failed) throw new Error("Node version unavailable")
        return result.stdout
    }
}

@Module({ imports: [ExecaModule], providers: [ProcessAdapter], exports: [ProcessAdapter] })
export class ProcessModule {}
```

Import `EXECA` from the same Nest entry to replace the provider in tests with `.overrideProvider(EXECA).useValue(fake)`. For a long-running job keep streaming, cancellation, its stop schedule and the interpretation of exit codes in the process adapter.

## Executable lookup

When a job distinguishes a missing program from exit code 1, call `resolveExecutable` before `run` or `runSync`. The Nest client provides the same method. Direct calls still use execa's own lookup. The helper searches the supplied PATH, or the parent PATH if no environment was supplied. Windows matches environment keys without case and uses PATHEXT. POSIX requires an executable file. Use an explicit path for the current directory. An unavailable program returns `undefined`. A file can still change between lookup and launch, so check the final result.

```ts
const file = this.execa.resolveExecutable(job.command, { cwd: job.cwd, env: job.env })
if (!file) return { code: null, stopped: false, forced: false, unavailable: true }
const result = await this.execa.run(file, job.args, { cwd: job.cwd, env: { ...job.env } })
```

## Native child handles

Use `startProcess(file, args, { stdio: ["ignore", "pipe", "ignore", lock.fd] })` when an adapter needs the underlying Node ChildProcess. Descriptor 3 in the child receives the parent's open descriptor, including values above 9. The caller must drain pipes, handle error and close events, and close its own file handles. Output buffering is off. For ordinary commands use `run` to await the structured result.

## Process results

Both modes return process failures as results. Check `failed`, `exitCode`, `signal` and `timedOut` before using output. Invalid options can throw. Supply `env` to replace the inherited environment. On Windows, libuv normally fills missing entries from the parent. The launchers blank missing PATH, profile, logon, drive, WINDIR and TEMP entries. Windows still needs SystemRoot to start Node. Pass an explicit PATH for named commands and an explicit TEMP if the child needs temporary storage. Keep secrets out of arguments, logs and raw error reports. Pass only trusted executable paths and validate any arguments interpreted by the program.

Use `run` for streaming. Set `buffer: false`, consume both streams or redirect the unused one, and keep the returned child until settlement. For binary input and output set `encoding: "buffer"` and `stripFinalNewline: false`. Use `cancelSignal` with an AbortController or call the child's `kill` method. A background process that must outlive its parent needs `detached: true`, independent standard streams and `child.nodeChildProcess.unref()`. The caller owns that process's lifetime.

A container's shell `exec` replaces its main process. Keep that lifecycle separate from spawning a child from Node.js.
