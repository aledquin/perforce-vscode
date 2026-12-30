import { readdir } from "node:fs/promises";
import { join } from "node:path";

export type DirEntry = {
  name: string;
  directory: boolean;
};

export type ListDir = (folder: string) => Promise<DirEntry[]>;

export function isRequestTooLarge(text: string): boolean {
  return /Request too large|Too many rows scanned/i.test(text);
}

export function folderWildcard(folder: string): string {
  return `${folder.replace(/\/+$/, "")}/...`;
}

export async function readDirEntries(folder: string): Promise<DirEntry[]> {
  const entries = await readdir(folder, { withFileTypes: true });
  return entries.map((entry) => ({
    name: entry.name,
    directory: entry.isDirectory(),
  }));
}

export async function childQueryPaths(folder: string, listDir: ListDir): Promise<string[]> {
  const root = folder.replace(/\/+$/, "");
  const entries = await listDir(root);
  return entries.map((entry) => {
    const child = join(root, entry.name);
    return entry.directory ? folderWildcard(child) : child;
  });
}
