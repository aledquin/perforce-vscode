import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import {
  assignProviders,
  providerClaimsPath,
  type ClientMapping,
  type ProviderAssignment,
} from "./discovery/assignProviders";
import { realFsPath, workspaceVisiblePaths, type WorkspaceFolderAlias } from "./discovery/realPath";
import { clientMappingFromTaggedSpec, discoverClients } from "./discovery/discoverClients";
import { resolveFallbackClient } from "./discovery/fallbackClient";
import { ClientMapTreeProvider } from "./clientMap/clientMapTree";
import { DepotBrowserTreeProvider } from "./depotBrowser/depotBrowserTree";
import {
  addDepotPathToMap,
  loadFileHistory,
  removeDepotPathFromMap,
  syncDepotNode,
} from "./depotBrowser/depotActions";
import type { DepotNode } from "./depotBrowser/treeModel";
import { clientChoiceForAdd } from "./clientMap/chooseClient";
import { resolveDepotPath } from "./clientMap/depotPath";
import { saveClientView } from "./clientMap/saveClientView";
import type { ClientMapNode } from "./clientMap/treeModel";
import {
  addDirectoryMapping,
  addFileMapping,
  clientRelativePath,
  removeMapping,
} from "./clientMap/viewEdits";
import { HaveCache } from "./p4/haveCache";
import { havePrintTargets, isMissingHave } from "./p4/havePrint";
import { ensureTicket } from "./p4/login";
import { fileCommand } from "./p4/p4Args";
import { P4Cli, redactP4Text, type P4Result, type P4RunOptions } from "./p4/p4Cli";
import { parseZtagRecords } from "./p4/parseClients";
import { resolveP4Port } from "./p4/resolveP4Port";
import { needsRelogin, needsTrust } from "./p4/sessionErrors";
import {
  canSubmitChangelist,
  descriptionFromSpec,
  parseCreatedChangelistNumber,
  replaceDescription,
  stripFilesFromChangeSpec,
} from "./services/changelistService";
import { debounce } from "./services/debounce";
import {
  moveFiles,
  openFiles,
  readFileState,
  readFileStates,
  revertFiles,
} from "./services/fileActions";
import { resolveArgs, type ResolveChoice } from "./services/resolveService";
import {
  filesForChangelist,
  isGroupArg,
  resolveCommandTarget,
  syncRootsForAssignment,
} from "./services/commandTarget";
import { commandFilePaths } from "./services/selection";
import { buildShelveArgs } from "./services/shelveService";
import { CoalescedRefresh } from "./services/coalescedRefresh";
import { buildSyncArgs, syncMappedRoots } from "./services/syncService";
import { loadClientWorkspace } from "./services/workspaceService";
import { PerforceFileDecorations } from "./scm/fileDecorations";
import { ProviderRegistry, type ChangelistSnapshot } from "./scm/providerRegistry";
import { decorationEntriesFromChangelists } from "./scm/statusDecoration";
import {
  clearSourceControlInput,
  createVscodeScmApi,
  sourceControlInput,
} from "./scm/vscodeScm";

type Session = {
  assignment: ProviderAssignment;
  opened: { path: string; change: string; unresolved: boolean; depotFile: string }[];
  untracked: string[];
  depotFiles: string[];
  changelists: ChangelistSnapshot[];
};

let output: vscode.OutputChannel;
let registry: ProviderRegistry;
let p4: P4Cli;
let statusBar: vscode.StatusBarItem;
const sessions = new Map<string, Session>();
const descriptionEditors = new Map<string, { client: string; changelist: string }>();
const haveCache = new HaveCache();
let explorerFolders: string[] = [];
let workspaceAliases: WorkspaceFolderAlias[] = [];
let retryingLogin = false;
let refreshLoop: CoalescedRefresh | undefined;
let decorations: PerforceFileDecorations;
let clientMapTree: ClientMapTreeProvider;
let depotBrowserTree: DepotBrowserTreeProvider;
let mapClients: ClientMapping[] = [];

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  output = vscode.window.createOutputChannel("Perforce");
  output.appendLine("Perforce commands");
  output.show(true);
  registry = new ProviderRegistry(createVscodeScmApi());
  decorations = new PerforceFileDecorations();
  clientMapTree = new ClientMapTreeProvider();
  depotBrowserTree = new DepotBrowserTreeProvider();
  const settings = vscode.workspace.getConfiguration("perforce");
  p4 = new P4Cli(
    configPath(),
    timeoutSetting(settings, "commandTimeoutMs", 15_000),
    (line) => output.appendLine(line),
    {
      longTimeoutMs: timeoutSetting(settings, "longCommandTimeoutMs", 600_000),
    },
  );
  refreshLoop = new CoalescedRefresh(() => refreshNow(context));
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = "perforce.statusActions";
  const refreshSoon = debounce(400, () => {
    if (vscode.workspace.getConfiguration("perforce").get("autoRefresh") !== false) {
      void refresh(context);
    }
  });
  const watcher = vscode.workspace.createFileSystemWatcher("**/*");

  context.subscriptions.push(
    output,
    statusBar,
    watcher,
    { dispose: () => registry.dispose() },
    vscode.window.registerFileDecorationProvider(decorations),
    vscode.workspace.registerTextDocumentContentProvider("p4-have", {
      provideTextDocumentContent: (uri) => haveContent(uri.query || uri.path),
    }),
    vscode.workspace.registerTextDocumentContentProvider("p4-shelve", {
      provideTextDocumentContent: (uri) => shelvedContent(uri),
    }),
    vscode.commands.registerCommand("perforce.refresh", () => refresh(context)),
    vscode.commands.registerCommand("perforce.statusActions", () => showStatusActions(context)),
    vscode.commands.registerCommand("perforce.showOutput", () => output.show()),
    vscode.commands.registerCommand("perforce.login", () => refresh(context)),
    vscode.commands.registerCommand("perforce.createChangelist", (arg?: unknown) => createChangelist(arg)),
    vscode.commands.registerCommand("perforce.sync", (arg?: unknown) => syncOpenFolders(arg)),
    vscode.commands.registerCommand("perforce.openDiff", (...args: unknown[]) => openDiff(args)),
    vscode.commands.registerCommand("perforce.openShelvedDiff", (...args: unknown[]) =>
      openShelvedDiff(args),
    ),
    vscode.commands.registerCommand("perforce.add", (...args: unknown[]) =>
      openSelected("add", args),
    ),
    vscode.commands.registerCommand("perforce.edit", (...args: unknown[]) =>
      openSelected("edit", args),
    ),
    vscode.commands.registerCommand("perforce.delete", (...args: unknown[]) =>
      openSelected("delete", args),
    ),
    vscode.commands.registerCommand("perforce.revert", (...args: unknown[]) => revertSelected(args)),
    vscode.commands.registerCommand("perforce.move", (...args: unknown[]) => moveSelected(args)),
    vscode.commands.registerCommand("perforce.shelve", (...args: unknown[]) =>
      shelveSelected(args, false),
    ),
    vscode.commands.registerCommand("perforce.shelveAndRevert", (...args: unknown[]) =>
      shelveSelected(args, true),
    ),
    vscode.commands.registerCommand("perforce.unshelve", (...args: unknown[]) => unshelve(args)),
    vscode.commands.registerCommand("perforce.deleteShelf", (...args: unknown[]) => deleteShelf(args)),
    vscode.commands.registerCommand("perforce.submit", (...args: unknown[]) => submitNumbered(args)),
    vscode.commands.registerCommand("perforce.submitDefault", (arg?: unknown) => submitDefault(arg)),
    vscode.commands.registerCommand("perforce.editDescription", (...args: unknown[]) =>
      editDescription(args),
    ),
    vscode.commands.registerCommand("perforce.saveDescription", () => saveDescription()),
    vscode.commands.registerCommand("perforce.deleteChangelist", (...args: unknown[]) =>
      deleteChangelist(args),
    ),
    vscode.commands.registerCommand("perforce.resolveYours", (...args: unknown[]) =>
      resolveSelected("yours", args),
    ),
    vscode.commands.registerCommand("perforce.resolveTheirs", (...args: unknown[]) =>
      resolveSelected("theirs", args),
    ),
    vscode.commands.registerCommand("perforce.resolveMerge", (...args: unknown[]) =>
      resolveSelected("merge", args),
    ),
    vscode.commands.registerCommand("perforce.diffRevision", () => diffRevision()),
    vscode.commands.registerCommand("perforce.resetAutoOpen", () => resetAutoOpen(context)),
    vscode.window.registerTreeDataProvider("perforce.clientMap", clientMapTree),
    vscode.window.registerTreeDataProvider("perforce.depotBrowser", depotBrowserTree),
    vscode.commands.registerCommand("perforce.depotBrowser.sync", (node?: DepotNode) =>
      syncDepotBrowserNode(node),
    ),
    vscode.commands.registerCommand("perforce.depotBrowser.addToMap", (node?: DepotNode) =>
      addDepotBrowserToMap(context, node),
    ),
    vscode.commands.registerCommand("perforce.depotBrowser.removeFromMap", (node?: DepotNode) =>
      removeDepotBrowserFromMap(context, node),
    ),
    vscode.commands.registerCommand("perforce.depotBrowser.fileHistory", (node?: DepotNode) =>
      showDepotBrowserFileHistory(node),
    ),
    vscode.commands.registerCommand("perforce.clientMap.refresh", () => refresh(context)),
    vscode.commands.registerCommand("perforce.clientMap.addDirectory", () =>
      addClientMapPath(context, true),
    ),
    vscode.commands.registerCommand("perforce.clientMap.addFile", () =>
      addClientMapPath(context, false),
    ),
    vscode.commands.registerCommand("perforce.clientMap.remove", (node?: ClientMapNode) =>
      removeClientMapPath(context, node),
    ),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void refresh(context);
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      void maybeAutoOpen(context, document);
    }),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      void vscode.commands.executeCommand(
        "setContext",
        "perforce.descriptionEditor",
        Boolean(editor && descriptionEditors.has(editor.document.uri.toString())),
      );
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      descriptionEditors.delete(document.uri.toString());
    }),
    vscode.workspace.onDidCreateFiles((event) => {
      void maybeAutoOpenCreated(event.files);
    }),
    vscode.workspace.onDidDeleteFiles((event) => {
      void maybeAutoOpenDeleted(event.files);
    }),
    watcher.onDidChange(refreshSoon),
    watcher.onDidCreate(refreshSoon),
    watcher.onDidDelete(refreshSoon),
  );

  await refresh(context);
}

