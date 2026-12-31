// secret-sops.mts - runtime SOPS adapter and age identity selection.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runProgram } from "../../api/process/run-program.mjs";
import { resolveRealTool } from "../../api/process/resolve-real-tool.mjs";
import { decrypt as sopsDecrypt } from "../../api/sops/decrypt.mjs";
import { seal as sopsSeal } from "../../api/sops/seal.mjs";
import type { SopsResult } from "../../api/sops/lib.mjs";
import { updateKeys as sopsUpdateKeys } from "../../api/sops/update-keys.mjs";
import { isLegacyName } from "../../lib/sealed-member.mjs";
import { invocationDir } from "../../lib/roots.mjs";
import { unitOfPath } from "../../lib/stack-units.mjs";
import { envelopeOf } from "./secret-document.mjs";
import { identityCandidates, identityMismatch as guardedMismatch, memberEnvironment, type IdentityCandidate } from "./secret-identity-guard.mjs";
import {
  type AgeHost,
  type SecretToolOverrides,
  configuredRecipients,
  sopsFindsRule,
  decryptionIdentity,
  secretTools,
} from "./secret-init.mjs";
import { outsideRepository } from "./secret-files.mjs";
import { SecretError, publicStorage } from "./secret-errors.mjs";

const sopsInvocation = Object.freeze({ runProgram, resolveRealTool });
const AGE_IDENTITY_NAME = /^SOPS_AGE_KEY(?:_FILE)?$/i;

/** Where the age identity of a sops adapter came from (null when nowhere) and every place looked for one. */
export interface AgeIdentitySource {
  source: string | null;
  looked: string[];
}

/** One seal request: the plaintext, its sops input type, the public recipients and the member file it stands in for. */
export interface SealRequest {
  inputType: string;
  plaintext: string;
  recipients: string[];
  filenameOverride: string;
}

/** The runtime's sops seam: decrypt, rewrap and seal sealed members without ever printing a value. */
export interface SecretSops {
  identity: AgeIdentitySource;
  requireIdentity: (file: string) => void;
  requireOpens: (file: string) => void;
  decrypt: (file: string, format: string) => Record<string, string>;
  /** The whole decrypted YAML document of a sealed target file (nested mappings), in memory only; a target file may nest its keys (contexts/app/secret.md, `--ext`). */
  decryptTree?: (file: string) => unknown;
  decryptBinary: (file: string) => string;
  updateKeys: (file: string) => void;
  seal: (request: SealRequest) => string;
}

/** The environment with no age identity selected: what a seal runs with. */
const withoutIdentity = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(env).filter(([name]) => !AGE_IDENTITY_NAME.test(name)));

/** The KEY map of sops' JSON output: a flat object of string values, else refused naming no value. */
function exactMap(stdout: unknown): Record<string, string> {
  let document: unknown; // reason: parsed-input boundary, the JSON sops printed
  try { document = JSON.parse(String(stdout)); }
  catch { throw new SecretError("sops returned an invalid JSON document"); }
  if (!document || typeof document !== "object" || Array.isArray(document))
    throw new SecretError("sops returned an invalid JSON document");
  const map: Record<string, string> = Object.create(null);
  for (const [key, value] of Object.entries(document)) {
    if (typeof value !== "string") throw new SecretError(`${key} is not a string value; a member holds string values only`);
    map[key] = value;
  }
  return map;
}

/** The public age recipients a sealed member names, read without decrypting; none when it cannot be read. */
function recipientsOf(file: string): string[] {
  try { return envelopeOf(fs.readFileSync(file, "utf8")).recipients; }
  catch { return []; }
}

/**
 * The refusal of a decrypt whose selected identity is not one `file` is sealed to: names where the identity came from and the
 * member's recipients, and the two ways out. It carries no value.
 */
function identityMismatch(
  repoRoot: string,
  identity: AgeIdentitySource,
  file: string,
  publicRecipient: string | undefined,
): SecretError {
  const recipients = recipientsOf(file);
  const own = publicRecipient ? ` (recipient ${publicRecipient})` : "";
  return new SecretError(
    `the age identity of ${identity.source ?? "the environment"}${own} does not open ${path.basename(file)}, ` +
      `sealed to ${recipients.join(", ") || "another recipient"}. Fix: put one of those recipients' age secret key in ${path.join(repoRoot, ".claude", "secret.env")} as SOPS_AGE_KEY, ` +
      "or, when no one holds any of them any more, seal the member's keys again (remove it and set them) after .sops.yaml names this identity's recipient",
  );
}

