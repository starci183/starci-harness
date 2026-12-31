// node look.mjs <file or public address> [folder]: pictures of it at 1440 and 390, one window each.
// playwright-core is taken from the folder you stand in (an app and its front end), else from the harness; Chrome is the one installed.
import { createRequire } from "node:module"
import { basename, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const [what, out = "."] = process.argv.slice(2)
if (what === undefined) {
  console.error("usage: node look.mjs <file or public address> [folder]")
  process.exit(2)
}

const harness = fileURLToPath(new URL("../../../", import.meta.url))
const playwright = () => {
  const roots = [process.cwd(), join(process.cwd(), "fe"), harness, join(harness, "cli"), join(harness, "packages/grammar"), join(harness, "packages/gallery")]
  for (const root of roots) {
    const load = createRequire(join(root, "package.json"))
    for (const name of ["playwright-core", "playwright"]) {
      try {
        return load(name)
      } catch (error) {
        if (error.code !== "MODULE_NOT_FOUND") throw error
      }
    }
  }
  throw new Error(`no playwright-core under ${roots.join(", ")}: run npm ci in one of them`)
}

const address = /^https?:/.test(what)
const url = address ? what : pathToFileURL(resolve(what)).href
const name = address ? new URL(what).hostname : basename(what, ".html")
const browser = await playwright().chromium.launch({ channel: "chrome", args: ["--allow-file-access-from-files"] })
for (const [width, height] of [[1440, 900], [390, 844]]) {
  const page = await browser.newPage({ viewport: { width, height } })
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 })
  await page.waitForTimeout(address ? 3000 : 200)
  const file = resolve(out, `${name}.${width}.png`)
  await page.screenshot({ path: file })
  console.log(file)
  await page.close()
}
await browser.close()
