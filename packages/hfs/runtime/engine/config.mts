import fs from 'node:fs';
import path from 'node:path';
import {skillRoot} from './runtime-root.mjs';
import {parseYaml} from './yaml.mjs';
import {isPlainObject as plain} from './plain-object.mjs';
import {invalid,validateRoots} from './invalid-config.mjs';
import type {Bad,RootsBlock} from './invalid-config.mjs';
import {validateSonar} from './sonar-config.mjs';
import type {SonarBlock} from './sonar-config.mjs';
import {validateRelease} from './release-config.mjs';
import type {ReleaseBlock} from './release-config.mjs';
import {validateResources} from './resources-config.mjs';
import type {ResourcesBlock} from './resources-config.mjs';
import { ENV_NAME, connectorSecret } from './secrets.mjs';
export {readDotenv,connectorSecret} from './secrets.mjs';
/** config.yaml `connectors.cloudflare`. */
export interface CloudflareConfig {mode?: string; tunnel?: string | null; credentialsFile?: string | null; tokenEnv?: string; hostname?: string | null; access?: boolean}
/** config.yaml `connectors.telegram`. */
export interface TelegramConfig {enabled?: boolean; botTokenEnv?: string; chatId?: number | string | null; exposeCredentialAsks?: boolean}
/** config.yaml `connectors`. */
export interface ConnectorsBlock {repos?: string[]; gateway?: {port?: number}; cloudflare?: CloudflareConfig; telegram?: TelegramConfig}
/** config.yaml `uat`. */
export interface UatBlock {maxConcurrent?: number | null}
/** config.yaml `specs`. */
export interface SpecsBlock {unit?: boolean; e2e?: boolean}
/** The validated owner config (config.yaml, or the shipped config.example.yaml): every block optional but the root keys. */
export interface OwnerConfig {
  language: string;
  connectors?: ConnectorsBlock | null;
  uat?: UatBlock | null;
  specs?: SpecsBlock | null;
  roots?: RootsBlock | null;
  resources?: ResourcesBlock | null;
  sonar?: SonarBlock | null;
  release?: ReleaseBlock | null;
}

export const configRoot=skillRoot;
/** The owner-facing language when config.yaml `language` is absent — the one default every reader shares (scripts/lib/i18n.mts ownerLanguage). A base-tier value: machine (home.mjs) re-exports it, not the reverse. */
export const DEFAULT_OWNER_LANGUAGE='en';
/**
 * config.yaml `connectors` — the owner's public ask channel (docs/connectors.md). Everything defaults off.
 * Secrets never live here: `tokenEnv`/`botTokenEnv` NAME the environment variable holding the secret
 * (or `<NAME>_FILE` pointing at a custody file); a value that is not an env var name is refused, so a
 * pasted token fails closed instead of landing in a plain-text file.
 */