export function deactivate(): void {
  sessions.clear();
  haveCache.clear();
  decorations?.replace([]);
  p4?.dispose();
}

async function refresh(context: vscode.ExtensionContext): Promise<void> {
  if (!refreshLoop) {
    refreshLoop = new CoalescedRefresh(() => refreshNow(context));
  }
  return refreshLoop.request();
}

async function refreshNow(context: vscode.ExtensionContext): Promise<void> {
  explorerFolders = realExplorerPaths();
  workspaceAliases = workspaceFolderAliases();
  haveCache.clear();
  if (explorerFolders.length === 0) {
    registry.sync({ ok: true, assignments: [] });
    mapClients = [];
    clientMapTree.replace([], []);
    depotBrowserTree.setRunner(undefined);
    setStatus("Perforce: no folders");
    return;
  }

  const cwd = explorerFolders[0];
  p4.setCwd(cwd);
  let port: string | undefined;
  try {
    port = await resolvePort(cwd);
  } catch (error) {
    failEmpty(p4MissingMessage(error));
    return;
  }
  if (!port) {
    failEmpty("Perforce P4PORT is not set. Set the server address before login.");
    return;
  }
  p4.setEnv("P4PORT", port);

  const trusted = await ensureTrust(cwd);
  if (!trusted) {
    return;
  }

  const ticket = await ensureTicket(
    p4,
    async () =>
      vscode.window.showInputBox({
        prompt: `Perforce password for ${port}`,
        password: true,
        ignoreFocusOut: true,
      }),
    cwd,
  );
  if (!ticket.ok) {
    failEmpty(ticket.message);
    return;
  }

  const info = await runP4(["-ztag", "info"], { cwd });
  const settings = vscode.workspace.getConfiguration("perforce");
  const user =
    parseZtagRecords(info.stdout)[0]?.userName?.[0] ??
    settings.get<string>("user") ??
    process.env.P4USER;
  let discovery = await discoverClients(sessionP4(), undefined, user);
  if (!discovery.ok) {
    const setResult = await p4.run(["set"], { cwd });
    const fallbackClient = resolveFallbackClient({
      envClient: process.env.P4CLIENT,
      p4SetOutput: setResult.stdout,
      p4ConfigText: readP4Config(cwd),
      settingsClient: settings.get<string>("client"),
    });
    if (fallbackClient) {
      const spec = await runP4(["-ztag", "client", "-o", fallbackClient], { cwd });
      if (spec.code === 0) {
        discovery = {
          ok: true,
          clients: [clientMappingFromTaggedSpec(fallbackClient, spec.stdout, cwd)],
        };
      }
    }
  }
  if (!discovery.ok) {
    failEmpty(discovery.message);
    return;
  }
  mapClients = discovery.clients;

  const assignment = assignProviders(explorerFolders, discovery.clients);
  const status = registry.sync(assignment);
  if (status.kind === "overlap") {
    failEmpty(
      `Overlapping Perforce client mappings on ${status.path} (${status.clients.join(", ")}) are unsupported.`,
    );
    return;
  }
  if (status.kind === "empty") {
    failEmpty("No Perforce client mapping matched the open Explorer folders.");
    return;
  }

  const nextSessions = new Map<string, Session>();
  const assignedClients = assignment.ok ? assignment.assignments : [];
  const loaded = await Promise.all(
    assignedClients.map(async (assigned) => {
      await Promise.all([
        runP4(["-ztag", "info"], { client: assigned.clientName, cwd }),
        runP4(["-ztag", "client", "-o", assigned.clientName], {
          client: assigned.clientName,
          cwd,
        }),
      ]);
      try {
        const workspace = await loadClientWorkspace(sessionP4(), assigned, explorerFolders);
        return { assigned, workspace };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        output.appendLine(redactP4Text(message));
        void vscode.window.showErrorMessage(redactP4Text(message));
        return { assigned, workspace: undefined };
      }
    }),
  );
  for (const item of loaded) {
    if (item.workspace) {
      for (const warning of item.workspace.warnings) {
        output.appendLine(redactP4Text(warning));
      }
      registry.applyChangelists(item.assigned.clientName, item.workspace.changelists);
      nextSessions.set(item.assigned.clientName, {
        assignment: item.assigned,
        opened: item.workspace.opened.map((file) => ({
          path: file.clientFile,
          change: file.change,
          unresolved: file.unresolved,
          depotFile: file.depotFile,
        })),
        untracked: item.workspace.untracked,
        depotFiles: await loadDepotFiles(sessionP4(), item.assigned, item.workspace),
        changelists: item.workspace.changelists,
      });
      continue;
    }
    const previous = sessions.get(item.assigned.clientName);
    if (previous) {
      nextSessions.set(item.assigned.clientName, previous);
    }
  }
  sessions.clear();
  for (const [clientName, session] of nextSessions) {
    sessions.set(clientName, session);
  }
  decorations.replace(decorationEntries());
  clientMapTree.replace(mapClients, assignedClients);
  depotBrowserTree.setRunner(sessionP4());

  await updateFileContexts();
  const names = [...sessions.keys()].join(", ");
  setStatus(`Perforce: ${names}`);
  output.appendLine(`Registered ${sessions.size} Perforce Source Control provider(s).`);
  void context;
}

