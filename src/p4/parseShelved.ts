import { parseZtagRecords } from "./parseClients";

export type ShelvedFile = {
  path: string;
  depotFile: string;
  action: string;
};

export function parseShelvedZtag(stdout: string): ShelvedFile[] {
  const files: ShelvedFile[] = [];
  for (const record of parseZtagRecords(stdout)) {
    const indexes = indexedSuffixes(record);
    if (indexes.length > 0) {
      for (const index of indexes) {
        const depotFile = first(record, `depotFile${index}`) ?? "";
        const path = first(record, `clientFile${index}`) ?? first(record, `path${index}`) ?? depotFile;
        if (!path) {
          continue;
        }
        files.push({
          path,
          depotFile,
          action: first(record, `action${index}`) ?? "edit",
        });
      }
      continue;
    }
    const depotFile = first(record, "depotFile") ?? "";
    const path = first(record, "clientFile") ?? first(record, "path") ?? depotFile;
    if (path) {
      files.push({
        path,
        depotFile,
        action: first(record, "action") ?? "edit",
      });
    }
  }
  return files;
}

function indexedSuffixes(record: Record<string, string[]>): string[] {
  const indexes = new Set<string>();
  for (const key of Object.keys(record)) {
    const match = key.match(/^(?:depotFile|clientFile|path|action)(\d+)$/);
    if (match?.[1] !== undefined) {
      indexes.add(match[1]);
    }
  }
  return [...indexes].sort((left, right) => Number(left) - Number(right));
}

function first(record: Record<string, string[]>, key: string): string | undefined {
  return record[key]?.[0];
}
