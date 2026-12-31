// server-transports.mts - shared transport predicates for back-end apps, including custom `server` assemblies.

/** The valid transport protocols a `server` back-end app may declare in hfs.json `sides.be.apps[].transports`. */
export const SERVER_TRANSPORTS = Object.freeze(['http', 'graphql', 'webhooks', 'websocket', 'sse', 'queue', 'message'] as const);

/** One valid transport protocol of a `server` app. */
export type ServerTransport = (typeof SERVER_TRANSPORTS)[number];

/** Minimal app shape needed to judge transport capabilities. */
export interface AppTransportShape {
  readonly kind: string;
  readonly transports?: readonly string[] | undefined;
}

/** True when `app` serves HTTP, GraphQL, or webhook traffic (`api`, or `server` with http/graphql/webhooks transport). */
export function isHttpApp(app: AppTransportShape): boolean {
  return app.kind === 'api'
    || (app.kind === 'server' && (app.transports ?? []).some((transport) => transport === 'http' || transport === 'graphql' || transport === 'webhooks'));
}

/** True when `app` runs background transports (`worker`, or `server` with queue/message transport). */
export function isBackgroundApp(app: AppTransportShape): boolean {
  return app.kind === 'worker'
    || (app.kind === 'server' && (app.transports ?? []).some((transport) => transport === 'queue' || transport === 'message'));
}

/**
 * True when `app` is allowed to compose a transport module for `protocol`.
 * A `server` app checks its declared `transports` (`webhooks` permits `http` inside `be.feature.webhooks.http`);
 * every other kind checks the manifest's `composedBy` map.
 */
export function appAllowsProtocol(
  app: AppTransportShape,
  protocol: string,
  composedBy: ReadonlyMap<string, readonly string[]>,
  slotId?: string,
): boolean {
  if (app.kind === 'server') {
    const transports = app.transports ?? [];
    if (slotId === 'be.feature.webhooks.http' && protocol === 'http') return transports.includes('webhooks');
    return transports.includes(protocol);
  }
  return (composedBy.get(protocol) ?? []).includes(app.kind);
}
