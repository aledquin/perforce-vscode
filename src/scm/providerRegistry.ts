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
  changelistId: string;
  clientName: string;
  inputVisible: boolean;
  inputPlaceholder: string;
  inputValue: string;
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
  changelistId: string;
  handle: SourceControlHandle;
  appliedDescription: string;
};

export class ProviderRegistry {
  private readonly providers = new Map<string, RegisteredProvider>();
  private readonly assignments = new Map<string, ProviderAssignment>();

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
    for (const [key, registered] of [...this.providers.entries()]) {
      const next = result.assignments.find((assignment) => assignment.clientName === registered.assignment.clientName);
      if (
        !nextClients.has(registered.assignment.clientName) ||
        registered.handle.rootUriPath !== next?.rootUriPath
      ) {
        registered.handle.dispose();
        this.providers.delete(key);
      }
    }

    this.assignments.clear();
    for (const assignment of result.assignments) {
      this.assignments.set(assignment.clientName, assignment);
      const existing = this.providerForChangelist(assignment.clientName, "default");
      if (existing) {
        const registered = this.providers.get(providerKey(assignment.clientName, "default"));
        if (registered) {
          registered.assignment = assignment;
        }
        continue;
      }
      this.ensureProvider(assignment, "default");
    }

    return {
      kind: "ready",
      providers: [...this.providers.values()].map((item) => item.handle),
    };
  }

  applyChangelists(clientName: string, changelists: ChangelistSnapshot[]): void {
    const assignment = this.assignments.get(clientName);
    if (!assignment) {
      return;
    }

    const pending = changelists.filter((changelist) => !changelist.id.endsWith("-shelved") && changelist.id !== "untracked");
    const shelved = changelists.filter((changelist) => changelist.id.endsWith("-shelved"));
    const untracked = changelists.find((changelist) => changelist.id === "untracked");
    const wanted = new Set<string>(pending.map((changelist) => changelist.id));
    for (const shelf of shelved) {
      wanted.add(shelf.id.replace(/-shelved$/, ""));
    }
    if (untracked) {
      wanted.add("untracked");
    }
    wanted.add("default");

    for (const [key, registered] of [...this.providers.entries()]) {
      if (registered.assignment.clientName !== clientName) {
        continue;
      }
      if (!wanted.has(registered.changelistId)) {
        registered.handle.dispose();
        this.providers.delete(key);
      }
    }

    for (const changelist of pending) {
      this.applyPendingChangelist(assignment, changelist, shelved);
    }
    for (const shelf of shelved) {
      const changelistId = shelf.id.replace(/-shelved$/, "");
      if (!pending.some((changelist) => changelist.id === changelistId)) {
        this.applyPendingChangelist(
          assignment,
          {
            id: changelistId,
            description: shelf.description && shelf.description !== "Shelved" ? shelf.description : changelistId,
            files: [],
          },
          shelved,
        );
      }
    }
    if (untracked) {
      this.moveUntrackedLast(clientName);
      this.applyUntracked(assignment, untracked);
    }
  }

  providerForClient(clientName: string): SourceControlHandle | undefined {
    return this.providerForChangelist(clientName, "default");
  }

  providerForChangelist(clientName: string, changelistId: string): SourceControlHandle | undefined {
    return this.providers.get(providerKey(clientName, changelistId))?.handle;
  }

  providersForClient(clientName: string): SourceControlHandle[] {
    return [...this.providers.values()]
      .filter((item) => item.assignment.clientName === clientName)
      .map((item) => item.handle);
  }

  assignmentForClient(clientName: string): ProviderAssignment | undefined {
    return this.assignments.get(clientName);
  }

  dispose(): void {
    this.clear();
  }

  private applyPendingChangelist(
    assignment: ProviderAssignment,
    changelist: ChangelistSnapshot,
    shelved: ChangelistSnapshot[],
  ): void {
    const handle = this.ensureProvider(assignment, changelist.id);
    const registered = this.providers.get(providerKey(assignment.clientName, changelist.id));
    const group = this.ensureGroup(handle, changelist.id, labelForGroup(changelist));
    group.label = labelForGroup(changelist);
    group.contextValue = contextValueForGroup(changelist.id);
    group.hideWhenEmpty = false;
    group.resourceStates = changelist.files
      .filter((file) => providerClaimsPath(assignment, file.path))
      .map((file) => ({ path: file.path, action: file.action }));

    const shelf = shelved.find((item) => item.id === `${changelist.id}-shelved`);
    const shelfGroup = handle.groups.find((item) => item.id === `${changelist.id}-shelved`);
    if (shelf) {
      const nextShelf = shelfGroup ?? handle.createResourceGroup(shelf.id, labelForGroup(shelf));
      nextShelf.label = labelForGroup(shelf);
      nextShelf.contextValue = "shelved";
      nextShelf.hideWhenEmpty = false;
      nextShelf.resourceStates = shelf.files
        .filter((file) => providerClaimsPath(assignment, file.path))
        .map((file) => ({ path: file.path, action: file.action }));
    } else if (shelfGroup) {
      shelfGroup.dispose?.();
      const index = handle.groups.indexOf(shelfGroup);
      if (index >= 0) {
        handle.groups.splice(index, 1);
      }
    }

    handle.inputVisible = true;
    handle.inputPlaceholder =
      changelist.id === "default"
        ? "Description (Ctrl+Enter to submit on default)"
        : "Description (Ctrl+Enter to save)";
    if (registered && changelist.id !== "default") {
      const nextDescription = changelist.description;
      if (handle.inputValue === "" || handle.inputValue === registered.appliedDescription) {
        handle.inputValue = nextDescription;
      }
      registered.appliedDescription = nextDescription;
    }
  }

  private applyUntracked(assignment: ProviderAssignment, changelist: ChangelistSnapshot): void {
    const handle = this.ensureProvider(assignment, "untracked");
    const group = this.ensureGroup(handle, "untracked", labelForGroup(changelist));
    group.label = labelForGroup(changelist);
    group.contextValue = "untracked";
    group.hideWhenEmpty = false;
    group.resourceStates = changelist.files
      .filter((file) => providerClaimsPath(assignment, file.path))
      .map((file) => ({ path: file.path, action: file.action }));
    handle.inputVisible = false;
    handle.inputPlaceholder = "";
    handle.inputValue = "";
  }

  private moveUntrackedLast(clientName: string): void {
    const key = providerKey(clientName, "untracked");
    const registered = this.providers.get(key);
    if (!registered) {
      return;
    }
    const clientKeys = [...this.providers.entries()]
      .filter(([, item]) => item.assignment.clientName === clientName)
      .map(([providerKeyName]) => providerKeyName);
    if (clientKeys[clientKeys.length - 1] === key) {
      return;
    }
    registered.handle.dispose();
    this.providers.delete(key);
  }

  private ensureProvider(assignment: ProviderAssignment, changelistId: string): SourceControlHandle {
    const key = providerKey(assignment.clientName, changelistId);
    const existing = this.providers.get(key);
    if (existing) {
      existing.assignment = assignment;
      return existing.handle;
    }
    const handle = this.scm.createSourceControl(
      providerIdFor(changelistId),
      labelForProvider(assignment, changelistId),
      assignment.rootUriPath,
    );
    handle.changelistId = changelistId;
    handle.clientName = assignment.clientName;
    handle.inputVisible = changelistId !== "untracked";
    this.providers.set(key, {
      assignment,
      changelistId,
      handle,
      appliedDescription: "",
    });
    return handle;
  }

  private ensureGroup(handle: SourceControlHandle, id: string, label: string): ResourceGroupHandle {
    return handle.groups.find((group) => group.id === id) ?? handle.createResourceGroup(id, label);
  }

  private clear(): void {
    for (const registered of this.providers.values()) {
      registered.handle.dispose();
    }
    this.providers.clear();
    this.assignments.clear();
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

function labelForProvider(assignment: ProviderAssignment, changelistId: string): string {
  if (changelistId === "default") {
    return `${assignment.clientName}  Default`;
  }
  if (changelistId === "untracked") {
    return `${assignment.clientName}  Untracked`;
  }
  return `${assignment.clientName}  ${changelistId}`;
}

function providerIdFor(changelistId: string): string {
  if (changelistId === "untracked") {
    return "perforce.untracked";
  }
  if (changelistId === "default") {
    return "perforce";
  }
  return "perforce.changelist";
}

function providerKey(clientName: string, changelistId: string): string {
  return `${clientName}:${changelistId}`;
}
