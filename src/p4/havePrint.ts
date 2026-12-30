export function havePrintTargets(filePath: string, depotFile?: string): string[] {
  const targets: string[] = [];
  if (depotFile) {
    targets.push(`${depotFile}#have`);
  }
  const local = `${filePath}#have`;
  if (!targets.includes(local)) {
    targets.push(local);
  }
  return targets;
}

export function isMissingHave(message: string): boolean {
  return /no such file|not in client view|no file\(s\) at that revision/i.test(message);
}
