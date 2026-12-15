import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { isIPv4 } from "node:net"
import { resolve } from "node:path"
import { parse } from "yaml"
import { serverRecipientOf } from "../../harness/vps/alerts.js"
import { sessionFor } from "../../harness/vps/fleet.js"
import { shellQuote } from "../../harness/vps/ssh.js"
import { ownerStore } from "../../harness/vps/sealed.js"
import { Refusal, UsageError } from "../../shared/errors.js"
import { defineVerb } from "../../shared/verb.js"
import type { VerbResult } from "../../shared/verb.js"
import { EXECUTE, OWNER, requireAction, scopeOf, SERVER_ID } from "./shared.js"
import type { VpsData, VpsScope } from "./shared.js"

/**
 * `starci vps seal` and `starci vps deploy-key`: changes to a sealed member of an app environment whose rule names a managed server's own key
 * (ops/vps/recipients.yaml `servers.<id>.server`, the environment's `deploy.remote.serverRecipient`) and which no dev machine opens. Every value is
 * read, made and written ON that server, as root under its key (`/root/.config/sops/age/keys.txt`, made there by `starci app secret server-key`):
 * the member's ciphertext goes to the server on ssh's stdin, `sops set` changes it there, and only the new ciphertext, fingerprints and names come
 * back. The member file is then rewritten here, and the change lands through a lane like any sealed member.
 */

/** The server's own age identity, as `starci app secret server-key` makes it (@starci/hfs stack/server-key.mts SERVER_AGE_IDENTITY). */
export const SERVER_IDENTITY = "/root/.config/sops/age/keys.txt"

/** A key of a sealed member, as `starci app secret set` names it. */
export const MEMBER_KEY = /^[A-Z][A-Z0-9_]{0,63}$/
/** An OpenSSH SHA256 fingerprint as `ssh-keygen -l` prints it. */
export const FINGERPRINT = /^SHA256:[A-Za-z0-9+/]{43}$/
/** The largest member file the verbs carry (a member is a few kB). */
const MEMBER_MAX_BYTES = 64 * 1024
/** The lines that frame the new member in the server's answer. */
export const MEMBER_BEGIN = "-----STARCI MEMBER BEGIN-----"
export const MEMBER_END = "-----STARCI MEMBER END-----"
const ARMOR_BEGIN = "-----BEGIN AGE ENCRYPTED FILE-----"
const ARMOR_END = "-----END AGE ENCRYPTED FILE-----"
const ARMOR_BODY = /^[A-Za-z0-9+/=]+$/
/** The keys of the CI transport member (@starci/hfs stack/remote.mts, the sealed `vps-ci` of a k3s environment); VPS_PORT is optional. */
export const TRANSPORT_KEYS = ["VPS_SSH_KEY", "VPS_KNOWN_HOSTS", "VPS_HOST", "VPS_USER"] as const

/** A sealed member as read here: its path, text, plaintext key names and age recipients (never a value: the file holds ciphertext only). */
export interface SealedMember {
    readonly file: string
    readonly text: string
    readonly keys: readonly string[]
    readonly recipients: readonly string[]
}

/** Reads a sops member file (YAML) and its names; refuses anything that is not one. */
export const memberOf = (path: string): SealedMember => {
    const file = resolve(path)
    if (!/\.enc\.ya?ml$/.test(file)) throw new Refusal("VPS_SEAL_MEMBER", `${file} is no sealed member: a member is a sops YAML file named <member>.enc.yaml`)
    if (!existsSync(file)) throw new Refusal("VPS_SEAL_MEMBER", `no member file ${file}`)
    const text = readFileSync(file, "utf8")
    return { file, text, ...memberShape(text, file) }
}

