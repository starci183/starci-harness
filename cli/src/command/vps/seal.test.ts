// `vps seal` and `vps deploy-key`: the member checks (a sops YAML map, sealed to the server's key), the one armor block, the answer's sha256 guard,
// the scripts' refusals of a bad key or fingerprint, every script valid bash, and the scripts run end to end against a fake sops, a fake age and a
// fake ssh hop (a local HOME standing for the VM's deploy user, the real ssh-keygen): seal sets the value and returns only the new member; rotate
// adds the new key with the old line's options, proves it and seals it; retire removes the old line, refuses the member's own key. Every key is a fake.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import type { TestContext } from "node:test"
import { remoteInput } from "../../shared/infra/ssh.js"
import { FINGERPRINT, MEMBER_BEGIN, MEMBER_END, answerMember, armorOf, lastLine, memberShape, retireScript, rotateScript, sealScript } from "./seal.js"

const SERVER = `age1${"s".repeat(58)}`
const CI = `age1${"c".repeat(58)}`
const ENC = (value: string): string => `ENC[FAKE,data:${Buffer.from(value).toString("base64")}]`
const sopsBlock = (recipients: readonly string[]): string => ["sops:", "  age:", ...recipients.flatMap((recipient) => [`    - recipient: ${recipient}`, "      enc: |", "        -----BEGIN AGE ENCRYPTED FILE-----", "        ZmFrZQ==", "        -----END AGE ENCRYPTED FILE-----"]), "  version: 3.13.2", ""].join("\n")
const member = (values: Record<string, string>, recipients: readonly string[] = [CI, SERVER]): string =>
    [...Object.entries(values).map(([key, value]) => `${key}: ${JSON.stringify(ENC(value))}`), sopsBlock(recipients)].join("\n")
const armor = (value: string): string => ["-----BEGIN AGE ENCRYPTED FILE-----", Buffer.from(value).toString("base64"), "-----END AGE ENCRYPTED FILE-----"].join("\n")

void test("a member is a sops YAML map of encrypted keys; its names and recipients are read, never a value", () => {
    assert.deepEqual(memberShape(member({ A_KEY: "x", B_KEY: "y" }), "m.enc.yaml"), { keys: ["A_KEY", "B_KEY"], recipients: [CI, SERVER] })
    assert.throws(() => memberShape("A_KEY: plain\n" + sopsBlock([SERVER]), "m.enc.yaml"), /A_KEY is not encrypted/)
    assert.throws(() => memberShape(`A_KEY: ${JSON.stringify(ENC("x"))}\n`, "m.enc.yaml"), /no sops age block/)
    assert.throws(() => memberShape("- a\n- b\n", "m.enc.yaml"), /no YAML map/)
})

void test("the armor file must hold exactly one age armor block", () => {
    const one = armor("value")
    assert.equal(armorOf(`ran: staff-reset-admin\r\n${one.replaceAll("\n", "\r\n")}\r\noutput: done\r\n`), one)
    const logged = one.split("\n").map((line) => `run-command\trun the command\t2026-12-14T10:00:00.0000000Z   ${line}`).join("\n")
    assert.equal(armorOf(logged), one)
    assert.throws(() => armorOf(`${one.replace("-----END AGE ENCRYPTED FILE-----", "")}\n`), /broken age armor block/)
    assert.throws(() => armorOf("no armor here"), /holds 0 age armor blocks/)
    assert.throws(() => armorOf(`${one}\n${one}\n`), /holds 2 age armor blocks/)
})

