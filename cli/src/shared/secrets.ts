import { posix } from "node:path"
import { SPEC_FILE } from "./spec-file.js"

/** One secret the scan found: where, and which rule, never the value. */
export interface SecretFinding {
    readonly file: string
    readonly line: number | null
    readonly pattern: string
}

/** A finding with the text of its line, trimmed (empty for a finding of a whole file): only the exception check reads it, no report shows it. */
export interface SecretHit extends SecretFinding {
    readonly text: string
}

interface PathRule {
    readonly name: string
    readonly test: (file: string) => boolean
}

interface ValueRule {
    readonly name: string
    readonly pattern: RegExp
    /** Files whose values are inputs, not credentials (specs), or identifiers (source for the unquoted form). */
    readonly skipFile?: RegExp
    /** A captured value that is no credential, so no candidate: a stand-in that names itself one, or a key's name. */
    readonly notCredential?: (value: string) => boolean
}

/** Paths that are secrets by being what they are. */
const FORBIDDEN_PATHS: readonly PathRule[] = [
    { name: "env-file", test: (file) => /(^|\/)\.env(\.[^/]*)?$/i.test(file) && !/\.env\.(example|sample|template)$/i.test(file) },
    { name: "secrets-dir", test: (file) => /(^|\/)\.secrets\//i.test(file) },
    { name: "private-key-file", test: (file) => /\.(pem|key|p12|pfx)$/i.test(file) || /(^|\/)id_(rsa|ed25519|ecdsa)$/i.test(file) },
    { name: "credentials-json", test: (file) => /(^|\/)(credentials|service-account|client_secret)[^/]*\.json$/i.test(file) },
]

const PLACEHOLDER = /fixture|stub|fake|dummy|placeholder|example|sample|changeme|redacted|mock/i

/**
 * The name of an environment or custody key (`IDENTITY_KEYCLOAK_CLIENT_SECRET`, an error code alike): two or more words of
 * capitals and digits, each opening with a capital, joined by underscores. It names where a credential lives, never holds one.
 */
const KEY_NAME = /^[A-Z][A-Z0-9]*(?:_[A-Z][A-Z0-9]*)+$/

/**
 * A reference to a secret, never the secret: a `file://` URI the service reads its credential from
 * (`AUTHENTIK_SECRET_KEY: "file:///run/secrets/secret-key"`), the path of a mounted Docker secret (`/run/secrets/db-password`), or
 * a host-config catalog declaration the harness fills at install (`{generate: password}`, ops/host-config/catalog). It names where
 * a credential lives or how it is made, like a key's name, and holds none.
 */
const SECRET_REFERENCE = /^["'`]?(?:file:\/\/\/?[^\s"'`]+|\/run\/secrets\/[\w.-]+|\{\s*generate\s*:\s*[\w-]+\s*\})/

/** A captured value that is no credential: a stand-in that says so, a key's name, or a reference to a secret. */
const notCredential = (value: string): boolean => PLACEHOLDER.test(value) || KEY_NAME.test(value) || SECRET_REFERENCE.test(value)

const SECRET_WORD = "password|passwd|passphrase|secret|credentials?|token|api[_-]?key|private[_-]?key|secret[_-]?key|signing[_-]?key|service[_-]?role[_-]?key"

/** Provider-shaped credentials, always refused, plus the keyword-assignment heuristic. */
const VALUE_RULES: readonly ValueRule[] = [
    { name: "private-key-block", pattern: /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/ },
    { name: "aws-access-key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
    { name: "github-token", pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_\w{50,}\b/ },
    { name: "anthropic-key", pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
    { name: "openai-key", pattern: /\bsk-(?:proj-)?[A-Za-z0-9]{32,}\b/ },
    { name: "slack-token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
    { name: "google-api-key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/ },
    { name: "telegram-bot-token", pattern: /\b\d{8,10}:AA[0-9A-Za-z_-]{33}\b/ },
    { name: "stripe-secret", pattern: /\b(?:sk|rk)_live_[0-9A-Za-z]{20,}\b/ },
    { name: "jwt", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
    { name: "age-secret-key", pattern: /\bAGE-SECRET-KEY-1[0-9A-Z]{20,}\b/ },
    { name: "password-connection-string", pattern: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis):\/\/[^:\s/@]+:[^@\s/${}]{8,}@/iu },
    {
        name: "assigned-secret",
        pattern: new RegExp(`(?<![A-Za-z0-9_$])[A-Za-z_$][A-Za-z0-9_$.-]*(?:${SECRET_WORD})\\s*[:=]\\s*['"\`]([^'"\`\\n\\s$<{]{12,})['"\`]`, "i"),
        skipFile: SPEC_FILE,
        notCredential,
    },
]

/**
 * The base64 payload of a `data:` URI whose mime is a font, image, audio or video: content a page embeds, never a credential, so it
 * is set aside (the `data:<mime>;base64,` prefix stays) before any rule reads the text. Everything around it is read as written.
 */
const CONTENT_PAYLOAD = /(\bdata:(?:font|image|audio|video)\/[\w.+-]+(?:;[\w.+-]+=[\w.+-]+)*;base64,)[a-z0-9+/]+=*/gi

/** The text the secret rules judge: `text` with every embedded font, image and media payload set aside. */
export const judgedText = (text: string): string => text.replace(CONTENT_PAYLOAD, "$1")

/** A sops-encrypted file: it carries sops metadata and only ENC[...] values. */
const isSopsEnvelope = (text: string): boolean => /(^|\n)sops:/.test(text) && text.includes('ENC[AES256_GCM,')

/** The secret rules one line of one file breaks, by name, judged on its text with embedded content payloads set aside. */
export const lineFindings = (file: string, text: string): string[] => {
    const judged = judgedText(text)
    return VALUE_RULES.filter((rule) => {
        if (rule.skipFile?.test(file) === true) return false
        const hit = rule.pattern.exec(judged)
        if (hit === null) return false
        return rule.notCredential?.(hit[1] ?? "") !== true
    }).map((rule) => rule.name)
}

/**
 * The text with every value a value rule recognises replaced by `[redacted:<rule>]` (an assigned secret keeps its name, a
 * stand-in or a key's name its value): the one redactor of tool output the harness shows or keeps as evidence.
 */
export const redactSecrets = (text: string): string =>
    VALUE_RULES.reduce(
        (out, rule) =>
            out.replace(new RegExp(rule.pattern.source, `${rule.pattern.flags}g`), (match: string, value: unknown) => {
                if (typeof value !== "string") return `[redacted:${rule.name}]`
                return rule.notCredential?.(value) === true ? match : match.replace(value, `[redacted:${rule.name}]`)
            }),
        text,
    )

/**
 * The refusals contexts/checks/security.yaml adds to the built-in rules: paths refused whatever they hold (`refusedPaths`: a glob and the
 * tracked files it does not cover) and key names refused anywhere (`refusedKeys`), a sealed envelope included, since its keys are
 * plaintext: a password key such as VPS_PASSWORD names a credential the harness never keeps.
 */
export interface RefusalRules {
    readonly paths: readonly { readonly name: string; readonly glob: string; readonly unless: readonly string[] }[]
    readonly keys: readonly { readonly name: string; readonly pattern: string }[]
}

/** No refusal beyond the built-in rules. */
export const NO_REFUSALS: RefusalRules = { paths: [], keys: [] }

/** The findings of the refused paths among `files`. */
export const refusedPathHits = (files: readonly string[], rules: RefusalRules): SecretHit[] =>
    files.flatMap((file) => rules.paths.filter((rule) => posix.matchesGlob(file, rule.glob) && !rule.unless.includes(file)).map((rule): SecretHit => ({ file, line: null, pattern: rule.name, text: "" })))

/** A key assignment whose whole name matches `pattern` (YAML, JSON, dotenv, code), any case: the name, maybe quoted, then `:` or `=`. */
const keyAssignment = (pattern: string): RegExp => new RegExp(`(?<![A-Za-z0-9_$.-])["'\`]?(?:${pattern})["'\`]?\\s*[:=]`, "i")

/**
 * The refused key rules one line breaks, by name: each assignment of a refused key name whose value is not a reference to a secret
 * (SECRET_REFERENCE: a `file://` URI, a mounted Docker secret's path, a `{generate: ...}` declaration). A Docker secret such as
 * minio's `root-password: {generate: password}` names a generated service credential the harness seals, not a password someone keeps.
 */
export const refusedKeyFindings = (text: string, rules: RefusalRules): string[] =>
    rules.keys
        .filter((rule) => {
            const assignment = new RegExp(keyAssignment(rule.pattern).source, "gi")
            return [...text.matchAll(assignment)].some((hit) => !SECRET_REFERENCE.test(text.slice(hit.index + hit[0].length).trimStart()))
        })
        .map((rule) => rule.name)

const HUNK_HEADER =/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/

/** True for the path of a sops envelope a repository commits: an app member `.enc.yaml`. */
export const isSealedPath = (file: string): boolean => file.endsWith(".enc.yaml")

const isEncryptedFile = (file: string, readFile: (file: string) => string | undefined): boolean => isSealedPath(file) && isSopsEnvelope(readFile(file) ?? "")

const forbiddenPathFindings = (files: readonly string[]): SecretHit[] =>
    files.flatMap((file) => FORBIDDEN_PATHS.filter((rule) => rule.test(file)).map((rule): SecretHit => ({ file, line: null, pattern: rule.name, text: "" })))

/** Scans the added lines of a unified diff (git diff -U0) and its changed file list, with the policy's refusals; returns findings with the text of their line. */
export const scanDiff = (diff: string, files: readonly string[], readFile: (file: string) => string | undefined, rules: RefusalRules = NO_REFUSALS): SecretHit[] => {
    const findings: SecretHit[] = [...forbiddenPathFindings(files), ...refusedPathHits(files, rules)]
    let file = ""
    let line = 0
    for (const raw of diff.split(/\r?\n/)) {
        if (raw.startsWith("+++ ")) {
            file = raw.slice(4).replace(/^b\//, "")
            continue
        }
        const hunk = HUNK_HEADER.exec(raw)
        if (hunk !== null) {
            line = Number(hunk[1])
            continue
        }
        if (!raw.startsWith("+")) continue
        if (!isEncryptedFile(file, readFile)) for (const pattern of lineFindings(file, raw.slice(1))) findings.push({ file, line, pattern, text: raw.slice(1).trim() })
        for (const pattern of refusedKeyFindings(raw.slice(1), rules)) findings.push({ file, line, pattern, text: raw.slice(1).trim() })
        line += 1
    }
    return findings
}
