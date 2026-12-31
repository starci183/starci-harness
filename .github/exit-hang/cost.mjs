// cost.mjs <parallel>: wall time of `parallel` children at once, the flag sets taken in turn on one machine so that its drift falls on each alike.
import { spawn } from 'node:child_process'
const parallel = Number(process.argv[2])
const CASES = {
  project: ['/ts/bin/tsc', '-p', '/x/p'],
  heavy: ['/ts/bin/tsc', '--noEmit', '--strict', '--skipLibCheck', 'false', '--types', 'node', '--typeRoots', '/types', '/x/p/index.ts'],
  spec: ['--test', '--test-force-exit', '/x/light.spec.mjs'],
}
const SPARKPLUG = '--no-concurrent-sparkplug'
const MAGLEV = ['--no-maglev-build-code-on-background', '--no-maglev-deopt-data-on-background']
const VARIANTS = { none: [], sparkplug: [SPARKPLUG], maglev: MAGLEV, all: [SPARKPLUG, ...MAGLEV] }
const one = (argv) => new Promise((done) => spawn(process.execPath, argv, { stdio: 'ignore' }).on('exit', done))
for (const [name, rest] of Object.entries(CASES)) {
  const times = Object.fromEntries(Object.keys(VARIANTS).map((variant) => [variant, []]))
  for (let turn = 0; turn < 30; turn += 1) {
    const order = Object.keys(VARIANTS)
    for (let at = 0; at < order.length; at += 1) {
      const variant = order[(at + turn) % order.length]
      const started = performance.now()
      await Promise.all(Array.from({ length: parallel }, () => one([...VARIANTS[variant], ...rest])))
      times[variant].push(performance.now() - started)
    }
  }
  for (const [variant, all] of Object.entries(times)) {
    all.sort((a, b) => a - b)
    console.log(`COST ${name} x${parallel} ${variant}: median ${Math.round(all[15])} ms, ${((all[15] / times.none[15] - 1) * 100).toFixed(1)} %`)
  }
}