async function resolvePort(cwd: string): Promise<string | undefined> {
  const setResult = await p4.run(["set"], { cwd });
  return resolveP4Port({
    envPort: process.env.P4PORT,
    p4SetOutput: setResult.stdout,
    p4ConfigText: readP4Config(cwd),
    settingsPort: vscode.workspace.getConfiguration("perforce").get<string>("port"),
  });
}

async function ensureTrust(cwd: string): Promise<boolean> {
  const probe = await p4.run(["login", "-s"], { cwd });
  if (probe.code === 0 || !needsTrust(`${probe.stderr}\n${probe.stdout}`)) {
    return true;
  }
  const trusted = await p4.run(["trust", "-y"], { cwd });
  if (trusted.code !== 0) {
    failEmpty(trusted.stderr || trusted.stdout || "Perforce SSL trust failed.");
    return false;
  }
  return true;
}

async function createChangelist(
  sessionArg?: Session | unknown,
  descriptionOverride?: string,
): Promise<string | undefined> {
  const session =
    sessionArg && typeof sessionArg === "object" && "assignment" in sessionArg
      ? (sessionArg as Session)
      : sessionFromSourceControl(sessionArg) ?? sessionForGroup(sessionArg) ?? firstSession();
  if (!session) {
    showError("No Perforce client is available to create a changelist.");
    return undefined;
  }
  const description =
    descriptionOverride ??
    (await vscode.window.showInputBox({ prompt: "New changelist description" }));
  if (!description) {
    return undefined;
  }
  const spec = await runP4(["change", "-o"], { client: session.assignment.clientName });
  const body = replaceDescription(stripFilesFromChangeSpec(spec.stdout), description);
  const created = await runP4(["change", "-i"], {
    client: session.assignment.clientName,
    stdin: body,
  });
  if (created.code !== 0) {
    showError(created.stderr || created.stdout);
    return undefined;
  }
  await refreshActive();
  return parseCreatedChangelistNumber(created.stdout);
}

async function syncOpenFolders(arg?: unknown): Promise<void> {
  try {
    const focused = sessionFromSourceControl(arg);
    const targets = focused ? [focused] : [...sessions.values()];
    if (targets.length === 0) {
      showError("No Perforce client is available to sync.");
      return;
    }
    for (const session of targets) {
      const roots = syncRootsForAssignment(session.assignment.mappedPaths, explorerFolders);
      if (roots.length === 0) {
        showError(`No open Explorer folder is mapped to ${session.assignment.clientName}.`);
        continue;
      }
      const syncPaths = roots.map((root) => `${root}/...`);
      buildSyncArgs(syncPaths);
      const result = await syncMappedRoots(sessionP4(), session.assignment.clientName, roots);
      output.appendLine(redactP4Text(result.stdout || result.stderr));
      if (result.code !== 0) {
        showError(result.stderr || result.stdout);
      }
    }
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  }
  await refreshActive();
}

