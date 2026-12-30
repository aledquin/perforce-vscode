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
  contextValue?: string;
  hideWhenEmpty?: boolean;
  resourceStates: ResourceStateHandle[];
  dispose?(): void;
};

export type SourceControlHandle = {
  id: string;
  label: string;
  rootUriPath: string;
  groups: ResourceGroupHandle[];
  createResourceGroup(id: string, label: string): ResourceGroupHandle;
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
      handle.createResourceGroup("default", "Default");
      this.providers.set(assignment.clientName, { assignment, handle });
    }

    return {
      kind: "ready",
      providers: [...this.providers.values()].map((item) => item.handle),
    };
  }

  applyChangelists(
    clientName: string,
    changelists: ChangelistSnapshot[],
  ): void {
    const registered = this.providers.get(clientName);
    if (!registered) {
      return;
    }

    const wanted = new Set(changelists.map((changelist) => changelist.id));
    for (const group of [...registered.handle.groups]) {
      if (!wanted.has(group.id)) {
        group.dispose?.();
        const index = registered.handle.groups.indexOf(group);
        if (index >= 0) {
          registered.handle.groups.splice(index, 1);
        }
      }
    }

    for (const changelist of changelists) {
      const existing = registered.handle.groups.find((group) => group.id === changelist.id);
      const group = existing ?? registered.handle.createResourceGroup(
        changelist.id,
        labelForGroup(changelist),
      );
      group.label = labelForGroup(changelist);
      group.contextValue = contextValueForGroup(changelist.id);
      group.hideWhenEmpty = false;
      group.resourceStates = changelist.files
        .filter((file) => providerClaimsPath(registered.assignment, file.path))
        .map((file) => ({ path: file.path, action: file.action }));
    }
  }

  providerForClient(clientName: string): SourceControlHandle | undefined {
    return this.providers.get(clientName)?.handle;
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

function labelForGroup(changelist: ChangelistSnapshot): string {
  const count = changelist.files.length;
  if (changelist.id === "default") {
    return `Default  ${count}`;
  }
  if (changelist.id === "untracked") {
    return `Untracked  ${count}`;
  }
  if (changelist.id.endsWith("-shelved")) {
    return `${changelist.id.replace(/-shelved$/, "")}  Shelved  ${count}`;
  }
  return `${changelist.id}  ${changelist.description}  ${count}`.trim();
}