/** The plaintext key names and the age recipients of a member's text; a text that is no sops YAML document is refused. */
export const memberShape = (text: string, file: string): { keys: string[]; recipients: string[] } => {
    if (Buffer.byteLength(text) > MEMBER_MAX_BYTES) throw new Refusal("VPS_SEAL_MEMBER", `${file} is larger than ${String(MEMBER_MAX_BYTES)} bytes: no sealed member is`)
    let document: unknown
    try {
        document = parse(text)
    } catch {
        throw new Refusal("VPS_SEAL_MEMBER", `${file} is no YAML document`)
    }
    if (document === null || typeof document !== "object" || Array.isArray(document)) throw new Refusal("VPS_SEAL_MEMBER", `${file} is no YAML map`)
    const map = document as Record<string, unknown>
    const sops = map.sops as { age?: unknown } | undefined
    if (sops === undefined || typeof sops !== "object" || !Array.isArray(sops.age)) throw new Refusal("VPS_SEAL_MEMBER", `${file} holds no sops age block: it is not sealed`)
    const recipients = (sops.age as unknown[]).map((entry) => (entry !== null && typeof entry === "object" ? (entry as { recipient?: unknown }).recipient : undefined)).filter((recipient): recipient is string => typeof recipient === "string")
    const keys = Object.keys(map).filter((key) => key !== "sops")
    for (const key of keys) {
        const value = map[key]
        if (typeof value !== "string" || !value.startsWith("ENC[")) throw new Refusal("VPS_SEAL_MEMBER", `${file}: ${key} is not encrypted`)
    }
    return { keys, recipients }
}

/** The server's own recipient, which the member must be sealed to: else the server key cannot open it and nothing is sent. */
export const requireServerRecipient = (scope: VpsScope, member: SealedMember): string => {
    const recipient = serverRecipientOf(scope.server.id, scope.opsDir)
    if (recipient === null) throw new Refusal("VPS_SEAL_NO_SERVER_KEY", `ops/vps/recipients.yaml names no key of ${scope.server.id} (servers.${scope.server.id}.server): run starci app secret server-key for an environment on it first`)
    if (!member.recipients.includes(recipient)) throw new Refusal("VPS_SEAL_NOT_SEALED_TO_SERVER", `${member.file} is not sealed to the key of ${scope.server.id} (${recipient}): its rule must name it, and the member be resealed, before the server can change it`)
    return recipient
}

/**
 * The one age armor block of a text: the saved output of `starci app stack run-command`, a bare armor, or a CI log of it, whose lines may carry a prefix
 * (indentation, a timestamp): each body line is the last word of its line. None, several, or a block with a line that is not base64 is refused.
 */
export const armorOf = (text: string): string => {
    const lines = text.replaceAll("\r", "").split("\n")
    const blocks: string[] = []
    for (let at = 0; at < lines.length; at += 1) {
        if (!(lines[at] ?? "").includes(ARMOR_BEGIN)) continue
        const body: string[] = []
        let end = at + 1
        while (end < lines.length && !(lines[end] ?? "").includes(ARMOR_END)) {
            body.push((lines[end] ?? "").trim().split(/\s+/).at(-1) ?? "")
            end += 1
        }
        if (end === lines.length || body.length === 0 || !body.every((line) => ARMOR_BODY.test(line))) throw new Refusal("VPS_SEAL_ARMOR", "the armor file holds a broken age armor block (no end, or a line that is not base64)")
        blocks.push([ARMOR_BEGIN, ...body, ARMOR_END].join("\n"))
        at = end
    }
    if (blocks.length !== 1) throw new Refusal("VPS_SEAL_ARMOR", `the armor file holds ${String(blocks.length)} age armor blocks; it must hold exactly one (the output of one run-command)`)
    return blocks[0] ?? ""
}

/**
 * The first lines of every server script: sops, age and the server key (`identity`, the server's own key file; a spec names a fake one) found, the
 * member written into a private temp folder from MEMBER_B64 and proved to open under the key.
 */
