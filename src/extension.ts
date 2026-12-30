import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { assignProviders, type ProviderAssignment } from "./discovery/assignProviders";
import { isEqualOrInside } from "./discovery/paths";
import { discoverClients } from "./discovery/discoverClients";
import { HaveCache } from "./p4/haveCache";
import { havePrintTargets, isMissingHave } from "./p4/havePrint";
import { ensureTicket } from "./p4/login";
import { P4Cli, redactP4Text, type P4Result, type P4RunOptions } from "./p4/p4Cli";
import { parseZtagRecords } from "./p4/parseClients";
import { resolveP4Port } from "./p4/resolveP4Port";
import { needsRelogin, needsTrust } from "./p4/sessionErrors";
import {
  canSubmitChangelist,
  parseCreatedChangelistNumber,
  replaceDescription,
  stripFilesFromChangeSpec,
} from "./services/changelistService";
import { debounce } from "./services/debounce";
import {
  moveFiles,
  openFiles,
  readFileState,
  revertFiles,
} from "./services/fileActions";
import { resolveArgs, type ResolveChoice } from "./services/resolveService";
import {
  filesForChangelist,
  isGroupArg,
  resolveCommandTarget,
  selectedCommandPaths,
  syncRootsForAssignment,
} from "./services/commandTarget";
import { collectSelectedPaths, commandFilePaths } from "./services/selection";
import { buildSyncArgs } from "./services/syncService";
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
  changelists: ChangelistSnapshot[];
};

let output: vscode.OutputChannel;
let registry: ProviderRegistry;
let p4: P4Cli;
let statusBar: vscode.StatusBarItem;
const sessions = new Map<string, Session>();
const haveCache = new HaveCache();
let explorerFolders: string[] = [];
let retryingLogin = false;
let refreshQueue: Promise<void> = Promise.resolve();
let decorations: PerforceFileDecorations;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  output = vscode.window.createOutputChannel("Perforce");
  registry = new ProviderRegistry(createVscodeScmApi());
  decorations = new PerforceFileDecorations();
  p4 = new P4Cli(configPath(), 15_000, (line) => output.appendLine(line));
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = "perforce.refresh";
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
    vscode.commands.registerCommand("perforce.revert", (uri?: unknown, extra?: unknown) =>
      revertSelected(uri, extra),
    ),
    vscode.commands.registerCommand("perforce.move", (uri?: unknown, extra?: unknown) =>
      moveSelected(uri, extra),
    ),
    vscode.commands.registerCommand("perforce.shelve", (arg?: unknown, extra?: unknown) =>
      shelveSelected(arg, extra, false),
    ),
    vscode.commands.registerCommand("perforce.shelveAndRevert", (arg?: unknown, extra?: unknown) =>
      shelveSelected(arg, extra, true),
    ),
    vscode.commands.registerCommand("perforce.unshelve", (arg?: unknown) => unshelve(arg)),
    vscode.commands.registerCommand("perforce.deleteShelf", (arg?: unknown) => deleteShelf(arg)),
    vscode.commands.registerCommand("perforce.submit", (arg?: unknown) => submitNumbered(arg)),
    vscode.commands.registerCommand("perforce.submitDefault", (arg?: unknown) => submitDefault(arg)),
    vscode.commands.registerCommand("perforce.editDescription", (arg?: unknown) => editDescription(arg)),
    vscode.commands.registerCommand("perforce.deleteChangelist", (arg?: unknown) => deleteChangelist(arg)),
    vscode.commands.registerCommand("perforce.resolveYours", (uri?: unknown, extra?: unknown) =>
      resolveSelected("yours", uri, extra),
    ),
    vscode.commands.registerCommand("perforce.resolveTheirs", (uri?: unknown, extra?: unknown) =>
      resolveSelected("theirs", uri, extra),
    ),
    vscode.commands.registerCommand("perforce.resolveMerge", (uri?: unknown, extra?: unknown) =>
      resolveSelected("merge", uri, extra),
    ),
    vscode.commands.registerCommand("perforce.diffRevision", () => diffRevision()),
    vscode.commands.registerCommand("perforce.resetAutoOpen", () => resetAutoOpen(context)),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void refresh(context);
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      void maybeAutoOpen(context, document);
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
}

