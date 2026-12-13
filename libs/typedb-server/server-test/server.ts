/**
 * The live server the `test-server` specs run against, from the environment, and a way to remove what they made.
 *
 * @privateRemarks
 * 🔴 **No server, no pass.** Without `TYPEDB_URL` this throws instead of letting the specs skip: a target whose only
 * job is to prove the adapter against a server must never go green without one.
 */
const url = process.env['TYPEDB_URL'];
if (!url) {
  throw new Error('test-server runs against a TypeDB server: set TYPEDB_URL (http://localhost:8000).');
}

export const address: string = url;
export const username = process.env['TYPEDB_USERNAME'] ?? 'admin';
export const password = process.env['TYPEDB_PASSWORD'] ?? 'password';

/**
 * Delete databases the specs made. The adapter never deletes one (ADR-019), so this speaks TypeDB's HTTP API itself.
 */
export async function deleteDatabases(names: readonly string[]): Promise<void> {
  const origin = address.replace(/\/+$/, '');
  const signIn = await fetch(`${origin}/v1/signin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const { token } = (await signIn.json()) as { token: string };
  for (const name of names) {
    await fetch(`${origin}/v1/databases/${encodeURIComponent(name)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  }
}
