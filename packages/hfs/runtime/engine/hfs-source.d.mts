/** A parsed yaml map; each loader validates the fields it reads. */
export interface HfsSourceDocument {
  readonly [key: string]: unknown;
}

/** The yaml parser of the caller. */
export type ParseYaml = (text: string) => unknown;

/** A document with its slots, each with `id`. */
export interface HfsSlotSource extends HfsSourceDocument {
  readonly slots: ReadonlyArray<Record<string, unknown>>;
}

export declare function readSlotSource(hfsDir: string, parse: ParseYaml): HfsSlotSource & { readonly ruleParams: Record<string, Record<string, unknown>> };
export declare function readRuleSource(hfsDir: string, parse: ParseYaml): HfsSourceDocument & { readonly rules: ReadonlyArray<Record<string, unknown>> };
export declare function readHarnessSource(hfsDir: string, parse: ParseYaml): HfsSlotSource;