async function openDiff(args: unknown[]): Promise<void> {
  const files = clientPaths(commandFilePaths(args));
  if (files.length === 0) {
    showError("Select a file to open changes.");
    return;
  }
  for (const file of files) {
    const uri = vscode.Uri.file(file);
    const left = haveUriFor(file);
    try {
      if (!fs.existsSync(file)) {
        const document = await vscode.workspace.openTextDocument(left);
        await vscode.window.showTextDocument(document, { preview: true });
        continue;
      }
      await vscode.commands.executeCommand(
        "vscode.diff",
        left,
        uri,
        `${path.basename(file)} (have)`,
      );
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  }
}

async function openShelvedDiff(args: unknown[]): Promise<void> {
  const selected = commandFilePaths(args)[0];
  const file = selected ? realFsPath(selected) : undefined;
  if (!file) {
    showError("Select a shelved file to open changes.");
    return;
  }
  const uri = vscode.Uri.file(file);
  const session = sessionForFile(uri.fsPath);
  if (!session) {
    showError(`No Perforce client mapping matched ${file}.`);
    return;
  }
  const choice = await vscode.window.showQuickPick(
    [
      { label: "Diff against depot base", id: "depot" },
      { label: "Diff against working file", id: "working" },
    ],
    { placeHolder: "Shelved file diff" },
  );
  if (!choice) {
    return;
  }
  const changelist = shelvedChangelistFor(session, uri.fsPath);
  const depotFile = await depotFileFor(session, uri.fsPath);
  const shelvedUri = vscode.Uri.from({
    scheme: "p4-shelve",
    path: `/${changelist}`,
    query: depotFile || uri.fsPath,
  });
  if (choice.id === "working") {
    await vscode.commands.executeCommand(
      "vscode.diff",
      shelvedUri,
      uri,
      `${path.basename(uri.fsPath)} (shelved vs working)`,
    );
    return;
  }
  const haveUri = haveUriFor(uri.fsPath);
  await vscode.commands.executeCommand(
    "vscode.diff",
    haveUri,
    shelvedUri,
    `${path.basename(uri.fsPath)} (depot vs shelved)`,
  );
}

async function openSelected(
  action: "add" | "edit" | "delete",
  args: unknown[],
): Promise<void> {
  const selected = clientPaths(commandFilePaths(args));
  const fromSelection = selected.length > 0 ? selected : selectedFilesFromArgs(args);
  const target = changelistTarget(args);
  let files = fromSelection.length > 0 ? fromSelection : target?.files ?? [];
  const session = sessionForFile(files[0]) ?? (target ? sessions.get(target.client) : undefined);
  if (action === "add" && target?.kind === "untracked" && fromSelection.length === 0 && session) {
    files = session.untracked;
  }
  if (!session || files.length === 0) {
    showError(action === "add" ? "Select an untracked file to add." : "Select a file to open in Perforce.");
    return;
  }
  const states = await readFileStates(sessionP4(), session.assignment.clientName, files);
  for (const file of files) {
    const state = states.get(file) ?? "unknown";
    if (state === "unknown") {
      showError(`Could not read Perforce state for ${file}.`);
      return;
    }
    if (action === "add" && state !== "untracked") {
      showError(`${file} is already in the depot.`);
      return;
    }
    if ((action === "edit" || action === "delete") && state !== "depot") {
      showError(`${file} is not an unopened depot file.`);
      return;
    }
  }
  const changelist = await chooseChangelist(session);
  if (!changelist) {
    return;
  }
  try {
    await openFiles(sessionP4(), session.assignment.clientName, action, files, changelist);
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  }
  await refreshActive();
}

async function revertSelected(args: unknown[]): Promise<void> {
  const target = changelistTarget(args);
  if (target?.kind === "shelved" || target?.kind === "untracked") {
    showError("Revert applies to opened files in a pending changelist.");
    return;
  }
  const files = selectedFilesFromArgs(args);
  const revertPaths = clientPaths(files.length > 0 ? files : target?.files ?? []);
  const session = sessionForFile(revertPaths[0]) ?? (target ? sessions.get(target.client) : undefined);
  if (!session || revertPaths.length === 0) {
    showError("Select opened files or a pending changelist to revert.");
    return;
  }
  if (vscode.workspace.getConfiguration("perforce").get("confirmRevert") !== false) {
    const choice = await vscode.window.showWarningMessage(
      `Revert ${revertPaths.length} file(s)?`,
      { modal: true },
      "Revert",
    );
    if (choice !== "Revert") {
      return;
    }
  }
  try {
    await revertFiles(sessionP4(), session.assignment.clientName, revertPaths);
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  }
  await refreshActive();
}

async function moveSelected(args: unknown[]): Promise<void> {
  const files = selectedFilesFromArgs(args);
  const session = sessionForFile(files[0]);
  if (!session || files.length === 0) {
    showError("Select opened files to move to another changelist.");
    return;
  }
  const changelist = await chooseChangelist(session);
  if (!changelist) {
    return;
  }
  try {
    await moveFiles(sessionP4(), session.assignment.clientName, files, changelist);
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  }
  await refreshActive();
}

async function shelveSelected(args: unknown[], revertAfter: boolean): Promise<void> {
  const selected = selectedFilesFromArgs(args);
  const target = changelistTarget(args);
  if (!target || target.kind !== "pending") {
    showError("Select a pending changelist or opened file to shelve.");
    return;
  }
  const session = sessions.get(target.client);
  if (!session) {
    showError("No Perforce client is available to shelve.");
    return;
  }
  const files = selected.length > 0 ? selected : target.files;
  if (files.length === 0) {
    showError("There are no opened files to shelve.");
    return;
  }
  const shelves = selected.length > 0 ? target.shelves : [{ changelist: target.changelist, files }];
  const reverted: string[] = [];
  for (const shelf of shelves) {
    let changelist = shelf.changelist;
    if (changelist === "default") {
      const description = await vscode.window.showInputBox({
        prompt: "Description for the changelist that will hold this shelf",
      });
      if (!description) {
        return;
      }
      const created = await createChangelist(session, description);
      if (!created) {
        return;
      }
      try {
        await moveFiles(sessionP4(), target.client, shelf.files, created);
      } catch (error) {
        showError(error instanceof Error ? error.message : String(error));
        return;
      }
      changelist = created;
    }
    const invocation = fileCommand(buildShelveArgs(changelist, []), shelf.files);
    const result = await runP4(invocation.args, { client: target.client, stdin: invocation.stdin });
    if (result.code !== 0) {
      showError(result.stderr || result.stdout);
      return;
    }
    reverted.push(...shelf.files);
  }
  if (revertAfter && reverted.length > 0) {
    try {
      await revertFiles(sessionP4(), target.client, reverted);
    } catch (error) {
      showError(error instanceof Error ? error.message : String(error));
    }
  }
  await refreshActive();
}

async function unshelve(args: unknown[]): Promise<void> {
  const target = changelistTarget(args);
  if (!target || target.kind !== "shelved") {
    showError("Select a shelved changelist to unshelve.");
    return;
  }
  const result = await runP4(["unshelve", "-s", target.changelist, "-c", target.changelist], {
    client: target.client,
  });
  if (result.code !== 0) {
    showError(result.stderr || result.stdout);
  }
  await refreshActive();
}

async function deleteShelf(args: unknown[]): Promise<void> {
  const target = changelistTarget(args);
  if (!target || target.kind !== "shelved") {
    showError("Select a shelved changelist to delete.");
    return;
  }
  const choice = await vscode.window.showWarningMessage(
    `Delete shelf for changelist ${target.changelist}?`,
    { modal: true },
    "Delete",
  );
  if (choice !== "Delete") {
    return;
  }
  const result = await runP4(["shelve", "-d", "-c", target.changelist], { client: target.client });
  if (result.code !== 0) {
    showError(result.stderr || result.stdout);
  }
  await refreshActive();
}

async function submitDefault(arg?: unknown): Promise<void> {
  const session = sessionFromSourceControl(arg) ?? firstSession();
  const handle = session ? registry.providerForClient(session.assignment.clientName) : undefined;
  if (!session || !handle) {
    showError("No Perforce client is available to submit.");
    return;
  }
  const submitted = await submitChangelist(
    session,
    "default",
    sourceControlInput(handle),
    filesForChangelist(session.opened, "default"),
  );
  if (submitted) {
    clearSourceControlInput(handle);
  }
}

async function submitNumbered(args: unknown[]): Promise<void> {
  const target = changelistTarget(args);
  const session = target ? sessions.get(target.client) : undefined;
  if (!target || !session || target.kind !== "pending") {
    showError("Select a pending changelist or opened file to submit.");
    return;
  }
  if (target.changelist === "default") {
    const handle = registry.providerForClient(session.assignment.clientName);
    if (!handle) {
      showError("No Perforce client is available to submit.");
      return;
    }
    const submitted = await submitChangelist(
      session,
      "default",
      sourceControlInput(handle),
      filesForChangelist(session.opened, "default"),
    );
    if (submitted) {
      clearSourceControlInput(handle);
    }
    return;
  }
  const description = await changelistDescription(target.client, target.changelist);
  await submitChangelist(
    session,
    target.changelist,
    description,
    filesForChangelist(session.opened, target.changelist),
  );
}

async function submitChangelist(
  session: Session,
  changelist: string,
  description: string,
  files: string[],
): Promise<boolean> {
  const unresolved = session.opened.some(
    (file) =>
      file.unresolved &&
      (changelist === "default" ? file.change === "default" || file.change === "new" : file.change === changelist),
  );
  const allowed = canSubmitChangelist({ description, files, unresolved });
  if (!allowed.ok) {
    showError(allowed.reason);
    return false;
  }
  if (vscode.workspace.getConfiguration("perforce").get("confirmSubmit") !== false) {
    const choice = await vscode.window.showWarningMessage(
      `Submit changelist ${changelist} with ${files.length} file(s)?`,
      { modal: true },
      "Submit",
    );
    if (choice !== "Submit") {
      return false;
    }
  }
  const args = changelist === "default" ? ["submit", "-d", description] : ["submit", "-c", changelist];
  const result = await runP4(args, { client: session.assignment.clientName });
  const handle = registry.providerForClient(session.assignment.clientName);
  if (result.code !== 0) {
    const message = (result.stderr || result.stdout).trim() || "Submit failed.";
    handle?.showSubmitError?.(message);
    showError(message);
    return false;
  }
  handle?.clearSubmitError?.();
  await refreshActive();
  return true;
}

async function editDescription(args: unknown[]): Promise<void> {
  const target = changelistTarget(args);
  if (!target || target.kind !== "pending") {
    showError("Select a numbered changelist to edit its description.");
    return;
  }
  if (target.changelist === "default") {
    await vscode.commands.executeCommand("workbench.view.scm");
    void vscode.window.showInformationMessage(
      "Edit the default changelist description in the Source Control input box.",
    );
    return;
  }
  const spec = await runP4(["change", "-o", target.changelist], { client: target.client });
  const document = await vscode.workspace.openTextDocument({
    content: `${descriptionFromSpec(spec.stdout)}\n`,
    language: "plaintext",
  });
  descriptionEditors.set(document.uri.toString(), {
    client: target.client,
    changelist: target.changelist,
  });
  await vscode.commands.executeCommand("setContext", "perforce.descriptionEditor", true);
  await vscode.window.showTextDocument(document, { preview: false });
  void vscode.window.showInformationMessage(
    `Edit the description for changelist ${target.changelist}, then run Perforce: Save Description.`,
  );
}

async function saveDescription(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  const target = editor ? descriptionEditors.get(editor.document.uri.toString()) : undefined;
  if (!editor || !target) {
    showError("Open a numbered changelist description before saving.");
    return;
  }
  const description = editor.document.getText().replace(/\n$/, "");
  if (!description.trim()) {
    showError("The changelist description is empty.");
    return;
  }
  const spec = await runP4(["change", "-o", target.changelist], { client: target.client });
  const saved = await runP4(["change", "-i"], {
    client: target.client,
    stdin: replaceDescription(spec.stdout, description),
  });
  if (saved.code !== 0) {
    showError(saved.stderr || saved.stdout);
    return;
  }
  descriptionEditors.delete(editor.document.uri.toString());
  await vscode.commands.executeCommand("setContext", "perforce.descriptionEditor", false);
  await refreshActive();
}

async function deleteChangelist(args: unknown[]): Promise<void> {
  const target = changelistTarget(args);
  if (!target || target.kind !== "pending" || target.changelist === "default" || target.files.length > 0) {
    showError("Only an empty numbered changelist can be deleted.");
    return;
  }
  const result = await runP4(["change", "-d", target.changelist], { client: target.client });
  if (result.code !== 0) {
    showError(result.stderr || result.stdout);
  }
  await refreshActive();
}

async function resolveSelected(choice: ResolveChoice, args: unknown[]): Promise<void> {
  const files = selectedFilesFromArgs(args);
  const session = sessionForFile(files[0]);
  if (!session || files.length === 0) {
    showError("Select unresolved files to resolve.");
    return;
  }
  const invocation = fileCommand(resolveArgs(choice, []), files);
  const result = await runP4(invocation.args, {
    client: session.assignment.clientName,
    stdin: invocation.stdin,
  });
  if (result.code !== 0) {
    showError(result.stderr || result.stdout);
  }
  await refreshActive();
}

async function diffRevision(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    showError("Open a file to diff against a depot revision.");
    return;
  }
  const revision = await vscode.window.showInputBox({ prompt: "Depot revision, for example #3 or @1842" });
  if (!revision) {
    return;
  }
  const filePath = realFsPath(editor.document.uri.fsPath);
  const session = sessionForFile(filePath);
  if (!session) {
    showError(`No Perforce client mapping matched ${editor.document.uri.fsPath}.`);
    return;
  }
  const printed = await runP4(["print", "-q", `${filePath}${revision}`], {
    client: session.assignment.clientName,
  });
  if (printed.code !== 0) {
    showError(printed.stderr || printed.stdout || "Could not print that depot revision.");
    return;
  }
  const doc = await vscode.workspace.openTextDocument({
    content: printed.stdout,
    language: editor.document.languageId,
  });
  await vscode.window.showTextDocument(doc, { preview: true });
}