const prelude = (identity: string): string[] => [
    "umask 077",
    "fail() { echo \"$2\" >&2; exit \"$1\"; }",
    "tool() { for c in \"$(command -v \"$1\" 2>/dev/null || true)\" \"/usr/local/bin/$1\" \"/usr/bin/$1\"; do if [ -n \"$c\" ] && [ -x \"$c\" ]; then printf '%s' \"$c\"; return 0; fi; done; return 1; }",
    "SOPS=$(tool sops) || fail 10 'sops is not installed on the server: nothing was changed'",
    `IDENTITY=${shellQuote(identity)}`,
    "[ -f \"$IDENTITY\" ] || fail 11 'the server has no key of its own (starci app secret server-key): nothing was changed'",
    "export SOPS_AGE_KEY_FILE=\"$IDENTITY\"",
    "d=$(mktemp -d); trap 'rm -rf \"$d\"' EXIT",
    "printf '%s' \"$MEMBER_B64\" | base64 -d > \"$d/member.enc.yaml\"; unset MEMBER_B64",
    "\"$SOPS\" decrypt \"$d/member.enc.yaml\" >/dev/null 2>&1 || fail 12 'the server key does not open the member: nothing was changed'",
    "x() { \"$SOPS\" decrypt --extract \"[\\\"$1\\\"]\" \"$d/member.enc.yaml\"; }",
    // a file sops extracted ends with one line break, as OpenSSH wants
    "nl() { if [ -s \"$1\" ] && [ -n \"$(tail -c1 \"$1\")\" ]; then printf '\\n' >> \"$1\"; fi; }",
]

/** The last lines: the new member, base64 between the marks, and its sha256 (checked here, so a redacted or cut answer is refused). */
const EMIT = [
    `echo ${shellQuote(MEMBER_BEGIN)}`,
    "base64 -w0 \"$d/member.enc.yaml\"; echo",
    `echo ${shellQuote(MEMBER_END)}`,
    "echo \"member-sha256 $(sha256sum \"$d/member.enc.yaml\" | cut -d' ' -f1)\"",
]

/**
 * The root script of `vps seal`: opens the armor (ARMOR) with the server key, refuses a value with a control character (a member value is one line),
 * `sops set`s it as `key` from stdin (never argv), reads it back to prove it, and prints only the new member.
 */
export const sealScript = (key: string, identity: string = SERVER_IDENTITY): string => {
    if (!MEMBER_KEY.test(key)) throw new UsageError(`--key takes a member key name (${MEMBER_KEY.source})`)
    return [
        ...prelude(identity),
        `KEY=${shellQuote(key)}`,
        "AGE=$(tool age) || fail 13 'age is not installed on the server: nothing was changed'",
        "printf '%s\\n' \"$ARMOR\" > \"$d/value.age\"; unset ARMOR",
        "v=$(\"$AGE\" -d -i \"$IDENTITY\" \"$d/value.age\" 2>/dev/null) || fail 14 'the server key does not open the armor (was it encrypted to this server?): nothing was changed'",
        "[ -n \"$v\" ] || fail 15 'the armor holds an empty value: nothing was changed'",
        // a member value is one line of printable text; with no quote and no backslash its JSON string is the value between quotes
        "if [[ $v =~ [[:cntrl:]] || $v == *'\\'* || $v == *'\"'* ]]; then v=''; fail 15 'the value holds a control character, a quote or a backslash, which seal does not take: nothing was changed'; fi",
        "printf '\"%s\"' \"$v\" | \"$SOPS\" set --value-stdin \"$d/member.enc.yaml\" \"[\\\"$KEY\\\"]\" || { v=''; fail 16 'sops set failed: nothing was changed'; }",
        "[ \"$(x \"$KEY\")\" = \"$v\" ] || { v=''; fail 17 'the member does not read the value back: nothing was changed'; }",
        "v=''; unset v",
        "echo \"sealed $KEY\"",
        ...EMIT,
    ].join("\n")
}

/** The ssh options of a hop from the server to the target VM: the member's pinned host keys alone, no config of root's, the key named. */
const HOP = [
    "hop() { ssh -T -F /dev/null -i \"$1\" -o IdentitiesOnly=yes -o BatchMode=yes -o UserKnownHostsFile=\"$d/known_hosts\" -o GlobalKnownHostsFile=/dev/null -o StrictHostKeyChecking=yes -o ConnectTimeout=20 -p \"$port\" \"$user@$host\" bash -s; }",
]

