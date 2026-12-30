import {
  providerClaimsPath,
  type AssignmentResult,
  type ProviderAssignment,
} from "../discovery/assignProviders";

export type ChangelistFile = {
  path: string;
  action: string;
};

export type ChangelistSnapshot = {
  id: string;
  description: string;
  files: ChangelistFile[];
};

export type ResourceStateHandle = {
  path: string;
  action: string;
};

export type ResourceGroupHandle = {
  id: string;
  label: string;
  clientName?: string;
  contextValue?: string;
  hideWhenEmpty?: boolean;
  resourceStates: ResourceStateHandle[];
  matchesCommandArg?(arg: unknown): boolean;
  dispose?(): void;
};

export type SourceControlHandle = {
  id: string;
  label: string;
  rootUriPath: string;
  groups: ResourceGroupHandle[];
  createResourceGroup(id: string, label: string): ResourceGroupHandle;
  showSubmitError?(message: string): void;
  clearSubmitError?(): void;
  dispose(): void;
};

export type ScmApi = {
  createSourceControl(
    id: string,
    label: string,
    rootUriPath: string,
  ): SourceControlHandle;
};

export type RegistryStatus =
  | { kind: "ready"; providers: SourceControlHandle[] }
  | { kind: "overlap"; path: string; clients: string[] }
  | { kind: "empty" };

type RegisteredProvider = {
  assignment: ProviderAssignment;
  handle: SourceControlHandle;
};

export class ProviderRegistry {
  private readonly providers = new Map<string, RegisteredProvider>();

  constructor(private readonly scm: ScmApi) {}

  sync(result: AssignmentResult): RegistryStatus {
    if (!result.ok) {
      this.clear();
      return {
        kind: "overlap",
        path: result.path,
        clients: result.clients,
      };
    }

    if (result.assignments.length === 0) {
      this.clear();
      return { kind: "empty" };
    }

    const nextClients = new Set(result.assignments.map((assignment) => assignment.clientName));
    for (const [clientName, registered] of [...this.providers.entries()]) {
      const next = result.assignments.find((assignment) => assignment.clientName === clientName);
      if (!nextClients.has(clientName) || registered.handle.rootUriPath !== next?.rootUriPath) {
        registered.handle.dispose();
        this.providers.delete(clientName);
      }
    }

    for (const assignment of result.assignments) {
      const existing = this.providers.get(assignment.clientName);
      if (existing) {
        existing.assignment = assignment;
        continue;
      }
      const handle = this.scm.createSourceControl(
        "perforce",
        labelForAssignment(assignment),
        assignment.rootUriPath,
      );
      const created = handle.createResourceGroup("default", "Default");
      created.clientName = assignment.clientName;
      this.providers.set(assignment.clientName, { assignment, handle });
    }

    return {
      kind: "ready",
      providers: [...this.providers.values()].map((item) => item.handle),
    };
  }

  applyChangelists(clientName: string, changelists: ChangelistSnapshot[]): void {
    const registered = this.providers.get(clientName);
    if (!registered) {
      return;
    }

    const ordered = orderChangelists(changelists);
    const wanted = new Set(ordered.map((changelist) => changelist.id));
    for (const group of [...registered.handle.groups]) {
      if (!wanted.has(group.id)) {
        group.dispose?.();
        const index = registered.handle.groups.indexOf(group);
        if (index >= 0) {
          registered.handle.groups.splice(index, 1);
        }
      }
    }

    for (const changelist of ordered) {
      const existing = registered.handle.groups.find((group) => group.id === changelist.id);
      const group = existing ?? registered.handle.createResourceGroup(changelist.id, labelForGroup(changelist));
      group.label = labelForGroup(changelist);
      group.clientName = clientName;
      group.contextValue = contextValueForGroup(changelist.id);
      group.hideWhenEmpty = false;
      group.resourceStates = changelist.files
        .filter((file) => providerClaimsPath(registered.assignment, file.path))
        .map((file) => ({ path: file.path, action: file.action }));
    }

    moveUntrackedLast(registered.handle);
  }

  providerForClient(clientName: string): SourceControlHandle | undefined {
    return this.providers.get(clientName)?.handle;
  }

  clientForGroup(arg: unknown): string | undefined {
    if (!arg || typeof arg !== "object") {
      return undefined;
    }
    for (const [clientName, registered] of this.providers) {
      for (const group of registered.handle.groups) {
        if (group === arg || group.matchesCommandArg?.(arg)) {
          return clientName;
        }
      }
    }
    return undefined;
  }

  assignmentForClient(clientName: string): ProviderAssignment | undefined {
    return this.providers.get(clientName)?.assignment;
  }

  dispose(): void {
    this.clear();
  }

  private clear(): void {
    for (const registered of this.providers.values()) {
      registered.handle.dispose();
    }
    this.providers.clear();
  }
}

export function labelForAssignment(assignment: ProviderAssignment): string {
  return `Perforce: ${assignment.clientName}`;
}

export function contextValueForGroup(id: string): string {
  if (id === "untracked") {
    return "untracked";
  }
  if (id.endsWith("-shelved")) {
    return "shelved";
  }
  if (id === "default") {
    return "default";
  }
  return "pending";
}

export function labelForGroup(changelist: ChangelistSnapshot): string {
  if (changelist.id === "default") {
    return "Default";
  }
  if (changelist.id === "untracked") {
    return "Untracked";
  }
  if (changelist.id.endsWith("-shelved")) {
    return `${changelist.id.replace(/-shelved$/, "")}  Shelved`;
  }
  const description = changelist.description.split(/\r?\n/)[0] ?? "";
  return `${changelist.id}  ${description}`.trim();
}

function orderChangelists(changelists: ChangelistSnapshot[]): ChangelistSnapshot[] {
  const pending = changelists.filter(
    (changelist) => !changelist.id.endsWith("-shelved") && changelist.id !== "untracked",
  );
  const shelved = changelists.filter((changelist) => changelist.id.endsWith("-shelved"));
  const untracked = changelists.find((changelist) => changelist.id === "untracked");
  const ordered: ChangelistSnapshot[] = [];
  const placed = new Set<string>();

  for (const changelist of pending) {
    ordered.push(changelist);
    placed.add(changelist.id);
    const shelf = shelved.find((item) => item.id === `${changelist.id}-shelved`);
    if (shelf) {
      ordered.push(shelf);
      placed.add(shelf.id);
    }
  }
  for (const shelf of shelved) {
    if (!placed.has(shelf.id)) {
      ordered.push(shelf);
    }
  }
  if (untracked) {
    ordered.push(untracked);
  }
  return ordered;
}

function moveUntrackedLast(handle: SourceControlHandle): void {
  const index = handle.groups.findIndex((group) => group.id === "untracked");
  if (index < 0 || index === handle.groups.length - 1) {
    return;
  }
  const untracked = handle.groups[index];
  if (!untracked) {
    return;
  }
  const snapshot = {
    label: untracked.label,
    contextValue: untracked.contextValue,
    hideWhenEmpty: untracked.hideWhenEmpty,
    resourceStates: untracked.resourceStates,
  };
  untracked.dispose?.();
  const current = handle.groups.indexOf(untracked);
  if (current >= 0) {
    handle.groups.splice(current, 1);
  }
  const moved = handle.createResourceGroup("untracked", snapshot.label);
  moved.clientName = untracked.clientName;
  moved.contextValue = snapshot.contextValue;
  moved.hideWhenEmpty = snapshot.hideWhenEmpty;
  moved.resourceStates = snapshot.resourceStates;
}
