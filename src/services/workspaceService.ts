import type { P4Runner } from "../p4/p4Cli";
import { isLocalFsPath } from "../p4/localPath";
import { fileCommand } from "../p4/p4Args";
import { parseOpenedZtag, parsePendingChangesZtag, type OpenedFile } from "../p4/parseOpened";
import { parseShelvedZtag } from "../p4/parseShelved";
import { buildStatusArgs, parseStatusZtag, type StatusFile } from "../p4/parseUntracked";
import { parseZtagRecords } from "../p4/parseClients";
import {
  childQueryPaths,
  folderWildcard,
  isRequestTooLarge,
  readDirEntries,
  type ListDir,
} from "../p4/requestSize";
import { providerClaimsPath, type ProviderAssignment } from "../discovery/assignProviders";
import type { ChangelistSnapshot } from "../scm/providerRegistry";

export type ClientWorkspace = {
  changelists: ChangelistSnapshot[];
  opened: OpenedFile[];
  untracked: string[];
  warnings: string[];
};

type PathQuery = {
  path: string;
  depotFile?: string;
};

export type WorkspaceLoadOptions = {
  listDir?: ListDir;
};

export async function loadClientWorkspace(
  p4: P4Runner,
  assignment: ProviderAssignment,
  explorerFolders: string[],
  options?: WorkspaceLoadOptions,
): Promise<ClientWorkspace> {
  const warnings: string[] = [];
  const [opened, pending, statusFiles, shelved] = await Promise.all([
    loadOpened(p4, assignment, warnings),
    loadPending(p4, assignment, warnings),
    loadUntracked(p4, assignment, explorerFolders, warnings, options?.listDir ?? readDirEntries),
    loadShelved(p4, assignment, warnings),
  ]);
  const openedPaths = new Set(opened.map((file) => file.clientFile));
  const visibleStatus = statusFiles.filter((file) => !openedPaths.has(file.path));
  const untracked = visibleStatus.filter((file) => file.action === "untracked").map((file) => file.path);

  const byChange = new Map<string, OpenedFile[]>();
  byChange.set("default", []);
  for (const change of pending) {
    byChange.set(change.id, []);
  }
  for (const file of opened) {
    const key = file.change === "default" || file.change === "new" ? "default" : file.change;
    const list = byChange.get(key) ?? [];
    list.push(file);
    byChange.set(key, list);
  }

  const changelists: ChangelistSnapshot[] = [
    {
      id: "default",
      description: "Default",
      files: (byChange.get("default") ?? []).map(toSnapshotFile),
    },
    ...pending.map((change) => ({
      id: change.id,
      description: change.description,
      files: (byChange.get(change.id) ?? []).map(toSnapshotFile),
    })),
    ...[...byChange.keys()]
      .filter((id) => id !== "default" && !pending.some((change) => change.id === id))
      .map((id) => ({
        id,
        description: id,
        files: (byChange.get(id) ?? []).map(toSnapshotFile),
      })),
  ];

  appendShelved(changelists, shelved);

  if (visibleStatus.length > 0) {
    changelists.push({
      id: "untracked",
      description: "Untracked",
      files: visibleStatus,
    });
  }

  return { changelists, opened, untracked, warnings };
}

async function loadOpened(
  p4: P4Runner,
  assignment: ProviderAssignment,
  warnings: string[],
): Promise<OpenedFile[]> {
  try {
    const openedResult = await p4.run(["-ztag", "opened"], { client: assignment.clientName });
    if (openedResult.code !== 0 && !isEmptyOpened(openedResult.stderr, openedResult.stdout)) {
      warnings.push(openedResult.stderr.trim() || openedResult.stdout.trim() || "p4 opened failed");
    }
    const parsed = parseOpenedZtag(openedResult.stdout);
    const localPaths = await resolveLocalPaths(
      p4,
      assignment.clientName,
      parsed.map((file) => ({ path: file.clientFile, depotFile: file.depotFile })),
    );
    const opened: OpenedFile[] = [];
    for (const [index, file] of parsed.entries()) {
      const localPath = localPaths[index];
      if (localPath && providerClaimsPath(assignment, localPath)) {
        opened.push({ ...file, clientFile: localPath });
      }
    }
    return opened;
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : String(error));
    return [];
  }
}

async function loadPending(
  p4: P4Runner,
  assignment: ProviderAssignment,
  warnings: string[],
): Promise<{ id: string; description: string }[]> {
  try {
    const pendingResult = await p4.run(
      ["-ztag", "changes", "-s", "pending", "-l", "-c", assignment.clientName],
      { client: assignment.clientName },
    );
    if (pendingResult.code !== 0) {
      warnings.push(pendingResult.stderr.trim() || pendingResult.stdout.trim() || "p4 changes failed");
    }
    return parsePendingChangesZtag(pendingResult.stdout);
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : String(error));
    return [];
  }
}

async function loadUntracked(
  p4: P4Runner,
  assignment: ProviderAssignment,
  explorerFolders: string[],
  warnings: string[],
  listDir: ListDir,
): Promise<StatusFile[]> {
  const folders = assignment.mappedPaths.filter((mapped) =>
    explorerFolders.some(
      (folder) => mapped === folder || mapped.startsWith(`${folder}/`) || folder.startsWith(`${mapped}/`),
    ),
  );
  const targets = folders.length > 0 ? folders : assignment.mappedPaths;
  const folderFiles = await Promise.all(
    targets.map(async (folder) => {
      try {
        return await loadStatusTarget(
          p4,
          assignment,
          folderWildcard(folder),
          warnings,
          listDir,
        );
      } catch (error) {
        warnings.push(error instanceof Error ? error.message : String(error));
        return [];
      }
    }),
  );

  const files: StatusFile[] = [];
  for (const group of folderFiles) {
    for (const file of group) {
      if (!files.some((item) => item.path === file.path)) {
        files.push(file);
      }
    }
  }
  return files;
}

