// `vps exec --stdin-env`: the local stdin becomes one exported variable per name, in order, and nothing else; a wrong line count, an empty
// value, a bad or repeated name is refused without echoing a value, and the values travel only as exports on ssh's stdin (never argv).
import assert from "node:assert/strict"
import test from "node:test"
import { remoteCommand, remoteInput } from "../../harness/vps/ssh.js"
import { stdinSecrets } from "./exec.js"
import { guestScript } from "./seal.js"

void test("guest execution verifies the server-pinned host, guest IP and non-root login before forwarding stdin", () => {
    for (const wrong of ["", "host", "0.1.2", "192.0.2.4; id", "192.0.2.1\nexit"]) assert.throws(() => guestScript(wrong), /IPv4/)
    const text = guestScript("192.0.2.4")
    assert.match(text, /StrictHostKeyChecking=yes/)
    assert.match(text, /UserKnownHostsFile=/)
    assert.match(text, /192\.0\.2\.4/)
    assert.match(text, /"\$user" != root/)
    assert.ok(text.indexOf("unexpected guest") < text.indexOf("GUEST_SCRIPT_B64"))
    assert.doesNotMatch(text, /authorized_keys|sops set|sudo /)
})

void test("stdin-env maps one stdin line per name, in order, LF or CRLF, one trailing break optional", () => {
    assert.deepEqual(stdinSecrets("A_KEY,B_KEY", "first\nsecond\n"), { A_KEY: "first", B_KEY: "second" })
    assert.deepEqual(stdinSecrets("A_KEY, B_KEY", "first\r\nsecond"), { A_KEY: "first", B_KEY: "second" })
})

void test("stdin-env refuses a wrong line count, an empty value, a bad or repeated name, and never names a value", () => {
    assert.throws(() => stdinSecrets("A_KEY,B_KEY", "only-one\n"), (error: Error) => error.message.includes("got 1") && !error.message.includes("only-one"))
    assert.throws(() => stdinSecrets("A_KEY,B_KEY", "one\ntwo\nthree\n"), (error: Error) => error.message.includes("got 3") && !error.message.includes("three"))
    assert.throws(() => stdinSecrets("A_KEY,B_KEY", "\nsecond\n"), /line 1 \(A_KEY\) is empty/)
    assert.throws(() => stdinSecrets("a-key", "x\n"), /environment variable names/)
    assert.throws(() => stdinSecrets("A_KEY,A_KEY", "x\ny\n"), /twice/)
})

void test("the values reach the server only as exports on ssh's stdin, never in the remote command line", () => {
    const secrets = stdinSecrets("A_KEY", "s3cr3t'value\n")
    const input = remoteInput({ script: "echo ok", root: true, secrets, timeoutMs: 1000 })
    assert.match(input, /^set -euo pipefail\nexport A_KEY='s3cr3t'\\''value'\necho ok\n$/)
    assert.ok(!remoteCommand("ops", true).includes("s3cr3t"))
})
