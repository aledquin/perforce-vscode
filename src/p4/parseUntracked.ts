import { localPathFromRecord } from "./localPath";
import { parseZtagRecords } from "./parseClients";

export function buildUntrackedArgs(folder: string): string[] {
  const trimmed = folder.replace(/\/+$/, "");
  return ["-ztag", "status", "-a", `${trimmed}/...`];
}

export function parseUntrackedZtag(stdout: string): string[] {
  return parseZtagRecords(stdout)
    .map((record) => localPathFromRecord(record))
    .filter((file): file is string => Boolean(file));
}
