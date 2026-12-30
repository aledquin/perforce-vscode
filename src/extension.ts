import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { assignProviders, type ProviderAssignment } from "./discovery/assignProviders";
import { discoverClients } from "./discovery/discoverClients";
import { ensureTicket } from "./p4/login";
import { P4Cli, redactP4Text } from "./p4/p4Cli";
import { parseZtagRecords } from "./p4/parseClients";
import { resolveP4Port } from "./p4/resolveP4Port";
import {
  canSubmitChangelist,
  replaceDescription,
  stripFilesFromChangeSpec,
} from "./services/changelistService";
import {
  moveFiles,
  openFiles,
  readFileState,
  revertFiles,
} from "./services/fileActions";
import { resolveArgs, type ResolveChoice } from "./services/resolveService";
import { buildSyncArgs } from "./services/syncService";
import { loadClientWorkspace } from "./services/workspaceService";
import { ProviderRegistry } from "./scm/providerRegistry";
import {
  clearSourceControlInput,
  createVscodeScmApi,
  sourceControlInput,
} from "./scm/vscodeScm";

type Session = {
  assignment: ProviderAssignment;
  opened: { path: string; change: string; unresolved: boolean }[];
  untracked: string[];
};

let output: vscode.OutputChannel;
let registry: ProviderRegistry;
let p4: P4Cli;
let statusBar: vscode.StatusBarItem;
const sessions = new Map<string, Session>();
let explorerFolders: string[] = [];

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  output = vscode.window.createOutputChannel("Perforce");
  registry = new ProviderRegistry(createVscodeScmApi());
  p4 = new P4Cli(configPath(), 15_000, (line) => output.appendLine(line));
  statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBar.command = "perforce.refresh";

  context.subscriptions.push(
    output,
    statusBar,
    { dispose: () => registry.dispose() },
    vscode.workspace.registerTextDocumentContentProvider("p4-have", {
      provideTextDocumentContent: (uri) => haveContent(uri.query || uri.path),
    }),
    vscode.workspace.registerTextDocumentContentProvider("p4-shelve", {
      provideTextDocumentContent: (uri) => shelvedContent(uri),
    }),
    vscode.commands.registerCommand("perforce.refresh", () => refresh(context)),
    vscode.commands.registerCommand("perforce.login", () => refresh(context)),
    vscode.commands.registerCommand("perforce.createChangelist", () => createChangelist()),
    vscode.commands.registerCommand("perforce.sync", () => syncOpenFolders()),
    vscode.commands.registerCommand("perforce.openDiff", (uri: vscode.Uri) => openDiff(uri)),
    vscode.commands.registerCommand("perforce.add", (uri?: vscode.Uri) => openSelected("add", uri)),
    vscode.commands.registerCommand("perforce.edit", (uri?: vscode.Uri) => openSelected("edit", uri)),
    vscode.commands.registerCommand("perforce.delete", (uri?: vscode.Uri) => openSelected("delete", uri)),
    vscode.commands.registerCommand("perforce.revert", (uri?: vscode.Uri) => revertSelected(uri)),
    vscode.commands.registerCommand("perforce.move", (uri?: vscode.Uri) => moveSelected(uri)),
    vscode.commands.registerCommand("perforce.shelve", (arg?: unknown) => shelveSelected(arg, false)),
    vscode.commands.registerCommand("perforce.shelveAndRevert", (arg?: unknown) => shelveSelected(arg, true)),
    vscode.commands.registerCommand("perforce.unshelve", (arg?: unknown) => unshelve(arg)),
    vscode.commands.registerCommand("perforce.deleteShelf", (arg?: unknown) => deleteShelf(arg)),
    vscode.commands.registerCommand("perforce.submit", (arg?: unknown) => submitNumbered(arg)),
    vscode.commands.registerCommand("perforce.submitDefault", () => submitDefault()),
    vscode.commands.registerCommand("perforce.editDescription", (arg?: unknown) => editDescription(arg)),
    vscode.commands.registerCommand("perforce.resolveYours", (uri?: vscode.Uri) => resolveSelected("yours", uri)),
    vscode.commands.registerCommand("perforce.resolveTheirs", (uri?: vscode.Uri) => resolveSelected("theirs", uri)),
    vscode.commands.registerCommand("perforce.resolveMerge", (uri?: vscode.Uri) => resolveSelected("merge", uri)),
    vscode.commands.registerCommand("perforce.diffRevision", () => diffRevision()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      void refresh(context);
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      void maybeAutoOpen(context, document);
    }),
  );

  await refresh(context);
}