/** The member's transport opened on the server: the key into a private file, its public half, the pinned host keys, the target, all checked. */
const TRANSPORT_FILES = [
    "x VPS_SSH_KEY > \"$d/current\" 2>/dev/null || fail 20 'the member holds no VPS_SSH_KEY'; nl \"$d/current\"; chmod 600 \"$d/current\"",
    "x VPS_KNOWN_HOSTS > \"$d/known_hosts\" 2>/dev/null || fail 20 'the member holds no VPS_KNOWN_HOSTS'; nl \"$d/known_hosts\"",
    "host=$(x VPS_HOST 2>/dev/null) || fail 20 'the member holds no VPS_HOST'",
    "user=$(x VPS_USER 2>/dev/null) || fail 20 'the member holds no VPS_USER'",
    "port=$(x VPS_PORT 2>/dev/null || echo 22)",
    "[[ $host =~ ^[A-Za-z0-9.:-]+$ && $user =~ ^[A-Za-z0-9._-]+$ && $port =~ ^[0-9]{1,5}$ ]] || fail 21 'VPS_HOST, VPS_USER or VPS_PORT of the member is malformed'",
    "ssh-keygen -y -f \"$d/current\" > \"$d/current.pub\" 2>/dev/null || fail 21 'VPS_SSH_KEY is no passphrase-less private key'",
    "currentfp=$(ssh-keygen -lf \"$d/current.pub\" | awk '{print $2}')",
    ...HOP,
]

const TRANSPORT = [
    ...TRANSPORT_FILES,
    "proved() { [ \"$(printf 'echo proved\\n' | hop \"$1\" 2>/dev/null || true)\" = proved ]; }",
    "proved \"$d/current\" || fail 22 'the member key does not log in to the VM: nothing was changed'",
]

/**
 * The root script of `vps deploy-key rotate`: a new ed25519 pair made here; its public half appended to the deploy user's authorized_keys on the VM
 * over the member's current key, with the options of the current key's line; the new key proved by a login; then `sops set` VPS_SSH_KEY from stdin,
 * read back. It prints both fingerprints and the new member. A failure after the append leaves the new public key on the VM unused (retire removes it).
 */
export const rotateScript = (comment: string, identity: string = SERVER_IDENTITY): string => [
    ...prelude(identity),
    ...TRANSPORT,
    `ssh-keygen -q -t ed25519 -N '' -C ${shellQuote(comment)} -f "$d/new" || fail 23 'ssh-keygen could not make the new key'`,
    "newfp=$(ssh-keygen -lf \"$d/new.pub\" | awk '{print $2}')",
    "read -r curtype curbody _ < \"$d/current.pub\"",
    "read -r newtype newbody _ < \"$d/new.pub\"",
    "added=$({",
    "  printf \"curkey='%s %s'\\nnewkey='%s %s %s'\\n\" \"$curtype\" \"$curbody\" \"$newtype\" \"$newbody\" " + shellQuote(comment),
    "  cat <<'REMOTE'",
    "set -euo pipefail; umask 077",
    "f=\"$HOME/.ssh/authorized_keys\"",
    "[ -f \"$f\" ] || { echo 'the deploy user has no authorized_keys' >&2; exit 30; }",
    "line=$(grep -F -- \"$curkey\" \"$f\" | head -n 1 || true)",
    "[ -n \"$line\" ] || { echo 'the member key is not a line of authorized_keys' >&2; exit 31; }",
    "prefix=${line%%\"$curkey\"*}",
    "if [ -s \"$f\" ] && [ -n \"$(tail -c1 \"$f\")\" ]; then printf '\\n' >> \"$f\"; fi",
    "printf '%s%s\\n' \"$prefix\" \"$newkey\" >> \"$f\"",
    "echo added",
    "REMOTE",
    "} | hop \"$d/current\" 2>&1) || true",
    "[ \"$added\" = added ] || fail 24 \"the new public key could not be added on the VM: $added\"",
    "proved \"$d/new\" || fail 25 \"the new key does not log in: the member is unchanged; remove its line with deploy-key retire --fingerprint $newfp\"",
    // an OpenSSH private key holds base64, dashes and spaces only: its JSON string is its lines joined by \n
    "if grep -q '[\\\\\"]' \"$d/new\"; then fail 26 'the new key holds a quote or a backslash: nothing was changed'; fi",
    "j=$(awk 'BEGIN { ORS = \"\" } { print $0 \"\\\\n\" }' \"$d/new\")",
    "printf '\"%s\"' \"$j\" | \"$SOPS\" set --value-stdin \"$d/member.enc.yaml\" '[\"VPS_SSH_KEY\"]' || { j=''; fail 26 \"sops set failed: the VM accepts the new key, the member is unchanged; remove it with deploy-key retire --fingerprint $newfp\"; }",
    "j=''; unset j",
    "x VPS_SSH_KEY > \"$d/check\"; nl \"$d/check\"; cmp -s \"$d/check\" \"$d/new\" || fail 27 'the member does not read the new key back: nothing is returned'",
    "echo \"old-fingerprint $currentfp\"",
    "echo \"new-fingerprint $newfp\"",
    ...EMIT,
].join("\n")