const CLOUDFLARE_MODES=['off','quick','named'];
/** The serve-ask port band, both ends included (scripts/kernel/ask-server.mjs scans [first..last]); the gateway stays outside it. */
export const ASK_PORT_BAND: readonly [number, number]=[6969,7069];
/** The settings of config.yaml `connectors.cloudflare` once defaults are filled in. */
export interface CloudflareSettings {mode: string; tunnel: string | null; credentialsFile: string | null; tokenEnv: string; hostname: string | null; access: boolean}
/** The settings of config.yaml `connectors.telegram` once defaults are filled in. */
export interface TelegramSettings {enabled: boolean; botTokenEnv: string; chatId: string | number | null; exposeCredentialAsks: boolean}
/** The normalized cloudflare connector: the secrets' presence and the derived auth and public base. */
export interface CloudflareState extends CloudflareSettings {tokenPresent: boolean; credentialsPresent: boolean; auth: 'credentials-file' | 'token' | null; publicBase: string | null}
/** The normalized telegram connector. */
export interface TelegramState extends TelegramSettings {chatId: string | null; botTokenPresent: boolean; configured: boolean}
/** The normalized `connectors` block. */
export interface ConnectorsConfig {repos: string[]; gateway: {port: number}; cloudflare: CloudflareState; telegram: TelegramState; warnings: string[]}
export const CONNECTOR_DEFAULTS: Readonly<{repos: string[]; gateway: {port: number}; cloudflare: CloudflareSettings; telegram: TelegramSettings}>=Object.freeze({
  repos:[],
  gateway:{port:7070},
  cloudflare:{mode:'off',tunnel:null,credentialsFile:null,tokenEnv:'CLOUDFLARE_TUNNEL_TOKEN',hostname:null,access:false},
  telegram:{enabled:false,botTokenEnv:'TELEGRAM_BOT_TOKEN',chatId:null,exposeCredentialAsks:false},
});
const HOSTNAME=/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const TUNNEL_REF=/^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const CHAT_ID=/^(?:-?\d{1,20}|@[A-Za-z]\w{4,31})$/;
const SECRET_KEYS=new Set(['token','tunnelToken','botToken','secret','apiToken','password']);
function closedConnectorShape(bad: Bad,node: unknown,where: string,keys: readonly string[]): asserts node is Record<string, unknown>{
  if(!plain(node))bad(`.${where} must be a mapping.`);
  for(const key of Object.keys(node)){
    if(SECRET_KEYS.has(key))bad(`.${where}.${key}: secrets never live in config.yaml — set the environment variable the *Env key names instead.`);
    if(!keys.includes(key))bad(`.${where} has unknown key ${key} (allowed: ${keys.join(', ')}).`);
  }
}
const connectorEnvName=(bad: Bad,where: string,value: unknown): void=>{if(value!==undefined&&(typeof value!=='string'||!ENV_NAME.test(value)))bad(`.${where} must name an environment variable (UPPER_SNAKE), never hold the secret itself.`);};
const validateCloudflareMode=(cf: Record<string, unknown>,bad: Bad): void=>{if(cf.mode!==undefined&&(typeof cf.mode!=='string'||!CLOUDFLARE_MODES.includes(cf.mode)))bad(`.cloudflare.mode must be one of ${CLOUDFLARE_MODES.join(' | ')}.`);};
const validateCloudflareDetails=(cf: Record<string, unknown>,bad: Bad): void=>{
  if(cf.hostname!==undefined&&cf.hostname!==null&&(typeof cf.hostname!=='string'||!HOSTNAME.test(cf.hostname)))bad('.cloudflare.hostname must be a bare hostname (no scheme, no path) or null.');
  if(cf.access!==undefined&&typeof cf.access!=='boolean')bad('.cloudflare.access must be true or false.');
  if(cf.tunnel!==undefined&&cf.tunnel!==null&&(typeof cf.tunnel!=='string'||!TUNNEL_REF.test(cf.tunnel)))bad('.cloudflare.tunnel must be the named tunnel UUID (or name) or null.');
  if(cf.credentialsFile!==undefined&&cf.credentialsFile!==null&&(typeof cf.credentialsFile!=='string'||!cf.credentialsFile.trim()))bad('.cloudflare.credentialsFile must be the tunnel credentials JSON path or null.');
};
const validateCloudflareModeConstraints=(cf: Record<string, unknown>,bad: Bad): void=>{if(cf.credentialsFile&&!cf.tunnel){bad('.cloudflare.credentialsFile needs cloudflare.tunnel (the tunnel UUID the credentials belong to).');}if(cf.mode==='named'&&!cf.hostname){bad('.cloudflare.mode named needs cloudflare.hostname (the public hostname routed to the gateway).');}if(cf.mode==='quick'&&(cf.tunnel||cf.credentialsFile)){bad('.cloudflare.mode quick runs no named tunnel; tunnel/credentialsFile are for mode named.');}if(cf.mode==='quick'&&cf.hostname){bad('.cloudflare.mode quick gets a random trycloudflare.com hostname; set hostname only for mode named.');}};
const validateCloudflareConnector=(cf: unknown): void=>{
  const bad: Bad=invalid('connectors');
  closedConnectorShape(bad,cf,'cloudflare',['mode','tunnel','credentialsFile','tokenEnv','hostname','access']);
  validateCloudflareMode(cf,bad);
  connectorEnvName(bad,'cloudflare.tokenEnv',cf.tokenEnv);
  validateCloudflareDetails(cf,bad);
  validateCloudflareModeConstraints(cf,bad);
};
const validateTelegramConnector=(tg: unknown): void=>{
  const bad: Bad=invalid('connectors');
  closedConnectorShape(bad,tg,'telegram',['enabled','botTokenEnv','chatId','exposeCredentialAsks']);
  if(tg.enabled!==undefined&&typeof tg.enabled!=='boolean')bad('.telegram.enabled must be true or false.');
  connectorEnvName(bad,'telegram.botTokenEnv',tg.botTokenEnv);
  if(tg.chatId!==undefined&&tg.chatId!==null&&!((Number.isSafeInteger(tg.chatId))||(typeof tg.chatId==='string'&&CHAT_ID.test(tg.chatId))))
    bad('.telegram.chatId must be a numeric chat id, an @channel name, or null.');
  if(tg.exposeCredentialAsks!==undefined&&typeof tg.exposeCredentialAsks!=='boolean')bad('.telegram.exposeCredentialAsks must be true or false.');
  if(tg.enabled===true&&(tg.chatId===undefined||tg.chatId===null))bad('.telegram.enabled needs telegram.chatId.');
};
function validateConnectors(connectors: unknown): void{
  if(connectors===null)return;
  const bad: Bad=invalid('connectors');
  if(!plain(connectors))bad(' must be {repos?, gateway?, cloudflare?, telegram?} or null.');
  closedConnectorShape(bad,connectors,'',['repos','gateway','cloudflare','telegram']);
  if(connectors.repos!==undefined&&(!Array.isArray(connectors.repos)||connectors.repos.some(repo=>typeof repo!=='string'||!repo.trim())))bad('.repos must be a list of repository paths.');
  if(connectors.gateway!==undefined){
    closedConnectorShape(bad,connectors.gateway,'gateway',['port']);
    const port=connectors.gateway.port;
    if(port!==undefined&&(typeof port!=='number'||!Number.isInteger(port)||port<1024||port>65535||(port>=ASK_PORT_BAND[0]&&port<=ASK_PORT_BAND[1])))
      bad(`.gateway.port must be an integer port in 1024..65535 outside the serve-ask band ${ASK_PORT_BAND.join('..')}.`);
  }
  if(connectors.cloudflare!==undefined)validateCloudflareConnector(connectors.cloudflare);
  if(connectors.telegram!==undefined)validateTelegramConnector(connectors.telegram);
}
/**
 * The normalized `connectors` block: defaults filled in, the secrets' PRESENCE (booleans, never values),
 * whether each connector is ready to run, and the owner-facing warnings the security posture earns.
 */