export function deactivate(): void {
  sessions.clear();
}

async function refresh(context: vscode.ExtensionContext): Promise<void> {
  explorerFolders = realExplorerPaths();
  sessions.clear();
  if (explorerFolders.length === 0) {
    registry.sync({ ok: true, assignments: [] });
    setStatus("Perforce: no folders");
    return;
  }

  const cwd = explorerFolders[0];
  const port = await resolvePort(cwd);
  if (!port) {
    failEmpty("Perforce P4PORT is not set. Set the server address before login.");
    return;
  }

  const ticket = await ensureTicket(p4, async () =>
    vscode.window.showInputBox({
      prompt: `Perforce password for ${port}`,
      password: true,
      ignoreFocusOut: true,
    }),
  );
  if (!ticket.ok) {
    failEmpty(ticket.message);
    return;
  }

  const info = await p4.run(["-ztag", "info"], { cwd });
  const user = parseZtagRecords(info.stdout)[0]?.userName?.[0] ?? process.env.P4USER;
  const discovery = await discoverClients(p4, undefined, user);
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

  for (const assigned of assignment.ok ? assignment.assignments : []) {
    await p4.run(["-ztag", "info"], { client: assigned.clientName, cwd });
    await p4.run(["-ztag", "client", "-o", assigned.clientName], {
      client: assigned.clientName,
      cwd,
    });
    const workspace = await loadClientWorkspace(p4, assigned, explorerFolders);
    registry.applyChangelists(assigned.clientName, workspace.changelists);
    sessions.set(assigned.clientName, {
      assignment: assigned,
      opened: workspace.opened.map((file) => ({
        path: file.clientFile,
        change: file.change,
        unresolved: file.unresolved,
      })),
      untracked: workspace.untracked,
    });
  }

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
  });
}

async function createChangelist(): Promise<void> {
  const session = firstSession();
  if (!session) {
    return;
  }
  const description = await vscode.window.showInputBox({ prompt: "New changelist description" });
  if (!description) {
    return;
  }
  const spec = await p4.run(["change", "-o"], { client: session.assignment.clientName });
  const body = replaceDescription(stripFilesFromChangeSpec(spec.stdout), description);
  const created = await p4.run(["change", "-i"], {
    client: session.assignment.clientName,
    stdin: body,
  });
  if (created.code !== 0) {
    showError(created.stderr || created.stdout);
    return;
  }
  await refreshActive();
}

