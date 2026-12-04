/** Identifica backups completos legados pelo nome gerado durante a migração. */
export function newestPlaintextBackup(
  databaseName: string,
  entries: readonly string[]
): string | null {
  const prefix = `${databaseName}.plain-bak-`;
  let newest: string | null = null;
  let newestTimestamp = -1n;

  for (const name of entries) {
    if (!name.startsWith(prefix)) continue;
    const timestamp = name.slice(prefix.length);
    if (!/^\d+$/.test(timestamp)) continue;
    const value = BigInt(timestamp);
    if (value > newestTimestamp) {
      newest = name;
      newestTimestamp = value;
    }
  }
  return newest;
}
