/**
 * What the door rules of the feature kinds (webhooks, realtime) read from a class: what is injected into it, which methods
 * the framework enters, and which expression a call is made on. Every answer comes from a decorator's import, a value's
 * declared type or a declaration's origin, never from a spelling.
 */

/** Statements and expressions that decide, repeat or divert control in a thin feature. */
export const DECISION_NODES: ReadonlySet<string> = new Set([
    "IfStatement", "SwitchStatement", "ConditionalExpression", "LogicalExpression", "ForStatement", "ForInStatement",
    "ForOfStatement", "WhileStatement", "DoWhileStatement", "TryStatement", "ThrowStatement",
])

