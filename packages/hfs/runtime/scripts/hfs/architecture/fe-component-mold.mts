import { fragmentRegions } from './fe-fragment.mjs';
import { bare } from './mold-core.mjs';
import { fileCheck, inSlot, isComponentFile, placeOfSpecifier, referencesOf, walkNodes } from './mold-fe.mjs';

/**
 * `fe-component-api` component molds (FE_COMPONENT_API): class-name declarations stand in the colocated `classNames.ts`, and a pure
 * `component.tsx` is imported only by its sibling `index.tsx`, which never re-exports the pure `XBase`.
 */
export const FE_COMPONENT_MOLD_RULE_IDS = ['FE_COMPONENT_API'];

const SPLIT_KINDS = new Set<string | null>(['blocks', 'pages', 'layouts', 'overlays']);

export const checkFeClassNamesFile = fileCheck(FE_COMPONENT_MOLD_RULE_IDS[0] as string, ({ ts }, file, report) => {
  const fragment = fragmentRegions(ts, file.sourceFile);
  if (isComponentFile(file) && file.role !== 'styles' && file.sourceFile.text.includes('cn')) {
    walkNodes(ts, file.sourceFile, (node) => {
      const callee = ts.isCallExpression(node) ? bare(ts, node.expression) : null;
      if (callee && ts.isIdentifier(callee) && callee.text === 'cn' && !fragment.holds(node)) report(node, 'Put reusable className declarations in a colocated classNames.ts file.');
    });
  }
});

export const checkFeBaseImportPair = fileCheck(FE_COMPONENT_MOLD_RULE_IDS[0] as string, ({ ts, config }, file, report) => {
  const fragment = fragmentRegions(ts, file.sourceFile);
  const ownIndex = file.role === 'entry';
  const inTier = inSlot(file, 'fe.components', 'fe.feature') && SPLIT_KINDS.has(file.kind);
  for (const reference of referencesOf(ts, file.sourceFile, file)) {
    if (reference.form !== 'import' && reference.form !== 'export') continue;
    if (fragment.holds(reference.node) || fragment.holdsImport(reference.node)) continue;
    if (placeOfSpecifier(config, file, reference.value)?.role === 'drawing') {
      const sibling = /^\.\/[^/]+$/.test(reference.value);
      if (!(sibling && (ownIndex || !inTier))) report(reference.node, `\`${reference.value}\` reaches into another surface's pure half. Import that surface's connected export from its folder.`);
    }
    if (reference.form !== 'export' || reference.typeOnly || !ownIndex || !inTier) continue;
    const clause = (reference.node as import('typescript').ExportDeclaration).exportClause;
    if (!clause || !ts.isNamedExports(clause)) continue;
    for (const element of clause.elements) {
      const name = element.name.text;
      if (!element.isTypeOnly && /^[A-Z][A-Za-z0-9]*Base$/.test(name)) report(element, `\`index.tsx\` re-exports \`${name}\`. The folder exports only its connected \`X\`; the pure \`XBase\` stays behind it.`);
    }
  }
});
