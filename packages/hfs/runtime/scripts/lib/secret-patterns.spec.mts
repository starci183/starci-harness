// secret-patterns.spec.mts - a file is asked once whether any of its lines may hold a secret, and that one look lets through every shape the patterns refuse.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SECRET_PATTERNS, secretHits, secretHitsInFile } from './secret-patterns.mjs';

/** One text of each shape, put together here: the file holds none. */
const long = (letter: string, count: number): string => letter.repeat(count);
const SHAPES: readonly (readonly [string, string])[] = [
  ['private-key-block', ['-----BEGIN ', 'RSA PRIVATE KEY-----'].join('')],
  ['aws-access-key', ['AKIA', long('A', 16)].join('')],
  ...['ghp', 'gho', 'ghu', 'ghs', 'ghr'].map((head): [string, string] => ['github-token', [head, '_', long('a', 36)].join('')]),
  ['github-token', ['github', '_pat_', long('a', 50)].join('')],
  ['anthropic-key', ['sk-', 'ant-', long('a', 20)].join('')],
  ['openai-key', ['sk-', 'proj-', long('a', 32)].join('')],
  ['slack-token', ['xox', 'b-', long('1', 10)].join('')],
  ['google-api-key', ['AI', 'za', long('a', 35)].join('')],
  ['telegram-bot-token', [long('1', 9), ':A', 'A', long('a', 33)].join('')],
  ...['sk', 'rk'].map((head): [string, string] => ['stripe-secret', [head, '_live_', long('a', 20)].join('')]),
  ['jwt', ['ey', 'J', long('a', 10), '.ey', 'J', long('b', 10), '.', long('c', 10)].join('')],
  ['supabase-personal-access-token', ['sb', 'p_', long('a', 20)].join('')],
  ['supabase-publishable-key', ['sb', '_publishable_', long('a', 20)].join('')],
  ['supabase-secret-token', ['sb', '_secret_', long('a', 20)].join('')],
  ['age-secret-key', ['AGE-', 'SECRET-KEY-1', long('A', 20)].join('')],
  ['password-connection-string', ['redis', '://user:', long('p', 8), '@host'].join('')],
  ...['DB_PASSWORD', 'db.passwd', 'PASSPHRASE', 'appSecret', 'credentials', 'accessToken', 'OPENAI_API_KEY', 'signing-key'].map((name): [string, string] => ['assigned-secret', `${name}=${long('a1', 8)}`]),
];

test('every pattern has its shapes here, and each is found in a file as it is on its own line', () => {
  assert.deepEqual([...new Set(SHAPES.map(([name]) => name))].sort(), [...new Set(SECRET_PATTERNS.map(({ name }) => name))].sort());
  for (const [name, text] of SHAPES) {
    assert.ok(secretHits('a.env', text).includes(name), name);
    assert.deepEqual(secretHitsInFile('a.env', `first\n${text}\nlast\n`), secretHits('a.env', text).map(pattern => ({ line: 2, pattern })), name);
  }
});

test('a password of a role statement is found with no sign of an assignment', () => {
  const text = `CREATE ROLE app PASSWORD '${long('a1', 8)}';`;
  assert.deepEqual(secretHitsInFile('a.sql', text), [{ line: 1, pattern: 'assigned-secret' }]);
});

test('a JSON string is read decoded, whatever its escapes hide', () => {
  const value = long('a1', 8);
  for (const source of [`password = \\"${value}\\"`, `pass\\u0077ord=${value}`, `password\\u003d${value}`]) {
    assert.deepEqual(secretHitsInFile('a.json', `{\n "text": "${source}"\n}\n`), [{ line: 2, pattern: 'assigned-secret' }], source);
  }
});
