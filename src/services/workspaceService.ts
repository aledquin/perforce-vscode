import type { P4Runner } from "../p4/p4Cli";
import { parseOpenedZtag, parsePendingChangesZtag, type OpenedFile } from "../p4/parseOpened";
import { buildUntrackedArgs, parseUntrackedZtag } from "../p4/parseUntracked";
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

  for (const change of pending) {
    const described = await p4.run(["-ztag", "describe", "-S", "-s", change.id], {
      client: assignment.clientName,
    });
    const shelved = parseShelvedFiles(described.stdout).filter((file) =>
      providerClaimsPath(assignment, file),
    );
    if (shelved.length > 0) {
      changelists.push({
        id: `${change.id}-shelved`,
        description: "Shelved",
        files: shelved.map((path) => ({ path, action: "shelved" })),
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

function parseShelvedFiles(stdout: string): string[] {
  const files: string[] = [];
  for (const record of stdout.split(/\r?\n/)) {
    const match = record.match(/^\.\.\. (?:depotFile|path)\d* (.*)$/);
    if (match?.[1]) {
      files.push(match[1]);
    }
  }
  return files;
}

function toSnapshotFile(file: OpenedFile): { path: string; action: string } {
  return {
    path: file.clientFile,
    action: file.unresolved ? `${file.action}-unresolved` : file.action,
  };
}
