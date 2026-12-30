import { fileCommand } from "../p4/p4Args";
import type { P4Result, P4Runner } from "../p4/p4Cli";
import { parseDirPaths, parseFilePaths } from "../depotBrowser/parseDepot";
import {
  childQueryPaths,
  folderWildcard,
  isRequestTooLarge,
  readDirEntries,
  type ListDir,
} from "../p4/requestSize";

export function buildSyncArgs(paths: string[]): string[] {
  const explicit = paths.map((entry) => entry.trim()).filter(Boolean);
  if (explicit.length === 0) {
    throw new Error("Sync requires an explicit path.");
  }
  return ["sync", ...explicit];
}

export async function syncMappedRoots(
  p4: P4Runner,
  client: string,
  roots: string[],
  listDir: ListDir = readDirEntries,
): Promise<P4Result> {
  return syncPaths(
    p4,
    client,
    roots.map((root) => folderWildcard(root)),
    listDir,
  );
}

export async function sync(
  p4: P4Runner,
  client: string,
  paths: string[],
  listDir: ListDir = readDirEntries,
): Promise<P4Result> {
  return syncPaths(p4, client, paths, listDir);
}

async function syncPaths(
  p4: P4Runner,
  client: string,
  paths: string[],
  listDir: ListDir,
): Promise<P4Result> {
  buildSyncArgs(paths);
  const invocation = fileCommand(["sync"], paths);
  const result = await p4.run(invocation.args, { client, stdin: invocation.stdin });
  if (result.code === 0 || !isRequestTooLarge(`${result.stderr}\n${result.stdout}`)) {
    return result;
  }

  const expanded: string[] = [];
  for (const path of paths) {
    if (!path.endsWith("/...")) {
      expanded.push(path);
      continue;
    }
    try {
      const folder = path.slice(0, -4);
      const children = folder.startsWith("//")
        ? await depotChildPaths(p4, client, folder)
        : await childQueryPaths(folder, listDir);
      if (children.length === 0) {
        return result;
      }
      expanded.push(...children);
    } catch {
      return result;
    }
  }

  if (expanded.length === paths.length && expanded.every((path, index) => path === paths[index])) {
    return result;
  }
  return syncPaths(p4, client, expanded, listDir);
}

async function depotChildPaths(p4: P4Runner, client: string, depotPath: string): Promise<string[]> {
  const glob = `${depotPath.replace(/\/+$/, "")}/*`;
  const [dirs, files] = await Promise.all([
    p4.run(["-ztag", "dirs", glob], { client }),
    p4.run(["-ztag", "files", glob], { client }),
  ]);
  if (dirs.code !== 0 || files.code !== 0) {
    return [];
  }
  return [
    ...parseDirPaths(dirs.stdout).map((dir) => `${dir.replace(/\/+$/, "")}/...`),
    ...parseFilePaths(files.stdout),
  ];
}
