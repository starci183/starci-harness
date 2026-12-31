// run.mjs <case> <flags> <count> <parallel>: starts `count` short children, `parallel` at a time, and counts those that have not exited after 20 s.
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'

const [name, flagText, count, parallel] = process.argv.slice(2)
const flags = flagText === 'none' ? [] : flagText.split(',')
const CASES = {
  version: ['/ts/bin/tsc', '--version'],
  project: ['/ts/bin/tsc', '-p', '/x/p'],
  spec: ['--test', '--test-force-exit', '/x/light.spec.mjs'],
  mid: ['/x/mid.mjs'],
  forced: ['--stress-concurrent-allocation', '/x/forced.js'],
  heavy: ['/ts/bin/tsc', '--noEmit', '--strict', '--skipLibCheck', 'false', '--types', 'node', '--typeRoots', '/types', '/x/p/index.ts'],
}
// `node --test` hands the flags it was given to its spec processes.
const argv = [...flags, ...CASES[name]]
const read = (file) => { try { return readFileSync(file, 'utf8').trim() } catch (error) { return String(error.code) } }
let symbols
const symbolOf = (address) => {
  symbols ??= execFileSync('nm', ['-C', '-n', '--defined-only', process.execPath], { encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n').flatMap((line) => {
    const found = /^([0-9a-f]+) [tTwW] (.*)$/.exec(line)
    return found ? [[parseInt(found[1], 16), found[2]]] : []
  })
  let low = 0, high = symbols.length - 1
  if (address < symbols[0][0] || address > symbols[high][0]) return undefined
  while (low < high) { const mid = (low + high + 1) >> 1; if (symbols[mid][0] <= address) low = mid; else high = mid - 1 }
  return symbols[low][1].replace(/\(.*/, '')
}
/** The process that is stuck: the child itself, or the deepest node process below it. */
const stuck = (pid) => {
  for (const entry of readdirSync('/proc')) {
    if (!/^\d+$/.test(entry)) continue
    const stat = read(`/proc/${entry}/stat`)
    if (Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]) === pid) return stuck(Number(entry))
  }
  return pid
}
const look = (pid) => {
  console.log(`HUNG ${name} ${flagText} pid ${pid}: ${read(`/proc/${pid}/cmdline`).replaceAll('\0', ' ')}`)
  for (const tid of readdirSync(`/proc/${pid}/task`)) console.log(`  ${tid} ${read(`/proc/${pid}/task/${tid}/comm`)} wchan=${read(`/proc/${pid}/task/${tid}/wchan`)} kernel=${read(`/proc/${pid}/task/${tid}/stack`).split('\n')[0]}`)
  const dump = execFileSync('/tmp/stacks', [String(pid)], { encoding: 'utf8', maxBuffer: 1 << 26 })
  for (const part of dump.split(/^T /m).slice(1)) {
    const [tid, ...addresses] = part.trim().split('\n')
    const names = [...new Set(addresses.map((a) => symbolOf(parseInt(a, 16))).filter((n) => n && /Join|Shutdown|Dispose|Exit|Collection|Await|Compile|Sparkplug|Baseline|Maglev|JobDispatcher|Allocat|WorkerThread|Park|Wait|join/.test(n)))]
    console.log(`  stack of ${tid}: ${names.slice(0, 22).join(' < ')}`)
  }
}

let next = 0, hung = 0, failed = 0, total = 0, ended = 0, looked = 0
const one = () => new Promise((resolve) => {
  const started = performance.now()
  const child = spawn(process.execPath, argv, { stdio: 'ignore', detached: true })
  const timer = setTimeout(() => {
    hung += 1
    if (looked++ < 2) try { look(stuck(child.pid)) } catch (error) { console.log(`look failed: ${error.message}`) }
    process.kill(-child.pid, 'SIGKILL')
  }, 20_000)
  child.on('exit', (code, signal) => {
    clearTimeout(timer)
    if (signal === null) { ended += 1; total += performance.now() - started; if (code !== 0) failed += 1 }
    resolve()
  })
})
const began = Date.now()
const deadline = Date.now() + Number(process.env.MINUTES) * 60_000
await Promise.all(Array.from({ length: Number(parallel) }, async () => { while (next < Number(count) && Date.now() < deadline) { next += 1; await one() } }))
console.log(`RESULT ${name} ${flagText}: ${hung} hung of ${next}, ${failed} failed, mean ${Math.round(total / ended)} ms, ${Math.round((Date.now() - began) / 1000)} s in all`)
