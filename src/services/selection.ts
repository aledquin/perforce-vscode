type PathLike = {
  fsPath?: string;
  resourceUri?: { fsPath?: string };
};

export function collectSelectedPaths(primary?: unknown, extra?: unknown): string[] {
  const selected = Array.isArray(extra) && extra.length > 0 ? extra : primary ? [primary] : [];
  const paths: string[] = [];
  for (const item of selected) {
    const path = pathFromUnknown(item);
    if (path && !paths.includes(path)) {
      paths.push(path);
    }
  }
  return paths;
}

export function commandFilePaths(args: unknown[]): string[] {
  const paths: string[] = [];
  for (const arg of args) {
    for (const item of Array.isArray(arg) ? arg : [arg]) {
      const path = pathFromUnknown(item);
      if (path && !paths.includes(path)) {
        paths.push(path);
      }
    }
  }
  return paths;
}

function pathFromUnknown(value: unknown): string | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const item = value as PathLike;
  return item.resourceUri?.fsPath || item.fsPath;
}