async function syncOpenFolders(): Promise<void> {
  const paths = explorerFolders.map((folder) => `${folder}/...`);
  try {
    const args = buildSyncArgs(paths);
    for (const session of sessions.values()) {
      const result = await p4.run(args, { client: session.assignment.clientName });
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

async function openDiff(uri: vscode.Uri): Promise<void> {
  const left = uri.with({ scheme: "p4-have", query: uri.fsPath });
  await vscode.commands.executeCommand("vscode.diff", left, uri, `${path.basename(uri.fsPath)} (have)`);
}

async function openSelected(action: "add" | "edit" | "delete", uri?: vscode.Uri): Promise<void> {
  const files = selectedFiles(uri);
  const session = sessionForFile(files[0]);
  if (!session || files.length === 0) {
    return;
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

async function revertSelected(uri?: vscode.Uri): Promise<void> {
  const files = selectedFiles(uri);
  const session = sessionForFile(files[0]);
  if (!session || files.length === 0) {
    return;
  }
  if (vscode.workspace.getConfiguration("perforce").get("confirmRevert") !== false) {
    const choice = await vscode.window.showWarningMessage(
      `Revert ${files.length} file(s)?`,
      { modal: true },
      "Revert",
    );
    if (choice !== "Revert") {
      return;
    }
  }
  try {
    await revertFiles(p4, session.assignment.clientName, files);
  } catch (error) {
    showError(error instanceof Error ? error.message : String(error));
  }
  await refreshActive();
}

async function moveSelected(uri?: vscode.Uri): Promise<void> {
  const files = selectedFiles(uri);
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

async function shelveSelected(arg: unknown, revertAfter: boolean): Promise<void> {
  const target = changelistTarget(arg);
  if (!target) {
    return;
  }
  const args = ["shelve", "-c", target.changelist, ...target.files];
  const result = await p4.run(args, { client: target.client });
  if (result.code !== 0) {
    showError(result.stderr || result.stdout);
    return;
  }
  if (revertAfter && target.files.length > 0) {
    await revertFiles(p4, target.client, target.files);
  }
  await refreshActive();
}

async function unshelve(arg: unknown): Promise<void> {
  const target = changelistTarget(arg);
  if (!target) {
    return;
  }
  const result = await p4.run(["unshelve", "-s", target.changelist, "-c", target.changelist], {
    client: target.client,
  });
  if (result.code !== 0) {
    showError(result.stderr || result.stdout);
  }
  await refreshActive();
}

async function deleteShelf(arg: unknown): Promise<void> {
  const target = changelistTarget(arg);
  if (!target) {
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
  const result = await p4.run(["shelve", "-d", "-c", target.changelist], { client: target.client });
  if (result.code !== 0) {
    showError(result.stderr || result.stdout);
  }
  await refreshActive();
}

async function submitDefault(): Promise<void> {
  const session = firstSession();
  const handle = session ? registry.providerForClient(session.assignment.clientName) : undefined;
  if (!session || !handle) {
    return;
  }
  await submitChangelist(session, "default", sourceControlInput(handle), session.opened.filter((file) => file.change === "default" || file.change === "new").map((file) => file.path));
  clearSourceControlInput(handle);
}

async function submitNumbered(arg: unknown): Promise<void> {
  const target = changelistTarget(arg);
  const session = target ? sessions.get(target.client) : undefined;
  if (!target || !session) {
    return;
  }
  const description = await changelistDescription(target.client, target.changelist);
  await submitChangelist(session, target.changelist, description, target.files);
}

async function submitChangelist(
  session: Session,
  changelist: string,
  description: string,
  files: string[],
): Promise<void> {
  const unresolved = session.opened.some(
    (file) => file.unresolved && (changelist === "default" ? file.change === "default" || file.change === "new" : file.change === changelist),
  );
  const allowed = canSubmitChangelist({ description, files, unresolved });
  if (!allowed.ok) {
    showError(allowed.reason);
    return;
  }
  if (vscode.workspace.getConfiguration("perforce").get("confirmSubmit") !== false) {
    const choice = await vscode.window.showWarningMessage(
      `Submit changelist ${changelist} with ${files.length} file(s)?`,
      { modal: true },
      "Submit",
    );
    if (choice !== "Submit") {
      return;
    }
  }
  const args =
    changelist === "default"
      ? ["submit", "-d", description]
      : ["submit", "-c", changelist];
  const result = await p4.run(args, { client: session.assignment.clientName });
  if (result.code !== 0) {
    showError(result.stderr || result.stdout);
    return;
  }
  await refreshActive();
}

async function editDescription(arg: unknown): Promise<void> {
  const target = changelistTarget(arg);
  if (!target || target.changelist === "default") {
    return;
  }
  const spec = await p4.run(["change", "-o", target.changelist], { client: target.client });
  const description = await vscode.window.showInputBox({
    prompt: `Description for changelist ${target.changelist}`,
    value: await changelistDescription(target.client, target.changelist),
  });
  if (description === undefined) {
    return;
  }
  const saved = await p4.run(["change", "-i"], {
    client: target.client,
    stdin: replaceDescription(spec.stdout, description),
  });
  if (saved.code !== 0) {
    showError(saved.stderr || saved.stdout);
  }
  await refreshActive();
}

async function resolveSelected(choice: ResolveChoice, uri?: vscode.Uri): Promise<void> {
  const files = selectedFiles(uri);
  const session = sessionForFile(files[0]);
  if (!session || files.length === 0) {
    return;
  }
  const result = await p4.run(resolveArgs(choice, files), { client: session.assignment.clientName });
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
  const printed = await p4.run(["print", "-q", `${editor.document.uri.fsPath}${revision}`], {
    client: session.assignment.clientName,
  });
  const doc = await vscode.workspace.openTextDocument({ content: printed.stdout, language: editor.document.languageId });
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
  const state = await readFileState(p4, session.assignment.clientName, document.uri.fsPath);
  if (state !== "depot") {
    return;
  }
  try {
    fs.accessSync(document.uri.fsPath, fs.constants.W_OK);
  } catch {
    return;
  }
  const remembered = context.globalState.get<string>("perforce.autoOpen");
  const changelist = "default";
  let choice = remembered;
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
  if (choice === "Yes") {
    await openFiles(p4, session.assignment.clientName, "edit", [document.uri.fsPath], changelist);
    await refreshActive();
  }
}

async function chooseChangelist(session: Session): Promise<string | undefined> {
  const pending = await p4.run(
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
  await createChangelist();
  return undefined;
}

async function haveContent(filePath: string): Promise<string> {
  const session = sessionForFile(filePath);
  if (!session) {
    return "";
  }
  const printed = await p4.run(["print", "-q", `${filePath}#have`], {
    client: session.assignment.clientName,
  });
  return printed.stdout;
}

async function shelvedContent(uri: vscode.Uri): Promise<string> {
  const session = sessionForFile(uri.query);
  if (!session) {
    return "";
  }
  const printed = await p4.run(["print", "-q", `${uri.query}@=${uri.path}`], {
    client: session.assignment.clientName,
  });
  return printed.stdout;
}

async function changelistDescription(client: string, changelist: string): Promise<string> {
  const spec = await p4.run(["change", "-o", changelist], { client });
  const match = spec.stdout.match(/Description:\s*\n((?:\t.*\n?)*)/);
  return (match?.[1] ?? "").replace(/^\t/gm, "").trim();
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

function selectedFiles(uri?: vscode.Uri): string[] {
  if (uri?.fsPath) {
    return [uri.fsPath];
  }
  const editor = vscode.window.activeTextEditor;
  return editor ? [editor.document.uri.fsPath] : [];
}

function sessionForFile(filePath: string | undefined): Session | undefined {
  if (!filePath) {
    return firstSession();
  }
  for (const session of sessions.values()) {
    if (session.assignment.mappedPaths.some((mapped) => filePath === mapped || filePath.startsWith(`${mapped}/`))) {
      return session;
    }
  }
  return undefined;
}

function firstSession(): Session | undefined {
  return sessions.values().next().value;
}

function changelistTarget(arg: unknown): { client: string; changelist: string; files: string[] } | undefined {
  const session = firstSession();
  if (!session) {
    return undefined;
  }
  if (arg && typeof arg === "object" && "id" in arg) {
    const id = String((arg as { id: string }).id).replace(/-shelved$/, "");
    const files = session.opened.filter((file) => file.change === id).map((file) => file.path);
    return { client: session.assignment.clientName, changelist: id, files };
  }
  return {
    client: session.assignment.clientName,
    changelist: "default",
    files: session.opened.filter((file) => file.change === "default" || file.change === "new").map((file) => file.path),
  };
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

function failEmpty(message: string): void {
  registry.sync({ ok: true, assignments: [] });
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
