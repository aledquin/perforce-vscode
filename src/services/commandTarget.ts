import { collectSelectedPaths } from "./selection";

export type OpenedRef = {
  path: string;
  change: string;
};

export type CommandTarget = {
  client: string;
  changelist: string;
  files: string[];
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
      : [];
  const selected = collectSelectedPaths(input.arg, input.extra);

  if (groupId) {
    const changelist = groupId.replace(/-shelved$/, "");
    return {
      client: input.clientName,
      changelist,
      files: groupFiles.length > 0 ? groupFiles : filesForChangelist(input.opened, changelist),
    };
  }

  const filePath = selected[0];
  if (filePath) {
    const changelist = changelistForOpenedFile(input.opened, filePath) ?? "default";
    return {
      client: input.clientName,
      changelist,
      files: selected,
    };
  }

  return {
    client: input.clientName,
    changelist: "default",
    files: filesForChangelist(input.opened, "default"),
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