/**
 * The root script of `vps deploy-key retire`: over the member's current key, removes from the deploy user's authorized_keys every line whose key has
 * `fingerprint` (a copy of the file kept as authorized_keys.retired-<UTC stamp>), refusing the member's own key, then proves the current key still
 * logs in. The member is not changed.
 */
export const retireScript = (fingerprint: string, identity: string = SERVER_IDENTITY): string => {
    if (!FINGERPRINT.test(fingerprint)) throw new UsageError("--fingerprint takes an OpenSSH SHA256 fingerprint (SHA256:<43 characters>), as deploy-key rotate printed it")
    return [
        ...prelude(identity),
        ...TRANSPORT,
        `fp=${shellQuote(fingerprint)}`,
        "[ \"$fp\" != \"$currentfp\" ] || fail 32 'refused: that is the key the member holds; retiring it would lock CI out'",
        "{",
        "  printf \"fp='%s'\\n\" \"$fp\"",
        "  cat <<'REMOTE'",
        "set -euo pipefail; umask 077",
        "f=\"$HOME/.ssh/authorized_keys\"",
        "[ -f \"$f\" ] || { echo 'the deploy user has no authorized_keys' >&2; exit 30; }",
        "stamp=$(date -u +%Y%m%dT%H%M%SZ)",
        "cp -p \"$f\" \"$f.retired-$stamp\"",
        "tmp=$(mktemp \"$HOME/.ssh/authorized_keys.XXXXXX\")",
        "removed=0",
        "while IFS= read -r line || [ -n \"$line\" ]; do",
        "  lfp=''",
        "  case \"$line\" in ''|'#'*) ;; *) lfp=$(printf '%s\\n' \"$line\" | ssh-keygen -lf /dev/stdin 2>/dev/null | awk '{print $2}' || true) ;; esac",
        "  if [ \"$lfp\" = \"$fp\" ]; then removed=$((removed + 1)); continue; fi",
        "  printf '%s\\n' \"$line\" >> \"$tmp\"",
        "done < \"$f\"",
        "if [ \"$removed\" -eq 0 ]; then rm -f \"$tmp\" \"$f.retired-$stamp\"; echo 'no line of authorized_keys has that fingerprint' >&2; exit 33; fi",
        "cat \"$tmp\" > \"$f\"; rm -f \"$tmp\"",
        "echo \"removed $removed\"",
        "REMOTE",
        "} | hop \"$d/current\" > \"$d/retired\" 2>&1 || fail 34 \"the old key could not be removed: $(tail -n 1 \"$d/retired\" 2>/dev/null)\"",
        "cat \"$d/retired\"",
        "proved \"$d/current\" || fail 35 'the member key no longer logs in after the removal: restore authorized_keys.retired-<stamp> on the VM'",
        "echo \"kept $currentfp\"",
    ].join("\n")
}