async function refresh(context: vscode.ExtensionContext): Promise<void> {
  const run = refreshQueue.then(() => refreshNow(context), () => refreshNow(context));
  refreshQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function refreshNow(context: vscode.ExtensionContext): Promise<void> {
  explorerFolders = realExplorerPaths();
  haveCache.clear();
  if (explorerFolders.length === 0) {
    registry.sync({ ok: true, assignments: [] });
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
  let discovery = await discoverClients(p4, undefined, user);
  if (!discovery.ok) {
    const fallbackClient = settings.get<string>("client")?.trim();
    if (fallbackClient) {
      const spec = await runP4(["-ztag", "client", "-o", fallbackClient], { cwd });
      if (spec.code === 0) {
        discovery = {
          ok: true,
          clients: [
            {
              name: fallbackClient,
              roots: [parseZtagRecords(spec.stdout)[0]?.Root?.[0] ?? cwd],
              host: parseZtagRecords(spec.stdout)[0]?.Host?.[0],
            },
          ],
        };
      }
    }
  }
  if (!discovery.ok) {
    failEmpty(discovery.message);
    return;
  }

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
  for (const assigned of assignment.ok ? assignment.assignments : []) {
    await runP4(["-ztag", "info"], { client: assigned.clientName, cwd });
    await runP4(["-ztag", "client", "-o", assigned.clientName], {
      client: assigned.clientName,
      cwd,
    });
    try {
      const workspace = await loadClientWorkspace(p4, assigned, explorerFolders);
      for (const warning of workspace.warnings) {
        output.appendLine(redactP4Text(warning));
      }
      registry.applyChangelists(assigned.clientName, workspace.changelists);
      nextSessions.set(assigned.clientName, {
        assignment: assigned,
        opened: workspace.opened.map((file) => ({
          path: file.clientFile,
          change: file.change,
          unresolved: file.unresolved,
          depotFile: file.depotFile,
        })),
        untracked: workspace.untracked,
        changelists: workspace.changelists,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      output.appendLine(redactP4Text(message));
      void vscode.window.showErrorMessage(redactP4Text(message));
      const previous = sessions.get(assigned.clientName);
      if (previous) {
        nextSessions.set(assigned.clientName, previous);
      }
    }
  }
  sessions.clear();
  for (const [clientName, session] of nextSessions) {
    sessions.set(clientName, session);
  }
  decorations.replace(decorationEntries());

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

async function createChangelist(sessionArg?: Session | unknown): Promise<string | undefined> {
  const session =
    sessionArg && typeof sessionArg === "object" && "assignment" in sessionArg
      ? (sessionArg as Session)
      : sessionFromSourceControl(sessionArg) ?? sessionForGroup(sessionArg) ?? firstSession();
  if (!session) {
    return undefined;
  }
  const description = await vscode.window.showInputBox({ prompt: "New changelist description" });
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
    for (const session of targets) {
      const roots = syncRootsForAssignment(session.assignment.mappedPaths, explorerFolders);
      const args = buildSyncArgs(roots.map((root) => `${root}/...`));
      const result = await runP4(args, { client: session.assignment.clientName });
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
  const files = commandFilePaths(args);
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
  const file = commandFilePaths(args)[0];
  if (!file) {
    return;
  }
  const uri = vscode.Uri.file(file);
  const session = sessionForFile(uri.fsPath);
  if (!session) {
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
  const uri = args[0];
  const extra = args.length > 1 ? args.slice(1) : undefined;
  const selected = commandFilePaths(args);
  const fromSelection = selected.length > 0 ? selected : selectedFiles(uri, extra);
  const target = changelistTarget(uri, extra);
  const files = fromSelection.length > 0 ? fromSelection : target?.files ?? [];
  const session = sessionForFile(files[0]) ?? (target ? sessions.get(target.client) : undefined);
  if (!session || files.length === 0) {
    return;
  }
  for (const file of files) {
    const state = await readFileState(sessionP4(), session.assignment.clientName, file);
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
    await openFiles(p4, session.assignment.clientName, action, files, changelist);
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  }
  await refreshActive();
}

async function revertSelected(uri?: unknown, extra?: unknown): Promise<void> {
  const target = changelistTarget(uri);
  if (target?.kind === "shelved" || target?.kind === "untracked") {
    return;
  }
  const files = selectedFiles(uri, extra);
  const revertPaths = files.length > 0 ? files : target?.files ?? [];
  const session = sessionForFile(revertPaths[0]) ?? (target ? sessions.get(target.client) : undefined);
  if (!session || revertPaths.length === 0) {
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
    await revertFiles(p4, session.assignment.clientName, revertPaths);
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  }
  await refreshActive();
}

async function moveSelected(uri?: unknown, extra?: unknown): Promise<void> {
  const files = selectedFiles(uri, extra);
  const session = sessionForFile(files[0]);
  if (!session || files.length === 0) {
    return;
  }
  const changelist = await chooseChangelist(session);
  if (!changelist) {
    return;
  }
  try {
    await moveFiles(p4, session.assignment.clientName, files, changelist);
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  }
  await refreshActive();
}

async function shelveSelected(arg: unknown, extra: unknown, revertAfter: boolean): Promise<void> {
  const selected = selectedFiles(arg, extra);
  const target = changelistTarget(arg, extra);
  if (!target || target.kind !== "pending") {
    return;
  }
  const files = selected.length > 0 ? selected : target.files;
  const shelves = selected.length > 0 ? target.shelves : [{ changelist: target.changelist, files }];
  for (const shelf of shelves) {
    const args =
      shelf.files.length > 0
        ? ["shelve", "-c", shelf.changelist, ...shelf.files]
        : ["shelve", "-c", shelf.changelist];
    const result = await runP4(args, { client: target.client });
    if (result.code !== 0) {
      showError(result.stderr || result.stdout);
      return;
    }
  }
  if (revertAfter && files.length > 0) {
    await revertFiles(p4, target.client, files);
  }
  await refreshActive();
}

async function unshelve(arg: unknown): Promise<void> {
  const target = changelistTarget(arg);
  if (!target || target.kind !== "shelved") {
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

async function deleteShelf(arg: unknown): Promise<void> {
  const target = changelistTarget(arg);
  if (!target || target.kind !== "shelved") {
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

async function submitNumbered(arg: unknown): Promise<void> {
  const target = changelistTarget(arg);
  const session = target ? sessions.get(target.client) : undefined;
  if (!target || !session || target.kind !== "pending") {
    return;
  }
  if (target.changelist === "default") {
    const handle = registry.providerForClient(session.assignment.clientName);
    if (!handle) {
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
  if (result.code !== 0) {
    showError(result.stderr || result.stdout);
    return false;
  }
  await refreshActive();
  return true;
}

async function editDescription(arg: unknown): Promise<void> {
  const target = changelistTarget(arg);
  if (!target || target.kind !== "pending" || target.changelist === "default") {
    return;
  }
  const spec = await runP4(["change", "-o", target.changelist], { client: target.client });
  const description = await vscode.window.showInputBox({
    prompt: `Description for changelist ${target.changelist}`,
    value: await changelistDescription(target.client, target.changelist),
  });
  if (description === undefined) {
    return;
  }
  const saved = await runP4(["change", "-i"], {
    client: target.client,
    stdin: replaceDescription(spec.stdout, description),
  });
  if (saved.code !== 0) {
    showError(saved.stderr || saved.stdout);
  }
  await refreshActive();
}

async function deleteChangelist(arg: unknown): Promise<void> {
  const target = changelistTarget(arg);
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

async function resolveSelected(choice: ResolveChoice, uri?: unknown, extra?: unknown): Promise<void> {
  const files = selectedFiles(uri, extra);
  const session = sessionForFile(files[0]);
  if (!session || files.length === 0) {
    return;
  }
  const result = await runP4(resolveArgs(choice, files), { client: session.assignment.clientName });
  if (result.code !== 0) {
    showError(result.stderr || result.stdout);
  }
  await refreshActive();
}

async function diffRevision(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return;
  }
  const revision = await vscode.window.showInputBox({ prompt: "Depot revision, for example #3 or @1842" });
  if (!revision) {
    return;
  }
  const session = sessionForFile(editor.document.uri.fsPath);
  if (!session) {
    return;
  }
  const printed = await runP4(["print", "-q", `${editor.document.uri.fsPath}${revision}`], {
    client: session.assignment.clientName,
  });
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
  const session = sessionForFile(document.uri.fsPath);
  if (!session) {
    return;
  }
  const state = await readFileState(sessionP4(), session.assignment.clientName, document.uri.fsPath);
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
  const changelist = "default";
  let choice = remembered === "ask" ? undefined : remembered;
  if (!choice) {
    choice = await vscode.window.showInformationMessage(
      `Open ${path.basename(document.uri.fsPath)} in Perforce automatically?\nIt will land in: ${changelist}`,
      "Yes",
      "No",
    );
    if (choice) {
      await context.globalState.update("perforce.autoOpen", choice);
    }
  }
  if (choice === "Yes" || choice === "yes") {
    await openFiles(p4, session.assignment.clientName, "edit", [document.uri.fsPath], changelist);
    await refreshActive();
  }
}

async function maybeAutoOpenCreated(files: readonly vscode.Uri[]): Promise<void> {
  if (vscode.workspace.getConfiguration("perforce").get("autoOpenCreate") !== true) {
    return;
  }
  for (const file of files) {
    const session = sessionForFile(file.fsPath);
    if (!session) {
      continue;
    }
    await openFiles(p4, session.assignment.clientName, "add", [file.fsPath], "default");
  }
  await refreshActive();
}

async function maybeAutoOpenDeleted(files: readonly vscode.Uri[]): Promise<void> {
  if (vscode.workspace.getConfiguration("perforce").get("autoOpenDelete") !== true) {
    return;
  }
  for (const file of files) {
    const session = sessionForFile(file.fsPath);
    if (!session) {
      continue;
    }
    await openFiles(p4, session.assignment.clientName, "delete", [file.fsPath], "default");
  }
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
  return vscode.Uri.from({ scheme: "p4-have", path: filePath, query: filePath });
}

async function haveContent(filePath: string): Promise<string> {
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
  const session =
    sessionForShelved(changelistId, uri.query) ?? sessionForFile(uri.query) ?? firstSession();
  if (!session) {
    return "";
  }
  const changelist = uri.path.replace(/^\//, "");
  const printed = await runP4(["print", "-q", `${uri.query}@=${changelist}`], {
    client: session.assignment.clientName,
  });
  return printed.stdout;
}

async function changelistDescription(client: string, changelist: string): Promise<string> {
  const spec = await runP4(["change", "-o", changelist], { client });
  const match = spec.stdout.match(/Description:\s*\n((?:\t.*\n?)*)/);
  return (match?.[1] ?? "").replace(/^\t/gm, "").trim();
}

function decorationEntries(): { path: string; action: string }[] {
  return [...sessions.values()].flatMap((session) =>
    decorationEntriesFromChangelists(session.changelists),
  );
}

async function updateFileContexts(): Promise<void> {
  const opened: Record<string, boolean> = {};
  const unresolved: Record<string, boolean> = {};
  const untracked: Record<string, boolean> = {};
  for (const session of sessions.values()) {
    for (const file of session.opened) {
      opened[file.path] = true;
      if (file.unresolved) {
        unresolved[file.path] = true;
      }
    }
    for (const file of session.untracked) {
      untracked[file] = true;
    }
  }
  await vscode.commands.executeCommand("setContext", "perforce.openedFiles", opened);
  await vscode.commands.executeCommand("setContext", "perforce.unresolvedFiles", unresolved);
  await vscode.commands.executeCommand("setContext", "perforce.untrackedFiles", untracked);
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

function selectedFiles(uri?: unknown, extra?: unknown): string[] {
  const editor = vscode.window.activeTextEditor;
  return selectedCommandPaths(uri, extra, editor?.document.uri.fsPath);
}

function sessionForFile(filePath: string | undefined): Session | undefined {
  if (!filePath) {
    return undefined;
  }
  for (const session of sessions.values()) {
    if (session.assignment.mappedPaths.some((mapped) => isEqualOrInside(filePath, mapped))) {
      return session;
    }
    if (session.opened.some((file) => file.path === filePath)) {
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
  for (const session of sessions.values()) {
    if (session.assignment.rootUriPath === root) {
      return session;
    }
  }
  return undefined;
}

function firstSession(): Session | undefined {
  return sessions.values().next().value;
}

function changelistTarget(arg: unknown, extra?: unknown): ReturnType<typeof resolveCommandTarget> {
  const selected = collectSelectedPaths(arg, extra);
  const groupFiles =
    arg && typeof arg === "object" && "resourceStates" in arg
      ? ((arg as { resourceStates: { resourceUri?: { fsPath?: string } }[] }).resourceStates ?? [])
          .map((state) => state.resourceUri?.fsPath)
          .filter((file): file is string => Boolean(file))
      : [];
  const session =
    sessionForFile(selected[0] ?? groupFiles[0]) ??
    sessionForGroup(arg) ??
    firstSession();
  if (!session) {
    return undefined;
  }
  return resolveCommandTarget({
    arg,
    extra,
    clientName: session.assignment.clientName,
    opened: session.opened,
  });
}

function sessionForGroup(arg: unknown): Session | undefined {
  if (!isGroupArg(arg)) {
    return undefined;
  }
  const groupId = String((arg as { id: string }).id);
  for (const session of sessions.values()) {
    const handle = registry.providerForClient(session.assignment.clientName);
    if (handle?.groups.some((group) => group.id === groupId)) {
      return session;
    }
  }
  return undefined;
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
  const handle = registry.providerForClient(session.assignment.clientName);
  const group = handle?.groups.find(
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
  return (vscode.workspace.workspaceFolders ?? []).map((folder) => {
    try {
      return fs.realpathSync(folder.uri.fsPath);
    } catch {
      return folder.uri.fsPath;
    }
  });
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
  decorations.replace([]);
  output.appendLine(redactP4Text(message));
  setStatus("Perforce: disconnected");
  void vscode.window.showWarningMessage(message);
}

function setStatus(text: string): void {
  statusBar.text = text;
  statusBar.show();
}

function showError(message: string): void {
  output.appendLine(redactP4Text(message));
  void vscode.window.showErrorMessage(redactP4Text(message));
}

async function refreshActive(): Promise<void> {
  await vscode.commands.executeCommand("perforce.refresh");
}