async function loadStatusTarget(
  p4: P4Runner,
  assignment: ProviderAssignment,
  target: string,
  warnings: string[],
  listDir: ListDir,
): Promise<StatusFile[]> {
  const status = await p4.run(buildStatusArgs(target), { client: assignment.clientName });
  const errorText = `${status.stderr}\n${status.stdout}`;
  if (status.code !== 0 && isRequestTooLarge(errorText) && target.endsWith("/...")) {
    try {
      const children = await childQueryPaths(target.slice(0, -4), listDir);
      if (children.length > 0) {
        const nested: StatusFile[] = [];
        for (const child of children) {
          nested.push(...(await loadStatusTarget(p4, assignment, child, warnings, listDir)));
        }
        return nested;
      }
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (status.code !== 0) {
    warnings.push(status.stderr.trim() || status.stdout.trim() || `p4 status failed for ${target}`);
  }
  const parsed = parseStatusZtag(status.stdout);
  const localPaths = await resolveLocalPaths(
    p4,
    assignment.clientName,
    parsed.map((file) => ({ path: file.path })),
  );
  return parsed.flatMap((file, index) => {
    const localPath = localPaths[index];
    return localPath && providerClaimsPath(assignment, localPath)
      ? [{ path: localPath, action: file.action }]
      : [];
  });
}

type ShelvedGroup = {
  id: string;
  description: string;
  files: { path: string; action: string }[];
  pendingOnly: boolean;
};

async function loadShelved(
  p4: P4Runner,
  assignment: ProviderAssignment,
  warnings: string[],
): Promise<ShelvedGroup[]> {
  try {
    const shelvedResult = await p4.run(
      ["-ztag", "changes", "-s", "shelved", "-l", "-c", assignment.clientName],
      { client: assignment.clientName },
    );
    if (shelvedResult.code !== 0) {
      warnings.push(shelvedResult.stderr.trim() || shelvedResult.stdout.trim() || "p4 shelved changes failed");
      return [];
    }
    const shelvedChanges = parsePendingChangesZtag(shelvedResult.stdout);
    const described = await Promise.all(
      shelvedChanges.map(async (change) => {
        const describedChange = await p4.run(["-ztag", "describe", "-S", "-s", change.id], {
          client: assignment.clientName,
        });
        return { change, files: parseShelvedZtag(describedChange.stdout) };
      }),
    );
    const queries = described.flatMap((item) =>
      item.files.map((file) => ({ path: file.path, depotFile: file.depotFile })),
    );
    const localPaths = await resolveLocalPaths(p4, assignment.clientName, queries);
    let offset = 0;
    return described.map((item) => {
      const files = item.files.flatMap((file) => {
        const clientPath = localPaths[offset];
        offset += 1;
        return clientPath && providerClaimsPath(assignment, clientPath)
          ? [{ path: clientPath, action: "shelved" }]
          : [];
      });
      return {
        id: item.change.id,
        description: item.change.description,
        files,
        pendingOnly: files.length === 0,
      };
    });
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : String(error));
    return [];
  }
}

function appendShelved(changelists: ChangelistSnapshot[], shelved: ShelvedGroup[]): void {
  for (const change of shelved) {
    if (!changelists.some((group) => group.id === change.id)) {
      changelists.push({
        id: change.id,
        description: change.description,
        files: [],
      });
    }
    if (change.files.length > 0) {
      changelists.push({
        id: `${change.id}-shelved`,
        description: change.description,
        files: change.files,
      });
    }
  }
}

async function resolveLocalPaths(
  p4: P4Runner,
  client: string,
  files: PathQuery[],
): Promise<(string | undefined)[]> {
  const resolved = files.map((file) => (isLocalFsPath(file.path) ? file.path : undefined));
  const pending = files
    .map((file, index) => ({ file, index }))
    .filter((item) => resolved[item.index] === undefined);
  if (pending.length === 0) {
    return resolved;
  }

  const queries = pending.map((item) => item.file.depotFile || item.file.path);
  const invocation = fileCommand(["-ztag", "where"], queries);
  const mapped = await p4.run(invocation.args, { client, stdin: invocation.stdin });
  const records = parseZtagRecords(mapped.stdout);
  for (const [pendingIndex, item] of pending.entries()) {
    const query = queries[pendingIndex] ?? item.file.path;
    const record = matchWhereRecord(records, query, pending.length);
    const local = record?.path?.[0] ?? record?.clientFile?.[0];
    resolved[item.index] = local && isLocalFsPath(local) ? local : undefined;
  }
  return resolved;
}

function matchWhereRecord(
  records: Record<string, string[]>[],
  query: string,
  requestedCount: number,
): Record<string, string[]> | undefined {
  const matched = records.find((record) =>
    [record.depotFile?.[0], record.clientFile?.[0], record.path?.[0]].includes(query),
  );
  if (matched) {
    return matched;
  }
  if (requestedCount === 1 && records.length === 1) {
    return records[0];
  }
  return undefined;
}

function isEmptyOpened(stderr: string, stdout: string): boolean {
  return /not opened/i.test(`${stderr}\n${stdout}`);
}

function toSnapshotFile(file: OpenedFile): { path: string; action: string } {
  return {
    path: file.clientFile,
    action: file.unresolved ? `${file.action}-unresolved` : file.action,
  };
}
