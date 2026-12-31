import { composeEntries } from '../../lib/compose-values.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { lsFiles } from '../../api/git/ls-files.mjs';
import {parseYaml} from '../../../engine/yaml.mjs';
import { validateAgainstSchema } from '../../lib/json-schema.mjs';
import { DECLARATION_SCHEMA } from '../../lib/stack-declaration.mjs';
import { PROVISION_OPERATION_SCHEMA_REF, provisionOperationSchema } from '../../lib/provision-operation-schema.mjs';
import {slash} from '../../lib/path-key.mjs';
import { envelopeOf } from '../secret/secret-document.mjs';
import { creationRulesOf, expectedRecipients, firstRuleFor, memberProbe, policyAppOf, recipientPolicy, serverRecipientOf } from '../../lib/sops-recipients.mjs';
import { isInside, walkFiles } from '../../lib/walk.mjs';
import { RESERVED_STACK_FOLDERS } from '../rules/stack/stacks.mjs';
import { declaredUnits, ENVIRONMENT_LEVELS, isUnitId, UNIT_ENTRIES, undeclaredEnvironmentKeys, undeclaredStackMessage } from '../../lib/stack-units.mjs';
import { composeIncludePaths, swarmInventoryIssues, swarmModelIssues } from '../../lib/swarm-stack.mjs';
import { swarmHardeningIssues } from '../rules/stack/stacks-swarm.mjs';
import { ingressIssues } from '../rules/stack/stacks-ingress.mjs';
import { monitoringIssues } from '../rules/stack/stacks-monitoring.mjs';
import { sharedServiceIssues } from '../rules/stack/stacks-shared-services.mjs';
import { backingIssues } from '../rules/stack/stacks-backing.mjs';
import { releaseBackupIssues, scheduleIssues } from '../rules/stack/stacks-release.mjs';
import { stacksDeploymentContexts } from '../rules/stack/stacks-runtime.mjs';
import { readJson } from '../rules/read.mjs';
import { applicationStackFindings, custodyDirectory } from '../check/starcistacks-runtime.mjs';

// reason: the stacks manifest, rendered deployment model, schema and HFS declaration are parsed from disk; this gate validates them structurally.
type Parsed = any;

/** One refusal the gate collects before it builds a result. */
export interface GateError { code: string; path: string; message: string }
/** One finding of the tracked-evidence gate. */
export type GateFinding = { code: string; level: 'error'; path: string; message: string };
/** The collector every check reports through. */
type Add = (code: string, at: string, message: string) => void;
/** One schema violation. */
interface SchemaIssue { path: string; message: string }

/** What `checkApplicationStacks` returns: the static conformance verdict and every error. */
export interface StacksCheckResult {
  schema: string; ok: boolean; environment: unknown; manifest: string; deploymentModel: string; errors: GateError[]; limitations: string[];
}

const RESULT='starci/application-stacks-check';
const STACKS_DIR='.starcistacks';
const MAX_INPUT_BYTES=4*1024*1024;
const RUNBOOK_COMMANDS=['prepare','doctor','up','status','logs','down','verification'];
const PLAINTEXT_SECRET_PATTERN=/\.(key|pem|p12|pfx)$/i;
const inside=(root: string,target: string): boolean=>isInside(path.resolve(root),path.resolve(target));
const object=(value: Parsed): Parsed=>value&&typeof value==='object'&&!Array.isArray(value);
const sensitive=/pass(word)?|secret|token|credential|private[_-]?key|api[_-]?key/i;
const nonempty=(value: unknown): boolean=>typeof value==='string'&&Boolean(value.trim());
const manifestSchema=parseYaml(fs.readFileSync(new URL('../../../modules/schemas/application-stacks.schema.yaml',import.meta.url),'utf8'));
/** A declared sealed member, or key of one, that the environment has not sealed (yet). */
const SEALED_MEMBER_MISSING='STACKS_SEALED_MEMBER_MISSING';
const HARDENING_CODES=new Set([SEALED_MEMBER_MISSING,
  'STACKS_SECRET_NOT_EXTERNAL','STACKS_SECRET_UNVERSIONED','STACKS_SECRET_ENV_LITERAL','STACKS_PORT_PUBLISHED',
  'STACKS_INGRESS_INVALID',
  'STACKS_SERVICE_POLICY_MISSING',
  'STACKS_RELEASE_UNDECLARED','BACKUP_UNDECLARED','BACKUP_PROOF_MISSING','STACKS_MODEL_UNAVAILABLE',
  'HFS_SCHEDULE_UNDECLARED',
  'STACKS_BACKING_UNDECLARED_STORE',
]);

function regular(file: string,{root=null}: {root?: string|null}={}): boolean{
  try{
    const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink())return false;
    return !root||inside(root,fs.realpathSync(file));
  }catch{return false;}
}
function directory(file: string): boolean{try{return fs.lstatSync(file).isDirectory()&&!fs.lstatSync(file).isSymbolicLink();}catch{return false;}}
function safeAncestors(root: string,target: string): boolean{
  if(!inside(root,target))return false;
  let cursor=path.resolve(target),base=path.resolve(root);
  while(cursor!==base){
    if(fs.existsSync(cursor)&&fs.lstatSync(cursor).isSymbolicLink())return false;
    cursor=path.dirname(cursor);
  }
  return true;
}
function resolvedPath(base: string,relative: Parsed): string|null{
  if(!nonempty(relative)||path.isAbsolute(relative)||String(relative).split(/[\\/]/).includes('..'))return null;
  const target=path.resolve(base,String(relative));return inside(base,target)&&safeAncestors(base,target)?target:null;
}

