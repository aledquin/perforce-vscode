import * as path from "node:path";

export function normalizeFsPath(input: string): string {
  const posix = input.replace(/\\/g, "/");
  const normalized = path.posix.normalize(posix);
  if (normalized.length > 1 && normalized.endsWith("/")) {
    return normalized.slice(0, -1);
  }
  return normalized;
}

export function isInsideOrEqual(child: string, parent: string): boolean {
  const normalizedChild = normalizeFsPath(child);
  const normalizedParent = normalizeFsPath(parent);
  return (
    normalizedChild === normalizedParent ||
    normalizedChild.startsWith(`${normalizedParent}/`)
  );
}

export function siblingPaths(left: string, right: string): boolean {
  const a = normalizeFsPath(left);
  const b = normalizeFsPath(right);
  return a !== b && !isInsideOrEqual(a, b) && !isInsideOrEqual(b, a);
}

export function pathsOverlap(left: string, right: string): boolean {
  return isInsideOrEqual(left, right) || isInsideOrEqual(right, left);
}

export function intersectFolders(left: string, right: string): string | undefined {
  if (isInsideOrEqual(left, right)) {
    return normalizeFsPath(left);
  }
  if (isInsideOrEqual(right, left)) {
    return normalizeFsPath(right);
  }
  return undefined;
}

export function longestCommonParent(paths: string[]): string {
  if (paths.length === 0) {
    throw new Error("longestCommonParent requires at least one path");
  }
  const split = paths.map((entry) => normalizeFsPath(entry).split("/"));
  const first = split[0];
  let index = 0;
  while (index < first.length && split.every((parts) => parts[index] === first[index])) {
    index += 1;
  }
  const common = first.slice(0, index).join("/");
  return common === "" ? "/" : common;
}
