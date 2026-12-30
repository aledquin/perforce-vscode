import { localPathFromRecord } from "./localPath";
import { parseZtagRecords } from "./parseClients";

export type OpenedFile = {
  depotFile: string;
  clientFile: string;
  action: string;
  change: string;
  unresolved: boolean;
};

export type PendingChange = {
  id: string;
  description: string;
};

export function parseOpenedZtag(stdout: string): OpenedFile[] {
  return parseZtagRecords(stdout)
    .map((record) => {
      const clientFile = localPathFromRecord(record);
      if (!clientFile) {
        return undefined;
      }
      return {
        depotFile: first(record, "depotFile") ?? "",
        clientFile,
        action: first(record, "action") ?? "edit",
        change: first(record, "change") ?? "default",
        unresolved: record.unresolved !== undefined || first(record, "resolve") !== undefined,
      };
    })
    .filter((file): file is OpenedFile => file !== undefined);
}

export function parsePendingChangesZtag(stdout: string): PendingChange[] {
  return parseZtagRecords(stdout)
    .map((record) => {
      const id = first(record, "change");
      if (!id) {
        return undefined;
      }
      const desc = first(record, "desc") ?? first(record, "Description") ?? "";
      return { id, description: desc.split(/\r?\n/)[0] ?? "" };
    })
    .filter((change): change is PendingChange => change !== undefined);
}

function first(record: Record<string, string[]>, key: string): string | undefined {
  return record[key]?.[0];
}
