// stack/monitoring.mts: the measurer of a Redis reads the password of that Redis from its sealed secret, and a Redis that has none gets none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { monitoringOf, sidecarGrants, sidecarService } from './monitoring.mjs';

const context = { services: new Set(['redis']), members: new Set(['cache']), backing: {}, env: 'prod/app' };
const source = { services: { redis: { image: 'redis:7', networks: ['private'] } } };

const sidecarOf = (exporter: Record<string, unknown>) => {
  const monitoring = monitoringOf({ monitoring: { probes: false, exporters: [{ kind: 'redis', service: 'redis', ...exporter }] } }, context);
  const sidecar = monitoring?.sidecars[0];
  assert.ok(monitoring && sidecar);
  return { service: sidecarService(sidecar, monitoring, 'shop', source), grants: sidecarGrants(monitoring) };
};

test('the password is granted as a file and never stands in the stack file', () => {
  const { service, grants } = sidecarOf({ password: { member: 'cache', key: 'CACHE_PASSWORD' } });
  assert.deepEqual(service.environment, { REDIS_ADDR: 'redis://redis:6379' });
  assert.deepEqual(service.entrypoint, ['/bin/sh', '-ec', 'REDIS_PASSWORD="$$(cat /run/secrets/CACHE_PASSWORD)"; export REDIS_PASSWORD; exec /redis_exporter']);
  assert.deepEqual(grants.map(({ service: name, from }) => [name, from.map(({ member, keys }) => [member, keys])]), [['redis-redis-exporter', [['cache', ['CACHE_PASSWORD']]]]]);
});

test('a Redis without a password is measured with the image as it is', () => {
  const { service, grants } = sidecarOf({});
  assert.equal(service.entrypoint, undefined);
  assert.deepEqual(grants, []);
});

test('a password of a member that is not sealed is refused', () => {
  assert.throws(() => sidecarOf({ password: { member: 'gone', key: 'CACHE_PASSWORD' } }), /password names the sealed member gone/u);
});