async function maybeAutoOpen(
  context: vscode.ExtensionContext,
  document: vscode.TextDocument,
): Promise<void> {
  if (document.uri.scheme !== "file") {
    return;
  }
  const filePath = realFsPath(document.uri.fsPath);
  const session = sessionForFile(filePath);
  if (!session) {
    return;
  }
  const state = await readFileState(sessionP4(), session.assignment.clientName, filePath);
  if (state !== "depot") {
    return;
  }
  try {
    fs.accessSync(document.uri.fsPath, fs.constants.W_OK);
  } catch {
    return;
  }
  const remembered =
    context.globalState.get<string>("perforce.autoOpen") ??
    vscode.workspace.getConfiguration("perforce").get<string>("autoOpenOnSave");
  let changelist = "default";
  let choice = remembered === "ask" ? undefined : remembered;
  if (!choice) {
    choice = await vscode.window.showInformationMessage(
      `Open ${path.basename(document.uri.fsPath)} in Perforce automatically?\nIt will land in: ${changelist}`,
      "Yes",
      "Choose changelist",
      "No",
    );
    if (choice === "Choose changelist") {
      const picked = await chooseChangelist(session);
      if (!picked) {
        return;
      }
      changelist = picked;
      choice = await vscode.window.showInformationMessage(
        `Open ${path.basename(document.uri.fsPath)} in Perforce automatically?\nIt will land in: ${changelist}`,
        "Yes",
        "No",
      );
    }
    if (choice === "Yes" || choice === "No") {
      await context.globalState.update("perforce.autoOpen", choice);
    }
  }
  if (choice === "Yes" || choice === "yes") {
    await openFiles(sessionP4(), session.assignment.clientName, "edit", [filePath], changelist);
    await refreshActive();
  }
}

async function maybeAutoOpenCreated(files: readonly vscode.Uri[]): Promise<void> {
  if (vscode.workspace.getConfiguration("perforce").get("autoOpenCreate") !== true) {
    return;
  }
  await openCreatedOrDeleted(files, "add");
}

async function maybeAutoOpenDeleted(files: readonly vscode.Uri[]): Promise<void> {
  if (vscode.workspace.getConfiguration("perforce").get("autoOpenDelete") !== true) {
    return;
  }
  await openCreatedOrDeleted(files, "delete");
}

