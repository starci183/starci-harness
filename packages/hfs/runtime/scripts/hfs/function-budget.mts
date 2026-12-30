/** The subset of an ESTree object property needed to distinguish a field copy from computation. */
interface Field {
  type: string;
  kind?: string;
  computed?: boolean;
  value?: {
    type: string;
    computed?: boolean;
    object?: { type: string };
    property?: { type: string };
  };
}

function copiesField(field: Field): boolean {
  const value = field.value;
  return field.type === 'Property' && field.kind === 'init' && !field.computed
    && value?.type === 'MemberExpression' && !value.computed
    && value.object?.type === 'Identifier' && value.property?.type === 'Identifier';
}

/** A single object literal of direct field copies contains no control flow to split. */
export function isFieldProjection(expression: { type: string; properties?: readonly Field[] } | null | undefined): boolean {
  if (expression?.type !== 'ObjectExpression' || !expression.properties?.length) return false;
  return expression.properties.every(copiesField);
}