const connectorWarnings=(cloudflare: CloudflareState,telegram: TelegramState): string[]=>{
  const warnings: string[]=[];
  if(cloudflare.mode==='quick')warnings.push('cloudflare.mode quick: the ask link is public and unauthenticated — anyone holding the URL can open and answer the form; the hostname changes on every restart.');
  if(cloudflare.mode==='named'&&!cloudflare.access)warnings.push(`cloudflare.access is false: ${cloudflare.hostname} is not fronted by Cloudflare Access, so the nonce URL is the only credential.`);
  if(cloudflare.auth==='credentials-file'&&!cloudflare.credentialsPresent)warnings.push(`cloudflare.credentialsFile ${cloudflare.credentialsFile} does not exist.`);
  if(cloudflare.auth==='token'&&!cloudflare.tokenPresent)warnings.push(`cloudflare.mode named: the tunnel token is not set — export ${cloudflare.tokenEnv} (or ${cloudflare.tokenEnv}_FILE).`);
  if(telegram.enabled&&!telegram.botTokenPresent)warnings.push(`telegram.enabled: the bot token is not set — export ${telegram.botTokenEnv} (or ${telegram.botTokenEnv}_FILE).`);
  if(telegram.exposeCredentialAsks)warnings.push('telegram.exposeCredentialAsks is true: credential asks are posted as public links; Telegram cloud chats are not end-to-end encrypted.');
  return warnings;
};
export function connectorsConfig(config: OwnerConfig | null | undefined=loadConfig(),env: NodeJS.ProcessEnv=process.env,root: string=configRoot): ConnectorsConfig{
  validateConfig(config);
  const raw: ConnectorsBlock=plain(config?.connectors)?config.connectors:{},d=CONNECTOR_DEFAULTS;
  const cloudflare: CloudflareState={...d.cloudflare,...raw.cloudflare,tokenPresent:false,credentialsPresent:false,auth:null,publicBase:null};
  const telegram: TelegramState={...d.telegram,...raw.telegram,chatId:null,botTokenPresent:false,configured:false};
  const chatId=raw.telegram?.chatId??d.telegram.chatId;
  if(cloudflare.credentialsFile)cloudflare.credentialsFile=path.resolve(root,cloudflare.credentialsFile.replace(/^~(?=[\\/])/,env.USERPROFILE??env.HOME??'~'));
  cloudflare.tokenPresent=connectorSecret(cloudflare.tokenEnv,env)!==null;
  cloudflare.credentialsPresent=Boolean(cloudflare.credentialsFile&&fs.existsSync(cloudflare.credentialsFile));
  const namedAuth=cloudflare.credentialsFile?'credentials-file':'token';
  cloudflare.auth=cloudflare.mode==='named'?namedAuth:null;
  cloudflare.publicBase=cloudflare.mode==='named'?`https://${cloudflare.hostname}`:null;
  telegram.chatId=chatId===null?null:String(chatId);
  telegram.botTokenPresent=connectorSecret(telegram.botTokenEnv,env)!==null;
  telegram.configured=telegram.enabled===true&&telegram.chatId!==null&&telegram.botTokenPresent;
  return {repos:[...(raw.repos??d.repos)],gateway:{...d.gateway,...raw.gateway},cloudflare,telegram,warnings:connectorWarnings(cloudflare,telegram)};
}
/**
 * config.yaml `uat` — the machine-wide UAT ceiling: at most `maxConcurrent` UAT runs (browsers, players,
 * the apps they drive) execute at once on this host; the rest queue for a slot (scripts/uat/uat-slots.mjs).
 */