async function openCreatedOrDeleted(
  files: readonly vscode.Uri[],
  action: "add" | "delete",
): Promise<void> {
  const byClient = new Map<string, string[]>();
  for (const file of files) {
    const filePath = realFsPath(file.fsPath);
    const session = sessionForFile(filePath);
    if (!session) {
      continue;
    }
    const list = byClient.get(session.assignment.clientName) ?? [];
    list.push(filePath);
    byClient.set(session.assignment.clientName, list);
  }
  await Promise.all(
    [...byClient.entries()].map(([client, paths]) =>
      openFiles(sessionP4(), client, action, paths, "default"),
    ),
  );
  await refreshActive();
}

async function resetAutoOpen(context: vscode.ExtensionContext): Promise<void> {
  await context.globalState.update("perforce.autoOpen", undefined);
  await vscode.workspace
    .getConfiguration("perforce")
    .update("autoOpenOnSave", "ask", vscode.ConfigurationTarget.Global);
  void vscode.window.showInformationMessage("Perforce will ask again before opening files on save.");
}

async function chooseChangelist(session: Session): Promise<string | undefined> {
  const pending = await runP4(
    ["-ztag", "changes", "-s", "pending", "-c", session.assignment.clientName],
    { client: session.assignment.clientName },
  );
  const items = [
    { label: "default", id: "default" },
    ...parseZtagRecords(pending.stdout).map((record) => ({
      label: `${record.change?.[0] ?? ""}  ${(record.desc?.[0] ?? "").split("\n")[0]}`.trim(),
      id: record.change?.[0] ?? "default",
    })),
    { label: "+ new changelist", id: "new" },
  ];
  const picked = await vscode.window.showQuickPick(items, { placeHolder: "Open into changelist" });
  if (!picked) {
    return undefined;
  }
  if (picked.id !== "new") {
    return picked.id;
  }
  return createChangelist(session);
}

function haveUriFor(filePath: string): vscode.Uri {
  const resolved = realFsPath(filePath);
  return vscode.Uri.from({ scheme: "p4-have", path: resolved, query: resolved });
}

async function haveContent(filePath: string): Promise<string> {
  filePath = realFsPath(filePath);
  const session = sessionForFile(filePath);
  if (!session) {
    return "";
  }
  return haveCache.get(filePath, "have", async () => {
    const opened = session.opened.find((file) => file.path === filePath);
    let lastError = "";
    for (const target of havePrintTargets(filePath, opened?.depotFile)) {
      const printed = await runP4(["print", "-q", target], {
        client: session.assignment.clientName,
      });
      if (printed.code === 0) {
        return printed.stdout;
      }
      lastError = printed.stderr.trim() || printed.stdout.trim();
    }
    if (!lastError || isMissingHave(lastError)) {
      return "";
    }
    throw new Error(lastError);
  });
}

