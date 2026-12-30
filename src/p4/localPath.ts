export function isLocalFsPath(value: string): boolean {
  if (value.startsWith("/") && !value.startsWith("//")) {
    return true;
  }
  return /^[A-Za-z]:[\\/]/.test(value);
}

export function localPathFromRecord(record: Record<string, string[]>): string | undefined {
  const pathValue = record.path?.[0];
  const clientFile = record.clientFile?.[0];
  if (pathValue && isLocalFsPath(pathValue)) {
    return pathValue;
  }
  if (clientFile && isLocalFsPath(clientFile)) {
    return clientFile;
  }
  return pathValue ?? clientFile;
}