export const UAT_DEFAULTS=Object.freeze({maxConcurrent:10});
function validateUat(uat: unknown): void{
  if(uat===null)return;
  const bad: Bad=invalid('uat');
  if(!plain(uat))bad(' must be {maxConcurrent?} or null.');
  for(const key of Object.keys(uat))if(!['maxConcurrent'].includes(key))bad(` has unknown key ${key} (allowed: ${['maxConcurrent'].join(', ')}).`);
  if(uat.maxConcurrent!==undefined&&uat.maxConcurrent!==null&&!(typeof uat.maxConcurrent==='number'&&Number.isInteger(uat.maxConcurrent)&&uat.maxConcurrent>=1))bad('.maxConcurrent must be a positive integer (default 10) or null.');
}
/** The owner's UAT concurrency settings: {maxConcurrent, source}. An absent or null block is the default. */
export function uatSettings(config: {uat?: UatBlock | null} | null | undefined=loadConfig()): {maxConcurrent: number; source: 'uat' | 'default'}{
  if(config?.uat!==undefined)validateUat(config.uat);
  const value=plain(config?.uat)?config.uat.maxConcurrent:null;
  return typeof value==='number'&&Number.isInteger(value)?{maxConcurrent:value,source:'uat'}:{maxConcurrent:UAT_DEFAULTS.maxConcurrent,source:'default'};
}
const SPEC_FAMILIES=Object.freeze(['unit','e2e'] as const);
const ACTIVE_KEYS=new Set(['language','connectors','uat','specs','roots','resources','sonar','release']);
// Old installations have these keys in their private config. Ignore them without rewriting the file.
const RETIRED_KEYS=new Set(['model','effort','models','allocation','kernel','budgets','supervisor','parallel','delegation','asks','reconciler','debugLoop','orca','launchTrust','retention']);

export function validateConfig(config: unknown): OwnerConfig {
  if(!plain(config)||Object.keys(config).some(key=>!ACTIVE_KEYS.has(key)&&!RETIRED_KEYS.has(key))||
    typeof config.language!=='string'||!/^[a-z]{2,3}(?:-[A-Za-z0-9]+)*$/.test(config.language))
    throw new Error('Invalid config.yaml: expected language and known configuration keys.');
  if(config.connectors!==undefined)validateConnectors(config.connectors);
  if(config.uat!==undefined)validateUat(config.uat);
  if(config.roots!==undefined)validateRoots(config.roots);
  if(config.resources!==undefined)validateResources(config.resources);
  if(config.sonar!==undefined)validateSonar(config.sonar);
  if(config.release!==undefined)validateRelease(config.release);
  const specs=config.specs;
  if(specs!==undefined&&specs!==null&&(!plain(specs)||Object.entries(specs).some(([key,value])=>!['unit','e2e'].includes(key)||typeof value!=='boolean')))
    throw new Error('Invalid config.yaml: specs must contain only unit and e2e booleans.');
  return {language:config.language,...Object.fromEntries(Object.entries(config).filter(([key])=>ACTIVE_KEYS.has(key)))};
}

