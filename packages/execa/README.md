# @starci/execa

Start a command in a Node.js process. Pass an executable and a separate argument array. A back end calls this library in its `integrations/process` adapter. A standalone CLI owns its own adapter.

```ts
import { run, runSync } from "@starci/execa"

const version = await run(process.execPath, ["--version"], { timeout: 5_000 })
if (version.failed) throw new Error("The command failed")
const ready = runSync(process.execPath, ["--version"]).exitCode === 0
```

Both modes return process failures as results. Check `failed`, `exitCode`, `signal` and `timedOut` before using output. Invalid options can throw. Supply `env` to replace the inherited environment. Keep secrets out of arguments, logs and raw error reports. Pass only trusted executable paths and validate any arguments interpreted by the program.

Use `run` for streaming. Set `buffer: false`, consume both streams or redirect the unused one, and keep the returned child until settlement. For binary input and output set `encoding: "buffer"` and `stripFinalNewline: false`. Use `cancelSignal` with an AbortController or call the child's `kill` method. A background process that must outlive its parent needs `detached: true`, independent standard streams and `child.nodeChildProcess.unref()`. The caller owns that process's lifetime.

A container's shell `exec` replaces its main process. Keep that lifecycle separate from spawning a child from Node.js.