void test("the new member is taken only between the marks, with the sha256 the server printed, still sealed to the server", () => {
    const next = member({ A_KEY: "new" })
    const sha = createHash("sha256").update(next).digest("hex")
    const out = (text: string, digest: string): string => ["sealed A_KEY", MEMBER_BEGIN, Buffer.from(text).toString("base64"), MEMBER_END, `member-sha256 ${digest}`, ""].join("\n")
    assert.deepEqual(answerMember(out(next, sha), "m.enc.yaml", SERVER), { text: next, sha256: sha })
    assert.throws(() => answerMember(out(next, "0".repeat(64)), "m.enc.yaml", SERVER), /does not match the sha256/)
    assert.throws(() => answerMember("sealed A_KEY\n", "m.enc.yaml", SERVER), /without the new member/)
    const unsealed = member({ A_KEY: "new" }, [CI])
    assert.throws(() => answerMember(out(unsealed, createHash("sha256").update(unsealed).digest("hex")), "m.enc.yaml", SERVER), /no longer sealed to the server key/)
    assert.equal(lastLine("warning\nthe server key does not open the member\n\n"), "the server key does not open the member")
})

void test("a bad key or fingerprint is refused before any script exists; the scripts hold no value and are valid bash", (t) => {
    assert.throws(() => sealScript("bad-key"), /--key takes a member key name/)
    assert.throws(() => retireScript("md5:aa"), /--fingerprint takes an OpenSSH SHA256 fingerprint/)
    assert.ok(FINGERPRINT.test(`SHA256:${"A".repeat(43)}`))
    const scripts = [sealScript("CONTROL_ADMIN_PASSWORD"), rotateScript("starci-deploy-key-20261214"), retireScript(`SHA256:${"A".repeat(43)}`)]
    for (const script of scripts) assert.ok(script.includes("/root/.config/sops/age/keys.txt"))
    if (spawnSync("bash", ["--version"], { encoding: "utf8" }).status !== 0) {
        t.skip("no bash on this machine")
        return
    }
    for (const script of scripts) {
        const check = spawnSync("bash", ["-n"], { input: remoteInput({ script, root: true, timeoutMs: 1000 }), encoding: "utf8" })
        assert.equal(check.status, 0, check.stderr)
    }
})

/** A fake sops over the fake member format (ENC[FAKE,data:<base64>]): decrypt, decrypt --extract '["K"]', set --value-stdin <file> '["K"]'. */
const FAKE_SOPS = String.raw`
const fs = require("node:fs")
const args = process.argv.slice(2)
const key = (index) => JSON.parse(index)[0]
const read = (file) => fs.readFileSync(file, "utf8")
const valueOf = (text, name) => { const line = text.split("\n").find((l) => l.startsWith(name + ": ")); if (!line) process.exit(3); return Buffer.from(/data:([^\]]*)\]/.exec(line)[1], "base64").toString("utf8") }
if (!process.env.SOPS_AGE_KEY_FILE || !fs.existsSync(process.env.SOPS_AGE_KEY_FILE)) process.exit(9)
if (args[0] === "decrypt" && args[1] === "--extract") { process.stdout.write(valueOf(read(args[3]), key(args[2]))); process.exit(0) }
if (args[0] === "decrypt") { read(args[1]).includes("sops:") ? process.exit(0) : process.exit(4) }
if (args[0] === "set" && args[1] === "--value-stdin") {
  const value = JSON.parse(fs.readFileSync(0, "utf8"))
  const name = key(args[3])
  const text = read(args[2]).split("\n").map((l) => l.startsWith(name + ": ") ? name + ": " + JSON.stringify("ENC[FAKE,data:" + Buffer.from(value).toString("base64") + "]") : l).join("\n")
  fs.writeFileSync(args[2], text)
  process.exit(0)
}
process.exit(5)
`

/** A fake ssh hop: the -i key must be authorized in $FAKE_VM_HOME/.ssh/authorized_keys (compared by its public half), then `bash -s` runs there. */
const FAKE_SSH = String.raw`#!/usr/bin/env bash
set -euo pipefail
key=""; while [ $# -gt 0 ]; do case "$1" in -i) key="$2"; shift 2 ;; -o|-p|-F) shift 2 ;; -T) shift ;; *) break ;; esac; done
pub=$(ssh-keygen -y -f "$key" | awk '{print $1" "$2}')
grep -qF -- "$pub" "$FAKE_VM_HOME/.ssh/authorized_keys" || { echo "Permission denied (publickey)." >&2; exit 255; }
shift
HOME="$FAKE_VM_HOME" exec bash -s
`

