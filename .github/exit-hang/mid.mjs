// A CLI that leaves early: the compiler is loaded and works for a moment, so baseline and optimizing compile jobs are in flight at process.exit().
import ts from '/ts/lib/typescript.js'
const source = Array.from({ length: 200 }, (_, i) => `export interface I${i} { a: number; b?: string }\nexport const f${i} = <T extends I${i}>(v: T): string => v.b ?? String(v.a)`).join('\n')
const until = performance.now() + Math.random() * 400
do ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2017, declaration: true } })
while (performance.now() < until)
process.exit(0)
