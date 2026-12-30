import { localPathFromRecord } from "./localPath";
import { parseZtagRecords } from "./parseClients";

export type StatusFile = {
  path: string;
  action: "untracked" | "dirty";
};

export function buildUntrackedArgs(folder: string): string[] {
  const trimmed = folder.replace(/\/+$/, "");
  return buildStatusArgs(`${trimmed}/...`);
}

export function buildStatusArgs(target: string): string[] {
  return ["-ztag", "status", "-a", "-e", target];
}

export function parseUntrackedZtag(stdout: string): string[] {
  return parseStatusZtag(stdout)
    .filter((file) => file.action === "untracked")
    .map((file) => file.path);
}

export function parseStatusZtag(stdout: string): StatusFile[] {
  const files: StatusFile[] = [];
  for (const record of parseZtagRecords(stdout)) {
    const path = localPathFromRecord(record);
    const action = statusAction(record);
    if (path && action) {
      files.push({ path, action });
    }
  }
  return files;
}

function statusAction(record: Record<string, string[] | undefined>): StatusFile["action"] | undefined {
  const action = record.action?.[0];
  if (action === "edit" || action === "integrate") {
    return "dirty";
  }
  if (action === "add" || action === "untracked" || action === "branch") {
    return "untracked";
  }
  if (!action && record.depotFile?.[0]) {
    return "dirty";
  }
  if (!action) {
    return "untracked";
  }
  return undefined;
}