/** The new member of a server answer: between the marks, base64, its sha256 equal to the one the server printed, a sops member still sealed to the server. */
export const answerMember = (stdout: string, file: string, serverRecipient: string): { text: string; sha256: string } => {
    const lines = stdout.replaceAll("\r", "").split("\n")
    const begin = lines.indexOf(MEMBER_BEGIN)
    const end = lines.indexOf(MEMBER_END)
    const shaLine = lines.find((line) => line.startsWith("member-sha256 "))
    if (begin === -1 || end !== begin + 2 || shaLine === undefined) throw new Refusal("VPS_SEAL_ANSWER", "the server answered without the new member: the member file is unchanged")
    const text = Buffer.from(lines[begin + 1] ?? "", "base64").toString("utf8")
    const sha256 = createHash("sha256").update(text).digest("hex")
    if (shaLine !== `member-sha256 ${sha256}`) throw new Refusal("VPS_SEAL_ANSWER", "the new member does not match the sha256 the server printed (cut or redacted on the way): the member file is unchanged")
    const shape = memberShape(text, file)
    if (!shape.recipients.includes(serverRecipient)) throw new Refusal("VPS_SEAL_ANSWER", "the new member is no longer sealed to the server key: the member file is unchanged")
    return { text, sha256 }
}

/** The `key value` lines a script printed (`old-fingerprint SHA256:...`), by key. */
const fieldsOf = (stdout: string): Record<string, string> =>
    Object.fromEntries(stdout.replaceAll("\r", "").split("\n").map((line) => /^([a-z][a-z0-9-]*) (\S+)$/.exec(line)).filter((match): match is RegExpExecArray => match !== null).map((match) => [match[1] ?? "", match[2] ?? ""]))

/** Runs one root script on the server with the member (and any other value) on ssh's stdin; a non-zero exit is refused with its last line. */
const runOnServer = async (scope: VpsScope, script: string, secrets: Readonly<Record<string, string>>, code: string): Promise<string> => {
    const store = await ownerStore()
    const session = await sessionFor(scope.policy, scope.server, store)
    try {
        const run = await session.run({ script, root: true, secrets, timeoutMs: scope.policy.ssh.commandTimeoutSeconds * 1000 })
        if (run.exitCode !== 0) throw new Refusal(code, `${scope.server.id} answered exit ${String(run.exitCode)}: ${lastLine(run.stderr) || "no message"}`)
        return run.stdout
    } finally {
        session.close()
    }
}

/** The last non-empty line of a text: a server script's own refusal comes last. */
export const lastLine = (text: string): string => text.replaceAll("\r", "").split("\n").map((line) => line.trim()).filter((line) => line !== "").at(-1) ?? ""

const memberB64 = (member: SealedMember): string => Buffer.from(member.text, "utf8").toString("base64")

/** Reuse the pinned deployment transport. Only the reviewed script enters the guest, never the host environment. */
export const guestScript = (ip: string): string => {
    if (!isIPv4(ip)) throw new UsageError("--guest-ip requires an exact guest IPv4 address")
    return [
        ...prelude(SERVER_IDENTITY),
        ...TRANSPORT_FILES,
        `[[ "$host" == ${shellQuote(ip)} && "$user" =~ ^[a-z_][a-z0-9_-]*$ && "$user" != root ]] || fail 23 'unexpected guest or deploy user'`,
        "printf '%s' \"$GUEST_SCRIPT_B64\" | base64 -d | hop \"$d/current\"",
    ].join("\n")
}

export const guestTransport = (scope: VpsScope, file: string, script: string): Record<string, string> => {
    const member = memberOf(file)
    requireServerRecipient(scope, member)
    if (!TRANSPORT_KEYS.every((key) => member.keys.includes(key))) throw new Refusal("VPS_DEPLOY_KEY_MEMBER", "Incomplete guest transport")
    return { MEMBER_B64: memberB64(member), GUEST_SCRIPT_B64: Buffer.from(`set -euo pipefail\n${script}\n`, "utf8").toString("base64") }
}

/**
 * `starci vps seal <id> --member <file> --key <KEY> --armor <file> [--execute]`: the second half of a run-command whose generated value is encrypted to
 * the server's own key (`recipients: [<deploy.remote.serverRecipient>]` of `deploy.k3s.commands`): on the server, as root, the armor is opened with the
 * server key and `sops set` writes the value as `KEY` of the member, read back to prove it; only the new member's ciphertext comes back and replaces the
 * file here. The value is never in argv, a file outside the server's private temp folder, a log or the output. A dry run checks the member and the armor.
 */
