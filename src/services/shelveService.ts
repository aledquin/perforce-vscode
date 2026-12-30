export function buildShelveArgs(changelist: string, files: string[]): string[] {
  if (!/^\d+$/.test(changelist)) {
    throw new Error("Shelve requires a numbered changelist.");
  }
  return files.length > 0
    ? ["shelve", "-c", changelist, ...files]
    : ["shelve", "-c", changelist];
}