/** A temp server: fake sops, age and ssh first on PATH, a fake server key file, a fake VM home. */
const fakeServer = (t: TestContext): { dir: string; identity: string; vmHome: string; env: NodeJS.ProcessEnv } | null => {
    for (const tool of ["bash", "ssh-keygen", "base64", "sha256sum"]) if (spawnSync(tool, ["--help"], { encoding: "utf8" }).error !== undefined) return null
    const dir = mkdtempSync(join(tmpdir(), "starci-seal-"))
    t.after(() => {
        rmSync(dir, { recursive: true, force: true })
    })
    const bin = join(dir, "bin")
    mkdirSync(bin)
    writeFileSync(join(dir, "sops.cjs"), FAKE_SOPS)
    writeFileSync(join(bin, "sops"), `#!/usr/bin/env bash\nexec node "${join(dir, "sops.cjs").replaceAll("\\", "/")}" "$@"\n`)
    writeFileSync(join(bin, "age"), "#!/usr/bin/env bash\n[ \"$1\" = -d ] || exit 2\nsed -n '2p' \"$4\" | base64 -d\n")
    writeFileSync(join(bin, "ssh"), FAKE_SSH)
    for (const tool of ["sops", "age", "ssh"]) chmodSync(join(bin, tool), 0o755)
    const identity = join(dir, "keys.txt")
    writeFileSync(identity, "AGE-SECRET-KEY-FAKE\n")
    const vmHome = join(dir, "vm")
    mkdirSync(join(vmHome, ".ssh"), { recursive: true })
    const sep = process.platform === "win32" ? ";" : ":"
    return { dir, identity: identity.replaceAll("\\", "/"), vmHome, env: { ...process.env, PATH: `${bin}${sep}${process.env.PATH ?? ""}`, FAKE_VM_HOME: vmHome.replaceAll("\\", "/") } }
}

const run = (server: { env: NodeJS.ProcessEnv }, script: string, secrets: Record<string, string>): { status: number | null; stdout: string; stderr: string } => {
    const result = spawnSync("bash", ["-s"], { input: remoteInput({ script, root: true, secrets, timeoutMs: 1000 }), encoding: "utf8", env: server.env })
    return { status: result.status, stdout: result.stdout, stderr: result.stderr }
}

const valueIn = (text: string, key: string): string => Buffer.from(/data:([^\]]*)\]/.exec(text.split("\n").find((line) => line.startsWith(`${key}: `)) ?? "")?.[1] ?? "", "base64").toString("utf8")

void test("seal opens the armor under the server key, sops-sets the key and returns only the new member", (t) => {
    const server = fakeServer(t)
    if (server === null) {
        t.skip("no bash tools on this machine")
        return
    }
    const before = member({ CONTROL_ADMIN_PASSWORD: "old-password-1", CONTROL_LAUNCH_PASSWORD: "launch-password-2" })
    const out = run(server, sealScript("CONTROL_ADMIN_PASSWORD", server.identity), { MEMBER_B64: Buffer.from(before).toString("base64"), ARMOR: armor("NewPassword32chars0123456789abcd") })
    assert.equal(out.status, 0, out.stderr)
    assert.ok(!out.stdout.includes("NewPassword32chars") && !out.stderr.includes("NewPassword32chars"), "the value never reaches the output")
    const next = answerMember(out.stdout, "staff-seed.enc.yaml", SERVER)
    assert.equal(valueIn(next.text, "CONTROL_ADMIN_PASSWORD"), "NewPassword32chars0123456789abcd")
    assert.equal(valueIn(next.text, "CONTROL_LAUNCH_PASSWORD"), "launch-password-2")

    const quoted = run(server, sealScript("CONTROL_ADMIN_PASSWORD", server.identity), { MEMBER_B64: Buffer.from(before).toString("base64"), ARMOR: armor('a"b') })
    assert.notEqual(quoted.status, 0)
    assert.match(lastLine(quoted.stderr), /a quote or a backslash/)
    const noKey = run(server, sealScript("CONTROL_ADMIN_PASSWORD", join(server.dir, "absent").replaceAll("\\", "/")), { MEMBER_B64: Buffer.from(before).toString("base64"), ARMOR: armor("x") })
    assert.match(lastLine(noKey.stderr), /no key of its own/)
})

