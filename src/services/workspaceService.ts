import type { P4Runner } from "../p4/p4Cli";
import { isLocalFsPath } from "../p4/localPath";
import { parseOpenedZtag, parsePendingChangesZtag, type OpenedFile } from "../p4/parseOpened";
import { parseShelvedZtag } from "../p4/parseShelved";
import { buildUntrackedArgs, parseStatusZtag, type StatusFile } from "../p4/parseUntracked";
import { parseZtagRecords } from "../p4/parseClients";
import { providerClaimsPath, type ProviderAssignment } from "../discovery/assignProviders";
import type { ChangelistSnapshot } from "../scm/providerRegistry";

export type ClientWorkspace = {
  changelists: ChangelistSnapshot[];
  opened: OpenedFile[];
  untracked: string[];
  warnings: string[];
};

export async function loadClientWorkspace(
  p4: P4Runner,
  assignment: ProviderAssignment,
  explorerFolders: string[],
): Promise<ClientWorkspace> {
  const warnings: string[] = [];
  const opened = await loadOpened(p4, assignment, warnings);
  const pending = await loadPending(p4, assignment, warnings);
  const statusFiles = await loadUntracked(p4, assignment, explorerFolders, warnings);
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

  await appendShelved(p4, assignment, changelists, warnings);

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
    const opened: OpenedFile[] = [];
    for (const file of parseOpenedZtag(openedResult.stdout)) {
      const localPath = await resolveLocalPath(p4, assignment.clientName, file.clientFile, file.depotFile);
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
): Promise<StatusFile[]> {
  const folders = assignment.mappedPaths.filter((mapped) =>
    explorerFolders.some(
      (folder) => mapped === folder || mapped.startsWith(`${folder}/`) || folder.startsWith(`${mapped}/`),
    ),
  );
  const files: StatusFile[] = [];
  for (const folder of folders.length > 0 ? folders : assignment.mappedPaths) {
    try {
      const status = await p4.run(buildUntrackedArgs(folder), { client: assignment.clientName });
      if (status.code !== 0) {
        warnings.push(status.stderr.trim() || status.stdout.trim() || `p4 status failed for ${folder}`);
      }
      for (const file of parseStatusZtag(status.stdout)) {
        const localPath = await resolveLocalPath(p4, assignment.clientName, file.path);
        if (localPath && providerClaimsPath(assignment, localPath) && !files.some((item) => item.path === localPath)) {
          files.push({ path: localPath, action: file.action });
        }
      }
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : String(error));
    }
  }
  return files;
}

async function appendShelved(
  p4: P4Runner,
  assignment: ProviderAssignment,
  changelists: ChangelistSnapshot[],
  warnings: string[],
): Promise<void> {
  try {
    const shelvedResult = await p4.run(
      ["-ztag", "changes", "-s", "shelved", "-l", "-c", assignment.clientName],
      { client: assignment.clientName },
    );
    if (shelvedResult.code !== 0) {
      warnings.push(shelvedResult.stderr.trim() || shelvedResult.stdout.trim() || "p4 shelved changes failed");
      return;
    }
    const shelvedChanges = parsePendingChangesZtag(shelvedResult.stdout);
    for (const change of shelvedChanges) {
      if (!changelists.some((group) => group.id === change.id)) {
        changelists.push({
          id: change.id,
          description: change.description,
          files: [],
        });
      }
      const described = await p4.run(["-ztag", "describe", "-S", "-s", change.id], {
        client: assignment.clientName,
      });
      const shelved = [];
      for (const file of parseShelvedZtag(described.stdout)) {
        const clientPath = await clientPathForShelved(p4, assignment.clientName, file.path, file.depotFile);
        if (clientPath && providerClaimsPath(assignment, clientPath)) {
          shelved.push({ path: clientPath, action: "shelved" });
        }
      }
      if (shelved.length > 0) {
        changelists.push({
          id: `${change.id}-shelved`,
          description: change.description,
          files: shelved,
        });
      }
    }
  } catch (error) {
    warnings.push(error instanceof Error ? error.message : String(error));
  }
}

async function clientPathForShelved(
  p4: P4Runner,
  client: string,
  path: string,
  depotFile: string,
): Promise<string | undefined> {
  return resolveLocalPath(p4, client, path, depotFile);
}

async function resolveLocalPath(
  p4: P4Runner,
  client: string,
  filePath: string,
  depotFile?: string,
): Promise<string | undefined> {
  if (isLocalFsPath(filePath)) {
    return filePath;
  }
  const mapped = await p4.run(["-ztag", "where", depotFile || filePath], { client });
  const record = parseZtagRecords(mapped.stdout)[0];
  const local = record?.path?.[0] ?? record?.clientFile?.[0];
  return local && isLocalFsPath(local) ? local : undefined;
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
