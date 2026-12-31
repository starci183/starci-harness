// The reason a remote step failed is read past OpenSSH's post-quantum banner (OpenSSH 10 against an older server): headline names the
// tool's own error line and stderrTail its last lines, never the `** WARNING` banner. Built with the CLI, run by `npm test`.
import assert from "node:assert/strict"
import test from "node:test"
import { captureCommand, captureTool, headline, stderrTail } from "./exec.js"

const BANNER = [
    "** WARNING: connection is not using a post-quantum key exchange algorithm.",
    "** This session may be vulnerable to \"store now, decrypt later\" attacks.",
    "** The server may need to be upgraded. See https://openssh.com/pq.html",
].join("\n")

void test("headline and stderrTail skip OpenSSH's post-quantum banner and show the remote command's own error", () => {
    const stderr = `${BANNER}\nUpdating service starci-monitor_ingest\nfailed to create config starci_x: Error response from daemon: invalid name\n`
    assert.equal(headline(stderr), "Updating service starci-monitor_ingest")
    assert.equal(headline(`${BANNER}\nerror: something broke\n`), "error: something broke")
    assert.equal(stderrTail(stderr), "Updating service starci-monitor_ingest | failed to create config starci_x: Error response from daemon: invalid name")
    assert.equal(stderrTail(`${BANNER}\n`), "", "the banner alone is no reason")
    assert.equal(headline(BANNER), "")
})

const FLAGS = ["--no-concurrent-sparkplug", "--no-maglev-build-code-on-background", "--no-maglev-deopt-data-on-background"]

test("a Node child takes the flags that let it exit, however it is named, and so does a child it forks", async () => {
    const script = 'console.log(JSON.stringify(process.execArgv)); require("node:child_process").spawnSync(process.execPath, [...process.execArgv.slice(0, -2), "-p", "JSON.stringify(process.execArgv)"], { stdio: "inherit" })'
    for (const run of [await captureTool(process.execPath, ["-e", script], process.cwd()), await captureCommand(["node", "-e", script], process.cwd())]) {
        assert.equal(run.exitCode, 0, run.stderr)
        const [own, forked] = run.stdout.trim().split("\n").map((line) => JSON.parse(line) as string[])
        assert.deepEqual(own?.slice(0, 3), FLAGS)
        assert.deepEqual(forked?.slice(0, 3), FLAGS)
    }
})

