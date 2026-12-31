// node-flags.mts — the V8 flags every Node child of hfs and of the CLI starts with (nodejs/node#64274).
// On Node 24 a process that leaves by process.exit() may never end: the main thread joins the V8 workers while a background compile job asks for room
// on the heap and waits for a garbage collection that only the main thread runs. With these flags Sparkplug compiles on the main thread, and Maglev
// keeps compiling beside it but builds its code objects there, where the jobs took that room. They cost a run a few percent; turning Maglev or
// concurrent recompilation off costs a type check a quarter to a half. NODE_OPTIONS refuses V8 flags, so they stand on the command line; `node --test`
// and a forked worker hand them to their own children, and `new Worker` refuses them in `execArgv`. They go with the first Node 24 release that holds
// nodejs/node#66171.
export const NODE_FLAGS: readonly string[] = ['--no-concurrent-sparkplug', '--no-maglev-build-code-on-background', '--no-maglev-deopt-data-on-background'];
