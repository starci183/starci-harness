import {isPlainObject as plain} from './plain-object.mjs';
import {invalid} from './invalid-config.mjs';

/**
 * Owner overrides for minimum free disk space and memory. Unset keys inherit the supplied defaults.
 */
const FLOOR_LIMITS=Object.freeze({minFreeDiskGb:Infinity,minFreeDiskPct:100,minFreeRamPct:100});
/** One of the resources block's floor keys. */
type FloorKey=keyof typeof FLOOR_LIMITS;
/** The validated config.yaml `resources` block (and the shipped `allocation.resources` it overrides). */
export type ResourcesBlock={[key in FloorKey]?: number | null};
const inRange=(value: unknown,limit: number): value is number=>typeof value==='number'&&Number.isFinite(value)&&value>0&&value<=limit;

/** The keys of the resources block. */
export const RESOURCE_KEYS: readonly string[]=Object.freeze(Object.keys(FLOOR_LIMITS));
const isFloorKey=(key: string): key is FloorKey=>Object.hasOwn(FLOOR_LIMITS,key);

export function validateResources(resources: unknown): void{
  if(resources===null)return;
  const bad=invalid('resources');
  const keys=RESOURCE_KEYS;
  const shape=keys.map(key=>`${key}?`).join(', ');
  if(!plain(resources))return bad(` must be {${shape}} or null.`);
  for(const key of Object.keys(resources))if(!keys.includes(key))bad(` has unknown key ${key} (allowed: ${keys.join(', ')}).`);
  for(const key of keys){
    if(!isFloorKey(key))continue;
    const value=resources[key];
    if(value!==undefined&&value!==null&&!inRange(value,FLOOR_LIMITS[key])){
      const cap=FLOOR_LIMITS[key]===Infinity?'':` and at most ${FLOOR_LIMITS[key]}`;
      bad(`.${key} must be a number above 0${cap}, or null.`);
    }
  }
}