/**
 * Any other refusal of a decrypt: the member, the format it was read as, the recipients it is sealed to, where the age identity
 * came from and (when derived) its recipient, then the refusal itself. Public facts only.
 */
function identityRefused(
  identity: AgeIdentitySource,
  file: string,
  format: string | undefined,
  error: NonNullable<SopsResult["error"]>,
): string {
  const recipients = recipientsOf(file);
  const own = error.publicRecipient ? `, recipient ${error.publicRecipient}` : "";
  const source = identity.source ? `the age identity of ${identity.source}${own}` : `no age identity (looked in ${identity.looked.join(", ") || "the environment"})`;
  return `${path.basename(file)} (read as ${format ?? "its own format"}, sealed to ${recipients.join(", ") || "no age recipient"}) cannot be opened with ${source}: ${error.message}`;
}

/**
 * The refusal of an operation that must decrypt `file` with no age identity selected: it names the recipient the member is
 * sealed to, every place looked, and the one line that fixes it. It carries no value.
 */
function identityMissing(
  repoRoot: string,
  identity: AgeIdentitySource,
  file: string,
): SecretError {
  const recipients = recipientsOf(file);
  const sealedTo = recipients.length ? `, sealed to ${recipients.join(", ")}` : "";
  const places = ["the environment (SOPS_AGE_KEY, SOPS_AGE_KEY_FILE)", ...identity.looked].join(", ");
  return new SecretError(
    `no age identity opens ${path.basename(file)}${sealedTo}; looked in ${places}. ` +
      `Fix: add the line SOPS_AGE_KEY=<the age secret key of that recipient> to ${path.join(repoRoot, ".claude", "secret.env")} (git-ignored), ` +
      "or set SOPS_AGE_KEY_FILE to the absolute path of its key file",
  );
}

/**
 * The recipient set a seal of `file` writes: the caller's `named` set, else the environment's .sops.yaml rule, else the full set
 * the existing member is sealed to, so no rewrite (set, migrate, split, an edit) drops a recipient such as the deploy server's.
 * `ruled` says whether a rule of the app's .sops.yaml matches the file. Refused, as the rule refuses, when none names one.
 */
/** The refusal for a member no creation rule of `.sops.yaml` reaches, naming the path and the way to the per-environment rules. */
function unruledMessage(repoRoot: string, file: string): string {
  const relative = path.relative(repoRoot, file).split(path.sep).join("/");
  const environment = unitOfPath(relative) ?? "<env>/<stack>";
  return `SECRET_SOPS_RULE_MISSING: no creation rule of .sops.yaml matches ${relative} (a rule that ends in .enc$ does not match .enc.yaml), so sops cannot seal it; run starci app secret init --env ${environment}, which writes the per-environment rules`;
}

function sealRecipients(
  repoRoot: string,
  file: string,
  named: string[],
): { recipients: string[]; ruled: boolean } {
  try {
    const rule = configuredRecipients(repoRoot, file);
    if (!sopsFindsRule(repoRoot, file)) throw new SecretError(unruledMessage(repoRoot, file), "SECRET_SOPS_RULE_MISSING");
    return { recipients: named.length ? named : rule, ruled: true };
  } catch (error) {
    const existing = named.length ? named : fs.existsSync(file) ? recipientsOf(file) : [];
    if (existing.length) return { recipients: existing, ruled: false };
    throw error;
  }
}

/**
 * Runs `seal` with a private sops configuration naming only `recipients` when the app's .sops.yaml has no rule for the member
 * (sops refuses a file no rule matches even with --age); the folder is removed after. Public keys only.
 */
