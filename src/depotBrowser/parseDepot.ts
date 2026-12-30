import { parseZtagRecords } from "../p4/parseClients";

export type FilelogEntry = {
  depotFile: string;
  revision: string;
  change: string;
  user: string;
  description: string;
};

export function parseDepotNames(stdout: string): string[] {
  const names: string[] = [];
  for (const record of parseZtagRecords(stdout)) {
    for (const name of record.name ?? []) {
      if (name) {
        names.push(name);
      }
    }
  }
  return names;
}

export function parseDirPaths(stdout: string): string[] {
  const paths: string[] = [];
  for (const record of parseZtagRecords(stdout)) {
    for (const dir of record.dir ?? []) {
      if (dir) {
        paths.push(dir);
      }
    }
  }
  return paths;
}

export function parseFilePaths(stdout: string): string[] {
  const paths: string[] = [];
  for (const record of parseZtagRecords(stdout)) {
    for (const file of record.depotFile ?? []) {
      if (file) {
        paths.push(file);
      }
    }
  }
  return paths;
}

export function parseFilelog(stdout: string): FilelogEntry[] {
  return parseZtagRecords(stdout).map((record) => ({
    depotFile: record.depotFile?.[0] ?? "",
    revision: record.rev?.[0] ?? "",
    change: record.change?.[0] ?? "",
    user: record.user?.[0] ?? "",
    description: record.desc?.[0] ?? "",
  }));
}
