export function buildSyncArgs(paths: string[]): string[] {
  const explicit = paths.map((entry) => entry.trim()).filter(Boolean);
  if (explicit.length === 0) {
    throw new Error("Sync requires an explicit path.");
  }
  return ["sync", ...explicit];
}
