import * as fs from "node:fs";
import * as path from "node:path";
import { isEqualOrInside } from "./paths";

export type WorkspaceFolderAlias = {
  visiblePath: string;
  realPath: string;
};

export function realFsPath(filePath: string): string {
  const missing: string[] = [];
  let current = filePath;
  while (true) {
    try {
      const resolved = fs.realpathSync(current);
      return missing.length === 0 ? resolved : path.join(resolved, ...missing.reverse());
    } catch {
      const parent = path.dirname(current);
      if (parent === current) {
        return filePath;
      }
      missing.push(path.basename(current));
      current = parent;
    }
  }
}

export function workspaceVisiblePaths(
  realPath: string,
  folders: WorkspaceFolderAlias[],
): string[] {
  const paths = [realPath];
  for (const folder of folders) {
    if (!isEqualOrInside(realPath, folder.realPath)) {
      continue;
    }
    const visible = path.join(folder.visiblePath, path.relative(folder.realPath, realPath));
    if (!paths.includes(visible)) {
      paths.push(visible);
    }
  }
  return paths;
}