export const vpsSealVerb = defineVerb({
    path: ["vps", "seal"],
    summary: "seal a value that exists only as an age armor to a managed server's own key (the saved output of `starci app stack run-command` whose recipient is the environment's deploy.remote.serverRecipient) into key KEY of a sealed member: the server opens the armor and runs `sops set` under its key, and only the new member's ciphertext comes back to replace the member file (commit it in a lane); a dry run until --execute",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-seal",
    flags: {
        id: SERVER_ID,
        member: { kind: "string", summary: "the member file <app>/.starcistacks/<env>/secrets/<member>.enc.yaml, sealed to the server's key; it is rewritten with the new ciphertext", required: true },
        key: { kind: "string", summary: "the member key to set (it must exist in the member)", required: true },
        armor: { kind: "string", summary: "a file holding exactly one age armor block encrypted to the server's key: the saved output of the run-command", required: true },
        execute: EXECUTE,
    },
    run: async (context, flags): Promise<VerbResult<VpsData>> => {
        const scope = scopeOf(flags.id)
        const member = memberOf(flags.member)
        const recipient = requireServerRecipient(scope, member)
        const script = sealScript(flags.key)
        if (!member.keys.includes(flags.key)) throw new Refusal("VPS_SEAL_KEY", `${member.file} holds no ${flags.key} (it holds ${member.keys.join(", ")}): seal sets an existing key only`)
        const armorFile = resolve(flags.armor)
        if (!existsSync(armorFile)) throw new Refusal("VPS_SEAL_ARMOR", `no armor file ${armorFile}`)
        const armor = armorOf(readFileSync(armorFile, "utf8"))
        const head = `vps seal ${scope.server.id}: ${flags.key} of ${member.file}`
        if (!flags.execute) return { data: { server: scope.server.id, member: member.file, key: flags.key, execute: false }, message: `${head}: dry run; the member is sealed to ${recipient} and the armor file holds one block. --execute opens it on ${scope.server.id} with its key, runs sops set there and rewrites the member file` }
        context.progress(`${head}: on ${scope.server.id} as root`)
        const stdout = await runOnServer(scope, script, { MEMBER_B64: memberB64(member), ARMOR: armor }, "VPS_SEAL_FAILED")
        const next = answerMember(stdout, member.file, recipient)
        writeFileSync(member.file, next.text)
        return { data: { server: scope.server.id, member: member.file, key: flags.key, execute: true, memberSha256: next.sha256 }, message: `${head}: sealed on ${scope.server.id}; the member file holds the new ciphertext (sha256 ${next.sha256}): commit it in a lane, then delete the armor file` }
    },
})

/**
 * `starci vps deploy-key rotate|retire <id> --member <file> [--fingerprint <fp>] [--execute]`: the SSH key of a sealed CI transport member (`vps-ci` of a
 * k3s environment: VPS_SSH_KEY, VPS_KNOWN_HOSTS, VPS_HOST, VPS_USER, VPS_PORT) whose target VM the server reaches. `rotate` makes a new ed25519 pair on
 * the server, adds its public half to the deploy user's authorized_keys over the current key, proves it by a login and `sops set`s it as VPS_SSH_KEY
 * (rotateScript); `retire`, after a green deploy with the new member, removes the old key's line by its fingerprint (retireScript). No private key leaves
 * the server; only fingerprints and the member's ciphertext come back.
 */