function validateSchema(value: Parsed): SchemaIssue[]{
  const errors: SchemaIssue[]=[],isObject=(value: unknown): boolean=>value!==null&&typeof value==='object'&&!Array.isArray(value),resolve=(ref: string): Parsed=>ref.slice(2).split('/').reduce((node: Parsed,key: string)=>node?.[key],manifestSchema);
  const typeOk=(node: Parsed,type: Parsed): boolean=>{
    if(type==='object')return isObject(node);
    if(type==='array')return Array.isArray(node);
    if(type==='integer')return Number.isInteger(node);
    if(type)return typeof node===type;
    return true;
  };
  const checkString=(node: string,shape: Parsed,at: string): void=>{
    if(shape.minLength&&node.length<shape.minLength)errors.push({path:at,message:'string too short'});
    if(shape.pattern&&!new RegExp(shape.pattern,'u').test(node))errors.push({path:at,message:'pattern mismatch'});
  };
  const checkNumber=(node: number,shape: Parsed,at: string): void=>{
    if(shape.minimum!==undefined&&node<shape.minimum)errors.push({path:at,message:'number below minimum'});
    if(shape.maximum!==undefined&&node>shape.maximum)errors.push({path:at,message:'number above maximum'});
  };
  const checkObject=(node: Parsed,shape: Parsed,at: string): void=>{
    if(shape.minProperties&&Object.keys(node).length<shape.minProperties)errors.push({path:at,message:'object has too few properties'});
    for(const key of shape.required??[])if(!Object.hasOwn(node,key))errors.push({path:at,message:`missing ${key}`});
    if(shape.propertyNames?.pattern)for(const key of Object.keys(node))if(!new RegExp(shape.propertyNames.pattern,'u').test(key))errors.push({path:`${at}/${key}`,message:'key pattern mismatch'});
    for(const [key,child] of Object.entries(node)){
      if(Object.hasOwn(shape.properties??{},key))check(child,shape.properties[key],`${at}/${key}`);
      else if(shape.additionalProperties===false)errors.push({path:`${at}/${key}`,message:'unknown field'});
      else if(isObject(shape.additionalProperties))check(child,shape.additionalProperties,`${at}/${key}`);
    }
  };
  const checkAlternatives=(node: Parsed,shape: Parsed,at: string,check: (node: Parsed,shape: Parsed,at: string)=>void): void=>{
    const matched=shape.anyOf.some((option: Parsed)=>{
      const start=errors.length;check(node,option,at);
      if(errors.length===start)return true;
      errors.splice(start);return false;
    });
    if(!matched)errors.push({path:at,message:'matches none of the allowed shapes'});
  };
  const checkArray=(node: Parsed[],shape: Parsed,at: string,check: (node: Parsed,shape: Parsed,at: string)=>void): void=>{
    if(shape.minItems&&node.length<shape.minItems)errors.push({path:at,message:'array too short'});
    node.forEach((item: Parsed,index: number)=>shape.items&&check(item,shape.items,`${at}/${index}`));
  };
  // The operations block refers to its own schema file: its owner's composed schema validates it, as the provision target owner does.
  const checkOperations=(node: Parsed,at: string): void=>{
    for(const error of validateAgainstSchema(node,provisionOperationSchema()))errors.push({path:at,message:error});
  };
  const check=(node: Parsed,shape: Parsed,at: string): void=>{
    if(shape?.$ref===PROVISION_OPERATION_SCHEMA_REF)return checkOperations(node,at);
    if(shape?.$ref&&!shape.$ref.startsWith('#/')){errors.push({path:at,message:`unresolved schema reference ${shape.$ref}`});return;}
    if(shape?.$ref)return check(node,resolve(shape.$ref),at);
    if(Array.isArray(shape?.anyOf)){
      checkAlternatives(node,shape,at,check);
      return;
    }
    const typed=typeOk(node,shape?.type);
    if(!typed){errors.push({path:at,message:`expected ${shape.type}`});return;}
    if(Object.hasOwn(shape??{},'const')&&node!==shape.const)errors.push({path:at,message:'const mismatch'});
    if(Array.isArray(shape?.enum)&&!shape.enum.includes(node))errors.push({path:at,message:'value outside enum'});
    if(typeof node==='string')checkString(node,shape,at);
    if(typeof node==='number')checkNumber(node,shape,at);
    if(Array.isArray(node)){
      checkArray(node,shape,at,check);
      return;
    }
    if(!isObject(node))return;
    checkObject(node,shape,at);
  };check(value,manifestSchema,'$');return errors;
}
const unresolved=(value: unknown): boolean=>typeof value==='string'&&/(^|[^$])\$\{/.test(value);
const serviceUnresolved=(service: Parsed): boolean=>{
  const build=object(service?.build)?service.build:{context:service?.build};
  const values: unknown[]=[service?.image,build.context,build.dockerfile,...(Array.isArray(service?.ports)?service.ports:[])];
  for(const volume of Array.isArray(service?.volumes)?service.volumes:[])values.push(object(volume)?volume.source:String(volume).split(':')[0]);
  for(const [key,value] of composeEntries(service?.environment, { isMapping: object }))if(!sensitive.test(key))values.push(value);
  return values.some(unresolved);
};
function unresolvedCompose(model: Parsed): boolean{
  for(const service of Object.values(object(model?.services)?model.services:{})){
    if(serviceUnresolved(service))return true;
  }
  return Object.values(object(model?.secrets)?model.secrets:{}).some((item: Parsed)=>unresolved(item?.file));
}
function sopsEnvelope(file: string): boolean{
  // Recognizes both the YAML/JSON envelope (a "sops" object) and the flattened dotenv envelope SOPS
  // emits for a .env member (sops_lastmodified=, sops_mac=, sops_age__list_0__map_enc=, ...).
  try{
    if(fs.statSync(file).size>MAX_INPUT_BYTES)return false;
    const text=fs.readFileSync(file,'utf8');
    return (/(?:(?:^|\n)sops:|["']sops["']\s*:|(?:^|\n)sops_[a-z0-9_]+=)/.test(text))&&/ENC\[AES256_GCM,data:/.test(text);
  }catch{return false;}
}

function gitTrackedSet(root: string): Set<string>|null{
  try{
    const result=lsFiles(['--',STACKS_DIR],{dir:root,timeout:5000});
    if(result.error||result.status!==0||typeof result.stdout!=='string')return null;
    return new Set(result.stdout.split(/\r?\n/).filter(Boolean).map(slash));
  }catch{return null;}
}
function composeLike(file: string): boolean{
  try{
    if(fs.statSync(file).size>MAX_INPUT_BYTES)return false;
    const doc=parseYaml(fs.readFileSync(file,'utf8'));
    return object(doc)&&(object(doc.services)||Array.isArray(doc.include));
  }catch{return false;}
}
function reachableComposeFiles(envDir: string,entries: string[]): Set<string>{
  const reachable=new Set<string>(),queue=[...entries];
  while(queue.length){
    const relative=queue.shift(),target=resolvedPath(envDir,relative);
    if(!target||reachable.has(target))continue;
    reachable.add(target);
    if(!regular(target,{root:envDir}))continue;
    let doc=null;try{doc=parseYaml(fs.readFileSync(target,'utf8'));}catch{continue;}
    for(const include of composeIncludePaths(doc??{}).paths)
      queue.push(path.isAbsolute(include)?include:slash(path.join(path.relative(envDir,path.dirname(target)),include)));
  }
  return reachable;
}
function scanForUndeclaredCompose(root: string,envDir: string,reachable: Set<string>,add: Add,at: string): void{
  const infra=path.join(envDir,'infra');
  if(!directory(infra))return;
  const stack=[infra];
  while(stack.length){
    const dir=stack.pop() as string;
    let entries: fs.Dirent[]=[];try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch{continue;}
    for(const entry of entries){
      const full=path.join(dir,entry.name);
      if(entry.isSymbolicLink())continue;
      if(entry.isDirectory()){stack.push(full);continue;}
      if(!/\.ya?ml$/i.test(entry.name)||reachable.has(full)||!composeLike(full))continue;
      add('STACKS_UNDECLARED_COMPOSE',at,`${slash(path.relative(root,full))} is a Compose-shaped file under infra/ that is not declared or reachable from composeFiles; the composeFiles list must be the complete list for this environment`);
    }
  }
}

const loadInputs=({manifestFile,deploymentModelFile,errors,add}: {manifestFile: string; deploymentModelFile: string; errors: GateError[]; add: Add}): {manifest: Parsed; model: Parsed}=>{
  const input: {manifest: Parsed; model: Parsed}={manifest:{},model:{}};
  try{if(!errors.some(item=>['manifest-unavailable','input-too-large'].includes(item.code)&&item.path===`${STACKS_DIR}/application-stacks.yaml`))input.manifest=parseYaml(fs.readFileSync(manifestFile,'utf8'));}
  catch{add('manifest-invalid',`${STACKS_DIR}/application-stacks.yaml`,'manifest YAML could not be parsed');}
  try{if(!errors.some(item=>['deployment-model-unavailable','input-too-large'].includes(item.code)&&item.path==='deploymentModelFile')){
    const text=fs.readFileSync(deploymentModelFile,'utf8');try{input.model=JSON.parse(text);}catch{input.model=parseYaml(text);}
  }}catch{add('deployment-model-invalid','deploymentModelFile','rendered deployment JSON or YAML could not be parsed');}
  if(!object(input.manifest))input.manifest={};
  if(!object(input.model))input.model={};
  return input;
};
/** A placeholder stack folder: it holds only `.gitkeep` (a stack planned in this environment, nothing declared yet); never a finding. */
const placeholderDirectory=(dir: string): boolean=>{
  let entries: fs.Dirent[]=[];try{entries=fs.readdirSync(dir,{withFileTypes:true});}catch{return false;}
  return entries.length>0&&entries.every(entry=>entry.isFile()&&!entry.isSymbolicLink()&&entry.name==='.gitkeep');
};
// The tree is two levels (stack-units.mts): .starcistacks/<env>/<stack>/ with <env> one of dev, staging, prod. Any other folder that is no reserved one is
// refused; a stack folder no unit declares is undeclared unless it is a placeholder.
const checkStackEntry=(entry: fs.Dirent,environmentNames: Set<string>,add: Add,{stacksRoot}: {stacksRoot: string}): void=>{
  if(!entry.isDirectory()||entry.isSymbolicLink())return;
  if(entry.name==='tmp'){add('STACKS_SCRATCH_IN_CANONICAL',`${STACKS_DIR}/tmp`,'scratch belongs in the OS temp directory, not a tracked .starcistacks/tmp');return;}
  if(entry.name==='k8s')return;
  if(RESERVED_STACK_FOLDERS.has(entry.name))return; // the service image folders and the shared seed level (rules/stacks.mts): reserved, never an environment
  const levelDir=path.join(stacksRoot,entry.name);
  if(!(ENVIRONMENT_LEVELS as readonly string[]).includes(entry.name)){add('STACKS_UNDECLARED_ENVIRONMENT',`${STACKS_DIR}/${entry.name}`,undeclaredStackMessage(`${STACKS_DIR}/${entry.name}/`));return;}
  let stacks: fs.Dirent[]=[];try{stacks=fs.readdirSync(levelDir,{withFileTypes:true});}catch{/* an unreadable path is reported by the rule that requires it */}
  for(const stack of stacks){
    const at=`${STACKS_DIR}/${entry.name}/${stack.name}`;
    if(UNIT_ENTRIES.has(stack.name)){add('STACKS_UNDECLARED_ENVIRONMENT',at,undeclaredStackMessage(at));continue;}
    if(!stack.isDirectory()||stack.isSymbolicLink()){add('STACKS_UNDECLARED_ENVIRONMENT',at,`${at} is no stack folder; .starcistacks/${entry.name}/ holds stack folders only`);continue;}
    const unit=`${entry.name}/${stack.name}`,full=path.join(levelDir,stack.name);
    if(environmentNames.has(unit)||placeholderDirectory(full)||custodyDirectory(full))continue;
    add('STACKS_UNDECLARED_ENVIRONMENT',at,`${unit} is not a unit the declaration admits (environments.${unit}); declare it, keep only a .gitkeep there while it is planned, or remove the folder`);
  }
};
const checkDeclaredEnvironmentDirs=(stacksRoot: string,environmentNames: Set<string>,add: Add): void=>{
  for(const name of environmentNames)if(isUnitId(name)&&!directory(path.join(stacksRoot,name)))add('environment-directory-missing',`${STACKS_DIR}/${name}`,`declared unit ${name} has no directory`);
};
const checkStacksTree=({stacksRoot,manifest,environmentNames,add}: {stacksRoot: string; manifest: Parsed; environmentNames: Set<string>; add: Add}): void=>{
  if(!directory(stacksRoot))return;
  let entries: fs.Dirent[]=[];try{entries=fs.readdirSync(stacksRoot,{withFileTypes:true});}catch{/* an unreadable path is reported by the rule that requires it */}
  for(const entry of entries)checkStackEntry(entry,environmentNames,add,{stacksRoot});
  checkDeclaredEnvironmentDirs(stacksRoot,environmentNames,add);
  const k8sDir=path.join(stacksRoot,'k8s'),k8sExists=directory(k8sDir);
  if(manifest.k8s?.status==='supported'&&!k8sExists)add('k8s-directory-missing',`${STACKS_DIR}/k8s`,'k8s.status is supported but .starcistacks/k8s is missing');
  if(manifest.k8s?.status==='deferred'&&k8sExists)add('k8s-directory-unexpected',`${STACKS_DIR}/k8s`,'k8s.status is deferred, so a .starcistacks/k8s directory contradicts the declaration');
};
const checkComposeFiles=({spec,environment,envDir,root,add}: {spec: Parsed; environment: unknown; envDir: string; root: string; add: Add}): void=>{
  const composeFiles=Array.isArray(spec.composeFiles)?spec.composeFiles:[];
  if(!composeFiles.length)add('compose-files-empty',`environments.${environment}.composeFiles`,'declare at least one environment-relative Compose source file');
  const safeComposeFiles: string[]=[];
  for(const [index,relative] of composeFiles.entries()){
    const target=resolvedPath(envDir,relative);
    if(!target||!regular(target,{root:envDir}))add('compose-path-unsafe',`environments.${environment}.composeFiles[${index}]`,'Compose source must be a regular non-symlink file below the environment directory');
    else safeComposeFiles.push(relative);
  }
  if(directory(envDir)){
    if(nonempty(spec.renderedModel))safeComposeFiles.push(spec.renderedModel);
    const reachable=reachableComposeFiles(envDir,safeComposeFiles);
    scanForUndeclaredCompose(root,envDir,reachable,add,`environments.${environment}.composeFiles`);
  }
};
const checkRunbook=({spec,environment,envDir,add}: {spec: Parsed; environment: unknown; envDir: string; add: Add}): void=>{
  if(!nonempty(spec.runbook))add('runbook-path-invalid',`environments.${environment}.runbook`,'runbook must name a file inside the environment directory');
  else{
    const runbookFile=resolvedPath(envDir,spec.runbook);
    const oversized=(()=>{try{return fs.statSync(runbookFile as string).size>MAX_INPUT_BYTES;}catch{return true;}})();
    if(!runbookFile||!regular(runbookFile,{root:envDir})||oversized)
      add('runbook-path-invalid',`environments.${environment}.runbook`,'runbook must resolve to an existing regular non-symlink file below the environment directory');
    else{
      let text='';try{text=fs.readFileSync(runbookFile,'utf8');}catch{/* an unreadable path is reported by the rule that requires it */}
      for(const command of spec.runtime==='k3s'?[]:RUNBOOK_COMMANDS){
        const rowPattern=new RegExp(String.raw`^\s*\|\s*${command}\s*\|`,'im');
        if(!rowPattern.test(text))add('runbook-command-missing',`environments.${environment}.runbook#${command}`,`runbook must document the ${command} command`);
      }
    }
  }
};
const checkSecret=(secret: Parsed,at: string,{envDir,root,tracked,secretNames,add,unsealable=false}: {envDir: string; root: string; tracked: Set<string>|null; secretNames: Set<string>; add: Add; unsealable?: boolean}): void=>{
  if(!object(secret))return;
  if(secretNames.has(secret.name))add('secret-duplicate',`${at}.name`,'secret names must be unique');else secretNames.add(secret.name);
  const plain=nonempty(secret.where)?resolvedPath(envDir,secret.where):null;
  // The member of `where` is `<where>.enc.yaml`, or a legacy `<where>.enc` (scripts/lib/sealed-member.mts); an entry naming `key`
  // declares that one key of the member, which its envelope must hold.
  const member=nonempty(secret.where)?[`${secret.where}.enc.yaml`,`${secret.where}.enc`].map(name=>resolvedPath(envDir,name)).find(file=>file&&regular(file,{root:envDir})):null;
  const enc=member??(nonempty(secret.where)?resolvedPath(envDir,`${secret.where}.enc.yaml`):null);
  // A member the declaration names that is not in the tree yet, or a key its envelope does not hold yet, is STACKS_SEALED_MEMBER_MISSING: the one
  // shape a pending cutover reports (contexts/app/stack.md); a file that is there but no envelope stays encrypted-ref-invalid.
  // An environment that cannot be sealed yet (`sops-recipients`: no rule reaches it and its recipient set is unresolved, e.g. a new app's production before its
  // server and backup keys exist) reports that once as HFS_SOPS_RECIPIENT_UNDECLARED; its absent members are not each a finding of their own.
  if(nonempty(secret.where)&&!member&&enc&&!fs.existsSync(enc)){
    if(!unsealable)add(SEALED_MEMBER_MISSING,`${at}.where`,`the member at ${secret.where} is not sealed: no ${secret.where}.enc.yaml (or a legacy ${secret.where}.enc) below the environment directory`);
  }
  else if(!enc||!regular(enc,{root:envDir})||!sopsEnvelope(enc))
    add('encrypted-ref-invalid',`${at}.where`,'secret must resolve to <where>.enc.yaml (or a legacy <where>.enc) as a recognizable SOPS envelope, an existing regular file below the environment directory');
  else if(nonempty(secret.key)&&!envelopeOf(fs.readFileSync(enc,'utf8')).keys.includes(secret.key))
    add(SEALED_MEMBER_MISSING,`${at}.key`,`the member at ${secret.where} holds no ${secret.key}`);
  else if(Array.isArray(secret.keys)){
    // A grouped member declares its keys in one entry; each must be in the envelope, and one entry declares one key or a group, not both.
    if(nonempty(secret.key))add('encrypted-ref-invalid',`${at}.keys`,'an entry declares one key (key) or a group (keys), not both');
    const held=envelopeOf(fs.readFileSync(enc,'utf8')).keys;
    for(const key of secret.keys.filter((key: string)=>!held.includes(key)))add(SEALED_MEMBER_MISSING,`${at}.keys`,`the member at ${secret.where} holds no ${key}`);
  }
  if(nonempty(secret.where)&&!plain)
    add('materialized-path-invalid',`${at}.where`,'secret plaintext path and its existing ancestors must remain below the environment directory without symlinks');
  if(!String(secret.recipientPolicy??'').trim()||!String(secret.keyCustody??'').trim())
    add('secret-policy-missing',at,'secret recipient and key custody policies are required');
  if(tracked&&plain&&tracked.has(slash(path.relative(root,plain))))
    add('STACKS_PLAINTEXT_SECRET',`${at}.where`,'a decrypted secret member must never be a tracked file; only its .enc member is committed');
};
/** Whether `environment` cannot be sealed yet: no rule of the app's .sops.yaml reaches its members and its `sops-recipients` recipient set is unresolved. */
const awaitingRecipients=(root: string,environment: string,spec: Parsed): boolean=>{
  let text: string|null=null;
  try{text=fs.readFileSync(path.join(root,'.sops.yaml'),'utf8');}catch{text=null;}
  if(firstRuleFor(creationRulesOf(text)??[],memberProbe(environment))>=0)return false;
  return expectedRecipients(recipientPolicy(),environment,serverRecipientOf({environments:{[environment]:spec}},environment),policyAppOf(root)).unresolved.length>0;
};
const checkSecrets=({spec,environment,envDir,root,add}: {spec: Parsed; environment: unknown; envDir: string; root: string; add: Add}): void=>{
  const declaredSecrets=Array.isArray(spec.secrets)?spec.secrets:[],secretNames=new Set<string>();
  const tracked=directory(envDir)?gitTrackedSet(root):null;
  const unsealable=awaitingRecipients(root,String(environment),spec);
  for(const [index,secret] of declaredSecrets.entries())
    checkSecret(secret,`environments.${environment}.secrets[${index}]`,{envDir,root,tracked,secretNames,add,unsealable});
  if(tracked){
    const envPrefix=`${slash(path.relative(root,envDir))}/`;
    for(const relTracked of tracked){
      if(!relTracked.startsWith(envPrefix))continue;
      const base=path.basename(relTracked);
      if(PLAINTEXT_SECRET_PATTERN.test(base)||base==='id_rsa')
        add('STACKS_PLAINTEXT_SECRET',relTracked,'a tracked file below the environment directory matches a plaintext secret pattern; only <name>.enc may be committed');
    }
  }
};
const checkEnvironmentSpec=({spec,environment,envDir,ids,root,add}: {spec: Parsed; environment: unknown; envDir: string; ids: Set<string>; root: string; add: Add}): void=>{
  if(spec.status!=='supported')add('environment-unsupported',`environments.${environment}`,'environment must be explicitly supported');
  if(!['docker-compose','docker-swarm','k3s'].includes(spec.runtime))add('runtime-invalid',`environments.${environment}.runtime`,'runtime must be docker-compose, docker-swarm or k3s');
  // A k3s environment keeps no compose sources: its chart and its values under infra/k3s/ are the source (`stacks-deploy-config-invalid` judges them).
  if(spec.runtime!=='k3s')checkComposeFiles({spec,environment,envDir,root,add});
  const bindings=object(spec.components)?spec.components:{};
  for(const id of Object.keys(bindings))if(!ids.has(id))
    add('binding-component-unknown',`environments.${environment}.components.${id}`,'environment binds a component id that is absent from the top-level inventory');
  checkRunbook({spec,environment,envDir,add});
  checkSecrets({spec,environment,envDir,root,add});
};
const checkServiceIds=(services: Record<string,Parsed>,ids: Set<string>,add: Add): void=>{
  for(const service of Object.keys(services))if(!ids.has(service))
    add('compose-service-unclassified',`services.${service}`,'rendered service name is not a declared component id');
};
const checkServiceEnvironment=(services: Record<string,Parsed>,add: Add): void=>{
  for(const [service,definition] of Object.entries(services))for(const [key] of composeEntries(definition?.environment, { isMapping: object }))
    if(sensitive.test(key)&&!/_FILE$/i.test(key))add('plaintext-sensitive-environment',`services.${service}.environment.${key}`,'sensitive configuration is present as a direct environment value; value redacted');
};
const dependencyComponent=(id: string,component: Parsed,apps: Set<string>): boolean=>component?.stateful===true||component?.database!==undefined
  ||!apps.has(component?.app)&&!apps.has(id)&&!['service','job'].includes(component?.role);
const checkDependencyContainers=({services,spec,manifest,repo,add}: {services: Record<string,Parsed>; spec: Parsed; manifest: Parsed; repo: Parsed; add: Add}): void=>{
  const apps=new Set([...(Array.isArray(repo?.apps)?repo.apps:[]),
    ...Object.values(object(repo?.sides)?repo.sides:{}).flatMap((side: Parsed)=>Array.isArray(side?.apps)?side.apps:[])].map((app: Parsed)=>app.name));
  for(const id of Object.keys(object(spec?.components)?spec.components:{})){
    const component=manifest.components?.[id];
    if(nonempty(component?.app)&&!apps.has(component.app))
      add('HFS_STACKS_SHAPE',`components.${id}.app`,'an application component must name an app in the HFS declaration');
    if(!dependencyComponent(id,component,apps))continue;
    const service=services[id];
    if(!object(service)||!nonempty(service.image)&&!nonempty(service.build)&&!nonempty(service.build?.context))
      add('HFS_STACKS_SHAPE',`services.${id}`,'a selected dependency must run in a Docker Linux container with a rendered image or build context');
    else if(service.platform!==undefined&&(typeof service.platform!=='string'||!/^linux(?:\/[^/]+){0,2}$/.test(service.platform)))
      add('HFS_STACKS_SHAPE',`services.${id}.platform`,'a selected dependency must use a Docker Linux container platform');
  }
};
const checkModel=({model,ids,spec,manifest,repo,add}: {model: Parsed; ids: Set<string>; spec: Parsed; manifest: Parsed; repo: Parsed; add: Add}): void=>{
  const services=object(model.services)?model.services:{};
  checkServiceIds(services,ids,add);
  if(unresolvedCompose(model))add('compose-placeholder-unresolved','composeModel','rendered Compose still contains an unresolved interpolation placeholder in a host-resolved field');
  checkServiceEnvironment(services,add);
  checkDependencyContainers({services,spec,manifest,repo,add});
  if(object(spec)&&spec.runtime==='docker-swarm')for(const issue of swarmModelIssues({model,components:manifest.components,bindings:spec.components,images:spec.deploy?.images}))
    add('HFS_STACKS_SHAPE',issue.at,issue.message);
};

const checkInputPaths=({environment,stacksRoot,manifestFile,deploymentModelFile,add}: {environment: unknown; stacksRoot: string; manifestFile: string; deploymentModelFile: string; add: Add}): void=>{
  if(!nonempty(environment))add('environment-invalid','environment','environment must name a declared environment');
  if(!regular(manifestFile,{root:stacksRoot}))add('manifest-unavailable',`${STACKS_DIR}/application-stacks.yaml`,`manifest must be a regular file inside ${STACKS_DIR}`);
  if(!regular(deploymentModelFile))add('deployment-model-unavailable','deploymentModelFile','rendered deployment evidence must be a regular, non-symlink file');
  for(const [file,at] of [[manifestFile,`${STACKS_DIR}/application-stacks.yaml`],[deploymentModelFile,'deploymentModelFile']] as Array<[string,string]>)
    try{if(fs.statSync(file).size>MAX_INPUT_BYTES)add('input-too-large',at,'input exceeds the 4 MiB static-check limit');}catch{/* an unreadable path is reported by the rule that requires it */}
};
const componentIdsOf=(manifest: Parsed,add: Add): Set<string>=>{
  const catalog=object(manifest.components)?manifest.components:{},ids=new Set(Object.keys(catalog));
  if(!ids.size)add('components-empty','components','declare at least one applicable application component');
  for(const id of ids)if(!/^[a-z][a-z0-9-]*$/.test(id))add('component-invalid',`components.${id}`,'component ids must be lowercase kebab-case');
  return ids;
};
const environmentMapOf=(manifest: Parsed,add: Add): {environments: Record<string,Parsed>; environmentNames: Set<string>}=>{
  const environments=object(manifest.environments)?manifest.environments:{},environmentNames=new Set(Object.keys(environments));
  if(!environmentNames.size)add('environments-empty','environments','declare at least one supported environment');
  for(const key of undeclaredEnvironmentKeys(manifest))add('STACKS_UNDECLARED_ENVIRONMENT',`environments.${key}`,undeclaredStackMessage(`environments.${key}`));
  const stacks=object(manifest.stacks)?manifest.stacks:{};
  for(const unit of declaredUnits(manifest)){const stack=unit.split('/')[1] as string;if(!Object.hasOwn(stacks,stack))add('STACKS_UNDECLARED_STACK',`environments.${unit}`,`${unit} runs the stack ${stack}, which stacks: does not declare; declare stacks.${stack} (what it runs)`);}
  return {environments,environmentNames};
};
const checkKubernetesDeclaration=(manifest: Parsed,add: Add): void=>{
  if(!['deferred','supported'].includes(manifest.k8s?.status)||!String(manifest.k8s?.reason??'').trim())
    add('k8s-status-invalid','k8s','Kubernetes must be explicitly deferred or supported with a reason');
};
const checkSelectedEnvironment=({environment,environmentNames,environments,stacksRoot,ids,root,model,manifest,repo,add}: {environment: unknown; environmentNames: Set<string>; environments: Record<string,Parsed>; stacksRoot: string; ids: Set<string>; root: string; model: Parsed; manifest: Parsed; repo: Parsed; add: Add}): void=>{
  if(nonempty(environment)&&!environmentNames.has(String(environment)))
    add('environment-unknown','environment',`environment must be one the declaration admits: ${[...environmentNames].join(', ')}`);
  const spec=environments[String(environment)],envDir=path.join(stacksRoot,String(environment??''));
  if(object(spec))checkEnvironmentSpec({spec,environment,envDir,ids,root,add});
  checkModel({model,ids,spec,manifest,repo,add});
};
const checkStacksManifest=(manifest: Parsed,model: Parsed,{stacksRoot,environment,root,repo,add}: {stacksRoot: string; environment: unknown; root: string; repo: Parsed; add: Add}): void=>{
  for(const issue of validateSchema(manifest))add('schema-shape-invalid',issue.path,issue.message);
  if(manifest.schema!==DECLARATION_SCHEMA)add('schema-invalid','schema',`expected ${DECLARATION_SCHEMA}`);
  const ids=componentIdsOf(manifest,add),{environments,environmentNames}=environmentMapOf(manifest,add);
  checkStacksTree({stacksRoot,manifest,environmentNames,add});
  checkKubernetesDeclaration(manifest,add);
  for(const issue of swarmInventoryIssues({components:manifest.components,swarm:new Set(Object.values(object(manifest.environments)?manifest.environments:{}).filter((spec: Parsed)=>spec?.runtime==='docker-swarm').flatMap((spec: Parsed)=>Object.keys(object(spec.components)?spec.components:{})))}))add('HFS_STACKS_SHAPE',issue.at,issue.message);
  checkSelectedEnvironment({environment,environmentNames,environments,stacksRoot,ids,root,model,manifest,repo,add});
};

function deploymentAvailable(model: Parsed,errors: GateError[]): boolean{
  const invalid=errors.some(item=>item.path==='deploymentModelFile');
  return !invalid&&object(model.services)&&Object.keys(model.services).length>0&&model.include===undefined;
}

function diskEvidenceFiles(root: string): string[]{
  const excluded=new Set(['node_modules','.git','.claude','.aws','.codex']);
  return walkFiles(root,{ignoreReadErrors:true,exclude:(name: string,_file: string,entry: fs.Dirent)=>entry.isSymbolicLink()||excluded.has(name)})
    .map((file: string)=>slash(path.relative(root,file)));
}

function checkSwarmHardening({manifest,model,environment,root,files,repo,errors,add}: {manifest: Parsed; model: Parsed; environment: Parsed; root: string; files: string[]; repo: Parsed; errors: GateError[]; add: Add}): void{
  const spec=manifest.environments?.[environment];
  if(spec?.runtime!=='docker-swarm'){for(const issue of [...monitoringIssues({environment,spec,model}),...sharedServiceIssues({environment,spec,model})])add(issue.code,issue.at,issue.message);return;}
  if(!deploymentAvailable(model,errors)){
    add('STACKS_MODEL_UNAVAILABLE',`environments.${environment}`,'a rendered deployment model with nonempty services is required to judge Swarm safety');
    return;
  }
  const context={doc:manifest,environment,spec,model,repoRoot:root,files,repo};
  for(const finder of [swarmHardeningIssues,ingressIssues,monitoringIssues,sharedServiceIssues,backingIssues,releaseBackupIssues,scheduleIssues])
    for(const issue of finder(context))add(issue.code,issue.at,issue.message);
}

/** Inputs of `checkApplicationStacks`; every one is optional and the checks refuse what is absent. */
export interface StacksCheckInput { repoRoot?: string | undefined; environment?: unknown; deploymentModelFile?: string | undefined; files?: string[] | undefined; repo?: Parsed }

export function checkApplicationStacks({repoRoot,environment,deploymentModelFile,files,repo}: StacksCheckInput={}): StacksCheckResult{
  const root=path.resolve(String(repoRoot??'')),stacksRoot=path.join(root,STACKS_DIR),manifestFile=path.join(stacksRoot,'application-stacks.yaml'),errors: GateError[]=[];
  const diskDeclaration=readJson(root,'hfs.json'),declaration={...(object(diskDeclaration)?diskDeclaration:{}),...(object(repo)?repo:{})};
  const add: Add=(code,at,message)=>{errors.push({code,path:at,message});};
  if(fs.existsSync(path.join(root,'hfs.json'))&&!object(diskDeclaration))
    add('HFS_STACKS_SHAPE','hfs.json','the HFS declaration must be a readable JSON object before application identities can be checked');
  checkInputPaths({environment,stacksRoot,manifestFile,deploymentModelFile:deploymentModelFile as string,add});
  const {manifest,model}=loadInputs({manifestFile,deploymentModelFile:deploymentModelFile as string,errors,add});
  checkStacksManifest(manifest,model,{stacksRoot,environment,root,repo:declaration,add});
  checkSwarmHardening({manifest,model,environment,root,files:files??diskEvidenceFiles(root),repo:declaration,errors,add});
  for(const item of applicationStackFindings(root))add(item.code,item.path,item.message);

  return {schema:RESULT,ok:errors.length===0,environment,manifest:manifestFile,deploymentModel:path.resolve(String(deploymentModelFile??'')),errors,
    limitations:['static conformance only; Docker was not invoked, host application processes were not started, and remote APIs were not called','the deployment model must be rendered by Docker Compose or Docker Stack tooling; provenance is supplied by the caller and is not independently authenticated','component classification, runbook completeness and secret custody are author assertions checked for consistency and structure, not independently discovered facts','SOPS envelope recognition is structural, not cryptographic verification or decryption','tracked-plaintext detection uses git ls-files when the repository is reachable and is skipped, not assumed clean, when it is not','runbook prepare, doctor and verification commands are declared and documented but not executed']};
}

/** One rendered deployment the repository tracks (stacksDeploymentContexts). */
interface TrackedDeployment { file: string; environment: string; unavailable?: boolean }
/** The repository context of the tracked-evidence gate. */
export interface TrackedGateContext {
  repoRoot?: string; files?: string[]; all?: string[]; repo?: Parsed; resolver?: unknown; manifest?: unknown; isRoot?: boolean; existingFindings?: Array<{ code: string; path: string; message: string }>; inScope?: (path: string) => boolean;
}

const declarationFindingCodes=new Set([SEALED_MEMBER_MISSING,'STACKS_RELEASE_UNDECLARED','BACKUP_UNDECLARED','BACKUP_PROOF_MISSING','HFS_SCHEDULE_UNDECLARED']);

function trackedGateFinding(entry: TrackedDeployment,error: GateError): GateFinding{
  let file=entry.file;
  const code=HARDENING_CODES.has(error.code)?error.code:'HFS_STACKS_SHAPE';
  const modelPath=/^(?:services(?:\.|$)|secrets(?:\.|$)|composeModel$|deploymentModelFile$)/.test(error.path);
  if(declarationFindingCodes.has(error.code)||!modelPath&&code==='HFS_STACKS_SHAPE')file=`${STACKS_DIR}/application-stacks.yaml`;
  if(error.code==='HFS_SCHEDULE_UNDECLARED'){
    const source=error.path.replace(/:\d+$/,'');
    if(/\.(?:sql|[cm]?[jt]s)$/.test(source))file=source;
  }
  return {code,level:'error',path:file,message:`${file}: ${error.path}: ${error.message}`};
}

const findingKey=(finding: {code: string; path: string; message: string}): string=>`${finding.code}\n${slash(finding.path)}\n${finding.message}`;

function trackedGateErrors(entry: TrackedDeployment,context: TrackedGateContext,files: string[]): GateFinding[]{
  if(entry.unavailable)return [{code:'STACKS_MODEL_UNAVAILABLE',level:'error',path:entry.file,
    message:`${entry.file}: environments.${entry.environment}: a tracked rendered deployment model is required to judge Swarm safety`}];
  const result=checkApplicationStacks({repoRoot:context.repoRoot,environment:entry.environment,
    deploymentModelFile:path.resolve(context.repoRoot as string,entry.file),files,repo:context.repo});
  return result.errors.map(error=>trackedGateFinding(entry,error));
}

/** Run the public gate on the app's tracked rendered Swarm evidence, without duplicating finder results. */
export function trackedStacksGateFindings(context: TrackedGateContext={}): GateFinding[]{
  const {deployments,files}=stacksDeploymentContexts(context),findings: GateFinding[]=[];
  const existing=context.existingFindings??[],seen=new Set<string>(existing.map(findingKey));
  for(const entry of deployments as TrackedDeployment[]){
    for(const finding of trackedGateErrors(entry,context,files)){
      if(context.inScope&&!context.inScope(finding.path))continue;
      const key=findingKey(finding);
      if(seen.has(key))continue;
      seen.add(key);findings.push(finding);
    }
  }
  return findings;
}
