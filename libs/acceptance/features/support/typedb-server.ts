import { randomUUID } from 'node:crypto';

/**
 * The TypeDB server a scenario's stores are kept on, when `ACCEPTANCE_ENGINE=typedb` (ADR-019, Phase 03), or nothing for the
 * default in-memory TypeDBLite stores.
 *
 * 🔴 **No server, no pass.** With `ACCEPTANCE_ENGINE=typedb` and no `TYPEDB_URL` this throws instead of falling back to the
 * local stores: a run whose only job is to prove the stores on a server must never go green without one.
 */
export interface AcceptanceServer {
  readonly address: string;
  readonly username: string;
  readonly password: string;
}

export const onTypeDBServer = (process.env['ACCEPTANCE_ENGINE'] ?? 'typedblite') === 'typedb';

export function acceptanceServer(): AcceptanceServer | undefined {
  if (!onTypeDBServer) return undefined;
  const address = process.env['TYPEDB_URL'];
  if (!address) {
    throw new Error('ACCEPTANCE_ENGINE=typedb runs the features against a TypeDB server: set TYPEDB_URL (http://localhost:8000).');
  }
  return {
    address,
    username: process.env['TYPEDB_USERNAME'] ?? 'admin',
    password: process.env['TYPEDB_PASSWORD'] ?? 'password',
  };
}

/** A database name no scenario has used, so each scenario starts from an empty one. */
export const scenarioDatabase = (): string => `acceptance_${randomUUID().replaceAll('-', '_')}`;

/**
 * Delete a scenario's database. The adapter never deletes one (ADR-019), so this speaks TypeDB's HTTP API itself.
 */
export async function deleteDatabase(server: AcceptanceServer, name: string): Promise<void> {
  const origin = server.address.replace(/\/+$/, '');
  const signIn = await fetch(`${origin}/v1/signin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: server.username, password: server.password }),
  });
  const { token } = (await signIn.json()) as { token: string };
  await fetch(`${origin}/v1/databases/${encodeURIComponent(name)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  });
}