void test("deploy-key rotate adds the new key with the old line's options, proves it, seals it; retire removes the old line only", (t) => {
    const server = fakeServer(t)
    if (server === null) {
        t.skip("no bash tools on this machine")
        return
    }
    const keyDir = join(server.dir, "keys")
    mkdirSync(keyDir)
    const made = spawnSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", "old-ci", "-f", join(keyDir, "old")], { encoding: "utf8" })
    assert.equal(made.status, 0, made.stderr)
    const oldPrivate = readFileSync(join(keyDir, "old"), "utf8")
    const oldPublic = readFileSync(join(keyDir, "old.pub"), "utf8").trim()
    const other = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOwnerKeyOwnerKeyOwnerKeyOwnerKeyOwnerKeyOwne owner"
    const authorized = join(server.vmHome, ".ssh", "authorized_keys")
    writeFileSync(authorized, `${other}\nno-port-forwarding,no-agent-forwarding ${oldPublic}`)
    const before = member({ VPS_HOST: "192.168.122.10", VPS_KNOWN_HOSTS: "192.168.122.10 ssh-ed25519 AAAAfake", VPS_PORT: "22", VPS_SSH_KEY: oldPrivate, VPS_USER: "deploy" })

    const rotated = run(server, rotateScript("starci-deploy-key-20261214", server.identity), { MEMBER_B64: Buffer.from(before).toString("base64") })
    assert.equal(rotated.status, 0, rotated.stderr)
    assert.ok(!rotated.stdout.includes("PRIVATE KEY"), "no private key in the answer")
    const next = answerMember(rotated.stdout, "vps-ci.enc.yaml", SERVER)
    const newPrivate = valueIn(next.text, "VPS_SSH_KEY")
    assert.match(newPrivate, /BEGIN OPENSSH PRIVATE KEY/)
    assert.notEqual(newPrivate, oldPrivate)
    const fields = Object.fromEntries(rotated.stdout.split("\n").filter((line) => line.includes("-fingerprint ")).map((line) => line.split(" ") as [string, string]))
    assert.ok(FINGERPRINT.test(fields["old-fingerprint"] ?? "") && FINGERPRINT.test(fields["new-fingerprint"] ?? ""))
    const lines = readFileSync(authorized, "utf8").trim().split("\n")
    assert.equal(lines.length, 3)
    assert.match(lines[2] ?? "", /^no-port-forwarding,no-agent-forwarding ssh-ed25519 \S+ starci-deploy-key-20261214$/)

    const after = Buffer.from(next.text).toString("base64")
    const own = run(server, retireScript(fields["new-fingerprint"] ?? "", server.identity), { MEMBER_B64: after })
    assert.match(lastLine(own.stderr), /that is the key the member holds/)
    const retired = run(server, retireScript(fields["old-fingerprint"] ?? "", server.identity), { MEMBER_B64: after })
    assert.equal(retired.status, 0, retired.stderr)
    assert.match(retired.stdout, /^removed 1$/m)
    const kept = readFileSync(authorized, "utf8").trim().split("\n")
    assert.deepEqual(kept.map((line) => line.split(" ").at(-1)), ["owner", "starci-deploy-key-20261214"])
    const again = run(server, retireScript(fields["old-fingerprint"] ?? "", server.identity), { MEMBER_B64: after })
    assert.match(lastLine(again.stderr), /could not be removed: no line of authorized_keys has that fingerprint/)
})
