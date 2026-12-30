import { realFsPath } from "../discovery/realPath";
import { collectSelectedPaths } from "./selection";

export type OpenedRef = {
  path: string;
  change: string;
};

export type CommandTarget = {
  client: string;
  changelist: string;
  files: string[];
  kind: "pending" | "shelved" | "untracked";
  shelves: { changelist: string; files: string[] }[];
};

export function normalizeChange(change: string): string {
  return change === "new" ? "default" : change;
}

export function changelistForOpenedFile(
  opened: OpenedRef[],
  filePath: string,
): string | undefined {
  const file = opened.find((item) => item.path === filePath);
  return file ? normalizeChange(file.change) : undefined;
}

export function filesForChangelist(opened: OpenedRef[], changelist: string): string[] {
  return opened
    .filter((file) => normalizeChange(file.change) === changelist)
    .map((file) => file.path);
}

export function isGroupArg(arg: unknown): boolean {
  return Boolean(arg && typeof arg === "object" && "id" in arg && "resourceStates" in arg);
}

export function selectedCommandPaths(
  primary?: unknown,
  extra?: unknown,
  editorPath?: string,
): string[] {
  const collected = collectSelectedPaths(primary, extra);
  if (collected.length > 0) {
    return collected;
  }
  if (isGroupArg(primary)) {
    return [];
  }
  return editorPath ? [editorPath] : [];
}

export function shelvesForFiles(
  opened: OpenedRef[],
  files: string[],
): { changelist: string; files: string[] }[] {
  const grouped = new Map<string, string[]>();
  for (const file of files) {
    const changelist = changelistForOpenedFile(opened, file) ?? "default";
    const list = grouped.get(changelist) ?? [];
    list.push(file);
    grouped.set(changelist, list);
  }
  return [...grouped.entries()].map(([changelist, groupedFiles]) => ({
    changelist,
    files: groupedFiles,
  }));
}

export function resolveCommandTarget(input: {
  arg: unknown;
  extra?: unknown;
  clientName: string;
  opened: OpenedRef[];
}): CommandTarget | undefined {
  const groupId =
    input.arg && typeof input.arg === "object" && "id" in input.arg
      ? String((input.arg as { id: string }).id)
      : undefined;
  const groupFiles =
    input.arg && typeof input.arg === "object" && "resourceStates" in input.arg
      ? ((input.arg as { resourceStates: { resourceUri?: { fsPath?: string } }[] }).resourceStates ?? [])
          .map((state) => state.resourceUri?.fsPath)
          .filter((file): file is string => Boolean(file))
          .map((file) => realFsPath(file))
      : [];
  const selected = collectSelectedPaths(input.arg, input.extra).map((file) => realFsPath(file));

  if (groupId) {
    const shelved = groupId.endsWith("-shelved");
    const untracked = groupId === "untracked";
    const changelist = groupId.replace(/-shelved$/, "");
    const files = groupFiles.length > 0 ? groupFiles : filesForChangelist(input.opened, changelist);
    return {
      client: input.clientName,
      changelist,
      files,
      kind: shelved ? "shelved" : untracked ? "untracked" : "pending",
      shelves: shelved || untracked ? [] : [{ changelist, files }],
    };
  }

  const filePath = selected[0];
  if (filePath) {
    const changelist = changelistForOpenedFile(input.opened, filePath) ?? "default";
    return {
      client: input.clientName,
      changelist,
      files: selected,
      kind: "pending",
      shelves: shelvesForFiles(input.opened, selected),
    };
  }

  const files = filesForChangelist(input.opened, "default");
  return {
    client: input.clientName,
    changelist: "default",
    files,
    kind: "pending",
    shelves: [{ changelist: "default", files }],
  };
}

export function syncRootsForAssignment(mappedPaths: string[], explorerFolders: string[]): string[] {
  const roots: string[] = [];
  for (const mapped of mappedPaths) {
    for (const folder of explorerFolders) {
      if (mapped === folder || mapped.startsWith(`${folder}/`)) {
        roots.push(mapped);
      } else if (folder.startsWith(`${mapped}/`)) {
        roots.push(folder);
      }
    }
  }
  return [...new Set(roots)].sort();
}
