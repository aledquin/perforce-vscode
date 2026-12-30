import { parseZtagRecords } from "./parseClients";

export function buildUntrackedArgs(folder: string): string[] {
  const trimmed = folder.replace(/\/+$/, "");
  return ["-ztag", "status", "-a", `${trimmed}/...`];
}

export function parseUntrackedZtag(stdout: string): string[] {
  return parseZtagRecords(stdout)
    .map((record) => record.clientFile?.[0] ?? record.path?.[0])
    .filter((file): file is string => Boolean(file));
}