/** The variable that confines the owner's `config.yaml` to a directory tree: set, an owner file is read only from under that directory (e2e/setup/isolated-temp.mjs points it at a spec's own temp root). */
const OWNER_CONFIG_WITHIN_ENV='STARCI_OWNER_CONFIG_WITHIN';
const foldPath=(p: string): string=>process.platform==='win32'?path.resolve(p).toLowerCase():path.resolve(p);
/**
 * Whether the owner's `config.yaml` under `root` is visible to this process. Unconfined (the variable unset) every owner file is visible; confined, only the files under the named
 * directory, where a fixture wrote them, so the checkout's live file (roots.temp) never decides a result and a lane clone, the release host and a
 * clean checkout run the same suite. The engine knows nothing of why a caller confines it: the spec preload sets the variable.
 */
const ownerFileVisible=(root: string,env: NodeJS.ProcessEnv=process.env): boolean=>{
  const within=env[OWNER_CONFIG_WITHIN_ENV];
  if(!within)return true;
  const rel=path.relative(foldPath(within),foldPath(root));
  return !rel.startsWith('..')&&!path.isAbsolute(rel);
};
/** The validated config one yaml file holds, or null when the file is absent. */
const readYamlConfig=(root: string,name: string): OwnerConfig | null=>{const yaml=path.join(root,name);return fs.existsSync(yaml)?validateConfig(parseYaml(fs.readFileSync(yaml,'utf8'))):null;};
function readExample(root: string=configRoot): OwnerConfig{const example=readYamlConfig(root,'config.example.yaml');if(example!==null){return example;}throw new Error('Missing config.example.yaml');}
/**
 * The owner config reader: `config.yaml` is the per-project file (gitignored,
 * seeded verbatim from `config.example.yaml` by the installer — comments and
 * all). Returns the validated owner config, or null when that file does not
 * exist; falling back to the example's defaults is `loadConfig`.
 */
function readOwnerConfig(root: string=configRoot): OwnerConfig | null{return ownerFileVisible(root)?readYamlConfig(root,'config.yaml'):null;}
/** What inspectOwnerConfig reports: the validated config, an absent file, an unreadable one, or the raw parse of a file that fails the closed schema. */
export type InspectedConfig=
  | {file: string; config: OwnerConfig; error: null; invalid: null}
  | {file: string; config: null; error: string | null; invalid: null}
  | {file: string; config: unknown; error: null; invalid: string};
export function inspectOwnerConfig(root: string=configRoot): InspectedConfig{
  const file=path.join(root,'config.yaml');
  if(!ownerFileVisible(root)||!fs.existsSync(file))return {file,config:null,error:null,invalid:null};
  let parsed: unknown;
  try{parsed=parseYaml(fs.readFileSync(file,'utf8'))??null;}
  catch(error){return {file,config:null,error:`config.yaml unparsable: ${(error as Error).message}`,invalid:null};}
  try{return {file,config:validateConfig(parsed),error:null,invalid:null};}
  catch(error){return {file,config:parsed,error:null,invalid:(error as Error).message};}
}
export const SPEC_DEFAULTS=Object.freeze({unit:true,e2e:false});
export function specsSettings(config?: {specs?: SpecsBlock | null} | null): {unit: boolean; e2e: boolean}{const specs: SpecsBlock=plain(config?.specs)?config.specs:{};return Object.fromEntries(SPEC_FAMILIES.map(key=>[key,typeof specs[key]==='boolean'?specs[key]:SPEC_DEFAULTS[key]])) as {unit: boolean; e2e: boolean};}
export function loadConfig(root: string=configRoot): OwnerConfig{
  return readOwnerConfig(root)??readExample(root);
}
