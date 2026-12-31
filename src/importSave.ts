/**
 * Saving imports.
 *
 * The first import save in a session can fail with Postgres 42501
 * ("Editor permission required") even for editors; a single retry
 * succeeds. The raise happens before any writes and the import RPC is
 * an upsert with a version check, so one automatic retry is safe and
 * staff no longer have to know about the quirk.
 */

export type RpcResult<T> = {
  data: T | null;
  error: {code?: string; message?: string} | null;
};

export async function callWithPermissionRetry<T>(
  run: () => Promise<RpcResult<T>>,
): Promise<RpcResult<T>> {
  const first = await run();
  if (first.error?.code === '42501') return run();
  return first;
}
