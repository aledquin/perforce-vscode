import type { P4Runner } from "../p4/p4Cli";
import { parseOpenedZtag, parsePendingChangesZtag, type OpenedFile } from "../p4/parseOpened";
import { parseShelvedZtag } from "../p4/parseShelved";
import { buildUntrackedArgs, parseUntrackedZtag } from "../p4/parseUntracked";
import { parseZtagRecords } from "../p4/parseClients";
import { providerClaimsPath, type ProviderAssignment } from "../discovery/assignProviders";
import type { ChangelistSnapshot } from "../scm/providerRegistry";

export type ClientWorkspace = {
  changelists: ChangelistSnapshot[];
  opened: OpenedFile[];
  untracked: string[];
};

export async function loadClientWorkspace(
  p4: P4Runner,
  assignment: ProviderAssignment,
  explorerFolders: string[],
): Promise<ClientWorkspace> {
  const openedResult = await p4.run(["-ztag", "opened"], { client: assignment.clientName });
  const opened = parseOpenedZtag(openedResult.stdout).filter((file) =>
    providerClaimsPath(assignment, file.clientFile),
  );

  const pendingResult = await p4.run(
    ["-ztag", "changes", "-s", "pending", "-c", assignment.clientName],
    { client: assignment.clientName },
  );
  const pending = parsePendingChangesZtag(pendingResult.stdout);

  const folders = assignment.mappedPaths.filter((mapped) =>
    explorerFolders.some(
      (folder) => mapped === folder || mapped.startsWith(`${folder}/`) || folder.startsWith(`${mapped}/`),
    ),
  );
  const untracked: string[] = [];
  for (const folder of folders.length > 0 ? folders : assignment.mappedPaths) {
    const status = await p4.run(buildUntrackedArgs(folder), { client: assignment.clientName });
    untracked.push(
      ...parseUntrackedZtag(status.stdout).filter((file) => providerClaimsPath(assignment, file)),
    );
  }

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
  ];

  const shelvedResult = await p4.run(
    ["-ztag", "changes", "-s", "shelved", "-c", assignment.clientName],
    { client: assignment.clientName },
  );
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
        description: "Shelved",
        files: shelved,
      });
    }
  }

  if (untracked.length > 0) {
    changelists.push({
      id: "untracked",
      description: "Untracked",
      files: untracked.map((path) => ({ path, action: "untracked" })),
    });
  }

  return { changelists, opened, untracked };
}

async function clientPathForShelved(
  p4: P4Runner,
  client: string,
  path: string,
  depotFile: string,
): Promise<string | undefined> {
  if (!path.startsWith("//")) {
    return path;
  }
  const mapped = await p4.run(["-ztag", "where", depotFile || path], { client });
  const record = parseZtagRecords(mapped.stdout)[0];
  return record?.path?.[0] ?? record?.clientFile?.[0];
}

function toSnapshotFile(file: OpenedFile): { path: string; action: string } {
  return {
    path: file.clientFile,
    action: file.unresolved ? `${file.action}-unresolved` : file.action,
  };
}