async function shelvedContent(uri: vscode.Uri): Promise<string> {
  const changelistId = uri.path.replace(/^\//, "");
  const query = uri.query.startsWith("//") ? uri.query : realFsPath(uri.query);
  const session =
    sessionForShelved(changelistId, query) ?? sessionForFile(query) ?? firstSession();
  if (!session) {
    return "";
  }
  const changelist = uri.path.replace(/^\//, "");
  const printed = await runP4(["print", "-q", `${query}@=${changelist}`], {
    client: session.assignment.clientName,
  });
  return printed.stdout;
}

async function changelistDescription(client: string, changelist: string): Promise<string> {
  const spec = await runP4(["change", "-o", changelist], { client });
  return descriptionFromSpec(spec.stdout).trim();
}

function decorationEntries(): { path: string; action: string }[] {
  return [...sessions.values()].flatMap((session) =>
    decorationEntriesFromChangelists(session.changelists).flatMap((entry) =>
      workspaceVisiblePaths(entry.path, workspaceAliases).map((visible) => ({
        path: visible,
        action: entry.action,
      })),
    ),
  );
}

async function updateFileContexts(): Promise<void> {
  const opened: Record<string, boolean> = {};
  const unresolved: Record<string, boolean> = {};
  const untracked: Record<string, boolean> = {};
  for (const session of sessions.values()) {
    for (const file of session.opened) {
      for (const visible of workspaceVisiblePaths(file.path, workspaceAliases)) {
        opened[visible] = true;
        if (file.unresolved) {
          unresolved[visible] = true;
        }
      }
    }
    for (const file of session.untracked) {
      for (const visible of workspaceVisiblePaths(file, workspaceAliases)) {
        untracked[visible] = true;
      }
    }
  }
  const depotFiles: Record<string, boolean> = {};
  for (const session of sessions.values()) {
    for (const file of session.depotFiles) {
      for (const visible of workspaceVisiblePaths(file, workspaceAliases)) {
        depotFiles[visible] = true;
      }
    }
  }
  await vscode.commands.executeCommand("setContext", "perforce.openedFiles", opened);
  await vscode.commands.executeCommand("setContext", "perforce.unresolvedFiles", unresolved);
  await vscode.commands.executeCommand("setContext", "perforce.untrackedFiles", untracked);
  await vscode.commands.executeCommand("setContext", "perforce.depotFiles", depotFiles);
}

function sessionP4(): { run(args: string[], options?: P4RunOptions): Promise<P4Result> } {
  return { run: (args, options) => runP4(args, options) };
}

async function runP4(args: string[], options?: P4RunOptions): Promise<P4Result> {
  const result = await p4.run(args, options);
  const text = `${result.stderr}\n${result.stdout}`;
  if (result.code !== 0 && needsTrust(text)) {
    await p4.run(["trust", "-y"], { cwd: options?.cwd });
    return p4.run(args, options);
  }
  if (result.code !== 0 && needsRelogin(text) && !retryingLogin) {
    retryingLogin = true;
    try {
      const ticket = await ensureTicket(
        p4,
        async () =>
          vscode.window.showInputBox({
            prompt: "Perforce password",
            password: true,
            ignoreFocusOut: true,
          }),
        options?.cwd ?? explorerFolders[0],
      );
      if (ticket.ok) {
        return p4.run(args, options);
      }
    } finally {
      retryingLogin = false;
    }
  }
  return result;
}

function selectedFilesFromArgs(args: unknown[]): string[] {
  const collected = commandFilePaths(args);
  if (collected.length > 0) {
    return clientPaths(collected);
  }
  if (isGroupArg(args[0])) {
    return [];
  }
  const editor = vscode.window.activeTextEditor;
  return editor?.document.uri.fsPath ? [realFsPath(editor.document.uri.fsPath)] : [];
}

function clientPaths(files: string[]): string[] {
  return [...new Set(files.map((file) => realFsPath(file)))];
}

function sessionForFile(filePath: string | undefined): Session | undefined {
  if (!filePath) {
    return undefined;
  }
  const resolved = realFsPath(filePath);
  for (const session of sessions.values()) {
    if (providerClaimsPath(session.assignment, resolved)) {
      return session;
    }
    if (session.opened.some((file) => file.path === resolved)) {
      return session;
    }
  }
  return undefined;
}

function sessionFromSourceControl(arg: unknown): Session | undefined {
  if (!arg || typeof arg !== "object") {
    return undefined;
  }
  const root = (arg as { rootUri?: { fsPath?: string } }).rootUri?.fsPath;
  if (!root) {
    return undefined;
  }
  const resolved = realFsPath(root);
  for (const session of sessions.values()) {
    if (session.assignment.rootUriPath === resolved || session.assignment.rootUriPath === root) {
      return session;
    }
  }
  return undefined;
}

function firstSession(): Session | undefined {
  return sessions.values().next().value;
}

function changelistTarget(args: unknown[]): ReturnType<typeof resolveCommandTarget> {
  const arg = args[0];
  const extra = args.length > 1 ? args.slice(1) : undefined;
  const selected = clientPaths(commandFilePaths(args));
  const groupFiles =
    arg && typeof arg === "object" && "resourceStates" in arg
      ? clientPaths(
          ((arg as { resourceStates: { resourceUri?: { fsPath?: string } }[] }).resourceStates ?? [])
            .map((state) => state.resourceUri?.fsPath)
            .filter((file): file is string => Boolean(file)),
        )
      : [];
  const filePath = selected[0] ?? groupFiles[0];
  const session =
    sessionForFile(filePath) ??
    sessionForGroup(arg) ??
    (filePath ? undefined : firstSession());
  if (!session) {
    return undefined;
  }
  const target = resolveCommandTarget({
    arg,
    extra,
    clientName: session.assignment.clientName,
    opened: session.opened,
  });
  if (!target) {
    return undefined;
  }
  return {
    ...target,
    files: clientPaths(target.files),
    shelves: target.shelves.map((shelf) => ({
      changelist: shelf.changelist,
      files: clientPaths(shelf.files),
    })),
  };
}

function sessionForGroup(arg: unknown): Session | undefined {
  if (!isGroupArg(arg)) {
    return undefined;
  }
  const client = registry.clientForGroup(arg);
  if (client) {
    return sessions.get(client);
  }
  const groupId = String((arg as { id: string }).id);
  const matches = [...sessions.values()].filter((session) => {
    const handle = registry.providerForClient(session.assignment.clientName);
    return handle?.groups.some((group) => group.id === groupId);
  });
  return matches.length === 1 ? matches[0] : undefined;
}

function sessionForShelved(changelist: string, query: string): Session | undefined {
  for (const session of sessions.values()) {
    const handle = registry.providerForClient(session.assignment.clientName);
    if (
      handle?.groups.some(
        (group) =>
          group.id === `${changelist}-shelved` &&
          group.resourceStates.some((state) => state.path === query || query.startsWith("//")),
      )
    ) {
      return session;
    }
  }
  return sessionForFile(query);
}

function shelvedChangelistFor(session: Session, filePath: string): string {
  const group = registry
    .providerForClient(session.assignment.clientName)
    ?.groups.find(
      (item) => item.id.endsWith("-shelved") && item.resourceStates.some((state) => state.path === filePath),
    );
  return group?.id.replace(/-shelved$/, "") ?? "default";
}

async function depotFileFor(session: Session, filePath: string): Promise<string> {
  const opened = session.opened.find((file) => file.path === filePath);
  if (opened?.depotFile) {
    return opened.depotFile;
  }
  const fstat = await runP4(["-ztag", "fstat", filePath], { client: session.assignment.clientName });
  return parseZtagRecords(fstat.stdout)[0]?.depotFile?.[0] ?? filePath;
}

function realExplorerPaths(): string[] {
  return (vscode.workspace.workspaceFolders ?? []).map((folder) => realFsPath(folder.uri.fsPath));
}

function workspaceFolderAliases(): WorkspaceFolderAlias[] {
  return (vscode.workspace.workspaceFolders ?? []).map((folder) => ({
    visiblePath: folder.uri.fsPath,
    realPath: realFsPath(folder.uri.fsPath),
  }));
}

function readP4Config(startDir: string): string | undefined {
  const configName = process.env.P4CONFIG;
  if (!configName) {
    return undefined;
  }
  let current = startDir;
  while (true) {
    const candidate = path.join(current, configName);
    if (fs.existsSync(candidate)) {
      return fs.readFileSync(candidate, "utf8");
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
}

function configPath(): string {
  return vscode.workspace.getConfiguration("perforce").get<string>("path") || "p4";
}

function timeoutSetting(
  settings: vscode.WorkspaceConfiguration,
  key: string,
  fallback: number,
): number {
  const value = settings.get<number>(key);
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function p4MissingMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("ENOENT")) {
    return "The p4 CLI was not found on this Linux host.";
  }
  return message;
}

function failEmpty(message: string): void {
  registry.sync({ ok: true, assignments: [] });
  sessions.clear();
  mapClients = [];
  clientMapTree?.replace([], []);
  depotBrowserTree?.setRunner(undefined);
  decorations.replace([]);
  output.appendLine(redactP4Text(message));
  output.show(true);
  setStatus("Perforce: disconnected");
  void vscode.window.showWarningMessage(message);
}

function setStatus(text: string): void {
  statusBar.text = text;
  statusBar.tooltip = "Perforce file actions";
  statusBar.show();
}

async function showStatusActions(context: vscode.ExtensionContext): Promise<void> {
  const picked = await vscode.window.showQuickPick(
    [
      { label: "Refresh", command: "perforce.refresh" },
      { label: "Sync Open Folders", command: "perforce.sync" },
      { label: "Open for Edit", command: "perforce.edit" },
      { label: "Submit", command: "perforce.submitDefault" },
    ],
    { placeHolder: "Perforce file actions" },
  );
  if (!picked) {
    return;
  }
  if (picked.command === "perforce.refresh") {
    await refresh(context);
    return;
  }
  await vscode.commands.executeCommand(picked.command);
}

async function loadDepotFiles(
  runner: { run(args: string[], options?: P4RunOptions): Promise<P4Result> },
  assignment: ProviderAssignment,
  workspace: { opened: { clientFile: string }[]; changelists: ChangelistSnapshot[] },
): Promise<string[]> {
  const files = new Set<string>();
  for (const file of workspace.opened) {
    files.add(file.clientFile);
  }
  for (const changelist of workspace.changelists) {
    for (const file of changelist.files) {
      if (file.action === "dirty") {
        files.add(file.path);
      }
    }
  }
  for (const mapped of assignment.mappedPaths) {
    try {
      const result = await runner.run(["-ztag", "have", `${mapped.replace(/\/+$/, "")}/...`], {
        client: assignment.clientName,
      });
      if (result.code !== 0) {
        continue;
      }
      for (const record of parseZtagRecords(result.stdout)) {
        const local = record.path?.[0] ?? record.clientFile?.[0];
        if (local) {
          files.add(local);
        }
      }
    } catch {
      // Keep opened and dirty depot files when have cannot list the mapping.
    }
  }
  return [...files];
}

function showError(message: string): void {
  output.appendLine(redactP4Text(message));
  output.show(true);
  void vscode.window.showErrorMessage(redactP4Text(message));
}

async function pickMapClient(): Promise<ClientMapping | undefined> {
  if (mapClients.length === 1) {
    return mapClients[0];
  }
  if (mapClients.length === 0) {
    showError("No Perforce client is available to edit.");
    return undefined;
  }
  const picked = await vscode.window.showQuickPick(
    mapClients.map((client) => client.name),
    { placeHolder: "Choose the Perforce client" },
  );
  return mapClients.find((client) => client.name === picked);
}

async function syncDepotBrowserNode(node?: DepotNode): Promise<void> {
  if (!node) {
    showError("Select a depot, directory, or file to sync.");
    return;
  }
  const client = await pickMapClient();
  if (!client) {
    return;
  }
  const result = await syncDepotNode(sessionP4(), node, client.name);
  if (result.code !== 0) {
    showError(result.stderr.trim() || result.stdout.trim() || "Sync failed.");
    return;
  }
  await vscode.commands.executeCommand("perforce.refresh");
}

async function addDepotBrowserToMap(
  context: vscode.ExtensionContext,
  node?: DepotNode,
): Promise<void> {
  if (!node) {
    showError("Select a depot, directory, or file to add to the map.");
    return;
  }
  const client = await pickMapClient();
  if (!client) {
    return;
  }
  const saved = await addDepotPathToMap({
    p4: sessionP4(),
    node,
    client,
    explorerFolders,
    clients: mapClients,
  });
  if (!saved.ok) {
    showError(saved.reason);
    return;
  }
  await refresh(context);
}

async function removeDepotBrowserFromMap(
  context: vscode.ExtensionContext,
  node?: DepotNode,
): Promise<void> {
  if (!node) {
    showError("Select a depot, directory, or file to remove from the map.");
    return;
  }
  const client = await pickMapClient();
  if (!client) {
    return;
  }
  const saved = await removeDepotPathFromMap({
    p4: sessionP4(),
    node,
    client,
    explorerFolders,
    clients: mapClients,
  });
  if (!saved.ok) {
    showError(saved.reason);
    return;
  }
  await refresh(context);
}

async function showDepotBrowserFileHistory(node?: DepotNode): Promise<void> {
  if (!node) {
    showError("Select a file to show history.");
    return;
  }
  const history = await loadFileHistory(sessionP4(), node);
  if (!history.ok) {
    showError(history.message ?? history.reason);
    return;
  }
  if (history.entries.length === 0) {
    void vscode.window.showInformationMessage(`No file history for ${node.depotPath}.`);
    return;
  }
  for (const entry of history.entries) {
    output.appendLine(
      `${entry.depotFile}#${entry.revision} change ${entry.change} by ${entry.user} ${entry.description}`,
    );
  }
  output.show(true);
}

async function addClientMapPath(
  context: vscode.ExtensionContext,
  directory: boolean,
): Promise<void> {
  const assignments = [...sessions.values()].map((session) => session.assignment);
  const picked = await vscode.window.showOpenDialog({
    canSelectFiles: !directory,
    canSelectFolders: directory,
    canSelectMany: false,
    openLabel: directory ? "Add Directory" : "Add File",
  });
  const localPath = picked?.[0]?.fsPath ? realFsPath(picked[0].fsPath) : undefined;
  if (!localPath) {
    return;
  }

  const choice = clientChoiceForAdd(assignments, localPath);
  const clientName = await resolveClientChoice(choice);
  if (!clientName) {
    return;
  }
  const client = mapClients.find((item) => item.name === clientName);
  if (!client) {
    showError(`Client ${clientName} is not available.`);
    return;
  }
  if (client.stream) {
    showError(`Client ${client.name} is a stream client and is read-only.`);
    return;
  }
  if (!clientRelativePath(client, localPath)) {
    showError(`${localPath} is outside client ${client.name}.`);
    return;
  }

  const depot = await resolveDepotPath(sessionP4(), client, localPath, directory);
  let depotPath = depot.ok ? depot.depotPath : undefined;
  if (!depot.ok) {
    depotPath = await vscode.window.showInputBox({
      prompt: `Depot path for ${localPath}`,
      value: depot.promptDefault,
    });
  }
  if (!depotPath) {
    return;
  }

  const edited = directory
    ? addDirectoryMapping(client, localPath, depotPath)
    : addFileMapping(client, localPath, depotPath);
  if (!edited.ok) {
    showError(edited.reason);
    return;
  }
  if (edited.noop) {
    void vscode.window.showInformationMessage(edited.message ?? `${localPath} is already included.`);
    return;
  }
  await saveEditedView(context, client, edited.view);
}

async function removeClientMapPath(
  context: vscode.ExtensionContext,
  node?: ClientMapNode,
): Promise<void> {
  if (!node || node.kind !== "view") {
    showError("Select a Client Map row to remove.");
    return;
  }
  const client = mapClients.find((item) => item.name === node.clientName);
  if (!client) {
    showError(`Client ${node.clientName} is not available.`);
    return;
  }
  if (node.readOnly || client.stream) {
    showError("This Client Map row is read-only.");
    return;
  }

  let localPath = node.line.localPath;
  if (node.line.directory && node.line.kind !== "exclude" && localPath) {
    const action = await vscode.window.showQuickPick(
      [
        { label: "Remove this mapping", value: "line" },
        { label: "Remove a subdirectory", value: "child" },
      ],
      { placeHolder: `Remove mapping for ${localPath}` },
    );
    if (!action) {
      return;
    }
    if (action.value === "child") {
      const picked = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        defaultUri: vscode.Uri.file(localPath),
        openLabel: "Remove subdirectory",
      });
      const child = picked?.[0]?.fsPath ? realFsPath(picked[0].fsPath) : undefined;
      if (!child) {
        return;
      }
      localPath = child;
    }
  }
  if (!localPath) {
    showError("This View line has no resolved local path.");
    return;
  }

  const confirmed = await vscode.window.showWarningMessage(
    `Remove mapping ${node.line.raw} for ${localPath} on client ${client.name}? The mapping changes. Opened files outside the new map stay opened but leave the panel.`,
    { modal: true },
    "Remove",
  );
  if (confirmed !== "Remove") {
    return;
  }

  const edited = removeMapping(client, localPath, {
    rawLine: localPath === node.line.localPath ? node.line.raw : undefined,
  });
  if (!edited.ok) {
    showError(edited.reason);
    return;
  }
  await saveEditedView(context, client, edited.view);
}

async function saveEditedView(
  context: vscode.ExtensionContext,
  client: ClientMapping,
  nextView: string[],
): Promise<void> {
  const saved = await saveClientView({
    p4: sessionP4(),
    clientName: client.name,
    nextView,
    explorerFolders,
    clients: mapClients,
  });
  if (!saved.ok) {
    showError(saved.reason);
    return;
  }
  await refresh(context);
}

async function resolveClientChoice(
  choice: ReturnType<typeof clientChoiceForAdd>,
): Promise<string | undefined> {
  if (choice.kind === "none") {
    showError("No Perforce client is available to edit.");
    return undefined;
  }
  if (choice.kind === "one") {
    return choice.clientName;
  }
  const picked = await vscode.window.showQuickPick(choice.clientNames, {
    placeHolder: "Choose the Perforce client to edit",
  });
  return picked;
}

async function refreshActive(): Promise<void> {
  await vscode.commands.executeCommand("perforce.refresh");
}