function withOwnRule<T>(
  ruled: boolean,
  recipients: string[],
  seal: (config: string | null) => T,
): T {
  if (ruled) return seal(null);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "starci-sops-rule-"));
  try {
    const config = path.join(dir, ".sops.yaml");
    fs.writeFileSync(config, `creation_rules:\n  - age: ${recipients.join(",")}\n`);
    return seal(config);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The default sops seam: the runtime's sops api, which finds the binary on this machine; the age identity is decryptionIdentity's
 * (`host` the harness CLI's secret.env, then sops' keys.txt). `identity` says where the age identity
 * was found (`source`, null when nowhere) and where it was looked for; `requireIdentity(file)` refuses, before any value is
 * read, an operation that must decrypt `file` with no identity.
 */
export function defaultSops(
  env: NodeJS.ProcessEnv = process.env,
  repoRoot: string = invocationDir(),
  platform: NodeJS.Platform | undefined = process.platform,
  tools: SecretToolOverrides | undefined = undefined,
  host: AgeHost | null = null,
): SecretSops {
  const { sops: binary } = publicStorage(() => secretTools(env, tools));
  const local = decryptionIdentity(repoRoot, env, { tools, host, platform });
  const selectedEnv = local.env;
  const identity = { source: local.source, looked: [...local.looked] };
  const invocation = {
    runProgram: tools?.runProgram ?? sopsInvocation.runProgram,
    resolveRealTool: tools?.resolveRealTool ?? sopsInvocation.resolveRealTool,
  };
  const checkIdentity = (file: string): void =>
    publicStorage(() => {
      outsideRepository(repoRoot, file);
      if (fs.existsSync(file)) {
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1)
          throw new Error(
            "the age identity must be an ordinary private file without hard links",
          );
      }
    });
  for (const [name, value] of Object.entries(selectedEnv))
    if (/^SOPS_AGE_KEY_FILE$/i.test(name) && value) {
      if (!path.isAbsolute(value))
        throw new SecretError(
          "SOPS_AGE_KEY_FILE must be an absolute path outside the repository",
        );
      checkIdentity(value);
    }
  // The SOPS_AGE_KEY guard (secret-identity-guard.mts): a dev member whose recipients the selected identity is not one of is refused naming
  // where that identity was read and the recipient expected, before sops runs. The candidates are derived once, public halves only.
  let candidates: IdentityCandidate[] | undefined;
  const requireIdentity = (file: string): void => {
    if (identity.source === null) throw identityMissing(repoRoot, identity, file);
    if (memberEnvironment(file) === null) return;
    candidates ??= identityCandidates(repoRoot, env, { tools, host });
    const mismatch = guardedMismatch(file, candidates);
    if (mismatch !== null) throw Object.assign(new SecretError(mismatch, "SECRET_IDENTITY_MISMATCH"), { identityRefusal: "recipient-mismatch" });
  };
  const refuse = (
    what: string,
    result: SopsResult,
    file?: string,
    format?: string,
  ): SecretError => {
    if (result.error?.identityRefusal === "identity-not-supplied" && file)
      return identityMissing(repoRoot, identity, file);
    if (result.error?.identityRefusal === "recipient-mismatch" && file)
      return identityMismatch(repoRoot, identity, file, result.error.publicRecipient);
    if (result.error?.identityRefusal)
      return Object.assign(new SecretError(file ? identityRefused(identity, file, format, result.error) : result.error.message), {
        identityRefusal: result.error.identityRefusal,
      });
    if (result.error?.code === "SOPS_MISSING")
      return new SecretError(result.error.message);
    return new SecretError(
      `sops could not ${what} (exit ${String(result.status)})`,
    );
  };
  return {
    identity,
    requireIdentity,
    /** Proof that the selected identity opens the member: decrypted in memory and dropped, nothing returned or printed. */
    requireOpens(file: string): void {
      const envelope = envelopeOf(fs.readFileSync(file, "utf8"));
      const classic = envelope.format === "json" && envelope.keys.length === 1 && envelope.keys[0] === "data";
      const type = classic ? "binary" : envelope.format;
      const result = sopsDecrypt(binary, ["decrypt", "--input-type", type, "--output-type", type, file], { env: selectedEnv, cwd: repoRoot, invocation });
      if (result.status !== 0) throw refuse(`open ${path.basename(file)}; is the age identity a recipient of it?`, result, file, type);
    },
    /**
     * The KEY map of a member. A YAML or JSON member decrypts to JSON, so every value comes back byte for byte (a multi-line
     * key, a trailing newline, a carriage return); a legacy dotenv member decrypts to dotenv, whose LF is escaped.
     */
    decrypt(file: string, format: string): Record<string, string> {
      const exact = format === "yaml" || format === "json";
      const result = sopsDecrypt(
        binary,
        ["decrypt", "--input-type", format, "--output-type", exact ? "json" : "dotenv", file],
        { env: selectedEnv, cwd: repoRoot, invocation },
      );
      if (result.status !== 0)
        throw refuse(
          `decrypt ${path.basename(file)}; is the age identity installed?`,
          result,
          file,
          format,
        );
      if (exact) return exactMap(result.stdout);
      const map: Record<string, string> = Object.create(null);
      for (const line of String(result.stdout).split(/\r?\n/u)) {
        if (!line || line.startsWith("#")) continue;
        const match = /^([A-Za-z_]\w*)=(.*)$/u.exec(line);
        if (!match || Object.hasOwn(map, match[1] as string))
          throw new SecretError("sops returned an invalid dotenv document");
        map[match[1] as string] = (match[2] as string).replaceAll(String.raw`\n`, "\n");
      }
      return map;
    },
    decryptTree(file: string): unknown {
      const result = sopsDecrypt(
        binary,
        ["decrypt", "--input-type", "yaml", "--output-type", "json", file],
        { env: selectedEnv, cwd: repoRoot, invocation },
      );
      if (result.status !== 0) throw refuse(`decrypt ${path.basename(file)}; is the age identity installed?`, result, file, "yaml");
      try { return JSON.parse(String(result.stdout)); } // reason: parsed-input boundary, the JSON sops printed
      catch { throw new SecretError("sops returned an invalid JSON document"); }
    },
    /**
     * The ssh key and known_hosts of the deploy custody. A classic sops BINARY envelope (one `data` property) yields the file itself;
     * a JSON envelope under another property name (privateKey, knownHosts, ciPrivateKey) yields the JSON text of its properties,
     * which the stack remote code unwraps by name.
     */
    decryptBinary(file: string): string {
      const envelope = envelopeOf(fs.readFileSync(file, "utf8"));
      const classic =
        envelope.format === "json" &&
        envelope.keys.length === 1 &&
        envelope.keys[0] === "data";
      const types: [string, string] = classic
        ? ["binary", "binary"]
        : [envelope.format, "json"];
      const result = sopsDecrypt(
        binary,
        ["decrypt", "--input-type", types[0], "--output-type", types[1], file],
        { env: selectedEnv, cwd: repoRoot, invocation },
      );
      if (result.status !== 0)
        throw refuse(
          `decrypt ${path.basename(file)}; is the age identity installed?`,
          result,
          file,
          types[0],
        );
      return String(result.stdout);
    },
    /**
     * Wraps member `file` again to the recipients its environment's rule of the app's .sops.yaml names (sops updatekeys): the
     * selected identity opens the data key only, no value is decrypted, nothing is printed.
     */
    updateKeys(file: string): void {
      const result = sopsUpdateKeys(
        binary,
        { file: path.resolve(file), config: path.join(path.resolve(repoRoot), ".sops.yaml"), inputType: isLegacyName(file) ? "dotenv" : "yaml" },
        { env: selectedEnv, cwd: repoRoot, invocation },
      );
      if (result.status !== 0)
        throw refuse(`update the keys of ${path.basename(file)}; is the age identity a recipient of it?`, result, file, isLegacyName(file) ? "dotenv" : "yaml");
    },
    seal(request: SealRequest): string {
      const { recipients, ruled } = publicStorage(() => sealRecipients(repoRoot, request.filenameOverride, request.recipients));
      // Sealing needs only public recipients, so it runs with no identity selected and seals to the whole set (an environment's
      // server key and the owner key both).
      const result = withOwnRule(ruled, recipients, (config) => sopsSeal(
        binary,
        { ...request, recipients, config },
        { env: withoutIdentity(selectedEnv), cwd: repoRoot, invocation },
      ));
      if (result.status !== 0) throw refuse("seal the secret", result);
      return result.stdout as string;
    },
  };
}
