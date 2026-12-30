import * as path from "node:path";

export function normalizeFsPath(input: string): string {
  const resolved = path.posix.resolve(input.replace(/\\/g, "/"));
  if (resolved.length > 1 && resolved.endsWith("/")) {
    return resolved.slice(0, -1);
  }
  return resolved;
}

export function isEqualOrInside(child: string, parent: string): boolean {
  const normalizedChild = normalizeFsPath(child);
  const normalizedParent = normalizeFsPath(parent);
  return (
    normalizedChild === normalizedParent ||
    normalizedChild.startsWith(`${normalizedParent}/`)
  );
}

export function pathsOverlap(left: string, right: string): boolean {
  return isEqualOrInside(left, right) || isEqualOrInside(right, left);
}

export function moreSpecificPath(left: string, right: string): string {
  const normalizedLeft = normalizeFsPath(left);
  const normalizedRight = normalizeFsPath(right);
  return normalizedLeft.length >= normalizedRight.length
    ? normalizedLeft
    : normalizedRight;
}

export function commonAncestor(paths: string[]): string {
  if (paths.length === 0) {
    throw new Error("commonAncestor requires at least one path");
  }
  const split = paths.map((item) =>
    normalizeFsPath(item).split("/").filter((part) => part.length > 0),
  );
  const first = split[0];
  const shared: string[] = [];
  for (let index = 0; index < first.length; index += 1) {
    const part = first[index];
    if (split.every((parts) => parts[index] === part)) {
      shared.push(part);
    } else {
      break;
    }
  }
  return shared.length === 0 ? "/" : `/${shared.join("/")}`;
}

export function uniqueSorted(paths: string[]): string[] {
  return [...new Set(paths.map(normalizeFsPath))].sort();
}
