type PathLike = {
  fsPath?: string;
  resourceUri?: { fsPath?: string };
};

export function collectSelectedPaths(primary?: unknown, extra?: unknown): string[] {
  const selected = [
    ...(primary !== undefined ? [primary] : []),
    ...(Array.isArray(extra) ? extra : extra !== undefined ? [extra] : []),
  ];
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
