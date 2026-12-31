import type { Node, SourceFile } from 'typescript';
import type { ArchitectureConfig } from './config.mjs';

type Resolver = ArchitectureConfig['hfs'];

/** One import, re-export or type-only import the TypeScript context recorded between two files (absolute `to`). */
interface ContextEdge {
  to: string;
  runtime: boolean;
  line: number;
  column: number;
  specifier: string;
  reexport?: boolean;
  /** The import or export declaration (or import type, require call) the edge comes from. */
  declaration: Node;
}

/** A graph.files node: a production source file classified by the slot manifest. */
export interface GraphFile {
  abs: string;
  rel: string;
  slot: string | null;
  status: string;
  tier: string | null;
  owner: ReturnType<Resolver['ownerOf']> | null;
  sourceFile: SourceFile;
}

/** A graph.edges entry: a context edge between two graphed files, by repository-relative path. */
interface GraphEdge {
  from: string;
  to: string;
  runtime: boolean;
  line: number;
  column: number;
  specifier: string;
  reexport: boolean;
  edge: ContextEdge;
}

/** One finding a check reports: the rule, a message, a location, and whatever extra fields the rule adds. */
export interface ArchitectureViolation {
  ruleId: string;
  message: string;
  path?: string;
  line?: number;
  column?: number;
  [extra: string]: unknown;
}

/** An owner instance that holds at least one graph file. */
export interface OwnerRoot {
  slot: string;
  root: string;
  tier: string;
}

/** What `buildHfsGraph` returns. */
export interface HfsGraph {
  profile: string;
  resolver: Resolver;
  files: Map<string, GraphFile>;
  edges: GraphEdge[];
  unit: (rel: string) => string | null;
  ownerRoots: Map<string, OwnerRoot>;
  abs: (file: string) => string | null;
}