export const vpsDeployKeyVerb = defineVerb({
    path: ["vps", "deploy-key"],
    summary: "`deploy-key rotate|retire <id> --member <file>`: rotate the SSH key of a sealed CI transport member (vps-ci: VPS_SSH_KEY, VPS_KNOWN_HOSTS, VPS_HOST, VPS_USER, VPS_PORT) whose VM the managed server reaches, entirely on that server under its own key: rotate makes a new ed25519 pair there, adds the public half to the deploy user's authorized_keys over the current key (the line's options kept), proves the login, `sops set`s VPS_SSH_KEY and rewrites the member file here with the new ciphertext, printing both fingerprints; retire --fingerprint <old> removes the old key's line after a green deploy (never the member's own key); a dry run until --execute",
    effect: "remote",
    roles: OWNER,
    schema: "starci/vps-deploy-key",
    flags: {
        action: { kind: "string", summary: "rotate | retire", required: true, positional: true },
        id: { kind: "string", summary: "the server id (its ops/vps/servers/<id>.yaml) whose key the member is sealed to and which reaches the VM", required: true, positional: true },
        member: { kind: "string", summary: "the transport member file <app>/.starcistacks/<env>/secrets/vps-ci.enc.yaml; rotate rewrites it", required: true },
        fingerprint: { kind: "string", summary: "retire: the SHA256 fingerprint of the key to remove (the old-fingerprint rotate printed)" },
        execute: EXECUTE,
    },
    run: async (context, flags): Promise<VerbResult<VpsData>> => {
        const action = requireAction(flags.action, ["rotate", "retire"], "deploy-key")
        const scope = scopeOf(flags.id)
        const member = memberOf(flags.member)
        const recipient = requireServerRecipient(scope, member)
        const missing = TRANSPORT_KEYS.filter((key) => !member.keys.includes(key))
        if (missing.length > 0) throw new Refusal("VPS_DEPLOY_KEY_MEMBER", `${member.file} is no CI transport member: it lacks ${missing.join(", ")}`)
        const head = `vps deploy-key ${action} ${scope.server.id}: ${member.file}`
        if (action === "retire") {
            if (flags.fingerprint === undefined) throw new UsageError("deploy-key retire takes --fingerprint <SHA256:...>: the old-fingerprint deploy-key rotate printed")
            const script = retireScript(flags.fingerprint)
            if (!flags.execute) return { data: { server: scope.server.id, member: member.file, action, fingerprint: flags.fingerprint, execute: false }, message: `${head}: dry run; --execute removes the key ${flags.fingerprint} from the deploy user's authorized_keys on the member's VM, from ${scope.server.id}, over the member's current key (refused when it is that key), and proves that key still logs in` }
            context.progress(`${head}: on ${scope.server.id} as root`)
            const stdout = await runOnServer(scope, script, { MEMBER_B64: memberB64(member) }, "VPS_DEPLOY_KEY_FAILED")
            const fields = fieldsOf(stdout)
            return { data: { server: scope.server.id, member: member.file, action, fingerprint: flags.fingerprint, execute: true, removed: Number(fields.removed ?? 0), kept: fields.kept ?? null }, message: `${head}: removed ${fields.removed ?? "?"} line(s) of ${flags.fingerprint}; the member's key ${fields.kept ?? "?"} still logs in` }
        }
        const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "")
        const comment = `starci-deploy-key-${stamp}`
        const script = rotateScript(comment)
        if (!flags.execute) return { data: { server: scope.server.id, member: member.file, action, execute: false }, message: `${head}: dry run; --execute makes a new ed25519 key (${comment}) on ${scope.server.id}, adds its public half to the deploy user's authorized_keys on the member's VM over the current key, proves the new key logs in, sops sets VPS_SSH_KEY under the server key ${recipient} and rewrites the member file; then land the member, release, deploy, and run deploy-key retire --fingerprint <old>` }
        context.progress(`${head}: on ${scope.server.id} as root`)
        const stdout = await runOnServer(scope, script, { MEMBER_B64: memberB64(member) }, "VPS_DEPLOY_KEY_FAILED")
        const fields = fieldsOf(stdout)
        const next = answerMember(stdout, member.file, recipient)
        writeFileSync(member.file, next.text)
        const oldFingerprint = fields["old-fingerprint"] ?? null
        const newFingerprint = fields["new-fingerprint"] ?? null
        return {
            data: { server: scope.server.id, member: member.file, action, execute: true, oldFingerprint, newFingerprint, memberSha256: next.sha256 },
            message: [
                `${head}: rotated on ${scope.server.id}`,
                `  old key ${oldFingerprint ?? "?"} (still authorized: retire it after a green deploy with the new member)`,
                `  new key ${newFingerprint ?? "?"} (authorized on the VM, sealed as VPS_SSH_KEY; the member file holds the new ciphertext, sha256 ${next.sha256})`,
                `  next: commit the member in a lane and land it; release and deploy; then: starci vps deploy-key retire ${scope.server.id} --member ${member.file} --fingerprint ${oldFingerprint ?? "<old>"} --execute`,
            ].join("\n"),
        }
    },
})
