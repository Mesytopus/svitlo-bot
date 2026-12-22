/** Compares secrets by their hashes, so the time it takes gives nothing away. */
export async function isSameSecret(given: unknown, expected: string | null): Promise<boolean> {
  if (typeof given !== 'string' || !expected) return false;
  const [a, b] = await Promise.all([hash(given), hash(expected)]);
  return a.every((byte, i) => byte === b[i]);
}

async function hash(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
